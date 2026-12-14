import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  checkUserUsageAccess,
  closeUserSession,
  computeActivityDashboardData,
  createEmptyActivityStore,
  recordMonitoringAuditLog,
  recordSessionHeartbeat,
  recordUserLogin,
  recordUserRegistration,
  setCustomerUsageLimit,
  setGlobalUsageLimits,
} from '../src/utils/userActivity';
import { mergeUserActivityStores } from '../src/services/adminCloudHelpers';
import { buildExcelWorkbookXml, buildSafeCsvContent } from '../src/utils/exportHelpers';

test('Master Admin M portal login entry & strict RBAC isolation checks', () => {
  const appSrc = fs.readFileSync(path.join(process.cwd(), 'src/App.tsx'), 'utf-8');
  const shellSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/MasterAdminShell.tsx'), 'utf-8');
  const panelSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/UserLoginActivityPanel.tsx'), 'utf-8');
  const serverSrc = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf-8');
  const profileModalSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/components/masterAdmin/CustomerUsageProfileModal.tsx'),
    'utf-8'
  );

  // App.tsx keeps M button near Powered by TM Digital and opens verification modal
  assert.match(appSrc, /Powered by TM Digital[\s\S]*data-testid="master-admin-entry-btn"/);
  assert.match(appSrc, /data-testid="master-admin-verify-modal"/);
  assert.match(appSrc, /portal:\s*'master_admin'/);
  assert.match(appSrc, /accountMode === 'admin' && isAdmin && masterAdminActive[\s\S]*<MasterAdminShell \/>/);

  // Existing regression invariant: App.tsx never directly imports UserLoginActivityPanel
  assert.equal(appSrc.includes('UserLoginActivityPanel'), false);

  // MasterAdminShell enforces admin + masterAdminActive gate strictly
  assert.match(shellSrc, /if \(accountMode !== 'admin' \|\| !isAdmin \|\| !masterAdminActive\)\s*\{\s*return null;/);

  // UserLoginActivityPanel preserves required regression checks
  assert.match(panelSrc, /const authorized = accountMode === 'admin' && isAdmin;/);
  assert.match(panelSrc, /if \(!authorized\)\s*\{\s*return null;/);
  assert.match(panelSrc, /data-testid="idle-timeout-select"/);
  assert.match(panelSrc, /<td colSpan=\{9\}[\s\S]*data-testid="customer-detail-panel"/);

  // Server protects limits & branding endpoints with requireAdmin & audits master_admin logins
  assert.match(serverSrc, /app\.post\('\/api\/admin\/user-activity\/limits',\s*requireAdmin,/);
  assert.match(serverSrc, /app\.post\('\/api\/finance\/branding\/logo',\s*requireAdmin,/);
  assert.match(serverSrc, /app\.post\('\/api\/finance\/branding',\s*requireAdmin,/);
  assert.match(serverSrc, /app\.post\('\/api\/finance\/branding\/reset',\s*requireAdmin,/);
  assert.match(serverSrc, /master_admin_login/);
  assert.match(serverSrc, /failed_master_admin_login/);

  // Master Admin portal exposes Logo & Branding Settings tab strictly inside Admin portal
  assert.match(shellSrc, /data-testid="master-admin-tab-branding"/);
  assert.match(shellSrc, /<BrandingSettingsPanel \/>/);

  const brandingPanelSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/components/BrandingSettingsPanel.tsx'),
    'utf-8'
  );
  assert.match(brandingPanelSrc, /if \(accountMode !== 'admin' \|\| !isAdmin\)\s*\{\s*return null;/);

  // Privacy isolation: monitoring & Master Admin UI components never access financial domain arrays
  const combinedMonitoringUi = shellSrc + panelSrc + profileModalSrc + brandingPanelSrc;
  for (const forbidden of ['bankAccounts', 'rentalHouses', 'chittis', 'moneyGiven']) {
    assert.equal(
      combinedMonitoringUi.includes(forbidden),
      false,
      `Monitoring UI must not reference financial field ${forbidden}`
    );
  }
});

test('8 KPI summary cards, Monday-Sunday IST calendar, and real charts compute accurately', () => {
  const store = createEmptyActivityStore();
  // Monday Nov 16, 2026 09:00 IST (03:30 UTC)
  const monMorning = Date.parse('2026-11-16T03:30:00.000Z');
  // Wednesday Nov 18, 2026 10:00 IST (04:30 UTC)
  const wedMorning = Date.parse('2026-11-18T04:30:00.000Z');
  // Current evaluation: Sunday Nov 22, 2026 18:00 IST (12:30 UTC)
  const sunEvening = Date.parse('2026-11-22T12:30:00.000Z');

  // User 1: active today (Sunday Nov 22) for 30 mins
  recordUserRegistration(store, {
    uid: 'cust-1',
    userName: 'Priya Nair',
    email: 'priya@example.com',
    loginMethod: 'Google',
    nowMs: monMorning,
  });
  const s1 = recordUserLogin(store, {
    sessionId: 'sess-priya-1',
    uid: 'cust-1',
    userName: 'Priya Nair',
    email: 'priya@example.com',
    loginMethod: 'Google',
    nowMs: sunEvening - 45 * 60_000,
    deviceInfo: { deviceLabel: 'Chrome on Windows', deviceType: 'Desktop' },
  });
  for (let i = 1; i <= 30; i++) {
    recordSessionHeartbeat(store, {
      uid: 'cust-1',
      sessionId: s1.session.sessionId,
      nowMs: sunEvening - (45 - i) * 60_000,
    });
  }
  closeUserSession(store, {
    uid: 'cust-1',
    sessionId: s1.session.sessionId,
    reason: 'logout',
    nowMs: sunEvening - 15 * 60_000,
  });

  // User 2: logged in on Wednesday Nov 18
  recordUserRegistration(store, {
    uid: 'cust-2',
    userName: 'Karthik Gowda',
    email: 'karthik@example.com',
    loginMethod: 'Email',
    nowMs: monMorning,
  });
  const s2 = recordUserLogin(store, {
    sessionId: 'sess-karthik-1',
    uid: 'cust-2',
    userName: 'Karthik Gowda',
    email: 'karthik@example.com',
    loginMethod: 'Email',
    nowMs: wedMorning,
  });
  recordSessionHeartbeat(store, {
    uid: 'cust-2',
    sessionId: s2.session.sessionId,
    nowMs: wedMorning + 60_000,
  });
  closeUserSession(store, {
    uid: 'cust-2',
    sessionId: s2.session.sessionId,
    reason: 'logout',
    nowMs: wedMorning + 120_000,
  });

  // User 3: registered 10 days ago, never logged in -> notLoggedInRecently
  recordUserRegistration(store, {
    uid: 'cust-3',
    userName: 'Meera Shetty',
    email: 'meera@example.com',
    loginMethod: 'Email',
    nowMs: sunEvening - 10 * 86_400_000,
  });

  const dashboard = computeActivityDashboardData(store, {
    nowMs: sunEvening,
    weekStart: '2026-11-16', // Monday
    monthKey: '2026-11',
    yearKey: '2026',
    calendarMode: 'week',
  });

  assert.equal(dashboard.summary.totalRegisteredUsers, 3);
  assert.equal(dashboard.summary.totalLoginUsers, 2);
  assert.equal(dashboard.summary.todaysActiveCustomers, 1);
  assert.equal(dashboard.summary.todaysLogins, 1);
  assert.equal(dashboard.summary.notLoggedInRecentlyUsers, 1);

  // Calendar Monday-Sunday check
  assert.equal(dashboard.calendarData.weekDays.length, 7);
  assert.equal(dashboard.calendarData.weekDays[0].weekdayShort, 'Mon');
  assert.equal(dashboard.calendarData.weekDays[2].dateIST, '2026-11-18');
  assert.equal(dashboard.calendarData.weekDays[2].uniqueActiveUsersCount, 1);
  assert.equal(dashboard.calendarData.weekDays[6].weekdayShort, 'Sun');
  assert.equal(dashboard.calendarData.weekDays[6].dateIST, '2026-11-22');
  assert.equal(dashboard.calendarData.weekDays[6].uniqueActiveUsersCount, 1);

  // Charts populated from real recorded data
  assert.equal(dashboard.charts.dailyTrend.length, 14);
  assert.equal(dashboard.charts.weeklyWeekdays.length, 7);
  assert.equal(dashboard.charts.monthlyTrend.length, 12);
  const novChart = dashboard.charts.monthlyTrend.find((m) => m.monthKey === '2026-11');
  assert.ok(novChart);
  assert.equal(novChart.uniqueUsers, 2);
});

test('Usage limits: non-blocking by default, near/reached statuses, and explicit enforcement when enabled', () => {
  const store = createEmptyActivityStore();
  const baseMs = Date.parse('2026-11-22T06:00:00.000Z'); // 11:30 AM IST

  recordUserRegistration(store, {
    uid: 'cust-limit',
    userName: 'Suresh Babu',
    email: 'suresh@example.com',
    loginMethod: 'Email',
    nowMs: baseMs,
  });

  const sess = recordUserLogin(store, {
    sessionId: 'sess-limit-1',
    uid: 'cust-limit',
    userName: 'Suresh Babu',
    email: 'suresh@example.com',
    loginMethod: 'Email',
    nowMs: baseMs,
  });
  for (let i = 1; i <= 50; i++) {
    recordSessionHeartbeat(store, {
      uid: 'cust-limit',
      sessionId: sess.session.sessionId,
      nowMs: baseMs + i * 60_000,
    });
  }

  // Global limit: 60 mins/day at 80% threshold -> 50/60 = 83% -> Near limit
  setGlobalUsageLimits(
    store,
    {
      defaultDailyMinutes: 60,
      defaultWeeklyMinutes: 300,
      defaultMonthlyMinutes: 1200,
      nearLimitThresholdPercent: 80,
    },
    'Admin'
  );

  let evalRes = checkUserUsageAccess(store, 'cust-limit', baseMs + 50 * 60_000);
  assert.equal(evalRes.limitStatus, 'Near limit');
  assert.equal(evalRes.isBlocked, false);

  // Add 12 more minutes (total 62 mins > 60 mins daily limit)
  for (let i = 51; i <= 62; i++) {
    recordSessionHeartbeat(store, {
      uid: 'cust-limit',
      sessionId: sess.session.sessionId,
      nowMs: baseMs + i * 60_000,
    });
  }

  // Still non-blocking by default (restrictOnLimitReached: false)
  evalRes = checkUserUsageAccess(store, 'cust-limit', baseMs + 62 * 60_000);
  assert.equal(evalRes.limitStatus, 'Limit reached');
  assert.equal(evalRes.restrictOnLimitReached, false);
  assert.equal(evalRes.isBlocked, false);
  assert.ok(evalRes.exceededPeriods.includes('daily'));

  // Admin explicitly sets individual customer limit WITH restrictOnLimitReached: true
  setCustomerUsageLimit(
    store,
    'cust-limit',
    {
      dailyMinutes: 45,
      restrictOnLimitReached: true,
      note: 'Trial quota',
    },
    'Admin'
  );

  const restricted = checkUserUsageAccess(store, 'cust-limit', baseMs + 63 * 60_000);
  assert.equal(restricted.limitStatus, 'Limit reached');
  assert.equal(restricted.isBlocked, true);
  assert.ok(restricted.exceededPeriods.includes('daily'));

  // Audit log recorded limit updates
  assert.ok((store.monitoringAuditLogs || []).some((l) => l.action === 'limit_updated'));
});

test('Pagination, CSV/Excel exports, and Firestore merge retain usageLimits & audit logs', () => {
  const store = createEmptyActivityStore();
  const baseMs = Date.parse('2026-11-22T05:00:00.000Z');

  for (let i = 1; i <= 15; i++) {
    recordUserRegistration(store, {
      uid: `u-${i}`,
      userName: `Customer ${String(i).padStart(2, '0')}`,
      email: `cust${i}@example.com`,
      loginMethod: 'Email',
      nowMs: baseMs + i * 1000,
    });
  }

  setGlobalUsageLimits(store, { defaultDailyMinutes: 90 }, 'Admin');
  recordMonitoringAuditLog(store, {
    action: 'master_admin_login',
    actor: 'Master Admin Portal',
    details: 'Signed in via M portal',
    timestamp: new Date(baseMs + 5000).toISOString(),
  });

  const page2 = computeActivityDashboardData(store, {
    nowMs: baseMs + 10_000,
    sortBy: 'name',
    userPage: 2,
    userPageSize: 10,
  });

  assert.equal(page2.userPagination.totalUsersCount, 15);
  assert.equal(page2.userPagination.totalPages, 2);
  assert.equal(page2.userPagination.page, 2);
  assert.equal(page2.users.length, 5);
  assert.equal(page2.monitoringAuditLogs[0].action, 'master_admin_login');

  // Merge preserves usageLimits and audit logs
  const merged = mergeUserActivityStores(store, createEmptyActivityStore());
  assert.equal(merged.usageLimits?.defaultDailyMinutes, 90);
  assert.ok((merged.monitoringAuditLogs || []).length >= 2);

  // Safe CSV & Excel Workbook exports sanitize formulas and preserve headers
  const csv = buildSafeCsvContent(
    ['Customer Name', 'Status', 'Today Usage'],
    [['=CMD()', 'Active', '15m 00s']]
  );
  assert.ok(csv.includes(`"'=CMD()"`));
  const xls = buildExcelWorkbookXml([
    {
      name: 'Customers Usage',
      headers: ['Customer', 'Minutes'],
      rows: [['Customer 01', 15]],
    },
  ]);
  assert.ok(xls.includes('<Worksheet ss:Name="Customers Usage">'));
  assert.ok(xls.includes('<Data ss:Type="Number">15</Data>'));
});
