import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { formatISTDigitalClockParts } from '../src/utils/dateIST';
import {
  BACKGROUND_SCENES,
  getSceneStorageKey,
  getThemeStorageKey,
  normalizeBackgroundScene,
} from '../src/hooks/useTheme';

const rootDir = process.cwd();

test('Stage 4 Digital Clock helper produces IST hours, minutes, seconds, period, and date label', () => {
  const sampleDate = new Date('2026-12-06T09:15:42.000Z'); // 14:45:42 IST (02:45:42 PM)
  const parts = formatISTDigitalClockParts(sampleDate);
  assert.equal(parts.hours, '02');
  assert.equal(parts.minutes, '45');
  assert.equal(parts.seconds, '42');
  assert.equal(parts.period, 'PM');
  assert.equal(parts.isoDate, '2026-12-06');
  assert.ok(parts.dateLabel.includes('Dec'));
  assert.ok(parts.dateLabel.includes('2026'));
});

test('Stage 4 Background Scenes catalog and user storage key helpers are valid and fallback safely', () => {
  assert.equal(BACKGROUND_SCENES.length, 4);
  const ids = BACKGROUND_SCENES.map((s) => s.id);
  assert.deepEqual(ids, ['pearl_aurora', 'emerald_silk', 'midnight_gold', 'sapphire_mist']);

  assert.equal(normalizeBackgroundScene('emerald_silk'), 'emerald_silk');
  assert.equal(normalizeBackgroundScene('invalid-scene'), 'pearl_aurora');
  assert.equal(normalizeBackgroundScene(undefined), 'pearl_aurora');

  assert.equal(getThemeStorageKey('uid-123'), 'kutumba_theme_uid-123');
  assert.equal(getSceneStorageKey('uid-123'), 'kutumba_bg_scene_uid-123');
});

test('Stage 4 Header has IST Digital Clock, date-picker in clock, no duplicate calendar shortcut or wide month bar, and syncs theme', () => {
  const headerTsx = fs.readFileSync(path.join(rootDir, 'src', 'components', 'Header.tsx'), 'utf8');
  assert.ok(headerTsx.includes('header-digital-clock'));
  assert.ok(headerTsx.includes('formatISTDigitalClockParts'));
  assert.equal(headerTsx.includes('calendar-trigger'), false);
  assert.ok(headerTsx.includes('header-date-picker-btn'));
  assert.ok(headerTsx.includes('<CalendarDateModal'));
  assert.ok(headerTsx.includes('saveOnboardingState'));
  assert.equal(headerTsx.includes('active-date-badge'), false);
  assert.equal(headerTsx.includes('shiftMonth('), false);
});

test('Stage 4 Home Dashboard supports Available Balance breakdown, direct module navigation, honest empty card states, and compact icon Quick Actions', () => {
  const dashTsx = fs.readFileSync(path.join(rootDir, 'src', 'views', 'DashboardView.tsx'), 'utf8');
  assert.ok(dashTsx.includes('onClick={openAvailableBalanceModal}'));
  assert.ok(dashTsx.includes("onNavigateTo('bankAccounts', 'banks')"));
  assert.ok(dashTsx.includes("onNavigateTo('bankAccounts', 'cash')"));
  assert.ok(dashTsx.includes("onNavigateTo('credits')"));
  assert.ok(dashTsx.includes("onNavigateTo('expenses')"));

  // Honest empty-card states
  assert.ok(dashTsx.includes('emptyLabel="Set Budget"'));
  assert.ok(dashTsx.includes('financialOverview.upcomingBillsCount <= 0'));

  // Compact Quick Action icons (Calendar opens from clickable Header clock date)
  const headerTsx = fs.readFileSync(path.join(rootDir, 'src', 'components', 'Header.tsx'), 'utf8');
  assert.ok(headerTsx.includes('header-date-picker-btn'));
  assert.ok(dashTsx.includes('quick-action-performance-btn'));
  assert.ok(dashTsx.includes('quick-action-refer-btn'));
  assert.ok(dashTsx.includes('quick-action-transfer-btn'));
  assert.ok(dashTsx.includes('quick-action-add-btn'));
  assert.ok(dashTsx.includes('workspace-performance-modal-body'));

  // Refer a Friend Gmail + WhatsApp + Email + Copy + Device Share
  const referTsx = fs.readFileSync(
    path.join(rootDir, 'src', 'components', 'ReferFriendModal.tsx'),
    'utf8'
  );
  assert.ok(referTsx.includes('refer-whatsapp-link'));
  assert.ok(referTsx.includes('refer-gmail-link'));
  assert.ok(referTsx.includes('refer-email-link'));
  assert.ok(referTsx.includes('refer-copy-btn'));
  assert.ok(referTsx.includes('refer-native-share-btn'));
});

test('Stage 4 Customer Settings contains only the 6 required sections while preserving Admin Portal', () => {
  const adminTsx = fs.readFileSync(path.join(rootDir, 'src', 'views', 'AdminSettingsView.tsx'), 'utf8');
  const customerBranchStart = adminTsx.indexOf("if ((accountMode as string) === 'firebase_user')");
  const adminReturnStart = adminTsx.indexOf('  return (\n    <div className="space-y-6">', customerBranchStart);
  assert.ok(customerBranchStart > 0);
  assert.ok(adminReturnStart > customerBranchStart);

  const customerBlock = adminTsx.slice(customerBranchStart, adminReturnStart);
  assert.ok(customerBlock.includes('customer-settings-view'));
  assert.ok(customerBlock.includes('settings-language-popup-btn'));
  assert.ok(customerBlock.includes('language-selection-popup'));
  assert.ok(customerBlock.includes('settings-theme-popup-btn'));
  assert.ok(customerBlock.includes('theme-selection-popup'));
  assert.ok(customerBlock.includes('settings-theme-toggle-btn'));
  assert.ok(customerBlock.includes('settings-scene-selector'));
  assert.ok(customerBlock.includes('settings-clock-popup-btn'));
  assert.ok(customerBlock.includes('clock-design-popup'));
  assert.ok(customerBlock.includes('settings-drive-expand-btn'));
  assert.ok(customerBlock.includes('<DriveBackupSyncPanel customerSimplified />'));
  assert.ok(customerBlock.includes('customer-settings-privacy-card'));
  assert.ok(customerBlock.includes('settings-logout-btn'));
  assert.equal(customerBlock.includes('settings-terms-btn'), false);
  assert.equal(customerBlock.includes('customer-settings-about-card'), false);
  assert.equal(customerBlock.includes('<TermsPrivacyModal'), false);

  // Ensure restricted admin/debug panels are not rendered in the simplified customer view
  assert.equal(customerBlock.includes('BrandingSettingsPanel'), false);
  assert.equal(customerBlock.includes('UserLoginActivityPanel'), false);
  assert.equal(customerBlock.includes('Audit Trail'), false);
  assert.equal(customerBlock.includes('Firebase Verification'), false);

  // Admin portal below must remain completely preserved
  const adminBlock = adminTsx.slice(adminReturnStart);
  assert.ok(adminBlock.includes('BrandingSettingsPanel'));
  assert.ok(adminBlock.includes('UserLoginActivityPanel'));
  assert.ok(adminBlock.includes('Audit Trail'));

  // DriveBackupSyncPanel simplified mode must omit Download buttons & cloud vault tables
  const driveTsx = fs.readFileSync(
    path.join(rootDir, 'src', 'components', 'DriveBackupSyncPanel.tsx'),
    'utf8'
  );
  const simpleDriveStart = driveTsx.indexOf('if (customerSimplified && isFirebaseUser)');
  const simpleDriveEnd = driveTsx.indexOf('return (', simpleDriveStart + 500);
  const simpleDriveBlock = driveTsx.slice(simpleDriveStart, simpleDriveEnd);
  assert.ok(simpleDriveBlock.includes('customer-drive-backup-now-btn'));
  assert.ok(simpleDriveBlock.includes('customer-drive-restore-btn'));
  assert.equal(simpleDriveBlock.includes('downloadUserCompleteZipBackup'), false);
  assert.equal(simpleDriveBlock.includes('Download JSON Snapshot'), false);
  assert.equal(simpleDriveBlock.includes('Create Firebase Cloud Snapshot'), false);
  assert.equal(simpleDriveBlock.includes('Firebase Cloud Vault'), false);
});
