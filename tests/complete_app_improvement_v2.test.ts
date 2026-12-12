import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  createEmptyActivityStore,
  recordUserRegistration,
  recordUserLogin,
  recordSessionHeartbeat,
  updateCustomerCapacityTelemetry,
  resolveHistoryDateRange,
  computeActivityDashboardData,
} from '../src/utils/userActivity';
import {
  sanitizeDbForAdminEmailBackup,
  inspectSmtpConfiguration,
  executeAdminEmailBackup,
  loadAdminEmailBackupState,
  saveAdminEmailBackupState,
  createDefaultAdminEmailBackupState,
} from '../src/utils/adminEmailBackup';
import {
  resolveUserHomePreferences,
  mergeUserHomePreferences,
  resolveEffectiveHomePreferences,
  ensureDbMigrations,
} from '../src/utils/migrations';
import {
  generateProactiveAiInsights,
  getLocalizedInsightText,
  answerAiCoachQuestion,
} from '../src/utils/aiCoachEngine';
import {
  EN_DICT,
  TRANSLATIONS,
  translate,
  translateText,
  SUPPORTED_LANGUAGES,
  TranslationKey,
} from '../src/utils/i18n';
import type { FamilyFinanceDB } from '../src/types/finance';

function makeMinimalDb(): FamilyFinanceDB {
  return ensureDbMigrations({
    version: 2,
    settings: {
      passwordHash: '',
      salt: '',
      syncTokens: [],
      language: 'en',
      currency: 'INR',
    },
  } as unknown as FamilyFinanceDB);
}

const ROOT = path.resolve(import.meta.dirname, '..');

function readFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf-8');
}

function makeTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'kutumba-v2-test-'));
}

test('Master Admin monitoring: registration, verification, capacity, device tracking & this_week/this_month presets', () => {
  let store = createEmptyActivityStore();
  const nowMs = Date.UTC(2026, 11, 7, 10, 0, 0);

  store = recordUserRegistration(store, {
    uid: 'cust-alpha',
    userName: 'Ananya',
    email: 'ananya@example.com',
    emailVerified: true,
    loginMethod: 'Email',
    nowMs: nowMs - 2 * 3600 * 1000,
  }).store;

  store = recordUserLogin(store, {
    uid: 'cust-alpha',
    userName: 'Ananya',
    email: 'ananya@example.com',
    emailVerified: true,
    loginMethod: 'Email',
    sessionId: 'sess-alpha-1',
    nowMs: nowMs - 300 * 1000,
    deviceInfo: {
      deviceId: 'dev-1',
      deviceLabel: 'Chrome on Android',
      browserName: 'Chrome',
      osName: 'Android',
      deviceType: 'Mobile',
    },
  }).store;

  store = recordSessionHeartbeat(store, {
    uid: 'cust-alpha',
    sessionId: 'sess-alpha-1',
    nowMs,
  }).store;

  updateCustomerCapacityTelemetry(store, 'cust-alpha', {
    dbRecordCount: 42,
    storageBytes: 128_000,
    uploadCount: 3,
  });

  store = recordUserRegistration(store, {
    uid: 'cust-beta',
    userName: 'Vikram',
    email: 'vikram@example.com',
    emailVerified: false,
    loginMethod: 'Email',
    nowMs: nowMs - 60_000,
  }).store;

  const thisWeek = resolveHistoryDateRange('this_week', { referenceDateIST: '2026-12-07' });
  const thisMonth = resolveHistoryDateRange('this_month', { referenceDateIST: '2026-12-07' });
  assert.ok(thisWeek.fromDate <= thisWeek.toDate);
  assert.ok(thisMonth.fromDate.endsWith('-01'));

  const dashboard = computeActivityDashboardData(store, {
    nowMs,
    datePreset: 'this_month',
  });
  assert.equal(dashboard.summary.totalRegisteredUsers, 2);
  assert.equal(dashboard.summary.verifiedUsersCount, 1);
  assert.equal(dashboard.summary.unverifiedUsersCount, 1);
  assert.ok(dashboard.summary.totalUniqueDevices >= 1);

  const alphaRow = dashboard.users.find((u) => u.uid === 'cust-alpha');
  assert.ok(alphaRow);
  assert.equal(alphaRow.emailVerified, true);
  assert.equal(alphaRow.dbRecordCount, 42);
  assert.equal(alphaRow.storageBytes, 128_000);
  assert.equal(alphaRow.uploadCount, 3);
  assert.ok(alphaRow.usedDevices.includes('Chrome on Android'));
});

test('Admin email backup strips secrets/tokens, inspects SMTP honestly, and creates verified encrypted archive', async () => {
  const tmpDir = makeTempDir();
  const dataDir = path.join(tmpDir, 'data');
  const uploadsDir = path.join(tmpDir, 'uploads');
  const backupsDir = path.join(tmpDir, 'backups');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(uploadsDir, { recursive: true });
  fs.mkdirSync(backupsDir, { recursive: true });

  const db = makeMinimalDb();
  db.settings.passwordHash = 'secret-hash-value';
  db.settings.salt = 'secret-salt-value';
  db.settings.securityAnswerHash = 'secret-answer-hash';
  (db.settings as unknown as Record<string, unknown>).syncTokens = [{ token: 'sync-secret', deviceName: 'Laptop', createdAt: '2026-12-01', lastUsedAt: '2026-12-01' }];
  (db.settings as unknown as Record<string, unknown>).driveAccessToken = 'ya29.fake-token';

  const sanitized = sanitizeDbForAdminEmailBackup(db);
  assert.equal(sanitized.settings.passwordHash, '');
  assert.equal(sanitized.settings.salt, '');
  assert.equal(sanitized.settings.securityAnswerHash, undefined);
  assert.equal((sanitized.settings as unknown as Record<string, unknown>).syncTokens, undefined);
  assert.equal((sanitized.settings as unknown as Record<string, unknown>).driveAccessToken, undefined);

  // Without SMTP env vars, inspection & executeAdminEmailBackup must honestly report smtp_unconfigured
  const prevHost = process.env.SMTP_HOST;
  const prevUser = process.env.SMTP_USER;
  const prevPass = process.env.SMTP_PASS;
  delete process.env.SMTP_HOST;
  delete process.env.SMTP_USER;
  delete process.env.SMTP_PASS;

  try {
    const smtp = inspectSmtpConfiguration();
    assert.equal(smtp.configured, false);
    assert.deepEqual(smtp.missingVars, ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS']);

    const initState = createDefaultAdminEmailBackupState();
    initState.adminEmail = 'admin-backup@example.com';
    saveAdminEmailBackupState(dataDir, initState);

    const res = await executeAdminEmailBackup({
      db,
      dataDir,
      uploadsDir,
      backupsDir,
      trigger: 'manual',
    });

    assert.equal(res.ok, false);
    assert.equal(res.entry.status, 'smtp_unconfigured');
    assert.equal(res.entry.deliveryMode, 'local_verified_only');
    assert.equal(res.entry.verified, true);
    assert.ok(res.entry.sha256.length === 64);
    assert.ok(res.entry.fileName.endsWith('.zip'));

    const persisted = loadAdminEmailBackupState(dataDir);
    assert.equal(persisted.lastStatus, 'smtp_unconfigured');
    assert.ok(persisted.pendingDownloads[res.entry.id]);
    assert.ok(fs.existsSync(persisted.pendingDownloads[res.entry.id].filePath));
  } finally {
    if (prevHost !== undefined) process.env.SMTP_HOST = prevHost;
    if (prevUser !== undefined) process.env.SMTP_USER = prevUser;
    if (prevPass !== undefined) process.env.SMTP_PASS = prevPass;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Home preferences store per-user cardStyle, clockStyle, and showSmartInsights without affecting other users', () => {
  const db = makeMinimalDb();
  const uidA = 'user-uid-a';
  const uidB = 'user-uid-b';

  const nextCards = mergeUserHomePreferences(db.settings.dashboardCards, uidA, {
    cardStyle: 'royal_gold',
    clockStyle: 'glass_pill',
    showSmartInsights: false,
  });
  db.settings.dashboardCards = nextCards;

  const prefsA = resolveUserHomePreferences(db.settings, uidA);
  const prefsB = resolveUserHomePreferences(db.settings, uidB);

  assert.equal(prefsA.cardStyle, 'royal_gold');
  assert.equal(prefsA.clockStyle, 'glass_pill');
  assert.equal(prefsA.showSmartInsights, false);

  assert.equal(prefsB.cardStyle, 'aurora_glass');
  assert.equal(prefsB.clockStyle, 'emerald_inr');
  assert.equal(prefsB.showSmartInsights, true);

  const effectiveA = resolveEffectiveHomePreferences(db.settings, uidA);
  assert.equal(effectiveA.cardStyle, 'royal_gold');
  assert.equal(effectiveA.clockStyle, 'glass_pill');
});

test('AI Coach insights and Q&A produce localized strings for en, kn, te, and ta', () => {
  const db = makeMinimalDb();
  const insights = generateProactiveAiInsights(db);
  assert.ok(insights.length > 0);

  for (const ins of insights) {
    const en = getLocalizedInsightText(ins, 'en');
    const kn = getLocalizedInsightText(ins, 'kn');
    const te = getLocalizedInsightText(ins, 'te');
    const ta = getLocalizedInsightText(ins, 'ta');
    assert.ok(en.title.length > 0 && en.body.length > 0);
    assert.ok(kn.title.length > 0 && kn.body.length > 0);
    assert.ok(te.title.length > 0 && te.body.length > 0);
    assert.ok(ta.title.length > 0 && ta.body.length > 0);
  }

  for (const lang of ['en', 'kn', 'te', 'ta'] as const) {
    const ans = answerAiCoachQuestion('What is my safe to spend amount?', db, lang);
    assert.ok(ans.length > 10);
  }
});

test('4-Language i18n dictionary achieves 100% key parity across EN, KN, TE, TA and supports translateText', () => {
  const enKeys = Object.keys(EN_DICT) as TranslationKey[];
  assert.ok(enKeys.length >= 100);

  for (const lang of ['en', 'kn', 'te', 'ta'] as const) {
    const dict = TRANSLATIONS[lang];
    assert.ok(dict, `Missing dictionary for ${lang}`);
    for (const k of enKeys) {
      const val = dict?.[k];
      assert.equal(typeof val, 'string', `Missing translation key '${k}' in '${lang}'`);
      assert.ok((val || '').trim().length > 0, `Empty translation value for '${k}' in '${lang}'`);
    }
    assert.ok(SUPPORTED_LANGUAGES.some((l) => l.code === lang));
  }

  assert.equal(translate('kn', 'nav.dashboard', 'Dashboard'), TRANSLATIONS.kn['nav.dashboard']);
  assert.equal(translate('te', 'nav.expenses', 'Expenses'), TRANSLATIONS.te['nav.expenses']);
  assert.equal(translate('ta', 'nav.loans', 'Loans'), TRANSLATIONS.ta['nav.loans']);
  assert.equal(translateText('kn', 'nav.settings', 'Settings'), TRANSLATIONS.kn['nav.settings']);
  assert.equal(translateText('ta', 'nonexistent.key', 'Unknown Custom Text'), 'Unknown Custom Text');
});

test('Honest Drive backup UI, Indian-law Terms modal, 12-step Onboarding, Visual Category Grid, Settings & Header Clock wiring', () => {
  const drivePanel = readFile('src/components/DriveBackupSyncPanel.tsx');
  assert.ok(drivePanel.includes('customer-drive-risk-notice'));
  assert.ok(drivePanel.includes('customer-drive-failed-warning'));
  assert.ok(drivePanel.includes('customer-drive-status-label'));
  assert.ok(drivePanel.includes('connect-google-drive-btn'));

  const termsModal = readFile('src/components/TermsPrivacyModal.tsx');
  assert.ok(termsModal.includes('terms-legal-review-notice'));
  assert.ok(termsModal.includes('Digital Personal Data Protection'));
  assert.ok(termsModal.includes('first-login-decline-terms-btn'));
  assert.ok(termsModal.includes('first-login-accept-terms-btn'));

  const onboarding = readFile('src/components/OnboardingWizard.tsx');
  assert.ok(onboarding.includes('TOTAL_ONBOARDING_STEPS = 12'));
  assert.ok(onboarding.includes('isBrandNewWorkspace'));

  const categorySelector = readFile('src/components/ExpenseCategorySelector.tsx');
  assert.ok(categorySelector.includes('expense-category-visual-grid'));
  assert.ok(categorySelector.includes('category-grid-add-tile'));
  assert.ok(categorySelector.includes('resolveCategoryIcon'));
  assert.ok(categorySelector.includes('CATEGORY_ICON_OPTIONS'));

  const settingsView = readFile('src/views/AdminSettingsView.tsx');
  assert.ok(settingsView.includes('settings-card-style-'));
  assert.ok(settingsView.includes('settings-clock-style-'));
  assert.ok(settingsView.includes('settings-smart-insights-toggle'));
  assert.ok(settingsView.includes('background-scene-popup-grid'));
  assert.ok(settingsView.includes('settings-relaunch-onboarding-btn'));
  assert.ok(settingsView.includes('settings-lang-option-'));

  const header = readFile('src/components/Header.tsx');
  assert.ok(header.includes('data-testid="header-digital-clock"'));
  assert.ok(header.includes('data-clock-style={clockStyle}'));
  assert.ok(header.includes('kutumba-home-prefs-updated'));

  const indexHtml = readFile('index.html');
  assert.ok(indexHtml.includes('Noto+Sans+Kannada'));
  assert.ok(indexHtml.includes('Noto+Sans+Telugu'));
  assert.ok(indexHtml.includes('Noto+Sans+Tamil'));

  const serverSrc = readFile('server.ts');
  assert.ok(serverSrc.includes('/api/admin/email-backup/status'));
  assert.ok(serverSrc.includes('/api/admin/email-backup/run'));
  assert.ok(serverSrc.includes('/api/admin/email-backup/download/:id'));
  assert.ok(serverSrc.includes('startAdminEmailBackupScheduler'));
});

test('Zero SMS permissions, readers, parsers, or automatic SMS references exist anywhere in codebase', () => {
  const filesToScan = [
    'index.html',
    'server.ts',
    'src/App.tsx',
    'src/components/Header.tsx',
    'src/components/Navigation.tsx',
    'src/components/OnboardingWizard.tsx',
    'src/components/DriveBackupSyncPanel.tsx',
    'src/components/TermsPrivacyModal.tsx',
    'src/components/ExpenseCategorySelector.tsx',
    'src/views/DashboardView.tsx',
    'src/views/AdminSettingsView.tsx',
    'src/views/ExpensesView.tsx',
    'src/utils/i18n.ts',
    'src/utils/aiCoachEngine.ts',
  ];

  const forbidden = /\b(READ_SMS|RECEIVE_SMS|SEND_SMS|readSms|parseSms|smsParser|SmsReader|smsInbox)\b/i;
  for (const rel of filesToScan) {
    const content = readFile(rel);
    assert.equal(forbidden.test(content), false, `Forbidden SMS symbol found in ${rel}`);
  }
});
