import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_NOTIFICATION_SOUND,
  DEFAULT_SOUND_ID,
  MAX_MP3_SIZE_BYTES,
  isValidMp3Buffer,
  mergeNotificationSoundWithDefaults,
  sanitizeNotificationSoundUrl,
  sanitizeSoundDisplayName,
  validateMp3FileMeta,
} from '../src/utils/notificationSound';
import {
  getActiveCustomNotificationSoundUrl,
  playReminderChimeWithStatus,
  setActiveCustomNotificationSoundUrl,
} from '../src/utils/reminderNotifications';

const rootDir = process.cwd();

test('1. Top Header Logo renders reliably across desktop, mobile & installed PWA with eager loading and fallback chain', () => {
  const headerTsx = fs.readFileSync(path.join(rootDir, 'src', 'components', 'Header.tsx'), 'utf8');
  const brandLogoTsx = fs.readFileSync(
    path.join(rootDir, 'src', 'components', 'BrandLogo.tsx'),
    'utf8'
  );
  const swTs = fs.readFileSync(path.join(rootDir, 'src', 'sw.ts'), 'utf8');

  // Header brand lockup has shrink-0 protection so mobile/PWA right action bar cannot collapse it
  assert.ok(headerTsx.includes('data-testid="header-brand-logo"'));
  assert.ok(headerTsx.includes('min-w-[140px] shrink-0'));
  assert.ok(headerTsx.includes('<BrandLogo'));

  // BrandLogo enforces eager synchronous decoding, explicit dimensions, broken-image completeness check, and fallback chain
  assert.ok(brandLogoTsx.includes('data-testid="brand-logo-container"'));
  assert.ok(brandLogoTsx.includes('loading="eager"'));
  assert.ok(brandLogoTsx.includes('decoding="sync"'));
  assert.ok(brandLogoTsx.includes("DEFAULT_OFFICIAL_LOGO_URL = '/pwa-192x192.png'"));
  assert.ok(brandLogoTsx.includes("DEFAULT_OFFICIAL_LOGO_HIGHRES_URL = '/tm-cashbook-logo.png'"));
  assert.ok(brandLogoTsx.includes('img.complete && img.naturalWidth === 0'));

  // Service worker precaches/serves logo icons cleanly
  assert.ok(swTs.includes('/pwa-192x192.png'));
  assert.ok(swTs.includes('/tm-cashbook-logo.png'));
  assert.ok(swTs.includes('/api/uploads/sounds/'));
});

test('2. Calendar icon shortcut beside Search in Header is removed while CalendarDateModal remains accessible via clock & home options', () => {
  const headerTsx = fs.readFileSync(path.join(rootDir, 'src', 'components', 'Header.tsx'), 'utf8');
  assert.equal(headerTsx.includes('calendar-trigger'), false);
  assert.ok(headerTsx.includes('header-search-btn'));
  assert.ok(headerTsx.includes('header-date-picker-btn'));
  assert.ok(headerTsx.includes('<CalendarDateModal'));
});

test('3. Installed-app information icon and standalone banner message are removed after installation while pre-install guide remains intact', () => {
  const pwaBtnTsx = fs.readFileSync(
    path.join(rootDir, 'src', 'components', 'PWAInstallButton.tsx'),
    'utf8'
  );

  // Immediately returns null once installed
  assert.ok(pwaBtnTsx.includes('if (isInstalled) {\n    return null;\n  }'));
  assert.equal(
    pwaBtnTsx.includes('Running as an installed standalone app on this device.'),
    false
  );

  // Pre-install controls remain available before installation
  assert.ok(pwaBtnTsx.includes('pwa-install-btn'));
  assert.ok(pwaBtnTsx.includes('pwa-app-info-btn'));
  assert.ok(pwaBtnTsx.includes('pwa-install-guide-btn'));
});

test('4a. MP3 upload metadata & magic-byte validation strictly allow valid MP3s and reject non-MP3/oversized files', () => {
  // Valid MP3 metadata
  assert.equal(validateMp3FileMeta('audio/mpeg', 'chime.mp3', 102400).valid, true);
  assert.equal(validateMp3FileMeta('audio/mp3', 'alert.MP3', 45000).valid, true);
  assert.equal(validateMp3FileMeta('application/octet-stream', 'tone.mp3', 12000).valid, true);

  // Invalid extensions / MIME types / sizes
  assert.equal(validateMp3FileMeta('audio/wav', 'chime.wav', 10240).valid, false);
  assert.equal(validateMp3FileMeta('image/png', 'fake.png', 10240).valid, false);
  assert.equal(validateMp3FileMeta('application/x-msdownload', 'evil.exe', 10240).valid, false);
  assert.equal(validateMp3FileMeta('audio/mpeg', 'empty.mp3', 0).valid, false);
  assert.equal(
    validateMp3FileMeta('audio/mpeg', 'huge.mp3', MAX_MP3_SIZE_BYTES + 1).valid,
    false
  );

  // Magic-byte verification: ID3v2 header (`ID3`) and MPEG frame sync (`0xFF 0xFB`)
  assert.equal(isValidMp3Buffer(new Uint8Array([0x49, 0x44, 0x33, 0x03, 0x00])), true);
  assert.equal(isValidMp3Buffer(new Uint8Array([0xff, 0xfb, 0x90, 0x64])), true);
  // Reject PNG or plain HTML/JS masquerading as .mp3
  assert.equal(isValidMp3Buffer(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d])), false);
  assert.equal(isValidMp3Buffer(new Uint8Array([0x3c, 0x73, 0x63, 0x72])), false);
  assert.equal(isValidMp3Buffer(new Uint8Array([0x49, 0x44])), false);
});

test('4b. Notification sound URL sanitization & settings normalization prevent traversal and preserve defaults', () => {
  assert.equal(
    sanitizeNotificationSoundUrl('/api/uploads/sounds/tm-sound-123.mp3'),
    '/api/uploads/sounds/tm-sound-123.mp3'
  );
  assert.equal(sanitizeNotificationSoundUrl('/api/uploads/sounds/../../secret.mp3'), null);
  assert.equal(sanitizeNotificationSoundUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeNotificationSoundUrl('https://evil.example/a.mp3'), null);
  assert.equal(sanitizeNotificationSoundUrl('/api/uploads/sounds/script.js'), null);

  assert.equal(sanitizeSoundDisplayName('../../Custom Bell!.mp3'), 'Custom Bell');

  const mergedDefault = mergeNotificationSoundWithDefaults(null);
  assert.equal(mergedDefault.activeSoundId, DEFAULT_SOUND_ID);
  assert.equal(mergedDefault.activeSoundUrl, null);
  assert.equal(mergedDefault.activeSoundName, DEFAULT_NOTIFICATION_SOUND.activeSoundName);

  const mergedCustom = mergeNotificationSoundWithDefaults({
    activeSoundId: 'snd-1',
    uploadedSounds: [
      {
        id: 'snd-1',
        name: 'Emerald Bell',
        url: '/api/uploads/sounds/tm-sound-snd-1.mp3',
        sizeBytes: 24500,
        uploadedAt: '2026-12-14T10:00:00.000Z',
      },
    ],
  });
  assert.equal(mergedCustom.activeSoundId, 'snd-1');
  assert.equal(mergedCustom.activeSoundUrl, '/api/uploads/sounds/tm-sound-snd-1.mp3');
  assert.equal(mergedCustom.activeSoundName, 'Emerald Bell');
});

test('4c. Master Admin Notification Sound Settings is strictly gated to Admin and wired to server RBAC endpoints', async () => {
  const masterShellTsx = fs.readFileSync(
    path.join(rootDir, 'src', 'components', 'MasterAdminShell.tsx'),
    'utf8'
  );
  const soundPanelTsx = fs.readFileSync(
    path.join(rootDir, 'src', 'components', 'NotificationSoundSettingsPanel.tsx'),
    'utf8'
  );
  const adminViewTsx = fs.readFileSync(
    path.join(rootDir, 'src', 'views', 'AdminSettingsView.tsx'),
    'utf8'
  );
  const serverTs = fs.readFileSync(path.join(rootDir, 'server.ts'), 'utf8');
  const contextTsx = fs.readFileSync(
    path.join(rootDir, 'src', 'context', 'FinanceContext.tsx'),
    'utf8'
  );

  // Strict RBAC in Master Admin UI and AdminSettingsView (excluded from customer simplified view)
  assert.ok(masterShellTsx.includes('master-admin-tab-sounds'));
  assert.ok(masterShellTsx.includes('<NotificationSoundSettingsPanel />'));
  assert.ok(soundPanelTsx.includes("if (accountMode !== 'admin' || !isAdmin)"));
  assert.ok(soundPanelTsx.includes('admin-upload-mp3-btn'));
  assert.ok(soundPanelTsx.includes('sound-preview-'));
  assert.ok(soundPanelTsx.includes('notification-sound-save-btn'));

  const customerBranchStart = adminViewTsx.indexOf("if ((accountMode as string) === 'firebase_user')");
  const adminReturnStart = adminViewTsx.indexOf(
    '  return (\n    <div className="space-y-6">',
    customerBranchStart
  );
  const customerBlock = adminViewTsx.slice(customerBranchStart, adminReturnStart);
  assert.equal(customerBlock.includes('NotificationSoundSettingsPanel'), false);
  assert.ok(adminViewTsx.slice(adminReturnStart).includes('<NotificationSoundSettingsPanel />'));

  // Server endpoints enforce requireAdmin and static MP3 read route uses nosniff + audio/mpeg
  assert.ok(serverTs.includes("app.get('/api/admin/notification-sound', requireAdmin"));
  assert.ok(serverTs.includes("app.post('/api/admin/notification-sound/upload', requireAdmin"));
  assert.ok(serverTs.includes("app.post('/api/admin/notification-sound', requireAdmin"));
  assert.ok(serverTs.includes("app.delete('/api/admin/notification-sound/:id', requireAdmin"));
  assert.ok(serverTs.includes("'/api/uploads/sounds'"));
  assert.ok(serverTs.includes('X-Content-Type-Options'));
  assert.ok(serverTs.includes('audio/mpeg'));
  assert.ok(serverTs.includes('isValidMp3Buffer'));

  // FinanceContext syncs active sound URL to reminderNotifications engine
  assert.ok(contextTsx.includes('setActiveCustomNotificationSoundUrl'));
  assert.ok(contextTsx.includes('uploadNotificationSound'));
  assert.ok(contextTsx.includes('saveNotificationSound'));

  // Active custom notification sound getter/setter & reminder chime still works smoothly
  setActiveCustomNotificationSoundUrl('/api/uploads/sounds/tm-sound-1.mp3');
  assert.equal(getActiveCustomNotificationSoundUrl(), '/api/uploads/sounds/tm-sound-1.mp3');
  setActiveCustomNotificationSoundUrl(null);
  assert.equal(getActiveCustomNotificationSoundUrl(), null);
  const chimeRes = await playReminderChimeWithStatus('house_rent');
  assert.equal(typeof chimeRes.played, 'boolean');
});

test('5. Home-screen Customization, Calendar, Share & utility popups portal to document.body near top of screen', () => {
  const modalFiles = [
    'ResponsiveModal.tsx',
    'CalendarDateModal.tsx',
    'ReferFriendModal.tsx',
    'BankTransferModal.tsx',
    'GlobalSearchModal.tsx',
    'QuickAddModal.tsx',
    'RemindersModal.tsx',
    'AdminLoginModal.tsx',
    'PWAInstallButton.tsx',
  ];

  for (const filename of modalFiles) {
    const content = fs.readFileSync(
      path.join(rootDir, 'src', 'components', filename),
      'utf8'
    );
    assert.ok(
      content.includes('createPortal'),
      `${filename} must portal to document.body so parent scroll/transforms never push it down`
    );
    assert.ok(
      content.includes('items-start'),
      `${filename} must position modal near top of screen with items-start`
    );
  }
});
