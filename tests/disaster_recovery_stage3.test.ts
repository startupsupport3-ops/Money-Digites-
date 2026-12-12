import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';

import {
  createVerifiedEncryptedBackupZip,
  inspectAndVerifyBackupBuffer,
  inspectBackupMasterKeyStatus,
  loadOrCreateBackupMasterKey,
} from '../src/utils/backupArchive';
import {
  enqueuePendingDriveUpload,
  executeLocalRetentionCleanup,
  executeVerifiedLocalEncryptedBackup,
  isRestoreInProgress,
  loadBackupMetadata,
  previewLocalRetentionCleanup,
  processPendingDriveUploads,
  pruneLocalEncryptedZipBackups,
  saveBackupMetadata,
  withRestoreLock,
} from '../src/utils/backupScheduler';
import {
  computeBackupControlCenterSummary,
  createEmptyActivityStore,
  recordBackupRecoveryAudit,
  recordCustomerBackupHealthEvent,
  recordUserRegistration,
  sanitizeBackupAuditText,
} from '../src/utils/userActivity';
import { loadUserActivityStore, saveUserActivityStore } from '../src/utils/userActivityServer';
import {
  BackupChunkIntegrityError,
  assertCustomerBackupOwnership,
  buildUserBackupZipBlob,
  computeUserCloudStorageStats,
  reassembleBackupSnapshotChunks,
  splitJsonIntoBackupChunks,
  verifyAndParseUserUploadFile,
} from '../src/services/userFirestoreDb';
import { downloadCustomerDriveBackup } from '../src/services/userDriveBackup';
import { FamilyFinanceDB } from '../src/types/finance';

function createTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function makeFixtureDb(label: string, balance = 75000): FamilyFinanceDB {
  return {
    version: 2,
    settings: {
      appTitle: `Kutumba ${label}`,
      autoLockMinutes: 15,
      currency: 'INR',
      language: 'en',
      modules: {
        rentals: true,
        expenses: true,
        business: true,
        savings: true,
        loans: true,
        moneyGiven: true,
        reminders: true,
        vehicles: true,
        chittis: true,
        creditCards: true,
        budgets: true,
        rentLease: true,
        bankTransfers: true,
      },
      dashboardCards: {
        bankBalance: true,
        rentalIncome: true,
        monthlyExpenses: true,
        businessProfit: true,
        savingsTotal: true,
        loanRemaining: true,
        pendingRent: true,
        reminders: true,
      },
    } as any,
    bankAccounts: [
      {
        id: `bank-${label}`,
        bankName: 'SBI',
        accountHolderName: label,
        accountNumber: '****4411',
        accountType: 'savings',
        openingBalance: balance,
        currentBalance: balance,
        updatedAt: '2026-12-01T10:00:00.000Z',
      } as any,
    ],
    rentalHouses: [
      {
        id: `house-${label}`,
        houseNumber: 'H-101',
        tenantName: 'Tenant One',
        monthlyRent: 14000,
        occupied: true,
      } as any,
    ],
    incomes: [
      {
        id: `inc-${label}`,
        date: '2026-12-01',
        amount: 45000,
        source: 'Salary',
        category: 'Salary',
        bankAccountId: `bank-${label}`,
      } as any,
    ],
    expenses: [
      {
        id: `exp-${label}`,
        date: '2026-12-02',
        amount: 3200,
        category: 'Groceries',
        description: 'Weekly groceries',
        paymentMode: 'UPI',
        bankAccountId: `bank-${label}`,
      } as any,
    ],
    businessRecords: [],
    savingsGoals: [],
    loans: [],
    moneyGiven: [],
    recurringReminders: [],
    categories: [],
    auditLogs: [],
    vehicles: [],
    vehicleTrips: [],
    vehicleFuelLogs: [],
    vehicleMaintenanceLogs: [],
    vehicleServiceSchedules: [],
    vehicleDocuments: [],
    chittis: [],
    chittiPayments: [],
    creditCards: [],
    creditCardTransactions: [],
    creditCardPayments: [],
    budgets: [],
    rentLeaseEntries: [],
    bankTransfers: [],
    businessProfiles: [],
    businessParties: [],
    businessInventory: [],
    lastUpdatedAt: '2026-12-04T09:00:00+05:30',
    syncRevision: 3,
  } as FamilyFinanceDB;
}

function sha256File(filePath: string): string {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

test('Stage 3 Disaster Recovery Suite: verifies all 14 resilience, encryption, isolation & retention guarantees', async (t) => {
  const prodJsonPath = path.resolve(process.cwd(), 'data/family_finance.json');
  const hadProdJson = fs.existsSync(prodJsonPath);
  const prodJsonHashBefore = hadProdJson ? sha256File(prodJsonPath) : null;
  const origEnvMasterKey = process.env.BACKUP_MASTER_KEY;

  t.after(() => {
    if (origEnvMasterKey === undefined) {
      delete process.env.BACKUP_MASTER_KEY;
    } else {
      process.env.BACKUP_MASTER_KEY = origEnvMasterKey;
    }
    if (hadProdJson && prodJsonHashBefore) {
      assert.equal(
        sha256File(prodJsonPath),
        prodJsonHashBefore,
        'CRITICAL: data/family_finance.json must remain 100% untouched during Stage 3 tests'
      );
    }
  });

  await t.test('1. Successful encrypted server ZIP backup & verified restore inspection', async () => {
    delete process.env.BACKUP_MASTER_KEY;
    const dataDir = createTempDir('kf-s3-t1-');
    const uploadsDir = path.join(dataDir, 'uploads');
    fs.mkdirSync(uploadsDir, { recursive: true });
    fs.writeFileSync(path.join(uploadsDir, 'receipt.txt'), 'receipt-ok');

    const db = makeFixtureDb('CustA', 120000);
    const created = await createVerifiedEncryptedBackupZip({
      db,
      dataDir,
      uploadsDir,
      prefix: 'kutumba_stage3_ok',
    });

    const verified = await inspectAndVerifyBackupBuffer({
      fileBuffer: created.zipBuffer,
      fileName: created.fileName,
      dataDir,
    });
    assert.equal(verified.report.valid, true);
    assert.equal(verified.report.encrypted, true);
    assert.equal(verified.report.checksumVerified, true);
    assert.equal(verified.db?.bankAccounts[0]?.currentBalance, 120000);
    assert.equal(verified.uploadFiles.length, 1);
  });

  await t.test('2. Large customer snapshot (>1MB) chunking + verified reassembly', async () => {
    const largeDb = makeFixtureDb('LargeCust', 500000);
    const bigNote = 'Verified ledger entry '.repeat(120);
    for (let i = 0; i < 480; i++) {
      largeDb.expenses.push({
        id: `exp-big-${i}`,
        date: '2026-12-03',
        amount: 100 + i,
        category: 'Business',
        description: `${bigNote} #${i}`,
        paymentMode: 'Bank Transfer',
        bankAccountId: 'bank-LargeCust',
      } as any);
    }
    const canonicalJson = JSON.stringify(largeDb);
    const fullSha = crypto.createHash('sha256').update(canonicalJson).digest('hex');
    assert.ok(Buffer.byteLength(canonicalJson, 'utf8') > 1_000_000, 'Fixture should exceed 1MB');

    const chunks = await splitJsonIntoBackupChunks({
      uid: 'uid-large-cust',
      backupId: 'bkp-large-1',
      canonicalJson,
    });
    assert.ok(chunks.length >= 3, `Expected >= 3 chunks, got ${chunks.length}`);

    const reassembled = await reassembleBackupSnapshotChunks({
      chunks,
      expectedChecksumSha256: fullSha,
      expectedChunkCount: chunks.length,
    });
    assert.equal(reassembled.snapshot.expenses.length, 481);
  });

  await t.test('3. Missing chunks block restore with chunk_missing & exact missingChunkIndices', async () => {
    const payload = JSON.stringify({ ...makeFixtureDb('ChunkMiss'), padding: 'A'.repeat(12000) });
    const fullSha = crypto.createHash('sha256').update(payload).digest('hex');
    const chunks = await splitJsonIntoBackupChunks({
      uid: 'uid-chunk-miss',
      backupId: 'bkp-miss-1',
      canonicalJson: payload,
      chunkCharLen: 2500,
    });
    assert.ok(chunks.length >= 4);
    const incomplete = chunks.filter((c) => c.chunkIndex !== 2);

    await assert.rejects(
      () =>
        reassembleBackupSnapshotChunks({
          chunks: incomplete,
          expectedChecksumSha256: fullSha,
          expectedChunkCount: chunks.length,
        }),
      (err: any) => {
        assert.ok(err instanceof BackupChunkIntegrityError);
        assert.equal(err.reason, 'chunk_missing');
        assert.deepEqual(err.missingChunkIndices, [2]);
        return true;
      }
    );
  });

  await t.test('4. Corrupted chunk payload rejected before restore with checksum_mismatch', async () => {
    const payload = JSON.stringify({ ...makeFixtureDb('ChunkCorrupt'), padding: 'B'.repeat(8000) });
    const fullSha = crypto.createHash('sha256').update(payload).digest('hex');
    const chunks = await splitJsonIntoBackupChunks({
      uid: 'uid-chunk-corrupt',
      backupId: 'bkp-corrupt-1',
      canonicalJson: payload,
      chunkCharLen: 2500,
    });
    const tampered = chunks.map((c, idx) =>
      idx === 1 ? { ...c, payload: `${c.payload.slice(0, -1)}Z` } : c
    );

    await assert.rejects(
      () =>
        reassembleBackupSnapshotChunks({
          chunks: tampered,
          expectedChecksumSha256: fullSha,
          expectedChunkCount: chunks.length,
        }),
      (err: any) => {
        assert.ok(err instanceof BackupChunkIntegrityError);
        assert.equal(err.reason, 'checksum_mismatch');
        return true;
      }
    );
  });

  await t.test('5. Incorrect SHA-256 checksum rejected across ZIP & chunked backups', async () => {
    const db = makeFixtureDb('ChecksumTest');
    const pkg = await buildUserBackupZipBlob({
      uid: 'uid-chk-1',
      userEmail: 'chk@example.com',
      dbSnapshot: db,
      attachmentsOverride: [],
    });
    const bytes = new Uint8Array(await pkg.blob.arrayBuffer());
    const zip = await JSZip.loadAsync(bytes);
    const manifest = JSON.parse(await zip.file('manifest.json')!.async('text'));
    manifest.checksumSha256 = '0'.repeat(64);
    zip.file('manifest.json', JSON.stringify(manifest, null, 2));
    const tamperedBytes = await zip.generateAsync({ type: 'uint8array' });

    const res = await verifyAndParseUserUploadFile({
      fileName: pkg.fileName,
      contentTextOrDataUrl: tamperedBytes,
      isZip: true,
      currentUserId: 'uid-chk-1',
    });
    assert.equal(res.report.valid, false);
    assert.equal(res.snapshot, null);
    assert.equal(res.report.integrityFailureReason, 'checksum_mismatch');
  });

  await t.test('6. Corrupt/wrong encryption key rejected without overwriting existing key file', async () => {
    const dataDir = createTempDir('kf-s3-t6-');
    const keyPath = path.join(dataDir, 'backup_master.key');
    const corruptContent = 'CORRUPT-NOT-32-BYTES';
    fs.writeFileSync(keyPath, corruptContent, { mode: 0o600 });

    assert.throws(() => loadOrCreateBackupMasterKey(dataDir, { allowCreateIfMissing: false }));
    assert.equal(fs.readFileSync(keyPath, 'utf8'), corruptContent, 'Corrupt key file must NEVER be overwritten');

    process.env.BACKUP_MASTER_KEY = 'short-invalid-key';
    const invalidStatus = inspectBackupMasterKeyStatus(dataDir);
    assert.equal(invalidStatus.mode, 'invalid_env');
    assert.equal(invalidStatus.severity, 'error');
    assert.throws(() => loadOrCreateBackupMasterKey(dataDir));
    delete process.env.BACKUP_MASTER_KEY;
  });

  await t.test('7. Active restore lock blocks retention cleanup; preview & cleanup protect latest verified archive & surface orphans', async () => {
    delete process.env.BACKUP_MASTER_KEY;
    const dataDir = createTempDir('kf-s3-t7-');
    const backupsDir = path.join(dataDir, 'backups');
    fs.mkdirSync(backupsDir, { recursive: true });

    for (let i = 1; i <= 3; i++) {
      const f = path.join(backupsDir, `kutumba_auto_${i}.zip`);
      fs.writeFileSync(f, Buffer.from(`zip-${i}`));
      const tTime = new Date(Date.now() - (5 - i) * 60_000);
      fs.utimesSync(f, tTime, tTime);
    }
    fs.writeFileSync(path.join(backupsDir, 'incomplete_upload.tmp'), Buffer.from('orphan-temp'));

    await withRestoreLock(dataDir, async () => {
      assert.equal(isRestoreInProgress(dataDir), true);
      const prunedDuringRestore = pruneLocalEncryptedZipBackups(backupsDir, 1, undefined, dataDir);
      assert.equal(prunedDuringRestore, 0, 'Pruning must abort during active restore');
      assert.equal(fs.existsSync(path.join(backupsDir, 'kutumba_auto_1.zip')), true);
      const lockedPreview = previewLocalRetentionCleanup({ dataDir, backupsDir, keepCount: 1 });
      assert.equal(lockedPreview.restoreInProgress, true);
      assert.throws(() => executeLocalRetentionCleanup({ dataDir, backupsDir, keepCount: 1 }));
    });

    assert.equal(isRestoreInProgress(dataDir), false);
    const preview = previewLocalRetentionCleanup({ dataDir, backupsDir, keepCount: 1 });
    assert.equal(preview.protectedLatestBackupName, 'kutumba_auto_3.zip');
    assert.ok(preview.candidates.some((c) => c.name === 'incomplete_upload.tmp' && c.reason === 'orphaned_temp'));
    assert.ok(!preview.candidates.some((c) => c.name === 'kutumba_auto_3.zip'));

    const cleanup = executeLocalRetentionCleanup({ dataDir, backupsDir, keepCount: 1 });
    assert.equal(cleanup.protectedLatestBackupName, 'kutumba_auto_3.zip');
    assert.equal(fs.existsSync(path.join(backupsDir, 'kutumba_auto_3.zip')), true);
    assert.equal(fs.existsSync(path.join(backupsDir, 'incomplete_upload.tmp')), false);
  });

  await t.test('8. Interrupted restore verification rejects invalid payload & leaves pre-restore state intact', async () => {
    delete process.env.BACKUP_MASTER_KEY;
    const dataDir = createTempDir('kf-s3-t8-');
    const uploadsDir = path.join(dataDir, 'uploads');
    const backupsDir = path.join(dataDir, 'backups');
    fs.mkdirSync(uploadsDir, { recursive: true });
    fs.mkdirSync(backupsDir, { recursive: true });

    const originalDb = makeFixtureDb('PreRestoreOriginal', 98000);
    const preRestore = await executeVerifiedLocalEncryptedBackup({
      db: originalDb,
      dataDir,
      uploadsDir,
      backupsDir,
      source: 'pre_restore',
    });
    assert.ok(fs.existsSync(preRestore.filePath));

    const tamperedZip = new JSZip();
    tamperedZip.file('corrupt.bin', 'not-a-backup');
    const tamperedBuf = Buffer.from(await tamperedZip.generateAsync({ type: 'uint8array' }));
    const inspectCorrupt = await inspectAndVerifyBackupBuffer({
      fileBuffer: tamperedBuf,
      fileName: 'corrupt.zip',
      dataDir,
    });
    assert.equal(inspectCorrupt.report.valid, false);
    assert.equal(inspectCorrupt.db, null);

    const verifyPreRestore = await inspectAndVerifyBackupBuffer({
      fileBuffer: fs.readFileSync(preRestore.filePath),
      fileName: preRestore.fileName,
      dataDir,
    });
    assert.equal(verifyPreRestore.report.valid, true);
    assert.equal(verifyPreRestore.db?.bankAccounts[0]?.currentBalance, 98000);
  });

  await t.test('9. Strict UID customer isolation across ZIP upload, Cloud ownership, and Drive download', async () => {
    const dbA = makeFixtureDb('CustA', 222000);
    const pkgA = await buildUserBackupZipBlob({
      uid: 'uid-cust-a',
      userEmail: 'a@family.test',
      dbSnapshot: dbA,
      attachmentsOverride: [],
    });
    const bytesA = new Uint8Array(await pkgA.blob.arrayBuffer());

    const crossVerify = await verifyAndParseUserUploadFile({
      fileName: pkgA.fileName,
      contentTextOrDataUrl: bytesA,
      isZip: true,
      currentUserId: 'uid-cust-b',
    });
    assert.equal(crossVerify.report.valid, false);
    assert.equal(crossVerify.snapshot, null);
    assert.equal(crossVerify.report.integrityFailureReason, 'unauthorized_uid');

    assert.throws(() =>
      assertCustomerBackupOwnership({
        expectedUid: 'uid-cust-b',
        recordUid: 'uid-cust-a',
        sourceLabel: 'Cloud Vault',
      })
    );

    const originalFetch = globalThis.fetch;
    let mediaFetched = false;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('alt=media')) {
        mediaFetched = true;
      }
      return new Response(
        JSON.stringify({
          id: 'drv-a-1',
          name: 'cust_a.zip',
          appProperties: {
            kutumbaApp: 'KutumbaFinance',
            kutumbaScope: 'personal_cloud',
            kutumbaUserId: 'uid-cust-a',
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    try {
      await assert.rejects(
        () =>
          downloadCustomerDriveBackup({
            accessToken: 'fake-token',
            fileId: 'drv-a-1',
            uid: 'uid-cust-b',
          }),
        /Unauthorized Google Drive backup file/
      );
      assert.equal(mediaFetched, false, 'Binary media download must NOT run for unauthorized UID');
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  await t.test('10. Legacy plain ZIP (no manifest) & legacy inline JSON compatibility', async () => {
    const dbLegacy = makeFixtureDb('LegacyUser', 64000);
    const legacyZip = new JSZip();
    legacyZip.file('family_finance.json', JSON.stringify(dbLegacy));
    const legacyBytes = await legacyZip.generateAsync({ type: 'uint8array' });

    const resZip = await verifyAndParseUserUploadFile({
      fileName: 'legacy_plain.zip',
      contentTextOrDataUrl: legacyBytes,
      isZip: true,
      currentUserId: 'uid-legacy',
    });
    assert.equal(resZip.report.valid, true);
    assert.equal(resZip.report.format, 'plain_zip');
    assert.equal(resZip.snapshot?.bankAccounts[0]?.currentBalance, 64000);

    const resJson = await verifyAndParseUserUploadFile({
      fileName: 'legacy_inline.json',
      contentTextOrDataUrl: JSON.stringify(dbLegacy),
      isZip: false,
      currentUserId: 'uid-legacy',
    });
    assert.equal(resJson.report.valid, true);
    assert.equal(resJson.report.format, 'json');
    assert.equal(resJson.snapshot?.rentalHouses[0]?.monthlyRent, 14000);
  });

  await t.test('11. Missing Google Drive -> local encrypted backup still succeeds and queues for later retry', async () => {
    delete process.env.BACKUP_MASTER_KEY;
    const dataDir = createTempDir('kf-s3-t11-');
    const uploadsDir = path.join(dataDir, 'uploads');
    const backupsDir = path.join(dataDir, 'backups');
    fs.mkdirSync(uploadsDir, { recursive: true });
    fs.mkdirSync(backupsDir, { recursive: true });

    const local = await executeVerifiedLocalEncryptedBackup({
      db: makeFixtureDb('DriveDown'),
      dataDir,
      uploadsDir,
      backupsDir,
      source: 'manual',
    });
    const meta = loadBackupMetadata(dataDir);
    enqueuePendingDriveUpload(meta, {
      id: 'q-drive-1',
      filePath: local.filePath,
      fileName: local.fileName,
      sizeBytes: local.sizeBytes,
      sha256: local.sha256,
      source: 'manual',
      createdAtIST: new Date().toISOString(),
    });
    saveBackupMetadata(dataDir, meta);

    const retryRes = await processPendingDriveUploads({
      dataDir,
      backupsDir,
    });
    assert.equal(retryRes.uploadedCount, 0);
    assert.equal(loadBackupMetadata(dataDir).pendingDriveUploads?.length, 1);
    assert.equal(fs.existsSync(local.filePath), true);
  });

  await t.test('12. Missing BACKUP_MASTER_KEY when encrypted archives exist raises admin error & blocks key invention', async () => {
    delete process.env.BACKUP_MASTER_KEY;
    const dataDir = createTempDir('kf-s3-t12-');
    const backupsDir = path.join(dataDir, 'backups');
    fs.mkdirSync(backupsDir, { recursive: true });
    fs.writeFileSync(path.join(backupsDir, 'existing_encrypted.zip'), Buffer.from('existing'));

    const status = inspectBackupMasterKeyStatus(dataDir);
    assert.equal(status.mode, 'uninitialized');
    assert.equal(status.severity, 'error');
    assert.ok(status.warning?.includes('encrypted ZIP backup(s) already exist'));

    assert.throws(
      () => loadOrCreateBackupMasterKey(dataDir, { allowCreateIfMissing: true, backupsDir }),
      /BACKUP_MASTER_KEY is missing/
    );
  });

  await t.test('13. Full state & key persistence across simulated application restart', async () => {
    delete process.env.BACKUP_MASTER_KEY;
    const dataDir = createTempDir('kf-s3-t13-');
    const uploadsDir = path.join(dataDir, 'uploads');
    fs.mkdirSync(uploadsDir, { recursive: true });

    const db = makeFixtureDb('RestartSurvive', 333000);
    const created = await createVerifiedEncryptedBackupZip({
      db,
      dataDir,
      uploadsDir,
      prefix: 'restart_test',
    });
    const store1 = createEmptyActivityStore(5);
    recordUserRegistration(store1, {
      uid: 'uid-restart',
      userName: 'Restart Family',
      email: 'r@test.in',
      loginMethod: 'Email',
    });
    recordCustomerBackupHealthEvent(store1, {
      uid: 'uid-restart',
      userName: 'Restart Family',
      email: 'r@test.in',
      eventType: 'backup_created',
      fileName: created.fileName,
      sizeBytes: created.sizeBytes,
      encrypted: true,
      encryptionStatus: 'AES-256-GCM',
      totalStorageBytes: created.sizeBytes,
      backupCount: 1,
      integrityStatus: 'verified',
    });
    saveUserActivityStore(dataDir, store1);

    const store2 = loadUserActivityStore(dataDir);
    const cc = computeBackupControlCenterSummary(store2);
    assert.equal(cc.summary.customersWithVerifiedBackups, 1);
    assert.equal(cc.customers[0].encryptionStatus, 'AES-256-GCM');
    assert.equal(cc.auditHistory[0].eventType, 'backup_created');

    const verifiedAfterRestart = await inspectAndVerifyBackupBuffer({
      fileBuffer: created.zipBuffer,
      fileName: created.fileName,
      dataDir,
    });
    assert.equal(verifiedAfterRestart.report.valid, true);
    assert.equal(verifiedAfterRestart.db?.bankAccounts[0]?.currentBalance, 333000);
  });

  await t.test('14. Multi-customer health isolation & zero secret/financial leakage in audit logs and control center UI', async () => {
    const store = createEmptyActivityStore(5);
    recordUserRegistration(store, {
      uid: 'uid-1',
      userName: 'Family One',
      email: 'one@test.in',
      loginMethod: 'Google',
    });
    recordUserRegistration(store, {
      uid: 'uid-2',
      userName: 'Family Two',
      email: 'two@test.in',
      loginMethod: 'Email',
    });

    recordCustomerBackupHealthEvent(store, {
      uid: 'uid-1',
      userName: 'Family One',
      eventType: 'backup_created',
      fileName: 'f1.zip',
      sizeBytes: 12000,
      encrypted: true,
      encryptionStatus: 'AES-256-GCM',
      totalStorageBytes: 12000,
      backupCount: 1,
      integrityStatus: 'verified',
    });
    recordCustomerBackupHealthEvent(store, {
      uid: 'uid-2',
      userName: 'Family Two',
      eventType: 'security_validation_failed',
      fileName: 'f1.zip',
      integrityStatus: 'corrupted',
      error: `Unauthorized attempt with password=MySecret123 key=0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef`,
    });
    recordBackupRecoveryAudit(store, {
      eventType: 'retention_cleanup',
      actor: 'Workspace Admin',
      scope: 'admin_server',
      status: 'success',
      details: 'Cleaned stale artifacts after preview',
    });

    const summary = computeBackupControlCenterSummary(store);
    assert.equal(summary.summary.totalRegisteredCustomers, 2);
    assert.equal(summary.summary.customersWithVerifiedBackups, 1);
    assert.equal(summary.summary.customersWithFailures, 1);

    const fam1 = summary.customers.find((c) => c.uid === 'uid-1')!;
    const fam2 = summary.customers.find((c) => c.uid === 'uid-2')!;
    assert.equal(fam1.status, 'healthy');
    assert.equal(fam2.status, 'failed');
    assert.ok(!JSON.stringify(summary).includes('MySecret123'), 'Passphrases must be redacted');
    assert.ok(!JSON.stringify(summary).includes('0123456789abcdef0123456789abcdef'), 'Hex keys must be redacted');
    assert.ok(sanitizeBackupAuditText('token=abc12345').includes('[REDACTED]'));

    const cloudStats = computeUserCloudStorageStats([
      {
        id: 'b1',
        userId: 'uid-1',
        fileName: 'b1.json',
        createdAtIST: '2026-12-03',
        sizeBytes: 5000,
        checksumSha256: 'abc',
        encrypted: false,
        verified: true,
        source: 'manual',
        destination: 'firebase_cloud',
        status: 'success',
        snapshotChunked: true,
        chunkCount: 2,
      },
    ]);
    assert.equal(cloudStats.totalStorageBytes, 5000);
    assert.equal(cloudStats.chunkedBackupsCount, 1);
    assert.equal(cloudStats.latestSuccessId, 'b1');

    const ccSource = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/masterAdmin/BackupControlCenterSection.tsx'),
      'utf8'
    );
    for (const forbidden of ['bankAccounts', 'rentalHouses', 'chittis', 'moneyGiven']) {
      assert.equal(ccSource.includes(forbidden), false, `BackupControlCenterSection must not expose ${forbidden}`);
    }
  });
});
