import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  CONNECTION_RETRY_MESSAGE,
  ColdStartTransientError,
  SLOW_SERVER_MESSAGE,
  SPLASH_STATUS_MESSAGE,
  WELCOME_SPLASH_MESSAGE,
  WELCOME_SPLASH_TAGLINE,
  isTransientStartupError,
  parseJsonResponseSafe,
  sanitizeCustomerErrorMessage,
  waitForServerReadiness,
} from '../src/utils/startupResilience';

const ROOT_DIR = path.resolve(import.meta.dirname, '..');

test('parseJsonResponseSafe treats HTTP 502/503/504 and HTML cold-start bodies as clean transient startup errors', async () => {
  const proxy502 = new Response('<!doctype html><html><body>502 Bad Gateway - Render Starting</body></html>', {
    status: 502,
    headers: { 'content-type': 'text/html' },
  });
  await assert.rejects(
    () => parseJsonResponseSafe(proxy502),
    (err: unknown) => {
      assert.ok(err instanceof ColdStartTransientError);
      assert.equal(isTransientStartupError(err), true);
      assert.equal((err as Error).message, SLOW_SERVER_MESSAGE);
      return true;
    }
  );

  const htmlWith200 = new Response('<html><head><title>App waking up</title></head></html>', {
    status: 200,
    headers: { 'content-type': 'text/html' },
  });
  await assert.rejects(
    () => parseJsonResponseSafe(htmlWith200),
    (err: unknown) => err instanceof ColdStartTransientError && (err as Error).message === SLOW_SERVER_MESSAGE
  );

  const validJson = new Response(JSON.stringify({ ok: true, count: 8 }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
  const parsed = await parseJsonResponseSafe<{ ok: boolean; count: number }>(validJson);
  assert.deepEqual(parsed, { ok: true, count: 8 });
});

test('sanitizeCustomerErrorMessage blocks technical HTTP/Render/Firebase/HTML details from UI', () => {
  assert.equal(
    sanitizeCustomerErrorMessage('Failed to fetch financial records (HTTP 502)'),
    SLOW_SERVER_MESSAGE
  );
  assert.equal(
    sanitizeCustomerErrorMessage('Server is initializing or offline shell returned HTML instead of JSON'),
    SLOW_SERVER_MESSAGE
  );
  assert.equal(
    sanitizeCustomerErrorMessage('Error connecting to firestore.googleapis.com at /api/finance/db'),
    CONNECTION_RETRY_MESSAGE
  );
  assert.equal(
    sanitizeCustomerErrorMessage('ECONNREFUSED 127.0.0.1:3000'),
    CONNECTION_RETRY_MESSAGE
  );
  assert.equal(
    sanitizeCustomerErrorMessage('Please check your internet and try again.'),
    'Please check your internet and try again.'
  );
});

test('waitForServerReadiness recovers smoothly after simulated cold-start 503 HTML responses and flags slow server', async () => {
  let calls = 0;
  let slowNotified = false;

  const mockFetch: typeof fetch = (async () => {
    calls += 1;
    if (calls === 1) {
      return new Response('<html>Service Starting</html>', { status: 503 });
    }
    if (calls === 2) {
      return new Response('<html>Still Booting</html>', { status: 502 });
    }
    return new Response(JSON.stringify({ ok: true, status: 'healthy' }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;

  const ready = await waitForServerReadiness({
    fetchFn: mockFetch,
    maxWaitMs: 12_000,
    probeTimeoutMs: 2_000,
    slowThresholdMs: 0,
    onSlowServer: () => {
      slowNotified = true;
    },
  });

  assert.equal(ready, true);
  assert.equal(calls, 3);
  assert.equal(slowNotified, true);

  // Timeout case when server stays unavailable returns false cleanly
  const always503: typeof fetch = (async () => new Response('down', { status: 503 })) as typeof fetch;
  const timedOut = await waitForServerReadiness({
    fetchFn: always503,
    maxWaitMs: 250,
    probeTimeoutMs: 100,
  });
  assert.equal(timedOut, false);
});

test('Customer splash screen, slow notice, SW 5xx fallback, fast startup, and zero technical leaks are wired correctly', () => {
  assert.equal(WELCOME_SPLASH_MESSAGE, 'TM Cashbook');
  assert.equal(WELCOME_SPLASH_TAGLINE, 'Powered by TM Digital');
  assert.equal(SPLASH_STATUS_MESSAGE, 'Preparing your secure cashbook...');
  assert.equal(
    CONNECTION_RETRY_MESSAGE,
    'TM Cashbook is temporarily unavailable. Please try again.'
  );

  const indexHtml = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');
  assert.ok(indexHtml.includes('TM CASHBOOK'));
  assert.ok(indexHtml.includes(WELCOME_SPLASH_TAGLINE));
  assert.ok(indexHtml.includes(SPLASH_STATUS_MESSAGE));
  assert.ok(indexHtml.includes('id="tm-boot-splash"'));
  assert.ok(indexHtml.includes('/pwa-192x192.png'));

  const swTs = fs.readFileSync(path.join(ROOT_DIR, 'src', 'sw.ts'), 'utf8');
  assert.ok(swTs.includes('fetchDidSucceed'));
  assert.ok(swTs.includes('response.status >= 500'));

  const appTsx = fs.readFileSync(path.join(ROOT_DIR, 'src', 'App.tsx'), 'utf8');
  assert.ok(appTsx.includes('WELCOME_SPLASH_MESSAGE'));
  assert.ok(appTsx.includes('WELCOME_SPLASH_TAGLINE'));
  assert.ok(appTsx.includes('SPLASH_STATUS_MESSAGE'));
  assert.ok(appTsx.includes('SLOW_SERVER_MESSAGE'));
  assert.equal(appTsx.includes('Database Connection Notice'), false);
  assert.equal(appTsx.includes('Connecting to private database'), false);

  const errorBoundaryTsx = fs.readFileSync(
    path.join(ROOT_DIR, 'src', 'components', 'ErrorBoundary.tsx'),
    'utf8'
  );
  assert.equal(errorBoundaryTsx.includes('console.firebase.google.com'), false);
  assert.equal(errorBoundaryTsx.includes('firebase-applet-config'), false);

  const pwaBtnTsx = fs.readFileSync(
    path.join(ROOT_DIR, 'src', 'components', 'PWAInstallButton.tsx'),
    'utf8'
  );
  assert.equal(pwaBtnTsx.includes('SW Controlling'), false);
  assert.equal(pwaBtnTsx.includes('SW Initializing'), false);

  // Verify speed optimizations: lazy JSZip import, immutable asset caching, non-blocking cached startup
  const userDbTs = fs.readFileSync(
    path.join(ROOT_DIR, 'src', 'services', 'userFirestoreDb.ts'),
    'utf8'
  );
  assert.equal(userDbTs.includes("import JSZip from 'jszip'"), false);
  assert.ok(userDbTs.includes("await import('jszip')"));

  const serverTs = fs.readFileSync(path.join(ROOT_DIR, 'server.ts'), 'utf8');
  assert.ok(serverTs.includes('public, max-age=31536000, immutable'));

  const financeContextTsx = fs.readFileSync(
    path.join(ROOT_DIR, 'src', 'context', 'FinanceContext.tsx'),
    'utf8'
  );
  assert.ok(
    financeContextTsx.includes(
      '// Open returning users straight into cached workspace while cloud sync runs'
    )
  );
  assert.ok(
    financeContextTsx.includes(
      '// Refresh public branding & security question asynchronously so Login/Dashboard open immediately'
    )
  );
});
