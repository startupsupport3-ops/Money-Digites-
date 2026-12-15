import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  isMobileOrTouchBrowser,
  resolveFirebaseAuthDomain,
  resolveFirebaseClientConfig,
} from '../src/utils/firebaseAuthConfig';
import {
  buildPublicFirebaseInitPayload,
  buildUpstreamFirebaseProxyUrl,
  filterUpstreamResponseHeaders,
  isAllowedFirebaseProxyPath,
  resolveUpstreamFirebaseAuthHost,
  rewriteLocationHeaderForProxy,
  rewriteSetCookieForFirstParty,
  sanitizeProxyRequestHeaders,
} from '../src/utils/firebaseAuthProxy';
import { mapFirebaseAuthError } from '../src/services/userFirestoreDb';

const rootDir = path.resolve(import.meta.dirname, '..');

const SAMPLE_CONFIG = {
  projectId: 'ai-studio-applet-webapp-20152',
  appId: '1:287977163046:web:881e6b3ef6c9fe47503175',
  apiKey: 'AIzaSySamplePublicBrowserKey123456',
  authDomain: 'ai-studio-applet-webapp-20152.firebaseapp.com',
  firestoreDatabaseId: 'ai-studio-kutumbaprivatefa-db991f0b-3548-424c-a4d2-7fd0c5e75b95',
  oAuthClientId: '287977163046-ccrq3g2udrev8errcj7qrfguj2rdmta5.apps.googleusercontent.com',
};

test('resolveFirebaseClientConfig selects same-origin authDomain on Render HTTPS without mutating projectId or databaseId', () => {
  const renderCfg = resolveFirebaseClientConfig(SAMPLE_CONFIG, {
    runtimeLocation: {
      protocol: 'https:',
      host: 'money-digites.onrender.com',
      hostname: 'money-digites.onrender.com',
      inIframe: false,
    },
  });
  assert.equal(renderCfg.authDomain, 'money-digites.onrender.com');
  assert.equal(renderCfg.projectId, SAMPLE_CONFIG.projectId);
  assert.equal(renderCfg.firestoreDatabaseId, SAMPLE_CONFIG.firestoreDatabaseId);
  assert.equal(renderCfg.oAuthClientId, SAMPLE_CONFIG.oAuthClientId);

  // Local dev, AI Studio *.run.app preview, Firebase Hosting, HTTP, and embedded iframes preserve firebaseapp.com
  for (const loc of [
    { protocol: 'http:', host: 'localhost:3000', hostname: 'localhost', inIframe: false },
    { protocol: 'http:', host: '127.0.0.1:3000', hostname: '127.0.0.1', inIframe: false },
    { protocol: 'https:', host: 'ais-pre-xyz.run.app', hostname: 'ais-pre-xyz.run.app', inIframe: false },
    { protocol: 'https:', host: 'money-digites.onrender.com', hostname: 'money-digites.onrender.com', inIframe: true },
    {
      protocol: 'https:',
      host: 'ai-studio-applet-webapp-20152.firebaseapp.com',
      hostname: 'ai-studio-applet-webapp-20152.firebaseapp.com',
      inIframe: false,
    },
    { protocol: 'http:', host: 'money-digites.onrender.com', hostname: 'money-digites.onrender.com', inIframe: false },
  ]) {
    const resolved = resolveFirebaseAuthDomain(SAMPLE_CONFIG.authDomain, {
      runtimeLocation: loc,
    });
    assert.equal(
      resolved,
      SAMPLE_CONFIG.authDomain,
      `Expected default authDomain for ${loc.protocol}//${loc.host} (inIframe=${loc.inIframe})`
    );
  }

  // Explicit override takes precedence when valid
  assert.equal(
    resolveFirebaseAuthDomain(SAMPLE_CONFIG.authDomain, {
      explicitAuthDomain: 'auth.tmcashbook.in',
      runtimeLocation: {
        protocol: 'https:',
        host: 'money-digites.onrender.com',
        hostname: 'money-digites.onrender.com',
        inIframe: false,
      },
    }),
    'auth.tmcashbook.in'
  );
});

test('isMobileOrTouchBrowser distinguishes Chrome Mobile / Safari from Chrome Desktop', () => {
  assert.equal(
    isMobileOrTouchBrowser(
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36'
    ),
    true
  );
  assert.equal(
    isMobileOrTouchBrowser(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1'
    ),
    true
  );
  assert.equal(
    isMobileOrTouchBrowser(
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
    ),
    false
  );
});

test('Firebase auth proxy helpers enforce strict upstream allowlist, path validation, cookie rewriting, and redirect rewriting', () => {
  assert.equal(
    resolveUpstreamFirebaseAuthHost({
      authDomain: 'ai-studio-applet-webapp-20152.firebaseapp.com',
      projectId: 'ai-studio-applet-webapp-20152',
    }),
    'ai-studio-applet-webapp-20152.firebaseapp.com'
  );
  assert.equal(
    resolveUpstreamFirebaseAuthHost({
      authDomain: 'evil.example.com',
      projectId: 'ai-studio-applet-webapp-20152',
    }),
    'ai-studio-applet-webapp-20152.firebaseapp.com'
  );
  assert.equal(
    resolveUpstreamFirebaseAuthHost({ authDomain: 'evil.example.com', projectId: 'bad host!' }),
    null
  );

  // Allowed Firebase helper paths
  assert.equal(isAllowedFirebaseProxyPath('/__/auth/handler?apiKey=123&appName=%5BDEFAULT%5D'), true);
  assert.equal(isAllowedFirebaseProxyPath('/__/auth/iframe'), true);
  assert.equal(isAllowedFirebaseProxyPath('/__/auth/handler.js'), true);
  assert.equal(isAllowedFirebaseProxyPath('/__/firebase/init.json'), true);

  // Rejected traversal / injection / off-scope paths
  for (const badPath of [
    '/__/auth/../secret',
    '/__/auth/%2e%2e/etc/passwd',
    '//evil.com/__/auth/handler',
    '/__/auth/handler@evil.com',
    '/__/auth\\handler',
    '/api/auth/login',
    '/index.html',
  ]) {
    assert.equal(isAllowedFirebaseProxyPath(badPath), false, `Expected rejection for ${badPath}`);
    assert.equal(
      buildUpstreamFirebaseProxyUrl('ai-studio-applet-webapp-20152.firebaseapp.com', badPath),
      null
    );
  }

  const upstreamUrl = buildUpstreamFirebaseProxyUrl(
    'ai-studio-applet-webapp-20152.firebaseapp.com',
    '/__/auth/handler?authType=signInViaPopup'
  );
  assert.equal(
    upstreamUrl?.toString(),
    'https://ai-studio-applet-webapp-20152.firebaseapp.com/__/auth/handler?authType=signInViaPopup'
  );

  // Cookie Domain stripping for first-party origin storage
  const rewrittenCookie = rewriteSetCookieForFirstParty(
    '__Host-GAPS=abc; Domain=ai-studio-applet-webapp-20152.firebaseapp.com; Path=/; Secure; HttpOnly; SameSite=Lax',
    'ai-studio-applet-webapp-20152.firebaseapp.com'
  );
  assert.equal(rewrittenCookie.toLowerCase().includes('domain='), false);
  assert.ok(rewrittenCookie.includes('Path=/'));
  assert.ok(rewrittenCookie.includes('HttpOnly'));

  // Redirect Location header rewriting
  assert.equal(
    rewriteLocationHeaderForProxy(
      'https://ai-studio-applet-webapp-20152.firebaseapp.com/__/auth/handler?state=xyz',
      'ai-studio-applet-webapp-20152.firebaseapp.com',
      'https://money-digites.onrender.com'
    ),
    'https://money-digites.onrender.com/__/auth/handler?state=xyz'
  );
  assert.equal(
    rewriteLocationHeaderForProxy(
      'https://accounts.google.com/o/oauth2/auth?client_id=123',
      'ai-studio-applet-webapp-20152.firebaseapp.com',
      'https://money-digites.onrender.com'
    ),
    'https://accounts.google.com/o/oauth2/auth?client_id=123'
  );

  const sanitizedReq = sanitizeProxyRequestHeaders({
    host: 'evil.local',
    cookie: 'foo=bar\r\ninjected: 1',
    accept: 'text/html',
    'x-internal-secret': 'drop-me',
  });
  assert.equal(sanitizedReq['host'], undefined);
  assert.equal(sanitizedReq['x-internal-secret'], undefined);
  assert.equal(sanitizedReq['cookie'], 'foo=bar injected: 1');
  assert.equal(sanitizedReq['accept'], 'text/html');

  const filteredResp = filterUpstreamResponseHeaders(
    [
      ['Content-Type', 'text/html; charset=utf-8'],
      ['X-Frame-Options', 'DENY'],
      ['Content-Encoding', 'gzip'],
      [
        'Location',
        'https://ai-studio-applet-webapp-20152.firebaseapp.com/__/auth/iframe?foo=1',
      ],
    ],
    'ai-studio-applet-webapp-20152.firebaseapp.com',
    'https://money-digites.onrender.com'
  );
  assert.deepEqual(filteredResp, [
    ['Content-Type', 'text/html; charset=utf-8'],
    ['Location', 'https://money-digites.onrender.com/__/auth/iframe?foo=1'],
  ]);

  const publicInit = buildPublicFirebaseInitPayload(SAMPLE_CONFIG, 'money-digites.onrender.com');
  assert.equal(publicInit.authDomain, 'money-digites.onrender.com');
  assert.equal(publicInit.projectId, SAMPLE_CONFIG.projectId);
  assert.equal('oAuthClientSecret' in publicInit, false);
});

test('mapFirebaseAuthError handles all Google popup, redirect, storage, network, and domain failures', () => {
  assert.match(mapFirebaseAuthError({ code: 'auth/popup-blocked' }, 'google'), /popup was blocked/i);
  assert.match(
    mapFirebaseAuthError({ code: 'auth/popup-closed-by-user' }, 'google'),
    /closed before completing/i
  );
  assert.match(
    mapFirebaseAuthError({ code: 'auth/cancelled-popup-request' }, 'google'),
    /another sign-in request started/i
  );
  assert.match(
    mapFirebaseAuthError({ code: 'auth/redirect-cancelled-by-user' }, 'google'),
    /cancelled before completing authorization/i
  );
  assert.match(
    mapFirebaseAuthError({ code: 'auth/user-cancelled' }, 'google'),
    /cancelled before completing authorization/i
  );
  assert.match(
    mapFirebaseAuthError({ code: 'auth/network-request-failed' }, 'google'),
    /network error/i
  );
  assert.match(
    mapFirebaseAuthError({ code: 'auth/unauthorized-domain' }, 'google', 'money-digites.onrender.com'),
    /money-digites\.onrender\.com.*Authorized domains/i
  );
  assert.match(
    mapFirebaseAuthError({ code: 'auth/web-storage-unsupported' }, 'google'),
    /cookies|site data|Redirect Sign-In/i
  );
  assert.match(
    mapFirebaseAuthError({ code: 'auth/operation-not-supported-in-this-environment' }, 'google'),
    /storage|cookies|Redirect Sign-In/i
  );
  assert.match(
    mapFirebaseAuthError({ code: 'auth/internal-error' }, 'google'),
    /popup\/session error.*Redirect Sign-In/i
  );
});

test('Google Sign-In triggers popup synchronously inside click handler, prevents duplicates, and preserves Firebase config & proxy', () => {
  const appTsx = fs.readFileSync(path.join(rootDir, 'src', 'App.tsx'), 'utf8');
  const contextTsx = fs.readFileSync(
    path.join(rootDir, 'src', 'context', 'FinanceContext.tsx'),
    'utf8'
  );
  const firebaseTs = fs.readFileSync(path.join(rootDir, 'src', 'firebase.ts'), 'utf8');
  const serverTs = fs.readFileSync(path.join(rootDir, 'server.ts'), 'utf8');
  const swTs = fs.readFileSync(path.join(rootDir, 'src', 'sw.ts'), 'utf8');
  const indexHtml = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  const rawConfig = JSON.parse(
    fs.readFileSync(path.join(rootDir, 'firebase-applet-config.json'), 'utf8')
  );

  // Original firebase-applet-config.json remains untouched
  assert.equal(rawConfig.projectId, 'ai-studio-applet-webapp-20152');
  assert.equal(rawConfig.authDomain, 'ai-studio-applet-webapp-20152.firebaseapp.com');

  // SignInGate calls signInWithPopup synchronously BEFORE setSubmitting(true)
  const clickStart = appTsx.indexOf('const handleGoogleSignIn = async');
  const clickEnd = appTsx.indexOf('const handleRetryWorkspace =', clickStart);
  const clickBody = appTsx.slice(clickStart, clickEnd);
  const popupCallIdx = clickBody.indexOf('signInWithPopup(');
  const setSubmittingIdx = clickBody.indexOf('setSubmitting(true)');
  assert.ok(popupCallIdx > 0, 'handleGoogleSignIn must invoke signInWithPopup directly');
  assert.ok(setSubmittingIdx > popupCallIdx, 'signInWithPopup must run before async/state transitions');
  assert.ok(clickBody.includes('googlePopupLockRef.current'), 'Must lock against duplicate clicks');
  assert.ok(clickBody.includes('browserPopupRedirectResolver'));

  // Primary + fallback UI buttons present cleanly
  assert.ok(appTsx.includes('data-testid="google-signin-btn"'));
  assert.ok(appTsx.includes('data-testid="google-direct-redirect-btn"'));
  assert.ok(appTsx.includes('data-testid="google-redirect-signin-btn"'));

  // FinanceContext wires popup resolver, duplicate lock, pending redirect state, and getRedirectResult
  assert.ok(contextTsx.includes('googleAuthInFlightRef.current'));
  assert.ok(contextTsx.includes('getRedirectResult(firebaseAuth, browserPopupRedirectResolver)'));
  assert.ok(contextTsx.includes('signInWithRedirect(\n          firebaseAuth,\n          redirectProvider,\n          browserPopupRedirectResolver'));
  assert.ok(contextTsx.includes('markGoogleRedirectPending(true)'));
  assert.ok(contextTsx.includes('markGoogleRedirectPending(false)'));

  // src/firebase.ts explicitly configures browserPopupRedirectResolver & persistence fallback
  assert.ok(firebaseTs.includes('resolveFirebaseClientConfig(firebaseConfig)'));
  assert.ok(firebaseTs.includes('popupRedirectResolver: browserPopupRedirectResolver'));

  // server.ts mounts /__/firebase/init.json & /__/auth proxy and sets COOP same-origin-allow-popups
  assert.ok(serverTs.includes("'/__/firebase/init.json'"));
  assert.ok(serverTs.includes("'/__/auth'"));
  assert.ok(serverTs.includes('same-origin-allow-popups'));
  const authProxyMountIdx = serverTs.indexOf("'/__/auth'");
  const jsonBodyParserIdx = serverTs.indexOf('app.use(express.json');
  assert.ok(
    authProxyMountIdx > 0 && authProxyMountIdx < jsonBodyParserIdx,
    '/__/auth proxy must be mounted before express.json()'
  );

  // Service worker must bypass /__/ paths with NetworkOnly
  assert.ok(swTs.includes("url.pathname.startsWith('/__/')"));
  assert.ok(swTs.includes('new NetworkOnly()'));

  // Preconnect hints for Google OAuth
  assert.ok(indexHtml.includes('https://accounts.google.com'));
  assert.ok(indexHtml.includes('https://apis.google.com'));
});
