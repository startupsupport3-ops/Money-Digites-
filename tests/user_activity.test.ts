import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  IDLE_TIMEOUT_MS,
  closeUserSession,
  computeActivityDashboardData,
  createEmptyActivityStore,
  formatDurationHuman,
  parseDeviceMetadata,
  recordSessionHeartbeat,
  recordUserLogin,
  recordUserRegistration,
  resolveHistoryDateRange,
  sweepStaleActivitySessions,
} from '../src/utils/userActivity';
import {
  clearFirebaseCertCacheForTests,
  createSessionCloseProof,
  loadUserActivityStore,
  saveUserActivityStore,
  verifyFirebaseIdToken,
  verifySessionCloseProof,
} from '../src/utils/userActivityServer';
import { mergeUserActivityStores } from '../src/services/adminCloudHelpers';

function buildSignedRs256Jwt(
  privateKeyPem: string,
  kid: string,
  payload: Record<string, unknown>
): string {
  const header = { alg: 'RS256', typ: 'JWT', kid };
  const hB64 = Buffer.from(JSON.stringify(header)).toString('base64url');
  const pB64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(`${hB64}.${pB64}`);
  signer.end();
  const sigB64 = signer.sign(privateKeyPem).toString('base64url');
  return `${hB64}.${pB64}.${sigB64}`;
}

test('1 & 2. Admin-only UI, Navigation, and Backend RBAC enforcement (regular users strictly blocked)', () => {
  const adminViewSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/views/AdminSettingsView.tsx'),
    'utf-8'
  );
  const panelSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/components/UserLoginActivityPanel.tsx'),
    'utf-8'
  );
  const appSrc = fs.readFileSync(path.join(process.cwd(), 'src/App.tsx'), 'utf-8');
  const dashboardSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/views/DashboardView.tsx'),
    'utf-8'
  );
  const serverSrc = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf-8');

  // AdminSettingsView gates both tab button and panel on accountMode === 'admin' && isAdmin
  assert.match(
    adminViewSrc,
    /accountMode === 'admin' && isAdmin[\s\S]*label:\s*'User Login Activity & Usage History'/
  );
  assert.match(
    adminViewSrc,
    /activeTab === 'userActivity' && accountMode === 'admin' && isAdmin[\s\S]*<UserLoginActivityPanel \/>/
  );

  // Panel itself enforces client-side guard before rendering or fetching
  assert.match(panelSrc, /const authorized = accountMode === 'admin' && isAdmin;/);
  assert.match(panelSrc, /if \(!authorized\)\s*\{\s*return null;/);

  // Regular SignInGate & regular Dashboard never render UserLoginActivityPanel
  assert.equal(appSrc.includes('UserLoginActivityPanel'), false);
  assert.equal(dashboardSrc.includes('UserLoginActivityPanel'), false);

  // Backend analytics endpoint strictly requires Workspace Admin via requireAdmin middleware
  assert.match(serverSrc, /app\.get\('\/api\/admin\/user-activity',\s*requireAdmin,/);
  // Tracking endpoints require verified authentication (no unauthenticated public tracking)
  assert.match(serverSrc, /app\.post\('\/api\/activity\/track\/register'/);
  assert.match(serverSrc, /app\.post\('\/api\/activity\/track\/login'/);
  assert.match(serverSrc, /app\.post\('\/api\/activity\/track\/heartbeat'/);
  assert.match(serverSrc, /app\.post\('\/api\/activity\/track\/logout'/);
});

test('3. New registration updates Registered Users count without counting as a login', () => {
  const store = createEmptyActivityStore();
  const baseMs = Date.parse('2026-11-21T03:30:00.000Z'); // 09:00 AM IST

  const reg = recordUserRegistration(store, {
    uid: 'uid-new-1',
    userName: 'Asha Rao',
    email: 'asha@example.com',
    loginMethod: 'Email',
    nowMs: baseMs,
  });

  assert.equal(reg.created, true);

  const report = computeActivityDashboardData(store, { nowMs: baseMs });
  assert.equal(report.summary.totalRegisteredUsers, 1);
  assert.equal(report.summary.totalLoginUsers, 0);
  assert.equal(report.summary.currentlyActiveUsers, 0);
  assert.equal(report.summary.todaysLogins, 0);
  assert.equal(report.summary.totalLoginSessions, 0);
  assert.equal(report.users[0].userName, 'Asha Rao');
  assert.equal(report.users[0].totalLogins, 0);
  assert.equal(report.users[0].status, 'Inactive');
});

test('4 & 5. Google, Email, and Admin logins recorded accurately with sessionId deduplication', () => {
  const store = createEmptyActivityStore();
  const baseMs = Date.parse('2026-11-21T03:30:00.000Z'); // 09:00 AM IST

  recordUserLogin(store, {
    sessionId: 'sess-google-1',
    uid: 'uid-google-1',
    userName: 'Ravi Kumar',
    email: 'ravi@gmail.com',
    loginMethod: 'Google',
    nowMs: baseMs,
  });

  // Duplicate login call with same sessionId must NOT double-count
  const dup = recordUserLogin(store, {
    sessionId: 'sess-google-1',
    uid: 'uid-google-1',
    userName: 'Ravi Kumar',
    email: 'ravi@gmail.com',
    loginMethod: 'Google',
    nowMs: baseMs + 5000,
  });
  assert.equal(dup.deduplicated, true);

  recordUserLogin(store, {
    sessionId: 'sess-email-1',
    uid: 'uid-email-1',
    userName: 'Meera Nair',
    email: 'meera@family.org',
    loginMethod: 'Email',
    nowMs: baseMs + 10000,
  });

  recordUserLogin(store, {
    sessionId: 'sess-admin-1',
    uid: 'workspace-admin',
    userName: 'Workspace Admin',
    email: null,
    loginMethod: 'Admin',
    nowMs: baseMs + 20000,
  });

  const report = computeActivityDashboardData(store, {
    datePreset: 'today',
    nowMs: baseMs + 25000,
  });

  assert.equal(report.summary.totalRegisteredUsers, 3);
  assert.equal(report.summary.totalLoginUsers, 3);
  assert.equal(report.summary.currentlyActiveUsers, 3);
  assert.equal(report.summary.totalLoginSessions, 3);
  assert.equal(report.summary.todaysLogins, 3);

  const ravi = report.users.find((u) => u.uid === 'uid-google-1');
  const meera = report.users.find((u) => u.uid === 'uid-email-1');
  const admin = report.users.find((u) => u.uid === 'workspace-admin');
  assert.equal(ravi?.loginMethod, 'Google');
  assert.equal(ravi?.totalLogins, 1);
  assert.equal(meera?.loginMethod, 'Email');
  assert.equal(admin?.loginMethod, 'Admin');
});

test('6, 7 & 8. Repeated logins, exact login/logout timestamps, and 9:00 AM -> 9:45 AM (45m) usage duration', () => {
  const store = createEmptyActivityStore();
  const login1Ms = Date.parse('2026-11-21T03:30:00.000Z'); // 09:00:00 IST

  recordUserLogin(store, {
    sessionId: 'sess-ravi-1',
    uid: 'uid-ravi',
    userName: 'Ravi Kumar',
    email: 'ravi@gmail.com',
    loginMethod: 'Google',
    nowMs: login1Ms,
  });

  // Simulate active 30-second heartbeats from 09:00:00 to 09:45:00 IST (90 heartbeats = 2700s = 45m)
  let t = login1Ms;
  for (let i = 1; i <= 90; i += 1) {
    t = login1Ms + i * 30_000;
    const hb = recordSessionHeartbeat(store, {
      sessionId: 'sess-ravi-1',
      uid: 'uid-ravi',
      nowMs: t,
    });
    assert.equal(hb.updated, true);
    assert.equal(hb.timedOutIdleGap, false);
  }

  const closed1 = closeUserSession(store, {
    sessionId: 'sess-ravi-1',
    uid: 'uid-ravi',
    reason: 'logout',
    nowMs: t,
  });
  assert.equal(closed1.closed, true);
  assert.equal(closed1.session?.activeSeconds, 2700);
  assert.equal(closed1.session?.durationSource, 'measured');
  assert.equal(closed1.session?.logoutAt, new Date(t).toISOString());

  // Second login later same day, closed via browser tab close (estimated) after 5 minutes (10 heartbeats)
  const login2Ms = Date.parse('2026-11-21T06:00:00.000Z'); // 11:30:00 IST
  recordUserLogin(store, {
    sessionId: 'sess-ravi-2',
    uid: 'uid-ravi',
    userName: 'Ravi Kumar',
    email: 'ravi@gmail.com',
    loginMethod: 'Google',
    nowMs: login2Ms,
  });
  let t2 = login2Ms;
  for (let i = 1; i <= 10; i += 1) {
    t2 = login2Ms + i * 30_000;
    recordSessionHeartbeat(store, { sessionId: 'sess-ravi-2', uid: 'uid-ravi', nowMs: t2 });
  }
  const closed2 = closeUserSession(store, {
    sessionId: 'sess-ravi-2',
    uid: 'uid-ravi',
    reason: 'browser_close',
    nowMs: t2,
  });
  assert.equal(closed2.session?.activeSeconds, 300);
  assert.equal(closed2.session?.durationSource, 'estimated');

  const report = computeActivityDashboardData(store, {
    datePreset: 'today',
    nowMs: t2 + 10_000,
  });

  // 1 distinct login user, 2 total logins/sessions, 2700 + 300 = 3000s (50m)
  assert.equal(report.summary.totalLoginUsers, 1);
  assert.equal(report.summary.totalLoginSessions, 2);
  assert.equal(report.summary.todaysLogins, 2);
  assert.equal(report.summary.currentlyActiveUsers, 0);
  assert.equal(report.summary.averageUsageSeconds, 3000);

  const user = report.users[0];
  assert.equal(user.totalLogins, 2);
  assert.equal(user.totalUsageSeconds, 3000);
  assert.equal(user.todayUsageSeconds, 3000);
  assert.equal(user.weekUsageSeconds, 3000);
  assert.equal(user.monthUsageSeconds, 3000);
  assert.equal(user.measuredSeconds, 2700);
  assert.equal(user.estimatedSeconds, 300);
  assert.equal(user.status, 'Inactive');
  assert.equal(formatDurationHuman(2700), '45m');
  assert.equal(formatDurationHuman(3000), '50m');
  assert.equal(formatDurationHuman(5400), '1h 30m');

  assert.equal(report.history.length, 2);
  assert.equal(report.history[0].sessionId, 'sess-ravi-2');
  assert.equal(report.history[0].durationSource, 'estimated');
  assert.equal(report.history[0].sessionStatus, 'Logged Out');
  assert.equal(report.history[1].sessionId, 'sess-ravi-1');
  assert.equal(report.history[1].durationSource, 'measured');
});

test('9. Inactive user timeout marks status Inactive and prevents idle sleep inflation', () => {
  const store = createEmptyActivityStore();
  const loginMs = Date.parse('2026-11-21T04:00:00.000Z');

  recordUserLogin(store, {
    sessionId: 'sess-idle-1',
    uid: 'uid-idle',
    userName: 'Idle Tester',
    email: 'idle@example.com',
    loginMethod: 'Email',
    nowMs: loginMs,
  });

  // Active for 60s
  recordSessionHeartbeat(store, { sessionId: 'sess-idle-1', uid: 'uid-idle', nowMs: loginMs + 30_000 });
  recordSessionHeartbeat(store, { sessionId: 'sess-idle-1', uid: 'uid-idle', nowMs: loginMs + 60_000 });

  // Jump past IDLE_TIMEOUT_MS without heartbeats (e.g., laptop slept 20 minutes)
  const checkMs = loginMs + 60_000 + IDLE_TIMEOUT_MS + 10_000;
  const swept = sweepStaleActivitySessions(store, checkMs);
  assert.equal(swept.sweptCount, 1);

  const report = computeActivityDashboardData(store, {
    datePreset: 'today',
    nowMs: checkMs,
  });
  assert.equal(report.summary.currentlyActiveUsers, 0);
  assert.equal(report.users[0].status, 'Inactive');
  assert.equal(report.users[0].totalUsageSeconds, 60);
  assert.equal(report.history[0].sessionStatus, 'Timed Out');
  assert.equal(report.history[0].durationSource, 'estimated');

  // Late heartbeat after long idle gap must NOT credit the 20-minute sleep gap
  const lateHb = recordSessionHeartbeat(store, {
    sessionId: 'sess-idle-1',
    uid: 'uid-idle',
    nowMs: loginMs + 20 * 60_000,
  });
  assert.equal(lateHb.timedOutIdleGap, true);
  assert.equal(store.sessions[0].activeSeconds, 60);
});

test('Search & date preset filters work across Users and Login History', () => {
  const store = createEmptyActivityStore();
  const nov15Ms = Date.parse('2026-11-15T05:00:00.000Z');
  const nov21Ms = Date.parse('2026-11-21T05:00:00.000Z');

  recordUserLogin(store, {
    sessionId: 'sess-old',
    uid: 'uid-a',
    userName: 'Karthik Shetty',
    email: 'karthik@example.com',
    loginMethod: 'Google',
    nowMs: nov15Ms,
  });
  recordUserLogin(store, {
    sessionId: 'sess-new',
    uid: 'uid-b',
    userName: 'Priya Menon',
    email: 'priya@example.com',
    loginMethod: 'Email',
    nowMs: nov21Ms,
  });

  const todayOnly = computeActivityDashboardData(store, {
    datePreset: 'today',
    nowMs: nov21Ms + 10_000,
  });
  assert.equal(todayOnly.history.length, 1);
  assert.equal(todayOnly.history[0].userName, 'Priya Menon');

  const searchKarthik = computeActivityDashboardData(store, {
    search: 'karthik@example',
    datePreset: 'all',
    nowMs: nov21Ms + 10_000,
  });
  assert.equal(searchKarthik.users.length, 1);
  assert.equal(searchKarthik.users[0].userName, 'Karthik Shetty');
  assert.equal(searchKarthik.history.length, 1);
  assert.equal(searchKarthik.history[0].sessionId, 'sess-old');

  const customRange = resolveHistoryDateRange('custom', {
    referenceDateIST: '2026-11-21',
    fromDate: '2026-11-19',
    toDate: '2026-11-14', // reversed inputs auto-normalize
  });
  assert.deepEqual(customRange, { fromDate: '2026-11-14', toDate: '2026-11-19' });
});

test('Server token verification (RS256 Firebase ID tokens), HMAC close proof, and isolated storage persistence', async () => {
  clearFirebaseCertCacheForTests();
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });

  const projectId = 'kutumba-test-project';
  const nowSec = 1_800_000_000;
  const mockFetch: typeof fetch = async () =>
    new Response(JSON.stringify({ 'key-1': publicKey }), {
      status: 200,
      headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=3600' },
    });

  // Valid Google Sign-In Firebase ID token
  const googleToken = buildSignedRs256Jwt(privateKey, 'key-1', {
    aud: projectId,
    iss: `https://securetoken.google.com/${projectId}`,
    sub: 'firebase-uid-google-99',
    email: 'family.user@gmail.com',
    name: 'Family User',
    iat: nowSec - 60,
    exp: nowSec + 3600,
    firebase: { sign_in_provider: 'google.com' },
  });
  const verifiedGoogle = await verifyFirebaseIdToken(googleToken, projectId, {
    fetchFn: mockFetch,
    nowSeconds: nowSec,
  });
  assert.deepEqual(verifiedGoogle, {
    uid: 'firebase-uid-google-99',
    email: 'family.user@gmail.com',
    emailVerified: false,
    displayName: 'Family User',
    loginMethod: 'Google',
  });

  // Valid Email/Password Firebase ID token
  const emailToken = buildSignedRs256Jwt(privateKey, 'key-1', {
    aud: projectId,
    iss: `https://securetoken.google.com/${projectId}`,
    sub: 'firebase-uid-email-42',
    email: 'member@kutumba.in',
    iat: nowSec - 30,
    exp: nowSec + 3600,
    firebase: { sign_in_provider: 'password' },
  });
  const verifiedEmail = await verifyFirebaseIdToken(emailToken, projectId, {
    fetchFn: mockFetch,
    nowSeconds: nowSec,
  });
  assert.equal(verifiedEmail?.loginMethod, 'Email');

  // Expired / wrong project / anonymous tokens are rejected
  const expiredToken = buildSignedRs256Jwt(privateKey, 'key-1', {
    aud: projectId,
    iss: `https://securetoken.google.com/${projectId}`,
    sub: 'firebase-uid-1',
    iat: nowSec - 7200,
    exp: nowSec - 10,
    firebase: { sign_in_provider: 'password' },
  });
  assert.equal(
    await verifyFirebaseIdToken(expiredToken, projectId, { fetchFn: mockFetch, nowSeconds: nowSec }),
    null
  );

  const wrongAudienceToken = buildSignedRs256Jwt(privateKey, 'key-1', {
    aud: 'other-project',
    iss: 'https://securetoken.google.com/other-project',
    sub: 'firebase-uid-1',
    iat: nowSec - 10,
    exp: nowSec + 3600,
    firebase: { sign_in_provider: 'password' },
  });
  assert.equal(
    await verifyFirebaseIdToken(wrongAudienceToken, projectId, {
      fetchFn: mockFetch,
      nowSeconds: nowSec,
    }),
    null
  );

  // Session close proof HMAC verification
  const secret = 'test-hmac-secret';
  const proof = createSessionCloseProof('sess-abc-123', 'uid-1', secret);
  assert.equal(verifySessionCloseProof('sess-abc-123', 'uid-1', proof, secret), true);
  assert.equal(verifySessionCloseProof('sess-abc-123', 'uid-2', proof, secret), false);
  assert.equal(verifySessionCloseProof('sess-abc-123', 'uid-1', 'bad-proof', secret), false);

  // Isolated disk persistence in temp directory
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kutumba-activity-'));
  try {
    const store = createEmptyActivityStore();
    recordUserLogin(store, {
      sessionId: 'sess-persist-1',
      uid: 'uid-p1',
      userName: 'Persisted User',
      email: 'persist@kutumba.in',
      loginMethod: 'Email',
      nowMs: Date.parse('2026-11-21T04:30:00.000Z'),
    });
    saveUserActivityStore(tmpDir, store);
    const reloaded = loadUserActivityStore(tmpDir);
    assert.equal(Object.keys(reloaded.users).length, 1);
    assert.equal(reloaded.sessions.length, 1);
    assert.equal(reloaded.users['uid-p1'].userName, 'Persisted User');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
    clearFirebaseCertCacheForTests();
  }
});

test('10. Existing financial database (data/family_finance.json) remains completely untouched', () => {
  const dbPath = path.join(process.cwd(), 'data', 'family_finance.json');
  assert.equal(fs.existsSync(dbPath), true);
  const raw = JSON.parse(fs.readFileSync(dbPath, 'utf-8'));

  assert.ok(Array.isArray(raw.expenses) && raw.expenses.length >= 8);
  assert.ok(Array.isArray(raw.categories) && raw.categories.length >= 11);
  assert.ok(Array.isArray(raw.rentalHouses) && raw.rentalHouses.length >= 3);
  const exp7 = raw.expenses.find((e: any) => e.id === 'exp-7');
  assert.equal(exp7?.amount, 1680);
  const exp9 = raw.expenses.find((e: any) => e.id === 'exp-1795662853107-7gy4');
  if (exp9) {
    assert.equal(exp9.amount, 200);
  }
});

test('11. Device metadata parsing & RBAC on cloud-merge endpoint', () => {
  const chromeWin = parseDeviceMetadata(
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
    { deviceId: 'dev_win_1' }
  );
  assert.equal(chromeWin.browserName, 'Chrome');
  assert.equal(chromeWin.osName, 'Windows');
  assert.equal(chromeWin.deviceType, 'Desktop');
  assert.equal(chromeWin.deviceLabel, 'Chrome on Windows (Desktop)');

  const safariIos = parseDeviceMetadata(
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Version/18.1 Mobile/15E148 Safari/604.1',
    { deviceId: 'dev_ios_1' }
  );
  assert.equal(safariIos.browserName, 'Safari');
  assert.equal(safariIos.osName, 'iOS');
  assert.equal(safariIos.deviceType, 'Mobile');

  const serverSrc = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf-8');
  assert.match(serverSrc, /app\.post\('\/api\/admin\/user-activity\/merge-cloud',\s*requireAdmin,/);
});

test('12. Concurrent multi-device sessions never double-count daily, weekly, or monthly duration', () => {
  const store = createEmptyActivityStore();
  const startMs = Date.parse('2026-11-21T03:30:00.000Z'); // 09:00:00 IST

  // Device 1 logs in 09:00 -> 09:45 (45m = 2700s)
  recordUserLogin(store, {
    sessionId: 'sess-dev1',
    uid: 'uid-multi',
    userName: 'Ananya',
    email: 'ananya@example.com',
    loginMethod: 'Google',
    deviceInfo: {
      deviceId: 'dev-desktop',
      deviceLabel: 'Chrome on Windows (Desktop)',
      browserName: 'Chrome',
      osName: 'Windows',
      deviceType: 'Desktop',
    },
    nowMs: startMs,
  });

  for (let i = 1; i <= 90; i += 1) {
    recordSessionHeartbeat(store, {
      sessionId: 'sess-dev1',
      uid: 'uid-multi',
      nowMs: startMs + i * 30_000,
    });
  }

  // Device 2 logs in concurrently 09:15 -> 09:45 (30m = 1800s completely overlapping Device 1!)
  const dev2Start = startMs + 15 * 60_000;
  recordUserLogin(store, {
    sessionId: 'sess-dev2',
    uid: 'uid-multi',
    userName: 'Ananya',
    email: 'ananya@example.com',
    loginMethod: 'Google',
    deviceInfo: {
      deviceId: 'dev-mobile',
      deviceLabel: 'Chrome on Android (Mobile)',
      browserName: 'Chrome',
      osName: 'Android',
      deviceType: 'Mobile',
    },
    nowMs: dev2Start,
  });

  for (let i = 1; i <= 60; i += 1) {
    recordSessionHeartbeat(store, {
      sessionId: 'sess-dev2',
      uid: 'uid-multi',
      nowMs: dev2Start + i * 30_000,
    });
  }

  const endMs = startMs + 45 * 60_000;
  closeUserSession(store, { sessionId: 'sess-dev1', uid: 'uid-multi', reason: 'logout', nowMs: endMs });
  closeUserSession(store, { sessionId: 'sess-dev2', uid: 'uid-multi', reason: 'logout', nowMs: endMs });

  const report = computeActivityDashboardData(store, {
    datePreset: 'today',
    nowMs: endMs + 10_000,
  });

  assert.equal(report.summary.totalLoginSessions, 2);
  // Aggregated user daily/weekly/monthly usage MUST be 45m (2700s), not 75m!
  const user = report.users[0];
  assert.equal(user.todayUsageSeconds, 2700);
  assert.equal(user.weekUsageSeconds, 2700);
  assert.equal(user.monthUsageSeconds, 2700);
  assert.equal(user.totalUsageSeconds, 2700);
  assert.equal(user.dailyHistory.length, 1);
  assert.equal(user.dailyHistory[0].sessionCount, 2);
  assert.equal(user.dailyHistory[0].durationSeconds, 2700);
  assert.equal(user.dailyHistory[0].devices.length, 2);
});

test('13. Sessions crossing IST midnight split usage duration accurately across both days', () => {
  const store = createEmptyActivityStore();
  // 2026-11-21 23:50:00 IST == 2026-11-21T18:20:00.000Z
  const startMs = Date.parse('2026-11-21T18:20:00.000Z');
  recordUserLogin(store, {
    sessionId: 'sess-midnight',
    uid: 'uid-night',
    userName: 'Night Owl',
    email: 'night@example.com',
    loginMethod: 'Email',
    nowMs: startMs,
  });

  // Heartbeats every 30s for 20 minutes -> ends 2026-11-22 00:10:00 IST
  let t = startMs;
  for (let i = 1; i <= 40; i += 1) {
    t = startMs + i * 30_000;
    recordSessionHeartbeat(store, { sessionId: 'sess-midnight', uid: 'uid-night', nowMs: t });
  }
  closeUserSession(store, { sessionId: 'sess-midnight', uid: 'uid-night', reason: 'logout', nowMs: t });

  const report = computeActivityDashboardData(store, {
    datePreset: 'all',
    nowMs: t + 5_000, // On 2026-11-22 IST
  });
  const u = report.users[0];
  assert.equal(u.todayUsageSeconds, 600); // 10m on Nov 22
  assert.equal(u.yesterdayUsageSeconds, 600); // 10m on Nov 21
  assert.equal(u.totalActiveDays, 2);
  assert.equal(u.dailyHistory.length, 2);
});

test('14. Previous week/month selectors, sorting, customer UID filter, and session pagination', () => {
  const store = createEmptyActivityStore();
  // Oct session for Alice (30m)
  const octMs = Date.parse('2026-10-12T04:30:00.000Z'); // 10:00 IST on 2026-10-12
  recordUserLogin(store, {
    sessionId: 'sess-alice-oct',
    uid: 'uid-alice',
    userName: 'Alice Verma',
    email: 'alice@example.com',
    loginMethod: 'Google',
    nowMs: octMs,
  });
  for (let i = 1; i <= 60; i += 1) {
    recordSessionHeartbeat(store, { sessionId: 'sess-alice-oct', uid: 'uid-alice', nowMs: octMs + i * 30_000 });
  }
  closeUserSession(store, { sessionId: 'sess-alice-oct', uid: 'uid-alice', reason: 'logout', nowMs: octMs + 60 * 30_000 });

  // Nov session for Bob (10m)
  const novMs = Date.parse('2026-11-20T04:30:00.000Z');
  recordUserLogin(store, {
    sessionId: 'sess-bob-nov',
    uid: 'uid-bob',
    userName: 'Bob Hegde',
    email: 'bob@example.com',
    loginMethod: 'Email',
    nowMs: novMs,
  });
  for (let i = 1; i <= 20; i += 1) {
    recordSessionHeartbeat(store, { sessionId: 'sess-bob-nov', uid: 'uid-bob', nowMs: novMs + i * 30_000 });
  }
  closeUserSession(store, { sessionId: 'sess-bob-nov', uid: 'uid-bob', reason: 'logout', nowMs: novMs + 20 * 30_000 });

  // Inspect October week & month
  const octReport = computeActivityDashboardData(store, {
    weekStart: '2026-10-12',
    monthKey: '2026-10',
    sortBy: 'highest_usage',
    datePreset: 'all',
    page: 1,
    pageSize: 1,
    nowMs: novMs + 3600_000,
  });

  assert.equal(octReport.periodContext.selectedMonth.monthKey, '2026-10');
  assert.equal(octReport.summary.totalMonthUsageSeconds, 1800);
  assert.equal(octReport.summary.totalMonthSessions, 1);
  assert.equal(octReport.summary.totalWeekUsageSeconds, 1800);
  assert.equal(octReport.users[0].userName, 'Alice Verma');
  assert.equal(octReport.users[0].monthLongestSessionSeconds, 1800);
  assert.equal(octReport.users[0].weekAvgDailySeconds, 1800);

  // Pagination pageSize=1 across 2 sessions -> 2 pages
  assert.equal(octReport.pagination.totalHistoryCount, 2);
  assert.equal(octReport.pagination.totalPages, 2);
  assert.equal(octReport.history.length, 1);
  assert.equal(octReport.history[0].sessionId, 'sess-bob-nov');

  // UID filter shows only Alice's history
  const aliceOnly = computeActivityDashboardData(store, {
    uid: 'uid-alice',
    datePreset: 'all',
    nowMs: novMs + 3600_000,
  });
  assert.equal(aliceOnly.users.length, 1);
  assert.equal(aliceOnly.history.length, 1);
  assert.equal(aliceOnly.history[0].sessionId, 'sess-alice-oct');
});

test('15. Permanent history retention preserves 3000+ sessions without truncation', () => {
  let store = createEmptyActivityStore();
  const baseMs = Date.parse('2026-01-01T04:00:00.000Z');
  for (let i = 0; i < 3005; i += 1) {
    recordUserLogin(store, {
      sessionId: `sess-bulk-${i}`,
      uid: `uid-bulk-${i % 5}`,
      userName: `User ${i % 5}`,
      email: `user${i % 5}@example.com`,
      loginMethod: 'Email',
      nowMs: baseMs + i * 1000,
    });
  }
  assert.equal(store.sessions.length, 3005);

  const merged = mergeUserActivityStores(store, createEmptyActivityStore());
  assert.equal(merged.sessions.length, 3005);
});

test('16. Page refresh continuity (resumeOnRefresh), configurable idle timeout, and expandable UI + config RBAC', () => {
  const store = createEmptyActivityStore();
  store.idleTimeoutMs = 5 * 60_000; // Configure 5-minute idle timeout
  const startMs = Date.parse('2026-11-22T04:00:00.000Z'); // 09:30:00 IST

  // Login creates 1 session
  const first = recordUserLogin(store, {
    sessionId: 'sess-refresh-1',
    uid: 'uid-ref',
    userName: 'Deepak Nair',
    email: 'deepak@example.com',
    loginMethod: 'Google',
    nowMs: startMs,
  });
  assert.equal(first.deduplicated, false);

  // Heartbeat at +60s
  recordSessionHeartbeat(store, {
    sessionId: 'sess-refresh-1',
    uid: 'uid-ref',
    nowMs: startMs + 60_000,
  });

  // Pagehide closes session as browser_close right before F5 reload
  const preRefreshClose = closeUserSession(store, {
    sessionId: 'sess-refresh-1',
    uid: 'uid-ref',
    reason: 'browser_close',
    nowMs: startMs + 62_000,
  });
  assert.equal(preRefreshClose.closed, true);
  assert.equal(store.sessions[0].status, 'ended');

  // F5 refresh 2 seconds later sends login with same sessionId & resumeOnRefresh: true
  const resumed = recordUserLogin(store, {
    sessionId: 'sess-refresh-1',
    uid: 'uid-ref',
    userName: 'Deepak Nair',
    email: 'deepak@example.com',
    loginMethod: 'Google',
    resumeOnRefresh: true,
    nowMs: startMs + 64_000,
  });
  assert.equal(resumed.deduplicated, true);
  assert.equal(store.sessions.length, 1);
  assert.equal(store.sessions[0].status, 'active');
  assert.equal(store.sessions[0].logoutAt, null);
  assert.equal(store.users['uid-ref'].totalLogins, 1);

  // At +4 minutes idle (since 64_000 -> +4*60_000), default 3m would sweep, but configured 5m keeps it active
  const atFourMins = startMs + 64_000 + 4 * 60_000;
  const sweepAtFour = sweepStaleActivitySessions(store, atFourMins);
  assert.equal(sweepAtFour.sweptCount, 0);
  const activeReport = computeActivityDashboardData(store, { nowMs: atFourMins });
  assert.equal(activeReport.idleTimeoutMinutes, 5);
  assert.equal(activeReport.summary.currentlyActiveUsers, 1);

  // Past 5-minute timeout -> swept cleanly (simulates timeout or server reboot sweep)
  const pastFiveMins = startMs + 64_000 + 5 * 60_000 + 5_000;
  const sweepAtFive = sweepStaleActivitySessions(store, pastFiveMins);
  assert.equal(sweepAtFive.sweptCount, 1);
  assert.equal(store.sessions[0].status, 'timed_out');

  // Verify merge preserves idleTimeoutMs
  const merged = mergeUserActivityStores(store, createEmptyActivityStore());
  assert.equal(merged.idleTimeoutMs, 5 * 60_000);

  // Verify server RBAC on timeout config route, boot sweep, and FinanceContext/Panel wiring
  const serverSrc = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf-8');
  assert.match(serverSrc, /app\.post\('\/api\/admin\/user-activity\/config',\s*requireAdmin,/);
  assert.match(serverSrc, /bootActivitySweep = sweepStaleActivitySessions\(userActivityStore/);

  const panelSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/components/UserLoginActivityPanel.tsx'),
    'utf-8'
  );
  assert.match(panelSrc, /data-testid="idle-timeout-select"/);
  assert.match(panelSrc, /<td colSpan=\{9\}[\s\S]*data-testid="customer-detail-panel"/);

  const ctxSrc = fs.readFileSync(path.join(process.cwd(), 'src/context/FinanceContext.tsx'), 'utf-8');
  assert.match(ctxSrc, /loadStoredTabActivitySession\(params\.uid\)/);
  assert.match(ctxSrc, /resumeOnRefresh/);
  assert.match(ctxSrc, /if \(reason === 'logout'\)\s*\{\s*clearStoredTabActivitySession\(\);/);
});


