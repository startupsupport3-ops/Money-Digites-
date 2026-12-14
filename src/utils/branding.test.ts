import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_BRANDING,
  mergeBrandingWithDefaults,
  normalizeBrandingInput,
  validateLogoFileMeta,
  sanitizeSvgContent,
} from './branding';

test('mergeBrandingWithDefaults preserves legacy appTitle when branding is missing', () => {
  const merged = mergeBrandingWithDefaults(undefined, 'My Family Ledger');
  assert.equal(merged.appName, 'My Family Ledger');
  assert.equal(merged.shortName, 'My');
  assert.equal(merged.dashboardTitle, DEFAULT_BRANDING.dashboardTitle);
  assert.equal(merged.logoUrl, null);
});

test('mergeBrandingWithDefaults uses explicit branding fields when provided', () => {
  const merged = mergeBrandingWithDefaults(
    {
      appName: 'Amily Finance',
      shortName: 'Amily',
      headerText: 'Amily Private Cloud',
      dashboardTitle: 'Amily Monthly Overview',
      loginTitle: 'Amily Admin',
      loginSubtitle: 'Authorized access only',
      footerText: 'Amily Family Ledger',
      logoUrl: '/api/uploads/branding_test.png',
    },
    'Kutumba Finance'
  );
  assert.equal(merged.appName, 'Amily Finance');
  assert.equal(merged.shortName, 'Amily');
  assert.equal(merged.headerText, 'Amily Private Cloud');
  assert.equal(merged.dashboardTitle, 'Amily Monthly Overview');
  assert.equal(merged.loginTitle, 'Amily Admin');
  assert.equal(merged.footerText, 'Amily Family Ledger');
  assert.equal(merged.logoUrl, '/api/uploads/branding_test.png');
});

test('normalizeBrandingInput trims inputs and falls back cleanly on empty strings', () => {
  const normalized = normalizeBrandingInput(
    {
      appName: '  Amily Finance  ',
      shortName: '  Amily ',
      footerText: '   ',
      logoUrl: null,
    },
    DEFAULT_BRANDING
  );
  assert.equal(normalized.appName, 'Amily Finance');
  assert.equal(normalized.shortName, 'Amily');
  assert.equal(normalized.footerText, DEFAULT_BRANDING.footerText);
  assert.equal(normalized.logoUrl, null);
  assert.ok(normalized.updatedAt);
});

test('validateLogoFileMeta accepts PNG, JPG, WEBP, SVG and rejects invalid or oversized files', () => {
  assert.equal(validateLogoFileMeta('image/png', 1024).valid, true);
  assert.equal(validateLogoFileMeta('image/jpeg', 2048).valid, true);
  assert.equal(validateLogoFileMeta('image/webp', 4096).valid, true);
  assert.equal(validateLogoFileMeta('image/svg+xml', 512).valid, true);

  assert.equal(validateLogoFileMeta('application/pdf', 1024).valid, false);
  assert.equal(validateLogoFileMeta('image/png', 0).valid, false);
  assert.equal(validateLogoFileMeta('image/png', 6 * 1024 * 1024).valid, false);
});

test('sanitizeSvgContent strips script tags, event handlers, and javascript URIs while keeping SVG', () => {
  const dirty = `<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)" viewBox="0 0 100 100"><script>alert('xss')</script><circle cx="50" cy="50" r="40" onclick="evil()" fill="#059669"/><a href="javascript:alert(2)"><text x="10" y="20">Hi</text></a></svg>`;
  const res = sanitizeSvgContent(dirty);
  assert.equal(res.safe, true);
  assert.ok(res.sanitized.includes('<circle'));
  assert.equal(/<script/i.test(res.sanitized), false);
  assert.equal(/onload=/i.test(res.sanitized), false);
  assert.equal(/onclick=/i.test(res.sanitized), false);
  assert.equal(/javascript:/i.test(res.sanitized), false);
});

test('sanitizeSvgContent rejects non-SVG text', () => {
  const res = sanitizeSvgContent('<html><body>not an svg</body></html>');
  assert.equal(res.safe, false);
});

test('mergeBrandingWithDefaults upgrades uncustomized legacy Kutumba defaults to TM Cashbook', () => {
  const upgraded = mergeBrandingWithDefaults(
    {
      appName: 'Kutumba Finance',
      shortName: 'Kutumba',
      headerText: 'Kutumba Family Finance',
      loginTitle: 'Kutumba Finance',
      loginSubtitle: 'Powered by TM Digits',
      footerText: 'Powered by TM Digits',
      logoUrl: null,
    },
    'Kutumba Family Finance'
  );
  assert.equal(upgraded.appName, 'TM Cashbook');
  assert.equal(upgraded.shortName, 'TM Cashbook');
  assert.equal(upgraded.headerText, 'Powered by TM Digital');
  assert.equal(upgraded.loginTitle, 'TM Cashbook');
  assert.equal(upgraded.loginSubtitle, 'Powered by TM Digital');
  assert.equal(upgraded.footerText, 'Powered by TM Digital • Private & Secure');
});

import {
  sanitizeBrandingLogoUrl,
  detectLogoMimeType,
  buildWebManifestPayload,
  syncDocumentBrandingHead,
} from './branding';

test('sanitizeBrandingLogoUrl allows safe paths/images and rejects javascript/XSS payloads', () => {
  assert.equal(sanitizeBrandingLogoUrl('/api/uploads/branding/logo_1.png'), '/api/uploads/branding/logo_1.png');
  assert.equal(sanitizeBrandingLogoUrl('https://cdn.example.com/logo.webp'), 'https://cdn.example.com/logo.webp');
  assert.equal(sanitizeBrandingLogoUrl('data:image/png;base64,iVBORw0KGgo='), 'data:image/png;base64,iVBORw0KGgo=');
  assert.equal(sanitizeBrandingLogoUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeBrandingLogoUrl('data:text/html,<script>alert(1)</script>'), null);
  assert.equal(sanitizeBrandingLogoUrl('//evil.example.com/x.png'), null);
  assert.equal(sanitizeBrandingLogoUrl('/api/uploads/../secret.json'), null);
});

test('buildWebManifestPayload reflects custom uploaded logo and restores TM Cashbook default icons on reset', () => {
  const defaultManifest = buildWebManifestPayload(DEFAULT_BRANDING);
  assert.equal(defaultManifest.name, 'TM Cashbook');
  assert.equal(defaultManifest.short_name, 'TM Cashbook');
  assert.equal(defaultManifest.icons.length, 4);
  assert.equal(defaultManifest.icons[0].src, '/pwa-192x192.png');

  const customManifest = buildWebManifestPayload(
    { ...DEFAULT_BRANDING, logoUrl: '/api/uploads/branding/brand_logo_test.png' },
    { hasCustomLogoFile: true }
  );
  assert.equal(customManifest.icons[0].src, '/api/uploads/branding/brand_logo_test.png');
  assert.equal(customManifest.icons[0].type, 'image/png');
  assert.equal(customManifest.icons[0].purpose, 'any');

  const missingFileManifest = buildWebManifestPayload(
    { ...DEFAULT_BRANDING, logoUrl: '/api/uploads/branding/missing.png' },
    { hasCustomLogoFile: false }
  );
  assert.equal(missingFileManifest.icons[0].src, '/pwa-192x192.png');
});

test('syncDocumentBrandingHead updates favicon and apple-touch-icon links dynamically and restores defaults', () => {
  const attrsMap = new WeakMap<object, Record<string, string>>();
  const createMockEl = (initialAttrs: Record<string, string>) => {
    const dataset: Record<string, string> = {};
    attrsMap.set(dataset, { ...initialAttrs });
    return {
      dataset,
      getAttribute: (name: string) => attrsMap.get(dataset)?.[name] ?? null,
      setAttribute: (name: string, val: string) => {
        const rec = attrsMap.get(dataset)!;
        rec[name] = val;
      },
      removeAttribute: (name: string) => {
        const rec = attrsMap.get(dataset)!;
        delete rec[name];
      },
    };
  };

  const iconEl = createMockEl({ rel: 'icon', href: '/pwa-192x192.png', type: 'image/png' });
  const touchEl = createMockEl({ rel: 'apple-touch-icon', href: '/apple-touch-icon.png' });
  const ogTitleEl = createMockEl({ property: 'og:title', content: 'old' });
  const appleTitleEl = createMockEl({ name: 'apple-mobile-web-app-title', content: 'old' });

  const prevDocument = (globalThis as any).document;
  (globalThis as any).document = {
    title: '',
    querySelector: (sel: string) => {
      if (sel.includes('og:title')) return ogTitleEl;
      if (sel.includes('apple-mobile-web-app-title')) return appleTitleEl;
      return null;
    },
    querySelectorAll: () => [iconEl, touchEl],
  };

  try {
    syncDocumentBrandingHead({
      ...DEFAULT_BRANDING,
      logoUrl: '/api/uploads/branding/custom_logo.webp',
    });
    assert.equal((globalThis as any).document.title, 'TM Cashbook — Powered by TM Digital');
    assert.equal(iconEl.getAttribute('href'), '/api/uploads/branding/custom_logo.webp');
    assert.equal(iconEl.getAttribute('type'), detectLogoMimeType('.webp'));
    assert.equal(touchEl.getAttribute('href'), '/api/uploads/branding/custom_logo.webp');

    syncDocumentBrandingHead({ ...DEFAULT_BRANDING, logoUrl: null });
    assert.equal(iconEl.getAttribute('href'), '/pwa-192x192.png');
    assert.equal(iconEl.getAttribute('type'), 'image/png');
    assert.equal(touchEl.getAttribute('href'), '/apple-touch-icon.png');
    assert.equal(touchEl.getAttribute('type'), null);
  } finally {
    (globalThis as any).document = prevDocument;
  }
});
