import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import JSZip from 'jszip';
import {
  AuditLog,
  BackupRecoveryAuditEntry,
  FamilyFinanceDB,
} from '../src/types/finance';
import { DEFAULT_DASHBOARD_CARDS, ensureDbMigrations } from '../src/utils/migrations';
import {
  createVerifiedEncryptedBackupZip,
  inspectAndVerifyBackupBuffer,
} from '../src/utils/backupArchive';
import { getDueBackupSlots, loadBackupMetadata } from '../src/utils/backupScheduler';
import {
  appendBackupServiceError,
  checkPersistentStorageWritable,
  configureOrRotateBackupMasterKey,
  deleteManagedBackupArchive,
  exportMasterKeyRecoveryBundle,
  getBackupServiceStatusSummary,
  getMasterKeyFingerprint,
  getQuarantineDir,
  loadQuarantineManifest,
  quarantineLegacyEncryptedArchives,
  resolveBackupServiceError,
} from '../src/utils/backupService';
import { createBackupServiceRouter } from '../src/utils/backupServiceRouter';

function createWorkspace() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kutumba_bs_test_'));
  const dataDir = path.join(root, 'data');
  const uploadsDir = path.join(dataDir, 'uploads');
  const backupsDir = path.join(dataDir, 'backups');
  fs.mkdirSync(uploadsDir, { recursive: true });
  fs.mkdirSync(backupsDir, { recursive: true });
  fs.writeFileSync(path.join(uploadsDir, 'receipt_1.png'), Buffer.from('receipt-bytes-1'));
  return { root, dataDir, uploadsDir, backupsDir };
}

function makeSampleDb(markerNote = 'Original Balance Check'): FamilyFinanceDB {
  const salt = crypto.randomBytes(16).toString('hex');
  const passwordHash = crypto.scryptSync('TestAdmin#99', salt, 64).toString('hex');
  return ensureDbMigrations({
    version: 1,
    settings: {
      appTitle: 'Kutumba Finance',
      currency: '₹',
      salt,
      passwordHash,
      securityQuestion: 'Test Question?',
      securityAnswerHash: 'hash',
      autoLockMinutes: 15,
      moduleOrder: [],
      dashboardCards: DEFAULT_DASHBOARD_CARDS,
      modules: {
        credits: true,
        business: true,
        savings: true,
        loans: true,
        moneyGiven: true,
        rentalHouses: true,
        bankAccounts: true,
        reports: true,
      },
    },
    bankAccounts: [
      {
        id: 'bank-1',
        name: 'Primary Bank',
        accountType: 'bank',
        accountHolder: 'Ramesh',
        accountNumberMask: 'XXXX1234',
        currentBalance: 54000,
        updatedAt: '2026-12-09T10:00:00+05:30',
      },
    ],
    rentalHouses: [
      {
        id: 'house-1',
        name: 'Ground Floor',
        address: 'Bengaluru',
        tenantName: 'Suresh',
        tenantContact: '9999999999',
        monthlyRent: 12000,
        rentDueDate: 5,
        rentStatus: 'received',
        bescomAccountNumber: 'BES-100',
        bescomAmount: 800,
        bescomDueDate: '2026-12-10',
        bescomStatus: 'paid',
        notes: '',
        photos: [],
        paymentHistory: [],
      },
    ],
    incomes: [
      {
        id: 'inc-1',
        date: '2026-12-09',
        source: 'Salary',
        category: 'Salary',
        description: markerNote,
        amount: 60000,
        bankAccountId: 'bank-1',
        paymentMethod: 'Bank Transfer',
        notes: markerNote,
      },
    ],
    expenses: [
      {
        id: 'exp-1',
        date: '2026-12-09',
        categoryId: 'cat-groceries',
        categoryName: 'Groceries',
        amount: 1200,
        bankAccountId: 'bank-1',
        paymentMethod: 'UPI',
        payee: 'Market',
        description: markerNote,
        paymentStatus: 'paid',
        isRecurring: false,
        isFixed: false,
      },
    ],
    businessRecords: [],
    savingsGoals: [],
    loans: [],
    moneyGiven: [],
    chittis: [],
    creditCards: [],
    budgets: [],
    rentLeaseEntries: [],
    bankTransfers: [],
    recurringReminders: [],
    categories: [],
    auditLogs: [],
  });
}

async function withEnvKey<T>(val: string | undefined, fn: () => Promise<T>): Promise<T> {
  const prev = process.env.BACKUP_MASTER_KEY;
  if (val === undefined) {
    delete process.env.BACKUP_MASTER_KEY;
  } else {
    process.env.BACKUP_MASTER_KEY = val;
  }
  try {
    return await fn();
  } finally {
    if (prev === undefined) delete process.env.BACKUP_MASTER_KEY;
    else process.env.BACKUP_MASTER_KEY = prev;
  }
}

test('Backup Service initializes config, storage writability check, error resolution & status summary', async () => {
  const ws = createWorkspace();
  try {
    await withEnvKey(crypto.randomBytes(32).toString('hex'), async () => {
      const storage = checkPersistentStorageWritable(ws.dataDir);
      assert.equal(storage.writable, true);

      const errEntry = appendBackupServiceError(ws.dataDir, {
        source: 'storage',
        message: 'Transient disk warning check',
      });
      assert.equal(errEntry.resolved, false);

      const summaryBefore = await getBackupServiceStatusSummary({
        dataDir: ws.dataDir,
        backupsDir: ws.backupsDir,
      });
      assert.equal(summaryBefore.serviceName, 'Kutumba Backup Service');
      assert.equal(summaryBefore.persistentStorageWritable, true);
      assert.equal(summaryBefore.encryption.configured, true);
      assert.equal(summaryBefore.encryption.algorithm, 'AES-256-GCM');
      assert.equal(summaryBefore.unresolvedErrorCount, 1);

      const resolved = resolveBackupServiceError(ws.dataDir, errEntry.id);
      assert.equal(resolved, true);

      const summaryAfter = await getBackupServiceStatusSummary({
        dataDir: ws.dataDir,
        backupsDir: ws.backupsDir,
      });
      assert.equal(summaryAfter.unresolvedErrorCount, 0);
      assert.equal(summaryAfter.status, 'operational');
    });
  } finally {
    fs.rmSync(ws.root, { recursive: true, force: true });
  }
});

test('Quarantines undecryptable legacy ZIPs safely while preserving verified JSON backups', async () => {
  const ws = createWorkspace();
  try {
    const oldKeyHex = crypto.randomBytes(32).toString('hex');
    const newKeyHex = crypto.randomBytes(32).toString('hex');
    const db = makeSampleDb('Quarantine Preserve Test');

    // Create a legacy encrypted ZIP using oldKeyHex
    let legacyZipName = '';
    await withEnvKey(oldKeyHex, async () => {
      const created = await createVerifiedEncryptedBackupZip({
        db,
        uploadsDir: ws.uploadsDir,
        dataDir: ws.dataDir,
        prefix: 'kutumba_auto_morning',
      });
      legacyZipName = created.fileName;
      fs.writeFileSync(path.join(ws.backupsDir, legacyZipName), created.zipBuffer);
    });

    // Also store a verified JSON snapshot alongside it
    const jsonName = 'backup_2026-12-09T14-44-20-738Z.json';
    fs.writeFileSync(path.join(ws.backupsDir, jsonName), JSON.stringify(db, null, 2));

    // Switch to newKeyHex: auto-quarantine should move ONLY the undecryptable ZIP, never deleting it or the JSON
    await withEnvKey(newKeyHex, async () => {
      const qRes = await quarantineLegacyEncryptedArchives({
        dataDir: ws.dataDir,
        backupsDir: ws.backupsDir,
      });
      assert.equal(qRes.quarantined.length, 1);
      assert.equal(qRes.quarantined[0].fileName, legacyZipName);
      assert.equal(fs.existsSync(path.join(ws.backupsDir, legacyZipName)), false);
      assert.equal(fs.existsSync(path.join(getQuarantineDir(ws.dataDir), legacyZipName)), true);
      assert.equal(fs.existsSync(path.join(ws.backupsDir, jsonName)), true);

      const manifest = loadQuarantineManifest(ws.dataDir);
      assert.equal(manifest.length, 1);
      assert.equal(manifest[0].fileName, legacyZipName);

      // Should block silent rotation if active ZIP exists and quarantineExisting !== true
      const rotCreated = await createVerifiedEncryptedBackupZip({
        db,
        uploadsDir: ws.uploadsDir,
        dataDir: ws.dataDir,
        prefix: 'kutumba_active',
      });
      fs.writeFileSync(path.join(ws.backupsDir, rotCreated.fileName), rotCreated.zipBuffer);

      await assert.rejects(
        () =>
          configureOrRotateBackupMasterKey({
            dataDir: ws.dataDir,
            backupsDir: ws.backupsDir,
            mode: 'generate',
            quarantineExisting: false,
          }),
        /Cannot configure\/rotate master key/
      );

      // Now rotate with explicit quarantineExisting: true
      const rotated = await configureOrRotateBackupMasterKey({
        dataDir: ws.dataDir,
        backupsDir: ws.backupsDir,
        mode: 'generate',
        quarantineExisting: true,
      });
      assert.equal(rotated.quarantinedCount, 1);
      assert.equal(rotated.fingerprintSha256.length, 16);
      assert.equal(getMasterKeyFingerprint(ws.dataDir).fingerprintSha256, rotated.fingerprintSha256);
    });
  } finally {
    fs.rmSync(ws.root, { recursive: true, force: true });
  }
});

test('Rejects wrong-key decryption, tampered encrypted ZIP, and protects newest verified archive deletion', async () => {
  const ws = createWorkspace();
  try {
    const key1 = crypto.randomBytes(32).toString('hex');
    const key2 = crypto.randomBytes(32).toString('hex');
    const db = makeSampleDb('Integrity Protection');

    let zip1Name = '';
    let zip1Buf: Buffer = Buffer.alloc(0);
    await withEnvKey(key1, async () => {
      const z1 = await createVerifiedEncryptedBackupZip({
        db,
        uploadsDir: ws.uploadsDir,
        dataDir: ws.dataDir,
        prefix: 'kutumba_older',
      });
      zip1Name = z1.fileName;
      zip1Buf = z1.zipBuffer;
      fs.writeFileSync(path.join(ws.backupsDir, zip1Name), zip1Buf);

      // Sleep 15ms so second archive has newer mtime
      await new Promise((r) => setTimeout(r, 15));

      const z2 = await createVerifiedEncryptedBackupZip({
        db,
        uploadsDir: ws.uploadsDir,
        dataDir: ws.dataDir,
        prefix: 'kutumba_newest',
      });
      fs.writeFileSync(path.join(ws.backupsDir, z2.fileName), z2.zipBuffer);

      // Tamper encrypted payload bytes inside ZIP archive
      const outerZip = await JSZip.loadAsync(zip1Buf);
      const encEntry = outerZip.file('encrypted_payload.bin');
      assert.ok(encEntry, 'Expected encrypted_payload.bin entry in ZIP');
      const encBytes = Buffer.from(await encEntry.async('nodebuffer'));
      encBytes[0] ^= 0xff;
      outerZip.file('encrypted_payload.bin', encBytes);
      const tampered = await outerZip.generateAsync({ type: 'nodebuffer' });

      const tamperCheck = await inspectAndVerifyBackupBuffer({
        fileBuffer: tampered,
        fileName: 'tampered.zip',
        dataDir: ws.dataDir,
      });
      assert.equal(tamperCheck.report.valid, false);

      // Latest protected archive cannot be deleted
      assert.throws(
        () =>
          deleteManagedBackupArchive({
            dataDir: ws.dataDir,
            backupsDir: ws.backupsDir,
            fileName: z2.fileName,
          }),
        /newest verified backup archive is permanently protected/
      );

      // Older non-protected archive CAN be deleted cleanly
      const delRes = deleteManagedBackupArchive({
        dataDir: ws.dataDir,
        backupsDir: ws.backupsDir,
        fileName: zip1Name,
      });
      assert.equal(delRes.deletedFileName, zip1Name);
    });

    // Wrong key rejection check
    await withEnvKey(key2, async () => {
      const wrongKeyCheck = await inspectAndVerifyBackupBuffer({
        fileBuffer: zip1Buf,
        fileName: zip1Name,
        dataDir: ws.dataDir,
      });
      assert.equal(wrongKeyCheck.report.valid, false);
      assert.equal(wrongKeyCheck.report.integrityFailureReason, 'invalid_key');
    });
  } finally {
    fs.rmSync(ws.root, { recursive: true, force: true });
  }
});

test('Automated IST schedule detection triggers 06:00 and 18:00 IST backup slots cleanly', () => {
  const ws = createWorkspace();
  try {
    const meta = loadBackupMetadata(ws.dataDir);
    // 2026-12-09 18:10 IST = 2026-12-09T12:40:00Z
    const due = getDueBackupSlots(meta, new Date('2026-12-09T12:40:00.000Z'));
    assert.deepEqual(
      due.map((d) => d.slot),
      ['morning', 'evening']
    );
  } finally {
    fs.rmSync(ws.root, { recursive: true, force: true });
  }
});

test('HTTP Router enforces Admin RBAC, health privacy, key recovery, verify preview, and password-gated JSON & ZIP restore', async () => {
  const ws = createWorkspace();
  const keyHex = crypto.randomBytes(32).toString('hex');
  let liveDb = makeSampleDb('Live State Before Backup');
  const auditLogs: AuditLog[] = [];
  const recoveryAudits: BackupRecoveryAuditEntry[] = [];

  await withEnvKey(keyHex, async () => {
    const app = express();
    app.use(express.json({ limit: '20mb' }));
    const adminToken = 'test-admin-session-token';

    const router = createBackupServiceRouter({
      getDataDir: () => ws.dataDir,
      getBackupsDir: () => ws.backupsDir,
      getUploadsDir: () => ws.uploadsDir,
      getDb: () => liveDb,
      requireAdmin: (req, res, next) => {
        if (req.headers.authorization !== `Bearer ${adminToken}`) {
          return res.status(401).json({ error: 'Authentication required' });
        }
        next();
      },
      verifyAdminPassword: (pw) => pw === 'TestAdmin#99',
      applyRestoredDb: (restored, details) => {
        liveDb = restored;
        auditLogs.push({
          id: `a-${Date.now()}`,
          timestamp: new Date().toISOString(),
          action: 'backup',
          entity: 'Restore',
          details,
          user: 'Master Admin',
        });
      },
      onAuditLog: (action, entity, details, actor) => {
        auditLogs.push({
          id: `a-${Date.now()}`,
          timestamp: new Date().toISOString(),
          action,
          entity,
          details,
          user: actor || 'Master Admin',
        });
      },
      recordRecoveryAudit: (entry) => {
        recoveryAudits.push({
          id: `r-${Date.now()}`,
          timestamp: new Date().toISOString(),
          ...entry,
        });
      },
      getAuditHistory: () => recoveryAudits,
    });

    app.use('/api/backup-service', router);

    const server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });

    try {
      const addr = server.address();
      assert.ok(addr && typeof addr === 'object');
      const base = `http://127.0.0.1:${addr.port}/api/backup-service`;

      // 1. Public health check returns 200 with zero secrets
      const healthRes = await fetch(`${base}/health`);
      assert.equal(healthRes.status, 200);
      const healthText = await healthRes.text();
      assert.equal(healthText.includes(keyHex), false);
      const healthJson = JSON.parse(healthText);
      assert.equal(healthJson.ok, true);
      assert.equal(healthJson.persistentStorageWritable, true);

      // 2. Unauthenticated status/key endpoints rejected (401)
      const unauthStatus = await fetch(`${base}/status`);
      assert.equal(unauthStatus.status, 401);
      const unauthExport = await fetch(`${base}/key/recovery-export`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ adminPassword: 'TestAdmin#99' }),
      });
      assert.equal(unauthExport.status, 401);

      // 3. Key recovery export rejects wrong password, succeeds with correct password
      const badPwExport = await fetch(`${base}/key/recovery-export`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ adminPassword: 'WrongPassword' }),
      });
      assert.equal(badPwExport.status, 401);

      const goodPwExport = await fetch(`${base}/key/recovery-export`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ adminPassword: 'TestAdmin#99' }),
      });
      assert.equal(goodPwExport.status, 200);
      assert.match(String(goodPwExport.headers.get('cache-control')), /no-store/);
      const exportBody = (await goodPwExport.json()) as any;
      assert.equal(exportBody.bundle.keyHex, keyHex);
      assert.equal(exportBody.bundle.fingerprintSha256.length, 16);

      // Check recovery bundle helper directly doesn't leak into auditLogs
      assert.equal(
        auditLogs.some((l) => l.details.includes(keyHex)),
        false
      );
      const directBundle = exportMasterKeyRecoveryBundle(ws.dataDir);
      assert.equal(directBundle.keyHex, keyHex);

      // 4. Create verified encrypted backup via /backup/run
      const runRes = await fetch(`${base}/backup/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ uploadToDrive: false }),
      });
      assert.equal(runRes.status, 200);
      const runJson = (await runRes.json()) as any;
      const createdZipName = runJson.backup.fileName as string;
      assert.ok(createdZipName.endsWith('.zip'));

      // Also drop a verified JSON backup into backupsDir
      const jsonFileName = 'backup_snapshot_restore_test.json';
      fs.writeFileSync(
        path.join(ws.backupsDir, jsonFileName),
        JSON.stringify(makeSampleDb('Restored From JSON Snapshot'), null, 2)
      );

      // 5. Verify preview on encrypted ZIP returns exact counts without changing live DB
      const verifyZipRes = await fetch(`${base}/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ source: 'local_file', localFileName: createdZipName }),
      });
      assert.equal(verifyZipRes.status, 200);
      const verifyZipJson = (await verifyZipRes.json()) as any;
      assert.equal(verifyZipJson.success, true);
      assert.equal(verifyZipJson.report.valid, true);
      assert.equal(verifyZipJson.report.encrypted, true);
      assert.equal(verifyZipJson.report.recordCounts.bankAccounts, 2);
      assert.equal(verifyZipJson.report.recordCounts.incomes, 1);

      // Mutate liveDb so we can observe true restoration
      liveDb = makeSampleDb('Temp Mutated State');
      liveDb.bankAccounts[0].currentBalance = 999;

      // 6. Restore from JSON snapshot first -> rejects unconfirmed or wrong password -> succeeds with password + confirmed
      const badRestore = await fetch(`${base}/restore`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({
          adminPassword: 'Wrong',
          confirmed: true,
          source: 'local_file',
          localFileName: jsonFileName,
        }),
      });
      assert.equal(badRestore.status, 401);

      const jsonRestore = await fetch(`${base}/restore`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({
          adminPassword: 'TestAdmin#99',
          confirmed: true,
          source: 'local_file',
          localFileName: jsonFileName,
        }),
      });
      assert.equal(jsonRestore.status, 200);
      assert.equal(liveDb.incomes[0].notes, 'Restored From JSON Snapshot');
      assert.equal(liveDb.bankAccounts[0].currentBalance, 54000);

      // 7. Now restore from Encrypted ZIP and confirm original note & pre_restore snapshot creation
      const zipRestore = await fetch(`${base}/restore`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({
          adminPassword: 'TestAdmin#99',
          confirmed: true,
          source: 'local_file',
          localFileName: createdZipName,
        }),
      });
      assert.equal(zipRestore.status, 200);
      const zipRestoreJson = (await zipRestore.json()) as any;
      assert.ok(zipRestoreJson.preRestoreFileName.startsWith('kutumba_pre_restore_'));
      assert.equal(liveDb.incomes[0].notes, 'Live State Before Backup');
    } finally {
      await new Promise<void>((r) => server.close(() => r()));
    }
  });
  fs.rmSync(ws.root, { recursive: true, force: true });
});
