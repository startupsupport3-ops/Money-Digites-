import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');

function readFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf-8');
}

test('Logged-in Settings provides icon popups for Language, Dark/Light Theme, Clock Design, and expandable Google Drive Backup', () => {
  const settingsSrc = readFile('src/views/AdminSettingsView.tsx');
  const customerStart = settingsSrc.indexOf("if ((accountMode as string) === 'firebase_user')");
  const adminStart = settingsSrc.indexOf('  return (\n    <div className="space-y-6">', customerStart);
  assert.ok(customerStart > 0 && adminStart > customerStart);

  const customerBlock = settingsSrc.slice(customerStart, adminStart);

  // 1. Language icon & selection popup
  assert.ok(customerBlock.includes('data-testid="settings-language-popup-btn"'));
  assert.ok(customerBlock.includes('data-testid="language-selection-popup"'));
  assert.ok(customerBlock.includes('setLanguageModalOpen(true)'));

  // 2. Dark/Light theme icon & selection popup
  assert.ok(customerBlock.includes('data-testid="settings-theme-popup-btn"'));
  assert.ok(customerBlock.includes('data-testid="theme-selection-popup"'));
  assert.ok(customerBlock.includes('data-testid="settings-theme-light-btn"'));
  assert.ok(customerBlock.includes('data-testid="settings-theme-dark-btn"'));
  assert.ok(customerBlock.includes('setThemeModalOpen(true)'));

  // 3. Clock design icon & settings popup
  assert.ok(customerBlock.includes('data-testid="settings-clock-popup-btn"'));
  assert.ok(customerBlock.includes('data-testid="clock-design-popup"'));
  assert.ok(customerBlock.includes('setClockModalOpen(true)'));

  // 4. Google Drive backup icon & modal popup backup panel
  assert.ok(customerBlock.includes('data-testid="settings-drive-expand-btn"'));
  assert.ok(customerBlock.includes('setDrivePanelExpanded(true)'));
  assert.ok(customerBlock.includes('data-testid="customer-drive-expandable-content"'));
  assert.ok(customerBlock.includes('<DriveBackupSyncPanel customerSimplified />'));

  // Confirm Drive modal defaults closed until clicked
  assert.ok(settingsSrc.includes('const [drivePanelExpanded, setDrivePanelExpanded] = useState(false);'));
});

test('Terms and Conditions, About Kutumba Finance, and Help are removed from logged-in Settings while login-time Terms acceptance stays intact', () => {
  const settingsSrc = readFile('src/views/AdminSettingsView.tsx');
  assert.equal(settingsSrc.includes('TermsPrivacyModal'), false);
  assert.equal(settingsSrc.includes('settings-terms-btn'), false);
  assert.equal(settingsSrc.includes('customer-settings-about-card'), false);
  assert.equal(settingsSrc.includes('About Kutumba &amp; Help'), false);
  assert.equal(settingsSrc.includes('About Kutumba Finance'), false);
  assert.equal(settingsSrc.includes('Contact Support'), false);

  // Login-time & registration-time Terms acceptance must remain intact in App.tsx and TermsPrivacyModal.tsx
  const appSrc = readFile('src/App.tsx');
  assert.ok(appSrc.includes('needsFirstLoginTerms'));
  assert.ok(appSrc.includes('register-terms-checkbox'));
  assert.ok(appSrc.includes('<TermsPrivacyModal'));
  assert.ok(appSrc.includes('mode="accept"'));
  assert.ok(appSrc.includes('termsAcceptedAt'));
});

test('Google Drive backup functionality, Home Dashboard, Reports, and existing finance views remain intact', () => {
  const driveSrc = readFile('src/components/DriveBackupSyncPanel.tsx');
  assert.ok(driveSrc.includes('connect-google-drive-btn'));
  assert.ok(driveSrc.includes('customer-drive-backup-now-btn'));
  assert.ok(driveSrc.includes('customer-drive-restore-btn'));
  assert.ok(driveSrc.includes('backupUserToGoogleDriveNow'));
  assert.ok(driveSrc.includes('verifyUserGoogleDriveBackup'));

  const dashSrc = readFile('src/views/DashboardView.tsx');
  assert.ok(dashSrc.includes('openAvailableBalanceModal'));
  assert.ok(dashSrc.includes("onNavigateTo('bankAccounts', 'banks')"));
  assert.ok(dashSrc.includes("onNavigateTo('bankAccounts', 'cash')"));
});
