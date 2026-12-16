import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  ADMIN_USAGE_DRIVE_FOLDER_NAME,
  ADMIN_USAGE_DRIVE_SCOPE,
  ADMIN_USAGE_LOG_FILE_NAME,
  ADMIN_USAGE_SYNC_INTERVAL_MS,
  computeAdminUsageLiveSummary,
  createAdminUsageTrackerManager,
  createEmptyAdminUsageLog,
  getAdminUsageDriveConfig,
  mintAdminUsageDriveAccessToken,
  recordLoginIntoUsageLog,
} from '../src/utils/adminUsageDriveStore';
import { createEmptyActivityStore, recordUserLogin } from '../src/utils/userActivity';
import { USER_DRIVE_FOLDER_NAME } from '../src/services/userDriveBackup';

function createMockDriveFetch(initialRemoteDoc?: any) {
  let tokenCallCount = 0;
  let lastTokenRequestBody = '';
  let folderIdCounter = 1;
  let folderRecord: { id: string; name: string } | null = null;
  let fileRecord: { id: string; name: string; content: any } | null = initialRemoteDoc
    ? {
        id: 'drive_usage_file_1',
        name: ADMIN_USAGE_LOG_FILE_NAME,
        content: initialRemoteDoc,
      }
    : null;
  if (initialRemoteDoc) {
    folderRecord = { id: 'drive_folder_1', name: ADMIN_USAGE_DRIVE_FOLDER_NAME };
  }

  let uploadMethodHistory: string[] = [];

  const fetchImpl: typeof fetch = async (input: any, init?: any) => {
    const url = typeof input === 'string' ? input : input.url;
    const method = (init?.method || 'GET').toUpperCase();

    if (url === 'https://oauth2.googleapis.com/token' && method === 'POST') {
      tokenCallCount += 1;
      lastTokenRequestBody = String(init?.body || '');
      return new Response(
        JSON.stringify({
          access_token: `mock_access_token_${tokenCallCount}`,
          expires_in: 3600,
          token_type: 'Bearer',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.startsWith('https://www.googleapis.com/drive/v3/about')) {
      return new Response(
        JSON.stringify({ user: { emailAddress: 'owner.admin@example.com' } }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url.startsWith('https://www.googleapis.com/drive/v3/files?q=') && method === 'GET') {
      const decodedUrl = decodeURIComponent(url);
      if (decodedUrl.includes('application/vnd.google-apps.folder')) {
        return new Response(
          JSON.stringify({ files: folderRecord ? [folderRecord] : [] }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (decodedUrl.includes(ADMIN_USAGE_LOG_FILE_NAME)) {
        return new Response(
          JSON.stringify({
            files: fileRecord
              ? [{ id: fileRecord.id, name: fileRecord.name, modifiedTime: new Date().toISOString() }]
              : [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
    }

    if (url.startsWith('https://www.googleapis.com/drive/v3/files?fields=') && method === 'POST') {
      const parsedBody = JSON.parse(String(init?.body || '{}')) as { name?: string };
      folderRecord = {
        id: `drive_folder_${folderIdCounter++}`,
        name: parsedBody.name || ADMIN_USAGE_DRIVE_FOLDER_NAME,
      };
      return new Response(JSON.stringify(folderRecord), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (
      fileRecord &&
      url.startsWith(`https://www.googleapis.com/drive/v3/files/${fileRecord.id}?alt=media`) &&
      method === 'GET'
    ) {
      return new Response(JSON.stringify(fileRecord.content), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    if (url.startsWith('https://www.googleapis.com/upload/drive/v3/files')) {
      uploadMethodHistory.push(method);
      const rawBuf = Buffer.isBuffer(init?.body) ? init.body : Buffer.from(String(init?.body || ''));
      const rawStr = rawBuf.toString('utf-8');
      const parts = rawStr.split(/\r\nContent-Type: application\/json; charset=UTF-8\r\n\r\n/);
      const docPart = parts[2]?.split(/\r\n--tm_admin_usage_/)[0];
      const parsedDoc = JSON.parse(docPart || '{}');
      fileRecord = {
        id: fileRecord?.id || 'drive_usage_file_1',
        name: ADMIN_USAGE_LOG_FILE_NAME,
        content: parsedDoc,
      };
      return new Response(
        JSON.stringify({
          id: fileRecord.id,
          name: fileRecord.name,
          modifiedTime: new Date().toISOString(),
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    return new Response(JSON.stringify({ error: `Unhandled mock request: ${method} ${url}` }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  return {
    fetchImpl,
    getState: () => ({
      tokenCallCount,
      lastTokenRequestBody,
      folderRecord,
      fileRecord,
      uploadMethodHistory,
    }),
  };
}

test('Login tracking records email, IST date/time, new vs returning status, and 30-day DAU summary', () => {
  const doc = createEmptyAdminUsageLog({ adminEmail: 'admin@tmcashbook.com' });
  const day1Ms = Date.parse('2026-04-01T09:00:00+05:30');
  const day2Ms = Date.parse('2026-04-02T11:30:00+05:30');
  const day2LaterMs = Date.parse('2026-04-02T18:45:00+05:30');

  const first = recordLoginIntoUsageLog(doc, {
    sessionId: 'sess_user1_1',
    uid: 'uid_1',
    email: 'customer1@example.com',
    userName: 'Customer One',
    loginMethod: 'Google',
    deviceLabel: 'Chrome on Android (Mobile)',
    nowMs: day1Ms,
  });
  assert.equal(first.deduplicated, false);
  assert.equal(first.event.email, 'customer1@example.com');
  assert.equal(first.event.dateIST, '2026-04-01');
  assert.equal(first.event.isNewUser, true);
  assert.equal(first.event.userType, 'new');

  // Same sessionId refresh must deduplicate and not increment counts or flip new -> returning
  const refreshSame = recordLoginIntoUsageLog(doc, {
    sessionId: 'sess_user1_1',
    uid: 'uid_1',
    email: 'customer1@example.com',
    loginMethod: 'Google',
    nowMs: day1Ms + 10_000,
  });
  assert.equal(refreshSame.deduplicated, true);
  assert.equal(refreshSame.event.userType, 'new');
  assert.equal(doc.totalLogins, 1);

  // Returning user logs in on day 2
  const second = recordLoginIntoUsageLog(doc, {
    sessionId: 'sess_user1_2',
    uid: 'uid_1',
    email: 'customer1@example.com',
    loginMethod: 'Google',
    nowMs: day2Ms,
  });
  assert.equal(second.event.isNewUser, false);
  assert.equal(second.event.userType, 'returning');

  // Another new user logs in on day 2
  const third = recordLoginIntoUsageLog(doc, {
    sessionId: 'sess_user2_1',
    uid: 'uid_2',
    email: 'customer2@example.com',
    loginMethod: 'Email',
    nowMs: day2LaterMs,
  });
  assert.equal(third.event.isNewUser, true);
  assert.equal(third.event.userType, 'new');

  const summary = computeAdminUsageLiveSummary(
    doc,
    {
      configured: true,
      authMode: 'oauth_refresh_token',
      adminEmail: 'admin@tmcashbook.com',
      verifiedDriveEmail: 'admin@tmcashbook.com',
      folderName: ADMIN_USAGE_DRIVE_FOLDER_NAME,
      fileName: ADMIN_USAGE_LOG_FILE_NAME,
      driveFolderId: 'f1',
      driveFileId: 'u1',
      startupRestored: true,
      startupRestoredAt: new Date(day2LaterMs).toISOString(),
      startupRestoreMessage: 'OK',
      lastSavedAt: new Date(day2LaterMs).toISOString(),
      lastSaveReason: 'login',
      lastError: null,
      saveCount: 3,
      syncInProgress: false,
      intervalMinutes: 5,
      nextScheduledSaveAt: null,
      storageMode: 'google_drive_primary',
    },
    day2LaterMs,
    50
  );

  assert.equal(summary.totalLoginsSinceStart, 3);
  assert.equal(summary.totalUniqueUsers, 2);
  assert.equal(summary.todayDateIST, '2026-04-02');
  assert.equal(summary.loginsToday, 2);
  assert.equal(summary.uniqueUsersToday, 2);
  assert.equal(summary.newUsersToday, 1);
  assert.equal(summary.returningLoginsToday, 1);
  assert.equal(summary.last30DaysDailyActiveUsers.length, 30);

  const d1Point = summary.last30DaysDailyActiveUsers.find((d) => d.dateIST === '2026-04-01');
  const d2Point = summary.last30DaysDailyActiveUsers.find((d) => d.dateIST === '2026-04-02');
  assert.equal(d1Point?.activeUsers, 1);
  assert.equal(d2Point?.activeUsers, 2);
  assert.equal(summary.recentLogins.length, 3);
  assert.equal(summary.recentLogins[0].email, 'customer2@example.com');
});

test('Startup restore from Google Drive preserves lifetime counters across simulated Render restarts', async () => {
  const oauthEnv = {
    ADMIN_USAGE_DRIVE_EMAIL: 'owner.admin@example.com',
    ADMIN_DRIVE_CLIENT_ID: 'client_123',
    ADMIN_DRIVE_CLIENT_SECRET: 'secret_456',
    ADMIN_DRIVE_REFRESH_TOKEN: 'refresh_789',
  } as unknown as NodeJS.ProcessEnv;

  const mock = createMockDriveFetch();

  // Boot #1: Clean container, user logs in and syncs to Google Drive
  const store1 = createEmptyActivityStore();
  const mgr1 = createAdminUsageTrackerManager({
    getActivityStore: () => store1,
    env: oauthEnv,
    fetchImpl: mock.fetchImpl,
  });

  const boot1 = await mgr1.restoreFromDriveOnStartup();
  assert.equal(boot1.restored, true);

  const login1At = Date.now() - 120_000;
  const knownBefore1 = Boolean(store1.users['cust_alpha']?.totalLogins);
  recordUserLogin(store1, {
    sessionId: 'sess_render_boot1_a',
    uid: 'cust_alpha',
    email: 'alpha@gmail.com',
    userName: 'Alpha',
    loginMethod: 'Google',
    knownReturningUser: knownBefore1,
    nowMs: login1At,
  });
  const rec1 = mgr1.recordLogin({
    sessionId: 'sess_render_boot1_a',
    uid: 'cust_alpha',
    email: 'alpha@gmail.com',
    userName: 'Alpha',
    loginMethod: 'Google',
    knownReturningUser: knownBefore1,
    nowMs: login1At,
  });
  assert.equal(rec1.event.userType, 'new');
  const sync1 = await mgr1.syncNow('login');
  assert.equal(sync1.ok, true);

  const knownBefore2 = Boolean(store1.users['cust_beta']?.totalLogins);
  recordUserLogin(store1, {
    sessionId: 'sess_render_boot1_b',
    uid: 'cust_beta',
    email: 'beta@gmail.com',
    userName: 'Beta',
    loginMethod: 'Email',
    knownReturningUser: knownBefore2,
    nowMs: login1At + 30_000,
  });
  mgr1.recordLogin({
    sessionId: 'sess_render_boot1_b',
    uid: 'cust_beta',
    email: 'beta@gmail.com',
    userName: 'Beta',
    loginMethod: 'Email',
    knownReturningUser: knownBefore2,
    nowMs: login1At + 30_000,
  });
  const sync2 = await mgr1.syncNow('login');
  assert.equal(sync2.ok, true);

  const driveStateAfterBoot1 = mock.getState();
  assert.equal(driveStateAfterBoot1.folderRecord?.name, ADMIN_USAGE_DRIVE_FOLDER_NAME);
  assert.equal(driveStateAfterBoot1.fileRecord?.name, ADMIN_USAGE_LOG_FILE_NAME);
  assert.deepEqual(driveStateAfterBoot1.uploadMethodHistory, ['POST', 'PATCH']);
  assert.equal(driveStateAfterBoot1.fileRecord?.content?.totalLogins, 2);

  // Boot #2: Simulate Render Free container wipe (fresh empty store2, zero local disk files)
  let store2 = createEmptyActivityStore();
  const mgr2 = createAdminUsageTrackerManager({
    getActivityStore: () => store2,
    applyMergedActivityStore: (merged) => {
      store2 = merged;
    },
    env: oauthEnv,
    fetchImpl: mock.fetchImpl,
  });

  const boot2 = await mgr2.restoreFromDriveOnStartup();
  assert.equal(boot2.restored, true);

  const summaryAfterRestart = mgr2.getLiveSummary(50);
  assert.equal(summaryAfterRestart.totalLoginsSinceStart, 2);
  assert.equal(summaryAfterRestart.totalUniqueUsers, 2);
  assert.equal(summaryAfterRestart.driveSync.startupRestored, true);
  assert.equal(JSON.stringify(summaryAfterRestart.driveSync).includes('refresh_789'), false);
  assert.equal(JSON.stringify(summaryAfterRestart.driveSync).includes('secret_456'), false);

  // Alpha logs in again after restart -> must be recognized as RETURNING and increment to 3
  const recAfterRestart = mgr2.recordLogin({
    sessionId: 'sess_render_boot2_a',
    uid: 'cust_alpha',
    email: 'alpha@gmail.com',
    userName: 'Alpha',
    loginMethod: 'Google',
    nowMs: Date.now(),
  });
  assert.equal(recAfterRestart.event.isNewUser, false);
  assert.equal(recAfterRestart.event.userType, 'returning');
  assert.equal(mgr2.getLiveSummary(50).totalLoginsSinceStart, 3);
  assert.equal(mgr2.getLiveSummary(50).totalUniqueUsers, 2);
});

test('Service Account JSON RS256 JWT minting uses drive.file scope without exposing keys', async () => {
  const { privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });

  const saJson = JSON.stringify({
    client_email: 'tm-usage-tracker@tm-project.iam.gserviceaccount.com',
    private_key: privateKey,
  });
  const env = {
    ADMIN_USAGE_DRIVE_EMAIL: 'owner.admin@example.com',
    ADMIN_DRIVE_SERVICE_ACCOUNT_JSON: Buffer.from(saJson, 'utf-8').toString('base64'),
    ADMIN_DRIVE_IMPERSONATE_EMAIL: 'owner.admin@example.com',
  } as unknown as NodeJS.ProcessEnv;

  const cfg = getAdminUsageDriveConfig(env);
  assert.equal(cfg.configured, true);
  assert.equal(cfg.authMode, 'service_account');

  const mock = createMockDriveFetch();
  const minted = await mintAdminUsageDriveAccessToken({ config: cfg, fetchImpl: mock.fetchImpl });
  assert.ok(minted.accessToken.startsWith('mock_access_token_'));

  const bodyParams = new URLSearchParams(mock.getState().lastTokenRequestBody);
  assert.equal(bodyParams.get('grant_type'), 'urn:ietf:params:oauth:grant-type:jwt-bearer');
  const jwt = bodyParams.get('assertion') || '';
  const segments = jwt.split('.');
  assert.equal(segments.length, 3);
  const claims = JSON.parse(Buffer.from(segments[1], 'base64url').toString('utf-8')) as {
    iss: string;
    scope: string;
    sub: string;
  };
  assert.equal(claims.iss, 'tm-usage-tracker@tm-project.iam.gserviceaccount.com');
  assert.equal(claims.scope, ADMIN_USAGE_DRIVE_SCOPE);
  assert.equal(claims.sub, 'owner.admin@example.com');
});

test('Security, 5-minute scheduler, route guards, and backup folder isolation contracts hold', () => {
  assert.equal(ADMIN_USAGE_SYNC_INTERVAL_MS, 5 * 60 * 1000);
  assert.notEqual(ADMIN_USAGE_DRIVE_FOLDER_NAME, USER_DRIVE_FOLDER_NAME);
  assert.equal(ADMIN_USAGE_DRIVE_FOLDER_NAME, 'TM Cash Flow Admin');
  assert.equal(ADMIN_USAGE_LOG_FILE_NAME, 'usage_log.json');

  const serverSrc = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf-8');
  const panelSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/components/UserLoginActivityPanel.tsx'),
    'utf-8'
  );
  const envExample = fs.readFileSync(path.join(process.cwd(), '.env.example'), 'utf-8');

  // Startup restore executes before app.listen, scheduler runs on boot, and endpoints requireAdmin
  assert.match(serverSrc, /await Promise\.race\(\[\s*adminUsageTracker\.restoreFromDriveOnStartup\(\)/);
  assert.match(serverSrc, /app\.get\('\/api\/admin\/usage-tracking',\s*requireAdmin,/);
  assert.match(serverSrc, /app\.post\('\/api\/admin\/usage-tracking\/sync',\s*requireAdmin,/);
  assert.match(serverSrc, /app\.post\('\/api\/admin\/usage-tracking\/restore',\s*requireAdmin,/);
  assert.match(serverSrc, /adminUsageSchedulerTimer\s*=\s*adminUsageTracker\.startScheduler\(\)/);

  // Master Admin UI renders required dashboard elements & never reads server-only secrets
  assert.match(panelSrc, /data-testid="admin-usage-live-summary"/);
  assert.match(panelSrc, /data-testid="usage-total-logins-since-start"/);
  assert.match(panelSrc, /data-testid="usage-total-unique-users"/);
  assert.match(panelSrc, /data-testid="usage-logins-today"/);
  assert.match(panelSrc, /data-testid="dau-30-days-chart"/);
  assert.match(panelSrc, /data-testid="recent-logins-tracking-table"/);
  assert.equal(panelSrc.includes('ADMIN_DRIVE_REFRESH_TOKEN'), true);
  assert.equal(panelSrc.includes('VITE_ADMIN_DRIVE'), false);

  // Env example documents all server credentials with empty defaults (no leaked secrets)
  assert.match(envExample, /^ADMIN_USAGE_DRIVE_EMAIL=""/m);
  assert.match(envExample, /^ADMIN_DRIVE_REFRESH_TOKEN=""/m);
  assert.match(envExample, /^ADMIN_DRIVE_SERVICE_ACCOUNT_JSON=""/m);
});
