import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rootDir = path.resolve(import.meta.dirname, '..');

test('Header restores compact responsive Logout icon with confirmation modal for regular users and admins', () => {
  const headerTsx = fs.readFileSync(path.join(rootDir, 'src', 'components', 'Header.tsx'), 'utf8');

  // Compact Logout icon button exists for all non-demo sessions (firebase_user + admin)
  assert.ok(headerTsx.includes('data-testid="header-logout-btn"'));
  assert.ok(headerTsx.includes('<LogOut className="w-4 h-4'));
  assert.ok(headerTsx.includes('aria-label="Log out"'));

  // Logout button is responsive (never hidden on mobile)
  const logoutBtnIdx = headerTsx.indexOf('data-testid="header-logout-btn"');
  const logoutBtnSnippet = headerTsx.slice(Math.max(0, logoutBtnIdx - 120), logoutBtnIdx + 220);
  assert.ok(logoutBtnSnippet.includes('w-9 h-9'));
  assert.equal(/\bhidden\b/.test(logoutBtnSnippet), false);

  // Must not gate Logout out for admin sessions
  assert.equal(headerTsx.includes("accountMode === 'firebase_user' ? ("), false);

  // Confirmation dialog exists and does not use window.confirm / window.alert
  assert.equal(/window\.(confirm|alert|open)/.test(headerTsx), false);
  assert.ok(headerTsx.includes('data-testid="logout-confirm-modal"'));
  assert.ok(headerTsx.includes('role="dialog"'));
  assert.ok(headerTsx.includes('aria-modal="true"'));
  assert.ok(headerTsx.includes('data-testid="logout-cancel-btn"'));
  assert.ok(headerTsx.includes('data-testid="logout-confirm-btn"'));
  assert.ok(headerTsx.includes('await logoutWorkspace()'));

  // Preserves Emerald Luxury constraints and never exposes Family Admin in Header
  assert.equal(headerTsx.includes('backdrop-blur-md'), false);
  assert.equal(/Family Admin|Admin Mode|Unlock Admin Panel/i.test(headerTsx), false);
});

test('FinanceContext & offlineDb clear only current local auth session on logout without deleting data', () => {
  const contextTsx = fs.readFileSync(
    path.join(rootDir, 'src', 'context', 'FinanceContext.tsx'),
    'utf8'
  );
  const offlineDbTs = fs.readFileSync(
    path.join(rootDir, 'src', 'utils', 'offlineDb.ts'),
    'utf8'
  );

  // Separate non-destructive session-only clearers exist
  assert.ok(offlineDbTs.includes('export async function clearOfflineAdminSession'));
  assert.ok(offlineDbTs.includes('export async function clearOfflineFirebaseSession'));

  // Verify clearOfflineFirebaseSession clears only Firebase session metadata, not financial stores or admin verifier
  const fbClearStart = offlineDbTs.indexOf('export async function clearOfflineFirebaseSession');
  const fbClearBody = offlineDbTs.slice(fbClearStart, fbClearStart + 220);
  assert.ok(fbClearBody.includes('firebaseUid: undefined'));
  assert.equal(fbClearBody.includes('offlineVerifier'), false);
  assert.equal(fbClearBody.includes('STORE_DB'), false);

  // Verify logoutWorkspace clears auth state and returns to authRequired=true cleanly
  const logoutStart = contextTsx.indexOf('const logoutWorkspace = useCallback');
  const logoutEnd = contextTsx.indexOf('const logoutAdmin =', logoutStart);
  const logoutBody = contextTsx.slice(logoutStart, logoutEnd);

  assert.ok(logoutBody.includes("endTrackedSession('logout')"));
  assert.ok(logoutBody.includes('firebaseSignOut(firebaseAuth)'));
  assert.ok(logoutBody.includes('clearOfflineFirebaseSession()'));
  assert.ok(logoutBody.includes("fetch('/api/auth/logout'"));
  assert.ok(logoutBody.includes('clearAdminSession()'));
  assert.ok(logoutBody.includes('setAuthRequired(true)'));
  assert.ok(logoutBody.includes('setDb(null)'));
  assert.ok(logoutBody.includes('setLoading(false)'));
  // Must NOT delete/reset persistent financial database or encryption keys
  assert.equal(/deleteDoc|clearOfflineDb|resetDb|DELETE/i.test(logoutBody), false);
});

test('AppContent redirects to SignInGate and resets active tab/modals on logout so regular users never inherit Admin state', () => {
  const appTsx = fs.readFileSync(path.join(rootDir, 'src', 'App.tsx'), 'utf8');
  const navTsx = fs.readFileSync(
    path.join(rootDir, 'src', 'components', 'Navigation.tsx'),
    'utf8'
  );

  // SignInGate gate renders when logged out
  assert.ok(appTsx.includes('if (authRequired || !db) {\n    return <SignInGate />;'));

  // Logout resets tab to dashboard (via BackNavigationContext) and closes admin/quick-add modals
  const backNavTsx = fs.readFileSync(
    path.join(rootDir, 'src', 'context', 'BackNavigationContext.tsx'),
    'utf8'
  );
  assert.ok(appTsx.includes('<BackNavigationProvider isWorkspaceActive={isWorkspaceActive}>'));
  assert.ok(backNavTsx.includes("setRoute({ tab: 'dashboard' })"));
  assert.ok(appTsx.includes('setAdminLoginOpen(false)'));

  // Regular users (firebase_user) never see Family Admin nav entry
  assert.ok(navTsx.includes("accountMode === 'admin'"));
});
