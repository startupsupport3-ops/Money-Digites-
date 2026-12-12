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
