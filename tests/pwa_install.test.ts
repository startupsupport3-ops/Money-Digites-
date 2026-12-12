import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  BeforeInstallPromptEvent,
  consumeDeferredInstallPrompt,
  detectAndroidFromUA,
  detectIOSFromUA,
  detectInAppBrowserFromUA,
} from '../src/hooks/usePWAInstall';

const ROOT_DIR = path.resolve(import.meta.dirname, '..');

test('usePWAInstall detects Android, iOS, and in-app WebView browsers accurately', () => {
  const androidChrome =
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36';
  assert.equal(detectAndroidFromUA(androidChrome), true);
  assert.equal(detectIOSFromUA(androidChrome), false);
  assert.equal(detectInAppBrowserFromUA(androidChrome), false);

  const whatsappWebView =
    'Mozilla/5.0 (Linux; Android 13; SM-A536E Build/TP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0 Mobile Safari/537.36 [FBAN/EMA;WhatsApp]';
  assert.equal(detectAndroidFromUA(whatsappWebView), true);
  assert.equal(detectInAppBrowserFromUA(whatsappWebView), true);

  const iosSafari =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
  assert.equal(detectIOSFromUA(iosSafari), true);
  assert.equal(detectAndroidFromUA(iosSafari), false);
});

test('consumeDeferredInstallPrompt clears single-use BeforeInstallPromptEvent on accept, dismiss, and error', async () => {
  let clearedCount = 0;
  let promptCalls = 0;

  const acceptedEvent = {
    prompt: async () => {
      promptCalls += 1;
    },
    userChoice: Promise.resolve({ outcome: 'accepted' as const, platform: 'web' }),
  } as unknown as BeforeInstallPromptEvent;

  const acceptedRes = await consumeDeferredInstallPrompt(acceptedEvent, () => {
    clearedCount += 1;
  });
  assert.deepEqual(acceptedRes, { installed: true, outcome: 'accepted' });
  assert.equal(promptCalls, 1);
  assert.equal(clearedCount, 1);

  // Dismissed prompt MUST also clear so a second tap does not call .prompt() on a consumed event
  let clearedOnDismiss = 0;
  const dismissedEvent = {
    prompt: async () => {},
    userChoice: Promise.resolve({ outcome: 'dismissed' as const, platform: 'web' }),
  } as unknown as BeforeInstallPromptEvent;

  const dismissedRes = await consumeDeferredInstallPrompt(dismissedEvent, () => {
    clearedOnDismiss += 1;
  });
  assert.deepEqual(dismissedRes, { installed: false, outcome: 'dismissed' });
  assert.equal(clearedOnDismiss, 1);

  // Failing prompt MUST still clear safely without throwing
  let clearedOnError = 0;
  const brokenEvent = {
    prompt: async () => {
      throw new Error('InvalidStateError: prompt() already called');
    },
    userChoice: Promise.resolve({ outcome: 'dismissed' as const }),
  } as unknown as BeforeInstallPromptEvent;

  const errRes = await consumeDeferredInstallPrompt(brokenEvent, () => {
    clearedOnError += 1;
  });
  assert.deepEqual(errRes, { installed: false, outcome: 'error' });
  assert.equal(clearedOnError, 1);

  // Null event returns unavailable gracefully
  const nullRes = await consumeDeferredInstallPrompt(null);
  assert.deepEqual(nullRes, { installed: false, outcome: 'unavailable' });
});

test('Built PWA manifest, PNG icon headers/dimensions, and Service Worker route precedence are valid', () => {
  const distDir = path.join(ROOT_DIR, 'dist');
  assert.equal(fs.existsSync(distDir), true, 'dist/ build directory must exist');

  const distHtml = fs.readFileSync(path.join(distDir, 'index.html'), 'utf8');
  assert.match(distHtml, /<link\s+rel="manifest"\s+href="\/manifest\.webmanifest"/);

  const manifestRaw = fs.readFileSync(path.join(distDir, 'manifest.webmanifest'), 'utf8');
  const manifest = JSON.parse(manifestRaw);
  assert.equal(manifest.id, '/');
  assert.equal(manifest.start_url, '/');
  assert.equal(manifest.scope, '/');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.prefer_related_applications, false);
  assert.ok(manifest.name && manifest.name.length > 0);
  assert.ok(manifest.short_name && manifest.short_name.length <= 12);

  // Verify every declared icon exists and has matching PNG binary header & dimensions
  const iconSizes = new Set<string>();
  for (const icon of manifest.icons) {
    assert.ok(icon.src.startsWith('/'), `Icon src must start with /: ${icon.src}`);
    const filePath = path.join(distDir, icon.src.replace(/^\//, ''));
    assert.equal(fs.existsSync(filePath), true, `Missing built icon: ${filePath}`);
    const buf = fs.readFileSync(filePath);
    assert.equal(buf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    const w = buf.readUInt32BE(16);
    const h = buf.readUInt32BE(20);
    assert.equal(`${w}x${h}`, icon.sizes, `Icon ${icon.src} dimensions mismatch`);
    iconSizes.add(`${icon.sizes}:${icon.purpose}`);
  }
  assert.equal(iconSizes.has('192x192:any'), true);
  assert.equal(iconSizes.has('512x512:any'), true);
  assert.equal(iconSizes.has('192x192:maskable'), true);
  assert.equal(iconSizes.has('512x512:maskable'), true);

  // Verify service worker registers NavigationRoute (app-shell-nav) cleanly and excludes manifest precache
  const swJs = fs.readFileSync(path.join(distDir, 'sw.js'), 'utf8');
  assert.ok(swJs.includes('app-shell-nav'), 'Service worker must include app-shell-nav NetworkFirst navigation route');
  assert.ok(swJs.includes('manifest-cache'), 'Service worker must include manifest-cache NetworkFirst route');
  assert.ok(swJs.includes('SKIP_WAITING'), 'Service worker must support immediate activation');

  // Ensure NavigationRoute appears BEFORE precacheAndRoute in source sw.ts
  const swSrc = fs.readFileSync(path.join(ROOT_DIR, 'src', 'sw.ts'), 'utf8');
  const navIdx = swSrc.indexOf('new NavigationRoute(');
  const precacheIdx = swSrc.indexOf('precacheAndRoute(precacheEntries)');
  assert.ok(navIdx !== -1 && precacheIdx !== -1 && navIdx < precacheIdx);
});
