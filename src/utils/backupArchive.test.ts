import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import {
  createVerifiedEncryptedBackupZip,
  inspectAndVerifyBackupBuffer,
} from './backupArchive';
import {
  getDueBackupSlots,
  getISTClockParts,
  getNextScheduledSlotIST,
  pruneLocalEncryptedZipBackups,
  toPublicBackupStatus,
} from './backupScheduler';
import { applyMutationToDb } from './syncEngine';
import { ensureDbMigrations } from './migrations';

function buildMinimalDb() {
  return ensureDbMigrations({
    version: 1,
    settings: {
      appTitle: 'Kutumba Finance',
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
      dashboardCards: {
        totalExpenses: true,
        homeElectricity: true,
        rentalHouses: true,
        tuitionFees: true,
        schoolFees: true,
        milk: true,
        groceries: true,
        bakery: true,
        otherExpenses: true,
      },
      moduleOrder: ['rentalHouses', 'bankAccounts'],
      autoLockMinutes: 15,
      securityQuestion: 'What is your family security keyword?',
      securityAnswerHash: 'salt123:hash456',
      passwordHash: 'pw_hash_abc',
      salt: 'pw_salt_xyz',
      currency: 'INR',
    },
    bankAccounts: [
      {
        id: 'acc-sbi',
        name: 'SBI',
        accountNumberMask: '•••• 4892',
        currentBalance: 45200,
        updatedAt: '2026-11-15T10:00:00.000+05:30',
      },
    ],
    rentalHouses: [
      {
        id: 'house-1',
        name: 'House 1',
        address: 'Bangalore',
        tenantName: 'Tenant',
        tenantContact: '9999999999',
        monthlyRent: 4500,
        rentDueDate: 5,
        rentStatus: 'received',
        bescomAccountNumber: 'BES-1',
        bescomAmount: 600,
        bescomDueDate: '2026-11-16',
        bescomStatus: 'paid',
        notes: '',
        photos: [],
        paymentHistory: [],
        updatedAt: '2026-11-15T10:00:00.000+05:30',
      },
    ],
    incomes: [],
    expenses: [],
    recurringReminders: [],
    businessRecords: [],
    savingsGoals: [],
    loans: [],
    moneyGiven: [],
    categories: [],
    auditLogs: [],
  });
}

test('creates AES-256-GCM encrypted ZIP backup and passes isolated sandbox verification', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'kutumba_test_bkp_'));
  try {
    const dataDir = path.join(tmpRoot, 'data');
    const uploadsDir = path.join(dataDir, 'uploads');
    fs.mkdirSync(uploadsDir, { recursive: true });
    fs.writeFileSync(path.join(uploadsDir, 'sample_receipt.txt'), 'receipt-image-bytes');

    const db = buildMinimalDb();
    const created = await createVerifiedEncryptedBackupZip({
      db,
      uploadsDir,
      dataDir,
      prefix: 'kutumba_test',
    });

    assert.ok(created.zipBuffer.length > 0);
    assert.equal(created.manifest.encrypted, true);
    assert.equal(created.manifest.algorithm, 'aes-256-gcm');
    assert.equal(created.manifest.hasAdminCredentials, true);
    assert.equal(created.manifest.uploadFileCount, 1);

    const verified = await inspectAndVerifyBackupBuffer({
      fileBuffer: created.zipBuffer,
      fileName: created.fileName,
      dataDir,
    });

    assert.equal(verified.report.valid, true);
    assert.equal(verified.report.encrypted, true);
    assert.equal(verified.report.checksumVerified, true);
    assert.equal(verified.report.hasAdminCredentials, true);
    assert.equal(verified.report.hasBrandingSettings, true);
    assert.equal(verified.report.hasModuleSettings, true);
    assert.equal(verified.report.recordCounts.bankAccounts, db.bankAccounts.length);
    assert.equal(verified.report.recordCounts.rentalHouses, 1);
    assert.equal(verified.uploadFiles.length, 1);
    assert.equal(verified.db?.settings.passwordHash, 'pw_hash_abc');
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('rejects tampered encrypted payload cleanly during isolated verification', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'kutumba_test_tamper_'));
  try {
    const dataDir = path.join(tmpRoot, 'data');
    const uploadsDir = path.join(dataDir, 'uploads');
    fs.mkdirSync(uploadsDir, { recursive: true });

    const created = await createVerifiedEncryptedBackupZip({
      db: buildMinimalDb(),
      uploadsDir,
      dataDir,
    });

    const zip = await JSZip.loadAsync(created.zipBuffer);
    const enc = await zip.file('encrypted_payload.bin')!.async('nodebuffer');
    enc[0] = enc[0] ^ 0xff; // Flip first byte to simulate corruption/tampering
    zip.file('encrypted_payload.bin', enc);
    const tamperedBuf = await zip.generateAsync({ type: 'nodebuffer' });

    const verified = await inspectAndVerifyBackupBuffer({
      fileBuffer: tamperedBuf,
      fileName: 'tampered.zip',
      dataDir,
    });
    assert.equal(verified.report.valid, false);
    assert.equal(verified.report.checksumVerified, false);
    assert.ok(verified.report.errors.length > 0);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('computes twice-daily 6:00 AM & 6:00 PM IST schedule with catch-up and duplicate slot prevention', () => {
  // 2026-11-15T05:45:00+05:30 === 2026-11-15T00:15:00Z (before 6 AM morning window)
  const at0545IST = new Date('2026-11-15T00:15:00.000Z');
  // 2026-11-15T06:05:00+05:30 === 2026-11-15T00:35:00Z (after 6 AM morning window)
  const at0605IST = new Date('2026-11-15T00:35:00.000Z');
  // 2026-11-15T18:05:00+05:30 === 2026-11-15T12:35:00Z (after 6 PM evening window)
  const at1805IST = new Date('2026-11-15T12:35:00.000Z');

  const parts = getISTClockParts(at0605IST);
  assert.equal(parts.dateIST, '2026-11-15');
  assert.equal(parts.hour, 6);
  assert.equal(parts.minute, 5);

  const baseMeta = {
    driveConnectedAccount: null,
    driveDisplayName: null,
    driveConnectedAt: null,
    driveFolderId: null,
    driveFolderName: 'Kutumba Finance Backups',
    lastManualBackupAt: null,
    lastAutoBackupAt: null,
    lastSuccessfulBackupAt: '2026-11-14T18:00:10.000+05:30',
    lastAutoBackupDateIST: '2026-11-14',
    completedSlotKeys: ['2026-11-14:morning', '2026-11-14:evening'],
    lastBackupStatus: 'failed' as const,
    lastBackupFileName: null,
    lastBackupFileSize: null,
    lastBackupVerified: false,
    lastBackupDestination: null,
    lastBackupError: 'Simulated transient network error',
    history: [],
    alerts: [],
  };

  assert.deepEqual(getDueBackupSlots(baseMeta, at0545IST), []);
  assert.deepEqual(
    getDueBackupSlots(baseMeta, at0605IST).map((s) => s.slotKey),
    ['2026-11-15:morning']
  );

  // Morning done -> at 06:05 AM no duplicate; at 6:05 PM evening is due
  const afterMorning = {
    ...baseMeta,
    completedSlotKeys: ['2026-11-15:morning'],
  };
  assert.deepEqual(getDueBackupSlots(afterMorning, at0605IST), []);
  assert.deepEqual(
    getDueBackupSlots(afterMorning, at1805IST).map((s) => s.slotKey),
    ['2026-11-15:evening']
  );

  // Preserves lastSuccessfulBackupAt even when latest attempt failed
  const pubStatus = toPublicBackupStatus(baseMeta, { now: at0605IST });
  assert.equal(pubStatus.lastSuccessfulBackupAt, '2026-11-14T18:00:10.000+05:30');
  assert.equal(pubStatus.autoScheduleEnabled, true);

  assert.equal(getNextScheduledSlotIST(at0545IST).iso, '2026-11-15T06:00:00+05:30');
  assert.equal(getNextScheduledSlotIST(at0605IST).iso, '2026-11-15T18:00:00+05:30');
  assert.equal(getNextScheduledSlotIST(at1805IST).iso, '2026-11-16T06:00:00+05:30');
});

test('retention pruning never deletes the newest or protected verified backup archive', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kutumba_retention_'));
  try {
    const f1 = 'kutumba_auto_20261112_020000.zip';
    const f2 = 'kutumba_auto_20261113_020000.zip';
    const f3 = 'kutumba_auto_20261114_020000.zip';
    const f4 = 'kutumba_auto_20261115_020000.zip';
    for (const f of [f1, f2, f3, f4]) {
      fs.writeFileSync(path.join(tmpDir, f), 'zip-data');
    }

    // Even if keepCount=2, newest (f4) and second newest (f3) remain; even if keepCount=0, Math.max(1) keeps f4
    pruneLocalEncryptedZipBackups(tmpDir, 2, [f4]);
    const remaining = fs.readdirSync(tmpDir).sort();
    assert.deepEqual(remaining, [f3, f4]);

    pruneLocalEncryptedZipBackups(tmpDir, 0, [f4]);
    const remainingAfterZero = fs.readdirSync(tmpDir).sort();
    assert.deepEqual(remainingAfterZero, [f4]);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('preserves conflicting edits inside syncConflicts when stale timestamp occurs', () => {
  const db = buildMinimalDb();
  const res = applyMutationToDb(db, {
    mutationId: 'mut-stale-1',
    type: 'upsert_bank_account',
    payload: {
      id: 'acc-sbi',
      name: 'SBI Offline Edit',
      currentBalance: 49999,
    },
    clientTimestamp: '2026-11-15T09:00:00.000+05:30', // Older than 10:00 server timestamp
    retryCount: 0,
  });

  assert.equal(res.applied, false);
  assert.equal(res.skippedReason, 'stale_timestamp');
  assert.ok(res.conflict);
  assert.equal(res.db.syncConflicts?.length, 1);
  assert.equal(res.db.syncConflicts?.[0].recordId, 'acc-sbi');
  // Server record remains untouched until admin chooses a resolution
  assert.equal(res.db.bankAccounts[0].currentBalance, 45200);
});

test('supports BACKUP_MASTER_KEY environment variable while falling back to key file on disk', async () => {
  const { loadOrCreateBackupMasterKey } = await import('./backupArchive');
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'kutumba_envkey_'));
  const prevEnv = process.env.BACKUP_MASTER_KEY;
  try {
    const customHexKey = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    process.env.BACKUP_MASTER_KEY = customHexKey;
    const keyFromEnv = loadOrCreateBackupMasterKey(tmpRoot);
    assert.equal(keyFromEnv.toString('hex'), customHexKey);
    assert.equal(fs.existsSync(path.join(tmpRoot, 'backup_master.key')), false);

    const created = await createVerifiedEncryptedBackupZip({
      db: buildMinimalDb(),
      uploadsDir: path.join(tmpRoot, 'uploads'),
      dataDir: tmpRoot,
    });
    const verified = await inspectAndVerifyBackupBuffer({
      fileBuffer: created.zipBuffer,
      fileName: created.fileName,
      dataDir: tmpRoot,
    });
    assert.equal(verified.report.valid, true);

    // Fallback to disk key file when env var is unset
    delete process.env.BACKUP_MASTER_KEY;
    const diskKey1 = loadOrCreateBackupMasterKey(tmpRoot);
    const diskKey2 = loadOrCreateBackupMasterKey(tmpRoot);
    assert.equal(diskKey1.length, 32);
    assert.equal(diskKey1.toString('hex'), diskKey2.toString('hex'));
    assert.equal(fs.existsSync(path.join(tmpRoot, 'backup_master.key')), true);
  } finally {
    if (prevEnv === undefined) {
      delete process.env.BACKUP_MASTER_KEY;
    } else {
      process.env.BACKUP_MASTER_KEY = prevEnv;
    }
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('inspectBackupMasterKeyStatus warns cleanly without exposing key material', async () => {
  const { inspectBackupMasterKeyStatus, loadOrCreateBackupMasterKey } = await import('./backupArchive');
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'kutumba_keystatus_'));
  const prevKey = process.env.BACKUP_MASTER_KEY;
  try {
    delete process.env.BACKUP_MASTER_KEY;
    const uninitStatus = inspectBackupMasterKeyStatus(tmpRoot);
    assert.equal(uninitStatus.mode, 'uninitialized');
    assert.equal(uninitStatus.persistentEnvConfigured, false);
    assert.equal(uninitStatus.severity, 'warning');
    assert.ok(uninitStatus.warning && uninitStatus.warning.includes('BACKUP_MASTER_KEY'));

    const generated = loadOrCreateBackupMasterKey(tmpRoot);
    const diskStatus = inspectBackupMasterKeyStatus(tmpRoot);
    assert.equal(diskStatus.mode, 'disk_file');
    assert.equal(diskStatus.diskKeyPresent, true);
    assert.equal(diskStatus.persistentEnvConfigured, false);
    assert.equal(diskStatus.warning?.includes(generated.toString('hex')), false);

    process.env.BACKUP_MASTER_KEY = 'short-invalid-hex';
    const invalidStatus = inspectBackupMasterKeyStatus(tmpRoot);
    assert.equal(invalidStatus.mode, 'invalid_env');
    assert.equal(invalidStatus.severity, 'error');
    assert.equal(invalidStatus.warning?.includes('short-invalid-hex'), false);

    const validHex = 'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210';
    process.env.BACKUP_MASTER_KEY = validHex;
    const envStatus = inspectBackupMasterKeyStatus(tmpRoot);
    assert.equal(envStatus.mode, 'env');
    assert.equal(envStatus.persistentEnvConfigured, true);
    assert.equal(envStatus.severity, 'ok');
    assert.equal(envStatus.warning, null);
  } finally {
    if (prevKey === undefined) {
      delete process.env.BACKUP_MASTER_KEY;
    } else {
      process.env.BACKUP_MASTER_KEY = prevKey;
    }
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('computeDbRecordCounts and ZIP verification include all 8 previously missing financial modules', async () => {
  const { computeDbRecordCounts } = await import('./backupArchive');
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'kutumba_allcounts_'));
  try {
    const db = buildMinimalDb();
    db.chittis = [{ id: 'ch-1' } as any];
    db.creditCards = [{ id: 'cc-1' } as any, { id: 'cc-2' } as any];
    db.budgets = [{ id: 'bd-1' } as any];
    db.rentLeaseEntries = [{ id: 'rl-1' } as any];
    db.bankTransfers = [{ id: 'tr-1' } as any, { id: 'tr-2' } as any, { id: 'tr-3' } as any];
    db.businessProfiles = [{ id: 'bp-1' } as any];
    db.businessParties = [{ id: 'pa-1' } as any];
    db.businessInventory = [{ id: 'in-1' } as any, { id: 'in-2' } as any];

    const counts = computeDbRecordCounts(db);
    assert.equal(counts.chittis, 1);
    assert.equal(counts.creditCards, 2);
    assert.equal(counts.budgets, 1);
    assert.equal(counts.rentLeaseEntries, 1);
    assert.equal(counts.bankTransfers, 3);
    assert.equal(counts.businessProfiles, 1);
    assert.equal(counts.businessParties, 1);
    assert.equal(counts.businessInventory, 2);

    const created = await createVerifiedEncryptedBackupZip({
      db,
      uploadsDir: path.join(tmpRoot, 'uploads'),
      dataDir: tmpRoot,
    });
    const verified = await inspectAndVerifyBackupBuffer({
      fileBuffer: created.zipBuffer,
      fileName: created.fileName,
      dataDir: tmpRoot,
    });
    assert.equal(verified.report.valid, true);
    assert.equal(verified.report.encrypted, true);
    assert.equal(verified.report.recordCounts.chittis, 1);
    assert.equal(verified.report.recordCounts.creditCards, 2);
    assert.equal(verified.report.recordCounts.budgets, 1);
    assert.equal(verified.report.recordCounts.rentLeaseEntries, 1);
    assert.equal(verified.report.recordCounts.bankTransfers, 3);
    assert.equal(verified.report.recordCounts.businessProfiles, 1);
    assert.equal(verified.report.recordCounts.businessParties, 1);
    assert.equal(verified.report.recordCounts.businessInventory, 2);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

