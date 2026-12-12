import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  BACKUP_RETENTION_COUNT,
  buildGoogleOAuthConsentUrl,
  DriveReconnectRequiredError,
  exchangeGoogleAuthCode,
  getServerOAuthReadiness,
  getValidServerDriveAccessToken,
  GOOGLE_DRIVE_FILE_SCOPE,
  loadBackupMetadata,
  loadEncryptedDriveTokens,
  processPendingDriveUploads,
  pruneDriveBackupsBeyondRetention,
  refreshGoogleAccessToken,
  resolveGoogleOAuthRedirectUri,
  runScheduledSlotBackup,
  saveBackupMetadata,
  saveEncryptedDriveTokens,
  toPublicBackupStatus,
} from '../src/utils/backupScheduler';
import { inspectAndVerifyBackupBuffer } from '../src/utils/backupArchive';
import { ensureDbMigrations } from '../src/utils/migrations';
import { FamilyFinanceDB } from '../src/types/finance';

function createIsolatedWorkspace() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kutumba_drive_e2e_'));
  const dataDir = path.join(root, 'data');
  const uploadsDir = path.join(dataDir, 'uploads');
  const backupsDir = path.join(dataDir, 'backups');
  fs.mkdirSync(uploadsDir, { recursive: true });
  fs.mkdirSync(backupsDir, { recursive: true });
  fs.writeFileSync(path.join(uploadsDir, 'bill.png'), Buffer.from('mock-bill-image-content'));
  return { root, dataDir, uploadsDir, backupsDir };
}

function createSampleDb(): FamilyFinanceDB {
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
      securityAnswerHash: 'salt:hash',
      passwordHash: 'admin_pw_hash',
      salt: 'admin_salt',
      currency: 'INR',
    },
    bankAccounts: [
      {
        id: 'acc-1',
        name: 'SBI Primary',
        accountNumberMask: '•••• 1234',
        currentBalance: 125000,
        updatedAt: '2026-11-18T06:00:00.000+05:30',
      },
    ],
    rentalHouses: [
      {
        id: 'house-1',
        name: 'Ground Floor',
        address: 'Bengaluru',
        tenantName: 'Ramesh',
        tenantContact: '9876543210',
        monthlyRent: 14000,
        rentDueDate: 5,
        rentStatus: 'received',
        bescomAccountNumber: 'B-101',
        bescomAmount: 850,
        bescomDueDate: '2026-11-18',
        bescomStatus: 'paid',
        notes: '',
        photos: [],
        paymentHistory: [],
        updatedAt: '2026-11-18T06:00:00.000+05:30',
      },
    ],
    incomes: [
      {
        id: 'inc-1',
        date: '2026-11-18',
        amount: 65000,
        source: 'Salary',
        category: 'Salary',
        bankAccountId: 'acc-1',
        description: 'Monthly salary',
      },
    ],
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

/**
 * In-memory simulated Google OAuth + Google Drive v3 API mock for deterministic offline tests.
 */
function createMockGoogleApis(options?: { failDriveUpload?: boolean; revokeRefreshToken?: boolean }) {
  const driveFiles: {
    id: string;
    name: string;
    parents: string[];
    mimeType: string;
    size: number;
    createdTime: string;
    appProperties: Record<string, string>;
    bytes: Buffer;
  }[] = [];

  let uploadAttemptCount = 0;
  let refreshAttemptCount = 0;
  let deleteAttemptCount = 0;
  let failDriveUpload = Boolean(options?.failDriveUpload);
  let revokeRefreshToken = Boolean(options?.revokeRefreshToken);

  const mockFetch = (async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const method = (init?.method || 'GET').toUpperCase();

    // 1. OAuth2 Token endpoint
    if (url === 'https://oauth2.googleapis.com/token' && method === 'POST') {
      const params = new URLSearchParams(String(init?.body || ''));
      const grantType = params.get('grant_type');
      if (grantType === 'authorization_code') {
        return new Response(
          JSON.stringify({
            access_token: 'mock_access_token_1',
            refresh_token: 'mock_refresh_token_secret',
            expires_in: 3600,
            scope: GOOGLE_DRIVE_FILE_SCOPE,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (grantType === 'refresh_token') {
        refreshAttemptCount++;
        if (revokeRefreshToken) {
          return new Response(
            JSON.stringify({
              error: 'invalid_grant',
              error_description: 'Token has been expired or revoked.',
            }),
            { status: 400, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(
          JSON.stringify({
            access_token: `mock_refreshed_access_${refreshAttemptCount}`,
            expires_in: 3600,
            scope: GOOGLE_DRIVE_FILE_SCOPE,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
    }

    // 2. Drive About endpoint
    if (url.startsWith('https://www.googleapis.com/drive/v3/about')) {
      return new Response(
        JSON.stringify({
          user: { emailAddress: 'family.admin@gmail.com', displayName: 'Kutumba Admin' },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // 3. Drive Upload endpoint (multipart)
    if (url.startsWith('https://www.googleapis.com/upload/drive/v3/files')) {
      uploadAttemptCount++;
      if (failDriveUpload) {
        throw new Error('ECONNRESET: Simulated internet connection loss');
      }
      const bodyBuf = Buffer.isBuffer(init?.body) ? init.body : Buffer.from(init?.body as any);
      const rawStr = bodyBuf.toString('latin1');
      const jsonStart = rawStr.indexOf('{');
      const jsonEnd = rawStr.indexOf('}\r\n--');
      const meta = JSON.parse(rawStr.slice(jsonStart, jsonEnd + 1));

      const zipMarker = 'Content-Type: application/zip\r\n\r\n';
      const zipIdx = rawStr.indexOf(zipMarker) + zipMarker.length;
      const endBoundaryIdx = rawStr.lastIndexOf('\r\n--kutumba_');
      const zipBytes = bodyBuf.subarray(zipIdx, endBoundaryIdx);

      const fileId = `drive-file-${driveFiles.length + 1}`;
      driveFiles.unshift({
        id: fileId,
        name: meta.name,
        parents: meta.parents || ['folder-kutumba-1'],
        mimeType: meta.mimeType,
        size: zipBytes.length,
        createdTime: new Date(Date.now() + driveFiles.length * 1000).toISOString(),
        appProperties: meta.appProperties || {},
        bytes: zipBytes,
      });

      return new Response(
        JSON.stringify({
          id: fileId,
          name: meta.name,
          size: String(zipBytes.length),
          appProperties: meta.appProperties,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // 4. Drive Files list / folder search
    if (url.startsWith('https://www.googleapis.com/drive/v3/files?q=') && method === 'GET') {
      const decodedUrl = decodeURIComponent(url);
      if (decodedUrl.includes("mimeType='application/vnd.google-apps.folder'")) {
        return new Response(
          JSON.stringify({
            files: [{ id: 'folder-kutumba-1', name: 'Kutumba Finance Backups' }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({
          files: driveFiles.map((f) => ({
            id: f.id,
            name: f.name,
            size: String(f.size),
            createdTime: f.createdTime,
            modifiedTime: f.createdTime,
            appProperties: f.appProperties,
          })),
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // 5. Drive single file metadata or download or delete
    const fileMatch = url.match(/https:\/\/www\.googleapis\.com\/drive\/v3\/files\/([^?]+)/);
    if (fileMatch) {
      const id = decodeURIComponent(fileMatch[1]);
      if (method === 'DELETE') {
        deleteAttemptCount++;
        const idx = driveFiles.findIndex((f) => f.id === id);
        if (idx >= 0) driveFiles.splice(idx, 1);
        return new Response(null, { status: 204 });
      }
      const found = driveFiles.find((f) => f.id === id);
      if (!found) return new Response('Not found', { status: 404 });
      if (url.includes('alt=media')) {
        return new Response(new Uint8Array(found.bytes), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          id: found.id,
          name: found.name,
          size: String(found.size),
          appProperties: found.appProperties,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    return new Response(`Unhandled mock URL: ${method} ${url}`, { status: 404 });
  }) as unknown as typeof fetch;

  return {
    mockFetch,
    driveFiles,
    setFailDriveUpload: (v: boolean) => {
      failDriveUpload = v;
    },
    setRevokeRefreshToken: (v: boolean) => {
      revokeRefreshToken = v;
    },
    getStats: () => ({ uploadAttemptCount, refreshAttemptCount, deleteAttemptCount }),
  };
}

test('server-side Google OAuth encrypted token storage, refresh rotation & invalid_grant revocation handling', async () => {
  const ws = createIsolatedWorkspace();
  const prevId = process.env.GOOGLE_OAUTH_CLIENT_ID;
  const prevSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET;
  try {
    process.env.GOOGLE_OAUTH_CLIENT_ID = 'test-client-id.apps.googleusercontent.com';
    process.env.GOOGLE_OAUTH_CLIENT_SECRET = 'test-client-secret';

    const consentUrl = buildGoogleOAuthConsentUrl({
      state: 'csrf_state_123',
      redirectUri: 'https://example.com/api/backups/drive/oauth/callback',
    });
    assert.ok(consentUrl.includes('access_type=offline'));
    assert.ok(consentUrl.includes('prompt=consent'));
    assert.ok(consentUrl.includes(encodeURIComponent(GOOGLE_DRIVE_FILE_SCOPE)));

    const api = createMockGoogleApis();
    const exchanged = await exchangeGoogleAuthCode({
      code: 'auth_code_xyz',
      redirectUri: 'https://example.com/api/backups/drive/oauth/callback',
      fetchImpl: api.mockFetch,
    });
    assert.equal(exchanged.refreshToken, 'mock_refresh_token_secret');

    // Encrypt at rest on disk
    saveEncryptedDriveTokens(ws.dataDir, {
      refreshToken: exchanged.refreshToken,
      accessToken: exchanged.accessToken,
      accessTokenExpiresAt: Date.now() - 10_000, // Force expired access_token to trigger refresh
      scope: exchanged.scope,
      email: 'family.admin@gmail.com',
      displayName: 'Kutumba Admin',
      obtainedAtIST: '2026-11-18T06:00:00.000+05:30',
    });

    const rawOnDisk = fs.readFileSync(path.join(ws.dataDir, 'drive_oauth_tokens.enc.json'), 'utf-8');
    assert.equal(rawOnDisk.includes('mock_refresh_token_secret'), false);
    assert.ok(rawOnDisk.includes('aes-256-gcm'));

    const loaded = loadEncryptedDriveTokens(ws.dataDir);
    assert.equal(loaded?.refreshToken, 'mock_refresh_token_secret');

    // Refreshes expired access token transparently via refresh_token
    const valid = await getValidServerDriveAccessToken({
      dataDir: ws.dataDir,
      fetchImpl: api.mockFetch,
    });
    assert.equal(valid.reconnectRequired, false);
    assert.equal(valid.accessToken, 'mock_refreshed_access_1');

    // Revoked token triggers DriveReconnectRequiredError / reconnectRequired=true cleanly
    api.setRevokeRefreshToken(true);
    await assert.rejects(
      () => refreshGoogleAccessToken({ refreshToken: 'mock_refresh_token_secret', fetchImpl: api.mockFetch }),
      DriveReconnectRequiredError
    );

    // Expire cached accessToken so getValidServerDriveAccessToken invokes refresh and flags reconnectRequired
    const current = loadEncryptedDriveTokens(ws.dataDir)!;
    saveEncryptedDriveTokens(ws.dataDir, { ...current, accessTokenExpiresAt: Date.now() - 1000 });
    const meta = loadBackupMetadata(ws.dataDir);
    const revokedRes = await getValidServerDriveAccessToken({
      dataDir: ws.dataDir,
      meta,
      fetchImpl: api.mockFetch,
    });
    assert.equal(revokedRes.reconnectRequired, true);
    assert.equal(revokedRes.accessToken, null);
    assert.ok(meta.alerts.some((a) => a.severity === 'error'));
  } finally {
    if (prevId === undefined) delete process.env.GOOGLE_OAUTH_CLIENT_ID;
    else process.env.GOOGLE_OAUTH_CLIENT_ID = prevId;
    if (prevSecret === undefined) delete process.env.GOOGLE_OAUTH_CLIENT_SECRET;
    else process.env.GOOGLE_OAUTH_CLIENT_SECRET = prevSecret;
    fs.rmSync(ws.root, { recursive: true, force: true });
  }
});

test('morning 6 AM & evening 6 PM IST unattended browser-closed uploads + duplicate prevention + isolated restore verification', async () => {
  const ws = createIsolatedWorkspace();
  const prevId = process.env.GOOGLE_OAUTH_CLIENT_ID;
  const prevSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET;
  try {
    process.env.GOOGLE_OAUTH_CLIENT_ID = 'test-client-id';
    process.env.GOOGLE_OAUTH_CLIENT_SECRET = 'test-client-secret';

    const api = createMockGoogleApis();
    const db = createSampleDb();
    saveEncryptedDriveTokens(ws.dataDir, {
      refreshToken: 'mock_refresh_token_secret',
      accessToken: 'mock_access_token_live',
      accessTokenExpiresAt: Date.now() + 3600_000,
      scope: GOOGLE_DRIVE_FILE_SCOPE,
      email: 'family.admin@gmail.com',
      displayName: 'Kutumba Admin',
      obtainedAtIST: '2026-11-18T05:00:00.000+05:30',
    });

    // 1. Morning 6:00 AM IST unattended upload
    const morningRes = await runScheduledSlotBackup({
      slot: 'morning',
      dateIST: '2026-11-18',
      slotKey: '2026-11-18:morning',
      getDb: () => db,
      dataDir: ws.dataDir,
      uploadsDir: ws.uploadsDir,
      backupsDir: ws.backupsDir,
      fetchImpl: api.mockFetch,
      retryDelaysMs: [10, 10],
    });
    assert.equal(morningRes.skippedDuplicate, false);
    assert.equal(morningRes.uploadedToDrive, true);
    assert.equal(api.driveFiles.length, 1);

    // 2. Duplicate slot check: second call for 2026-11-18:morning skips without uploading duplicate
    const dupRes = await runScheduledSlotBackup({
      slot: 'morning',
      dateIST: '2026-11-18',
      slotKey: '2026-11-18:morning',
      getDb: () => db,
      dataDir: ws.dataDir,
      uploadsDir: ws.uploadsDir,
      backupsDir: ws.backupsDir,
      fetchImpl: api.mockFetch,
      retryDelaysMs: [10, 10],
    });
    assert.equal(dupRes.skippedDuplicate, true);
    assert.equal(api.driveFiles.length, 1);

    // 3. Evening 6:00 PM IST unattended upload
    const eveningRes = await runScheduledSlotBackup({
      slot: 'evening',
      dateIST: '2026-11-18',
      slotKey: '2026-11-18:evening',
      getDb: () => db,
      dataDir: ws.dataDir,
      uploadsDir: ws.uploadsDir,
      backupsDir: ws.backupsDir,
      fetchImpl: api.mockFetch,
      retryDelaysMs: [10, 10],
    });
    assert.equal(eveningRes.skippedDuplicate, false);
    assert.equal(eveningRes.uploadedToDrive, true);
    assert.equal(api.driveFiles.length, 2);

    // 4. Verify Dashboard Status Summary reports Connected + both Morning & Evening Successful
    const meta = loadBackupMetadata(ws.dataDir);
    const status = toPublicBackupStatus(meta, {
      dataDir: ws.dataDir,
      now: new Date('2026-11-18T13:00:00.000Z'), // 18:30 IST
    });
    assert.equal(status.driveConnectionState, 'connected');
    assert.equal(status.driveTokenAuthMode, 'server_offline_oauth');
    assert.equal(status.morningBackup?.status, 'Successful');
    assert.equal(status.eveningBackup?.status, 'Successful');
    assert.equal(status.pendingUploadCount, 0);

    // 5. Verify isolated sandbox restore from uploaded Google Drive archive bytes (no live DB mutation)
    const latestRemote = api.driveFiles[0];
    const downloadedSha = crypto.createHash('sha256').update(latestRemote.bytes).digest('hex');
    assert.equal(downloadedSha, latestRemote.appProperties.sha256);

    const restoreCheck = await inspectAndVerifyBackupBuffer({
      fileBuffer: latestRemote.bytes,
      fileName: latestRemote.name,
      dataDir: ws.dataDir,
    });
    assert.equal(restoreCheck.report.valid, true);
    assert.equal(restoreCheck.report.encrypted, true);
    assert.equal(restoreCheck.report.checksumVerified, true);
    assert.equal(restoreCheck.report.recordCounts.rentalHouses, 1);
    assert.equal(restoreCheck.report.recordCounts.incomes, 1);
    assert.equal(restoreCheck.uploadFiles.length, 1);
  } finally {
    if (prevId === undefined) delete process.env.GOOGLE_OAUTH_CLIENT_ID;
    else process.env.GOOGLE_OAUTH_CLIENT_ID = prevId;
    if (prevSecret === undefined) delete process.env.GOOGLE_OAUTH_CLIENT_SECRET;
    else process.env.GOOGLE_OAUTH_CLIENT_SECRET = prevSecret;
    fs.rmSync(ws.root, { recursive: true, force: true });
  }
});

test('internet outage queues backup persistently and recovers automatically on reconnection without duplicates', async () => {
  const ws = createIsolatedWorkspace();
  const prevId = process.env.GOOGLE_OAUTH_CLIENT_ID;
  const prevSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET;
  try {
    process.env.GOOGLE_OAUTH_CLIENT_ID = 'test-client-id';
    process.env.GOOGLE_OAUTH_CLIENT_SECRET = 'test-client-secret';

    const api = createMockGoogleApis({ failDriveUpload: true });
    const db = createSampleDb();
    saveEncryptedDriveTokens(ws.dataDir, {
      refreshToken: 'mock_refresh_token_secret',
      accessToken: 'mock_access_token_live',
      accessTokenExpiresAt: Date.now() + 3600_000,
      scope: GOOGLE_DRIVE_FILE_SCOPE,
      email: 'family.admin@gmail.com',
      displayName: 'Kutumba Admin',
      obtainedAtIST: '2026-11-18T05:00:00.000+05:30',
    });

    const initialMeta = loadBackupMetadata(ws.dataDir);
    initialMeta.lastSuccessfulBackupAt = '2026-11-17T18:00:05.000+05:30';
    saveBackupMetadata(ws.dataDir, initialMeta);

    // 1. Run 6:00 AM backup while internet is down -> must verify locally, enqueue for retry, preserve lastSuccessfulBackupAt
    const offlineRes = await runScheduledSlotBackup({
      slot: 'morning',
      dateIST: '2026-11-18',
      slotKey: '2026-11-18:morning',
      getDb: () => db,
      dataDir: ws.dataDir,
      uploadsDir: ws.uploadsDir,
      backupsDir: ws.backupsDir,
      fetchImpl: api.mockFetch,
      retryDelaysMs: [5, 5],
    });
    assert.equal(offlineRes.queuedForRetry, true);
    assert.equal(offlineRes.uploadedToDrive, false);
    assert.equal(api.driveFiles.length, 0);

    const metaAfterOffline = loadBackupMetadata(ws.dataDir);
    assert.equal(metaAfterOffline.lastSuccessfulBackupAt, '2026-11-17T18:00:05.000+05:30');
    assert.equal(metaAfterOffline.pendingDriveUploads?.length, 1);

    const statusOffline = toPublicBackupStatus(metaAfterOffline, {
      dataDir: ws.dataDir,
      now: new Date('2026-11-18T01:00:00.000Z'), // 06:30 IST
    });
    assert.equal(statusOffline.morningBackup?.status, 'Retry Required');
    assert.equal(statusOffline.pendingUploadCount, 1);

    // 2. Internet reconnects -> processPendingDriveUploads uploads the exact queued ZIP cleanly
    api.setFailDriveUpload(false);
    const retryRes = await processPendingDriveUploads({
      dataDir: ws.dataDir,
      backupsDir: ws.backupsDir,
      forceImmediate: true,
      fetchImpl: api.mockFetch,
      retryDelaysMs: [5, 5],
    });
    assert.equal(retryRes.uploadedCount, 1);
    assert.equal(retryRes.remainingCount, 0);
    assert.equal(api.driveFiles.length, 1);

    const metaAfterRecovery = loadBackupMetadata(ws.dataDir);
    assert.equal(metaAfterRecovery.pendingDriveUploads?.length, 0);
    assert.equal(metaAfterRecovery.lastBackupStatus, 'success');
    assert.equal(metaAfterRecovery.lastBackupDestination, 'google_drive');
    assert.equal(metaAfterRecovery.morningSlotState?.status, 'Successful');
  } finally {
    if (prevId === undefined) delete process.env.GOOGLE_OAUTH_CLIENT_ID;
    else process.env.GOOGLE_OAUTH_CLIENT_ID = prevId;
    if (prevSecret === undefined) delete process.env.GOOGLE_OAUTH_CLIENT_SECRET;
    else process.env.GOOGLE_OAUTH_CLIENT_SECRET = prevSecret;
    fs.rmSync(ws.root, { recursive: true, force: true });
  }
});

test('keeps latest 30 verified Google Drive backups and never deletes the newest protected backup', async () => {
  const api = createMockGoogleApis();
  for (let i = 1; i <= 34; i++) {
    const num = String(i).padStart(2, '0');
    api.driveFiles.push({
      id: `drive-bkp-${num}`,
      name: `kutumba_auto_202611${num}_060000.zip`,
      parents: ['folder-kutumba-1'],
      mimeType: 'application/zip',
      size: 1024,
      // Descending order: drive-bkp-34 is newest
      createdTime: new Date(Date.UTC(2026, 10, i, 0, 30, 0)).toISOString(),
      appProperties: { sha256: `hash-${num}` },
      bytes: Buffer.from(`zip-${num}`),
    });
  }

  const deleted = await pruneDriveBackupsBeyondRetention(
    'mock_token',
    'folder-kutumba-1',
    BACKUP_RETENTION_COUNT,
    'drive-bkp-34',
    api.mockFetch
  );
  assert.equal(deleted, 4);
  assert.equal(api.driveFiles.length, 30);
  assert.ok(api.driveFiles.some((f) => f.id === 'drive-bkp-34'));
  assert.equal(api.driveFiles.some((f) => f.id === 'drive-bkp-01'), false);
});

test('resolves exact Render OAuth callback URI and honors GOOGLE_OAUTH_REDIRECT_URI / GOOGLE_REDIRECT_URI overrides', () => {
  const prevOAuthUri = process.env.GOOGLE_OAUTH_REDIRECT_URI;
  const prevAliasUri = process.env.GOOGLE_REDIRECT_URI;
  try {
    delete process.env.GOOGLE_OAUTH_REDIRECT_URI;
    delete process.env.GOOGLE_REDIRECT_URI;

    assert.equal(
      resolveGoogleOAuthRedirectUri('https://home-finance-website.onrender.com'),
      'https://home-finance-website.onrender.com/api/backups/drive/oauth/callback'
    );

    process.env.GOOGLE_REDIRECT_URI = 'https://home-finance-website.onrender.com/api/backups/drive/oauth/callback';
    assert.equal(
      resolveGoogleOAuthRedirectUri('https://example.invalid'),
      'https://home-finance-website.onrender.com/api/backups/drive/oauth/callback'
    );

    process.env.GOOGLE_OAUTH_REDIRECT_URI = 'https://custom.example.com/api/backups/drive/oauth/callback';
    assert.equal(
      resolveGoogleOAuthRedirectUri('https://example.invalid'),
      'https://custom.example.com/api/backups/drive/oauth/callback'
    );
  } finally {
    if (prevOAuthUri === undefined) delete process.env.GOOGLE_OAUTH_REDIRECT_URI;
    else process.env.GOOGLE_OAUTH_REDIRECT_URI = prevOAuthUri;
    if (prevAliasUri === undefined) delete process.env.GOOGLE_REDIRECT_URI;
    else process.env.GOOGLE_REDIRECT_URI = prevAliasUri;
  }
});

test('getServerOAuthReadiness reports non-sensitive env status without leaking secrets', () => {
  const prevAppUrl = process.env.APP_URL;
  const prevId = process.env.GOOGLE_OAUTH_CLIENT_ID;
  const prevSecret = process.env.GOOGLE_OAUTH_CLIENT_SECRET;
  const prevRedirect = process.env.GOOGLE_OAUTH_REDIRECT_URI;
  const prevAlias = process.env.GOOGLE_REDIRECT_URI;
  try {
    process.env.APP_URL = 'MY_APP_URL';
    delete process.env.GOOGLE_OAUTH_CLIENT_ID;
    delete process.env.GOOGLE_OAUTH_CLIENT_SECRET;
    delete process.env.GOOGLE_OAUTH_REDIRECT_URI;
    delete process.env.GOOGLE_REDIRECT_URI;

    const missing = getServerOAuthReadiness({
      originHint: 'https://home-finance-website.onrender.com',
    });
    assert.equal(missing.readyForUnattendedOAuth, false);
    assert.equal(missing.appUrlConfigured, false);
    assert.equal(missing.clientIdConfigured, false);
    assert.equal(missing.clientSecretConfigured, false);
    assert.equal(missing.redirectUriOverrideConfigured, false);
    assert.equal(
      missing.resolvedRedirectUri,
      'https://home-finance-website.onrender.com/api/backups/drive/oauth/callback'
    );
    assert.deepEqual(missing.missingVariables, [
      'APP_URL',
      'GOOGLE_OAUTH_CLIENT_ID',
      'GOOGLE_OAUTH_CLIENT_SECRET',
      'GOOGLE_OAUTH_REDIRECT_URI',
    ]);

    process.env.APP_URL = 'https://home-finance-website.onrender.com';
    process.env.GOOGLE_OAUTH_CLIENT_ID = 'secret-client-id-value';
    process.env.GOOGLE_OAUTH_CLIENT_SECRET = 'super-secret-value';
    process.env.GOOGLE_OAUTH_REDIRECT_URI =
      'https://home-finance-website.onrender.com/api/backups/drive/oauth/callback';

    const ready = getServerOAuthReadiness({
      originHint: 'https://home-finance-website.onrender.com',
    });
    assert.equal(ready.readyForUnattendedOAuth, true);
    assert.equal(ready.appUrlConfigured, true);
    assert.equal(ready.clientIdConfigured, true);
    assert.equal(ready.clientSecretConfigured, true);
    assert.equal(ready.redirectUriOverrideConfigured, true);
    assert.deepEqual(ready.missingVariables, []);

    const serialized = JSON.stringify(ready);
    assert.equal(serialized.includes('secret-client-id-value'), false);
    assert.equal(serialized.includes('super-secret-value'), false);
  } finally {
    if (prevAppUrl === undefined) delete process.env.APP_URL;
    else process.env.APP_URL = prevAppUrl;
    if (prevId === undefined) delete process.env.GOOGLE_OAUTH_CLIENT_ID;
    else process.env.GOOGLE_OAUTH_CLIENT_ID = prevId;
    if (prevSecret === undefined) delete process.env.GOOGLE_OAUTH_CLIENT_SECRET;
    else process.env.GOOGLE_OAUTH_CLIENT_SECRET = prevSecret;
    if (prevRedirect === undefined) delete process.env.GOOGLE_OAUTH_REDIRECT_URI;
    else process.env.GOOGLE_OAUTH_REDIRECT_URI = prevRedirect;
    if (prevAlias === undefined) delete process.env.GOOGLE_REDIRECT_URI;
    else process.env.GOOGLE_REDIRECT_URI = prevAlias;
  }
});
