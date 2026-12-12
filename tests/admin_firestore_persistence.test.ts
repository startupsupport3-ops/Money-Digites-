import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  AUTHORIZED_ADMIN_CLOUD_EMAIL,
  isAuthorizedAdminCloudEmail,
  isSafeRelativeUploadPath,
  mergeUserActivityStores,
  reconcileAdminSyncDecision,
  sanitizeAdminAttachmentId,
} from '../src/services/adminCloudHelpers';
import {
  applyCloudHydrationToServerState,
  collectUploadAttachmentsForCloud,
  restoreUploadAttachmentsFromCloud,
  shouldNeedAdminCloudHydration,
} from '../src/utils/adminCloudServer';
import { ensureDbMigrations } from '../src/utils/migrations';
import { FamilyFinanceDB } from '../src/types/finance';
import { UserActivityStore } from '../src/utils/userActivity';

function createTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function buildSampleAdminDb(overrides: Partial<FamilyFinanceDB> = {}): FamilyFinanceDB {
  const base = ensureDbMigrations({
    version: 2,
    syncRevision: 14,
    lastUpdatedAt: '2026-11-22T12:00:00+05:30',
    settings: {
      appTitle: 'Kutumba Custom Admin',
      branding: {
        appName: 'Kutumba Custom Admin',
        shortName: 'Kutumba',
        headerText: 'Family Finance Ledger',
        logoUrl: '/api/uploads/branding/logo.png',
      },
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
      currency: 'INR',
      autoLockMinutes: 15,
      salt: 'existing-salt-xyz',
      passwordHash: 'existing-scrypt-hash-abc123',
      securityQuestion: 'What is our family street?',
      securityAnswerHash: 'existing-sec-answer-hash',
    },
    categories: [
      { id: 'cat-milk', name: 'Milk', color: '#3B82F6', isHouseholdExpense: true, isEnabled: true },
    ],
    bankAccounts: [
      { id: 'acc-sbi', name: 'SBI Family', accountType: 'bank', currentBalance: 250000 },
      { id: 'acc-cash', name: 'Cash Wallet', accountType: 'cash', currentBalance: 12000 },
    ],
    bankTransfers: [],
    rentalHouses: [
      {
        id: 'house-1',
        name: 'First Floor',
        monthlyRent: 18000,
        rentStatus: 'paid',
        bescomStatus: 'paid',
        monthlyRecords: {},
      },
    ],
    incomes: [
      {
        id: 'inc-1',
        date: '2026-11-05',
        amount: 18000,
        source: 'Rental',
        category: 'Rent',
        bankAccountId: 'acc-sbi',
      },
    ],
    expenses: [
      {
        id: 'exp-1',
        date: '2026-11-06',
        categoryId: 'cat-milk',
        categoryName: 'Milk',
        amount: 1800,
        bankAccountId: 'acc-cash',
        paymentStatus: 'paid',
      },
    ],
    businessRecords: [],
    savingsGoals: [],
    loans: [],
    moneyGiven: [],
    recurringReminders: [],
    auditLogs: [
      {
        id: 'log-admin-1',
        timestamp: '2026-11-22T11:55:00+05:30',
        action: 'create',
        entity: 'Income',
        details: 'Added rent Rs 18,000',
        user: 'Admin',
      },
    ],
    ...overrides,
  } as any);
  return base;
}

test('isAuthorizedAdminCloudEmail enforces verified exact Admin email only', () => {
  assert.equal(isAuthorizedAdminCloudEmail(AUTHORIZED_ADMIN_CLOUD_EMAIL, true), true);
  assert.equal(isAuthorizedAdminCloudEmail('StartUpSupport3@GMAIL.com ', true), true);
  assert.equal(isAuthorizedAdminCloudEmail(AUTHORIZED_ADMIN_CLOUD_EMAIL, false), false);
  assert.equal(isAuthorizedAdminCloudEmail(AUTHORIZED_ADMIN_CLOUD_EMAIL, undefined), false);
  assert.equal(isAuthorizedAdminCloudEmail('customer@example.com', true), false);
  assert.equal(isAuthorizedAdminCloudEmail(null, true), false);
  assert.equal(isAuthorizedAdminCloudEmail('', true), false);
});

test('reconcileAdminSyncDecision prevents ephemeral empty server restarts from overwriting Firestore', () => {
  // Fresh Render container without local DB AND no cloud DB yet -> skip_empty (never push defaults)
  assert.equal(
    reconcileAdminSyncDecision({
      serverNeedsHydration: true,
      serverSyncRevision: 1,
      cloudExists: false,
      cloudSyncRevision: 0,
    }),
    'skip_empty'
  );

  // Fresh Render container without local DB when cloud DB exists -> hydrate_server_from_cloud
  assert.equal(
    reconcileAdminSyncDecision({
      serverNeedsHydration: true,
      serverSyncRevision: 1,
      cloudExists: true,
      cloudSyncRevision: 22,
    }),
    'hydrate_server_from_cloud'
  );

  // Local server has persisted disk data and cloud does not exist yet -> push_server_to_cloud
  assert.equal(
    reconcileAdminSyncDecision({
      serverNeedsHydration: false,
      serverSyncRevision: 10,
      cloudExists: false,
      cloudSyncRevision: 0,
    }),
    'push_server_to_cloud'
  );

  // Newer cloud revision -> hydrate server; newer server revision -> push cloud
  assert.equal(
    reconcileAdminSyncDecision({
      serverNeedsHydration: false,
      serverSyncRevision: 10,
      cloudExists: true,
      cloudSyncRevision: 12,
    }),
    'hydrate_server_from_cloud'
  );
  assert.equal(
    reconcileAdminSyncDecision({
      serverNeedsHydration: false,
      serverSyncRevision: 15,
      cloudExists: true,
      cloudSyncRevision: 12,
    }),
    'push_server_to_cloud'
  );
  assert.equal(
    reconcileAdminSyncDecision({
      serverNeedsHydration: false,
      serverSyncRevision: 15,
      cloudExists: true,
      cloudSyncRevision: 15,
    }),
    'in_sync'
  );
});

test('isSafeRelativeUploadPath and restoreUploadAttachmentsFromCloud block path traversal', () => {
  assert.equal(isSafeRelativeUploadPath('branding/logo.png'), true);
  assert.equal(isSafeRelativeUploadPath('receipt_101.jpg'), true);
  assert.equal(isSafeRelativeUploadPath('../secret.txt'), false);
  assert.equal(isSafeRelativeUploadPath('/etc/passwd'), false);
  assert.equal(isSafeRelativeUploadPath('a\\..\\b.png'), false);
  assert.equal(isSafeRelativeUploadPath('dir1/dir2/dir3/too-deep.png'), false);
  assert.equal(isSafeRelativeUploadPath('bad\0null.png'), false);

  const tmpDir = createTempDir('kutumba-traversal-');
  try {
    const out = restoreUploadAttachmentsFromCloud(tmpDir, [
      {
        id: 'att_bad_1',
        relativePath: '../escape.png',
        filename: 'escape.png',
        mimeType: 'image/png',
        dataUrl: 'data:image/png;base64,aGVsbG8=',
      },
      {
        id: sanitizeAdminAttachmentId('branding/ok.png'),
        relativePath: 'branding/ok.png',
        filename: 'ok.png',
        mimeType: 'image/png',
        dataUrl: 'data:image/png;base64,aGVsbG8=',
      },
    ]);
    assert.equal(out.restoredCount, 1);
    assert.equal(out.skippedCount, 1);
    assert.equal(fs.existsSync(path.join(tmpDir, '..', 'escape.png')), false);
    assert.equal(fs.readFileSync(path.join(tmpDir, 'branding', 'ok.png'), 'utf-8'), 'hello');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Full simulated Render restart recovery preserves financial records, credentials, receipts, branding, and merged userActivity', () => {
  const disk1 = createTempDir('kutumba-disk1-');
  const disk2 = createTempDir('kutumba-disk2-');

  try {
    // Prepare Disk 1 uploads (branding logo + receipt + oversized file notice)
    fs.mkdirSync(path.join(disk1, 'branding'), { recursive: true });
    const pngBytes = Buffer.from('fake-png-binary-logo');
    const jpgBytes = Buffer.from('fake-receipt-jpeg-data');
    fs.writeFileSync(path.join(disk1, 'branding', 'logo.png'), pngBytes);
    fs.writeFileSync(path.join(disk1, 'receipt-1.jpg'), jpgBytes);

    const collected = collectUploadAttachmentsForCloud(disk1);
    assert.equal(collected.attachments.length, 2);
    assert.equal(collected.skippedOversizedFiles.length, 0);

    const originalDb = buildSampleAdminDb();
    const activityBeforeRestart: UserActivityStore = {
      version: 1,
      users: {
        cust_1: {
          uid: 'cust_1',
          userName: 'Customer One',
          email: 'cust1@example.com',
          loginMethod: 'Google',
          registeredAt: '2026-10-01T10:00:00+05:30',
          registeredDateIST: '2026-10-01',
          firstLoginAt: '2026-10-01T10:00:00+05:30',
          lastLoginAt: '2026-11-21T09:00:00+05:30',
          lastActiveAt: '2026-11-21T09:20:00+05:30',
          totalLogins: 5,
        },
      },
      sessions: [
        {
          sessionId: 'sess_old',
          uid: 'cust_1',
          userName: 'Customer One',
          email: 'cust1@example.com',
          loginMethod: 'Google',
          loginAt: '2026-11-21T09:00:00+05:30',
          loginDateIST: '2026-11-21',
          logoutAt: '2026-11-21T09:20:00+05:30',
          lastHeartbeatAt: '2026-11-21T09:20:00+05:30',
          activeSeconds: 1200,
          durationSource: 'measured',
          status: 'ended',
        },
      ],
    };

    // Simulate Render Free restart -> Disk 2 starts ephemeral empty with fresh default DB rev 1 & new login event
    const ephemeralDefaultDb = ensureDbMigrations({
      version: 2,
      syncRevision: 1,
      settings: {
        appTitle: 'Kutumba Family Finance',
        salt: 'ephemeral-new-salt',
        passwordHash: 'ephemeral-default-hash',
      },
      bankAccounts: [],
      rentalHouses: [],
      incomes: [],
      expenses: [],
    } as any);

    const ephemeralActivityAfterBoot: UserActivityStore = {
      version: 1,
      users: {
        cust_1: {
          uid: 'cust_1',
          userName: 'Customer One',
          email: 'cust1@example.com',
          loginMethod: 'Google',
          registeredAt: '2026-11-22T08:00:00+05:30',
          registeredDateIST: '2026-11-22',
          firstLoginAt: '2026-11-22T08:00:00+05:30',
          lastLoginAt: '2026-11-22T08:00:00+05:30',
          lastActiveAt: '2026-11-22T08:05:00+05:30',
          totalLogins: 1,
        },
      },
      sessions: [
        {
          sessionId: 'sess_boot',
          uid: 'cust_1',
          userName: 'Customer One',
          email: 'cust1@example.com',
          loginMethod: 'Google',
          loginAt: '2026-11-22T08:00:00+05:30',
          loginDateIST: '2026-11-22',
          logoutAt: null,
          lastHeartbeatAt: '2026-11-22T08:05:00+05:30',
          activeSeconds: 300,
          durationSource: 'measured',
          status: 'active',
        },
      ],
    };

    const hydrated = applyCloudHydrationToServerState({
      currentDb: ephemeralDefaultDb,
      currentActivityStore: ephemeralActivityAfterBoot,
      uploadsDir: disk2,
      needsCloudHydration: true,
      isAdminAuthenticated: false,
      forceRestore: false,
      incomingDb: {
        ...originalDb,
        settings: {
          ...originalDb.settings,
          salt: undefined,
          passwordHash: undefined,
          securityAnswerHash: undefined,
        },
      },
      incomingCredentials: {
        salt: originalDb.settings.salt!,
        passwordHash: originalDb.settings.passwordHash!,
        securityQuestion: originalDb.settings.securityQuestion,
        securityAnswerHash: originalDb.settings.securityAnswerHash,
      },
      incomingActivityStore: activityBeforeRestart,
      incomingAttachments: collected.attachments,
    });

    assert.equal(hydrated.ok, true);
    if (hydrated.ok) {
      assert.equal(hydrated.hydratedDb.syncRevision, 14);
      assert.equal(hydrated.hydratedDb.bankAccounts.length, 2);
      assert.equal(hydrated.hydratedDb.bankAccounts[0].currentBalance, 250000);
      assert.equal(hydrated.hydratedDb.rentalHouses.length, 1);
      assert.equal(hydrated.hydratedDb.incomes.length, 1);
      assert.equal(hydrated.hydratedDb.expenses.length, 1);
      assert.equal(hydrated.hydratedDb.auditLogs.length, 1);
      assert.equal(hydrated.hydratedDb.settings.branding?.appName, 'Kutumba Custom Admin');

      // Credentials preserved (did NOT keep ephemeral defaults!)
      assert.equal(hydrated.hydratedDb.settings.salt, 'existing-salt-xyz');
      assert.equal(hydrated.hydratedDb.settings.passwordHash, 'existing-scrypt-hash-abc123');
      assert.equal(hydrated.hydratedDb.settings.securityQuestion, 'What is our family street?');
      assert.equal(hydrated.hydratedDb.settings.securityAnswerHash, 'existing-sec-answer-hash');

      // Attachments restored cleanly to Disk 2
      assert.equal(hydrated.restoredAttachments, 2);
      assert.deepEqual(fs.readFileSync(path.join(disk2, 'branding', 'logo.png')), pngBytes);
      assert.deepEqual(fs.readFileSync(path.join(disk2, 'receipt-1.jpg')), jpgBytes);

      // Merged user activity kept both pre-restart & post-boot sessions cleanly
      assert.equal(hydrated.mergedActivityStore.sessions.length, 2);
      assert.equal(hydrated.mergedActivityStore.users.cust_1.totalLogins, 5);
      assert.equal(hydrated.mergedActivityStore.users.cust_1.registeredAt, '2026-10-01T10:00:00+05:30');
      assert.equal(hydrated.mergedActivityStore.users.cust_1.lastLoginAt, '2026-11-22T08:00:00+05:30');
    }
  } finally {
    fs.rmSync(disk1, { recursive: true, force: true });
    fs.rmSync(disk2, { recursive: true, force: true });
  }
});

test('applyCloudHydrationToServerState rejects overwriting already-initialized server without Admin auth or force', () => {
  const tmpDir = createTempDir('kutumba-conflict-');
  try {
    const serverDb = buildSampleAdminDb({ syncRevision: 20 });
    const emptyActivity: UserActivityStore = { version: 1, users: {}, sessions: [] };

    // When needsCloudHydration === false & not authenticated as Admin -> 409 SERVER_ALREADY_INITIALIZED
    const unauthRes = applyCloudHydrationToServerState({
      currentDb: serverDb,
      currentActivityStore: emptyActivity,
      uploadsDir: tmpDir,
      needsCloudHydration: false,
      isAdminAuthenticated: false,
      incomingDb: buildSampleAdminDb({ syncRevision: 25 }),
    });
    assert.equal(unauthRes.ok, false);
    if (!unauthRes.ok) {
      assert.equal(unauthRes.status, 409);
      assert.equal(unauthRes.code, 'SERVER_ALREADY_INITIALIZED');
    }

    // When authenticated as Admin & cloud revision <= server revision without forceRestore -> 409 CLOUD_NOT_NEWER
    const staleRes = applyCloudHydrationToServerState({
      currentDb: serverDb,
      currentActivityStore: emptyActivity,
      uploadsDir: tmpDir,
      needsCloudHydration: false,
      isAdminAuthenticated: true,
      forceRestore: false,
      incomingDb: buildSampleAdminDb({ syncRevision: 20 }),
    });
    assert.equal(staleRes.ok, false);
    if (!staleRes.ok) {
      assert.equal(staleRes.status, 409);
      assert.equal(staleRes.code, 'CLOUD_NOT_NEWER');
    }

    // With forceRestore: true + Admin auth -> allowed cleanly
    const forced = applyCloudHydrationToServerState({
      currentDb: serverDb,
      currentActivityStore: emptyActivity,
      uploadsDir: tmpDir,
      needsCloudHydration: false,
      isAdminAuthenticated: true,
      forceRestore: true,
      incomingDb: buildSampleAdminDb({ syncRevision: 18 }),
    });
    assert.equal(forced.ok, true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('mergeUserActivityStores deduplicates sessions and keeps earliest registration and highest counts', () => {
  const storeA: UserActivityStore = {
    version: 1,
    users: {
      u1: {
        uid: 'u1',
        userName: 'Asha',
        email: 'asha@example.com',
        loginMethod: 'Email',
        registeredAt: '2026-09-01T00:00:00+05:30',
        registeredDateIST: '2026-09-01',
        firstLoginAt: '2026-09-01T00:00:00+05:30',
        lastLoginAt: '2026-11-10T10:00:00+05:30',
        lastActiveAt: '2026-11-10T10:15:00+05:30',
        totalLogins: 8,
      },
    },
    sessions: [
      {
        sessionId: 's1',
        uid: 'u1',
        userName: 'Asha',
        email: 'asha@example.com',
        loginMethod: 'Email',
        loginAt: '2026-11-10T10:00:00+05:30',
        loginDateIST: '2026-11-10',
        logoutAt: null,
        lastHeartbeatAt: '2026-11-10T10:15:00+05:30',
        activeSeconds: 900,
        durationSource: 'measured',
        status: 'active',
      },
    ],
  };

  const storeB: UserActivityStore = {
    version: 1,
    users: {
      u1: {
        uid: 'u1',
        userName: 'Asha',
        email: 'asha@example.com',
        loginMethod: 'Email',
        registeredAt: '2026-08-15T00:00:00+05:30',
        registeredDateIST: '2026-08-15',
        firstLoginAt: '2026-08-15T00:00:00+05:30',
        lastLoginAt: '2026-11-01T09:00:00+05:30',
        lastActiveAt: '2026-11-01T09:10:00+05:30',
        totalLogins: 3,
      },
    },
    sessions: [
      {
        sessionId: 's1',
        uid: 'u1',
        userName: 'Asha',
        email: 'asha@example.com',
        loginMethod: 'Email',
        loginAt: '2026-11-10T10:00:00+05:30',
        loginDateIST: '2026-11-10',
        logoutAt: null,
        lastHeartbeatAt: '2026-11-10T10:10:00+05:30',
        activeSeconds: 600,
        durationSource: 'measured',
        status: 'active',
      },
      {
        sessionId: 's2',
        uid: 'u1',
        userName: 'Asha',
        email: 'asha@example.com',
        loginMethod: 'Email',
        loginAt: '2026-11-01T09:00:00+05:30',
        loginDateIST: '2026-11-01',
        logoutAt: '2026-11-01T09:10:00+05:30',
        lastHeartbeatAt: '2026-11-01T09:10:00+05:30',
        activeSeconds: 600,
        durationSource: 'measured',
        status: 'ended',
      },
    ],
  };

  const merged = mergeUserActivityStores(storeA, storeB);
  assert.equal(merged.users.u1.registeredAt, '2026-08-15T00:00:00+05:30');
  assert.equal(merged.users.u1.lastLoginAt, '2026-11-10T10:00:00+05:30');
  assert.equal(merged.users.u1.totalLogins, 8);
  assert.equal(merged.sessions.length, 2);
  assert.equal(merged.sessions[0].sessionId, 's1');
  assert.equal(merged.sessions[0].activeSeconds, 900);
});

test('shouldNeedAdminCloudHydration preserves hydration readiness until a real Admin mutation or disk load occurs', () => {
  // Fresh ephemeral Render container boot (no disk file, no Admin mutation yet; scheduler audit saves do not flip this)
  assert.equal(shouldNeedAdminCloudHydration(false, false), true);
  // Once hydrated from cloud or loaded from persistent disk
  assert.equal(shouldNeedAdminCloudHydration(true, false), false);
  // Once an explicit Admin mutation occurs before cloud hydration
  assert.equal(shouldNeedAdminCloudHydration(false, true), false);
});

test('UTF-8 byte length measurement accurately catches multi-byte JSON strings that appear smaller under UTF-16 length', () => {
  // 260,000 Kannada characters have UTF-16 length 260,000 (< 740,000), but 780,000 UTF-8 bytes (> 750,000 rule limit)
  const multiByte = 'ಕ'.repeat(260_000);
  assert.ok(multiByte.length < 740_000);
  assert.ok(new TextEncoder().encode(multiByte).length > 750_000);
});

