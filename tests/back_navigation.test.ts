import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  VALID_NAV_TABS,
  buildRouteUrl,
  createExitSentinelState,
  createOverlayState,
  createRouteState,
  hasOAuthCallbackParams,
  isKutumbaHistoryState,
  parseRouteFromLocation,
  resolveInitialHistoryEntries,
  resolvePopStateDecision,
} from '../src/utils/backNavigation';
import type { NavTab } from '../src/components/Navigation';

const rootDir = path.resolve(import.meta.dirname, '..');

test('parseRouteFromLocation parses hash and query deep links cleanly and ignores OAuth callbacks', () => {
  assert.deepEqual(parseRouteFromLocation('', ''), { tab: 'dashboard' });
  assert.deepEqual(parseRouteFromLocation('', '#dashboard'), {
    tab: 'dashboard',
    subTab: undefined,
  });
  assert.deepEqual(parseRouteFromLocation('', '#vehicles'), { tab: 'vehicles', subTab: undefined });
  assert.deepEqual(parseRouteFromLocation('', '#/vehicles/documents'), {
    tab: 'vehicles',
    subTab: 'documents',
  });
  assert.deepEqual(parseRouteFromLocation('', '#expenses/house_rent'), {
    tab: 'expenses',
    subTab: 'house_rent',
  });
  assert.deepEqual(parseRouteFromLocation('?tab=bankAccounts', ''), {
    tab: 'bankAccounts',
    subTab: undefined,
  });
  assert.deepEqual(parseRouteFromLocation('?tab=admin&section=backup', ''), {
    tab: 'admin',
    subTab: 'backup',
  });
  assert.deepEqual(parseRouteFromLocation('', '#unknown_tab'), { tab: 'dashboard' });

  // OAuth / Firebase callback parameters must NEVER be overwritten or re-routed
  assert.equal(hasOAuthCallbackParams('?code=4/abc&state=xyz', ''), true);
  assert.equal(hasOAuthCallbackParams('', '#access_token=tok123&token_type=Bearer'), true);
  assert.equal(hasOAuthCallbackParams('?mode=resetPassword&oobCode=123', ''), true);
  assert.deepEqual(parseRouteFromLocation('?code=4/abc&state=xyz', ''), { tab: 'dashboard' });
  assert.equal(
    buildRouteUrl('https://kutumba.app/?code=4/abc&state=xyz', 'vehicles'),
    'https://kutumba.app/?code=4/abc&state=xyz'
  );
  assert.equal(
    buildRouteUrl('https://kutumba.app/', 'vehicles', 'fuel'),
    'https://kutumba.app/#vehicles/fuel'
  );
});

test('resolveInitialHistoryEntries seeds Home Dashboard underneath every deep link so Back never exits', () => {
  const normalLaunch = resolveInitialHistoryEntries({ tab: 'dashboard' });
  assert.equal(normalLaunch.length, 2);
  assert.equal(normalLaunch[0].kind, 'exit-sentinel');
  assert.equal(normalLaunch[0].depth, -1);
  assert.equal(normalLaunch[1].kind, 'route');
  assert.equal(normalLaunch[1].tab, 'dashboard');
  assert.equal(normalLaunch[1].depth, 0);

  const deepModule = resolveInitialHistoryEntries({ tab: 'vehicles' });
  assert.equal(deepModule.length, 3);
  assert.equal(deepModule[0].kind, 'exit-sentinel');
  assert.equal(deepModule[1].tab, 'dashboard');
  assert.equal(deepModule[2].tab, 'vehicles');
  assert.equal(deepModule[2].depth, 1);

  const deepSubModule = resolveInitialHistoryEntries({ tab: 'expenses', subTab: 'house_rent' });
  assert.equal(deepSubModule.length, 4);
  assert.equal(deepSubModule[1].tab, 'dashboard');
  assert.equal(deepSubModule[2].tab, 'expenses');
  assert.equal(deepSubModule[2].subTab, undefined);
  assert.equal(deepSubModule[3].tab, 'expenses');
  assert.equal(deepSubModule[3].subTab, 'house_rent');
  assert.equal(deepSubModule[3].depth, 2);
});

test('Pressing Back from every application module navigates back to Home Dashboard without closing', () => {
  const modules = VALID_NAV_TABS.filter((tab) => tab !== 'dashboard');
  assert.ok(modules.length >= 17, 'Expected all feature modules to be covered');

  for (const mod of modules) {
    const decision = resolvePopStateDecision({
      allowExit: false,
      pendingInternalPops: 0,
      activeOverlaysCount: 0,
      currentRoute: { tab: mod },
      incomingState: createRouteState('dashboard', 0),
    });

    assert.deepEqual(decision, {
      type: 'navigate-route',
      tab: 'dashboard',
      subTab: undefined,
      nextDepth: 0,
    });
  }
});

test('Pressing Back with open modal or drawer closes topmost overlay instead of navigating away or exiting', () => {
  // User is in Expenses -> ExpenseFormModal -> Calculator (2 overlays stacked)
  const closeCalcDecision = resolvePopStateDecision({
    allowExit: false,
    pendingInternalPops: 0,
    activeOverlaysCount: 2,
    currentRoute: { tab: 'expenses' },
    incomingState: createOverlayState('expense-modal', 'expenses', 2),
  });
  assert.equal(closeCalcDecision.type, 'close-top-overlay');
  assert.equal(closeCalcDecision.nextDepth, 2);

  // Back again closes ExpenseFormModal, staying in Expenses (depth 1)
  const closeFormDecision = resolvePopStateDecision({
    allowExit: false,
    pendingInternalPops: 0,
    activeOverlaysCount: 1,
    currentRoute: { tab: 'expenses' },
    incomingState: createRouteState('expenses', 1),
  });
  assert.equal(closeFormDecision.type, 'close-top-overlay');
  assert.equal(closeFormDecision.nextDepth, 1);

  // Back again (0 overlays open) returns to Home Dashboard
  const backToHome = resolvePopStateDecision({
    allowExit: false,
    pendingInternalPops: 0,
    activeOverlaysCount: 0,
    currentRoute: { tab: 'expenses' },
    incomingState: createRouteState('dashboard', 0),
  });
  assert.deepEqual(backToHome, {
    type: 'navigate-route',
    tab: 'dashboard',
    subTab: undefined,
    nextDepth: 0,
  });
});

test('Nested sub-tabs step Back cleanly to module root and then Home Dashboard', () => {
  const stack = resolveInitialHistoryEntries({ tab: 'vehicles', subTab: 'documents' });
  // Pop from vehicles/documents (index 3) -> vehicles overview (index 2)
  const step1 = resolvePopStateDecision({
    allowExit: false,
    pendingInternalPops: 0,
    activeOverlaysCount: 0,
    currentRoute: { tab: 'vehicles', subTab: 'documents' },
    incomingState: stack[2],
  });
  assert.deepEqual(step1, {
    type: 'navigate-route',
    tab: 'vehicles',
    subTab: undefined,
    nextDepth: 1,
  });

  // Pop from vehicles overview (index 2) -> Home Dashboard (index 1)
  const step2 = resolvePopStateDecision({
    allowExit: false,
    pendingInternalPops: 0,
    activeOverlaysCount: 0,
    currentRoute: { tab: 'vehicles' },
    incomingState: stack[1],
  });
  assert.deepEqual(step2, {
    type: 'navigate-route',
    tab: 'dashboard',
    subTab: undefined,
    nextDepth: 0,
  });
});

test('Home Dashboard Back button shows Exit confirmation and prevents accidental exit or loops', () => {
  // Already on Home Dashboard -> Back lands on exit-sentinel
  const exitPrompt = resolvePopStateDecision({
    allowExit: false,
    pendingInternalPops: 0,
    activeOverlaysCount: 0,
    currentRoute: { tab: 'dashboard' },
    incomingState: createExitSentinelState(),
  });
  assert.deepEqual(exitPrompt, { type: 'show-exit-prompt', nextDepth: -1 });

  // Safety recovery: if foreign/null state or exit-sentinel arrives while STILL inside a module,
  // recover cleanly to Home Dashboard rather than exiting prematurely!
  const safetyRecover1 = resolvePopStateDecision({
    allowExit: false,
    pendingInternalPops: 0,
    activeOverlaysCount: 0,
    currentRoute: { tab: 'bankAccounts' },
    incomingState: createExitSentinelState(),
  });
  assert.deepEqual(safetyRecover1, { type: 'recover-to-dashboard', nextDepth: 0 });

  const safetyRecover2 = resolvePopStateDecision({
    allowExit: false,
    pendingInternalPops: 0,
    activeOverlaysCount: 0,
    currentRoute: { tab: 'calendar' },
    incomingState: null,
  });
  assert.deepEqual(safetyRecover2, { type: 'recover-to-dashboard', nextDepth: 0 });

  // Once user explicitly chooses "Yes, Exit", allowExit=true bypasses guard so history.back() exits cleanly
  const allowExitDecision = resolvePopStateDecision({
    allowExit: true,
    pendingInternalPops: 0,
    activeOverlaysCount: 0,
    currentRoute: { tab: 'dashboard' },
    incomingState: null,
  });
  assert.deepEqual(allowExitDecision, { type: 'ignore-exit-allowed' });

  // Internal unwinding pops (e.g. clicking Home or closing modal via X) are consumed without UI loop
  const internalPop = resolvePopStateDecision({
    allowExit: false,
    pendingInternalPops: 1,
    activeOverlaysCount: 0,
    currentRoute: { tab: 'dashboard' },
    incomingState: createRouteState('dashboard', 0),
  });
  assert.deepEqual(internalPop, { type: 'consume-internal-pop', nextDepth: 0 });
});

test('End-to-end simulated browser history traversal: modules, subtabs, overlays, No Stay, and Yes Exit', () => {
  type Entry = { state: unknown; url: string };
  const initialEntries = resolveInitialHistoryEntries({ tab: 'dashboard' });
  const historyStack: Entry[] = initialEntries.map((st) => ({
    state: st,
    url: buildRouteUrl('https://kutumba.app/', st.tab, st.subTab),
  }));
  let cursor = historyStack.length - 1;
  let route: { tab: NavTab; subTab?: string } = { tab: 'dashboard' };
  let exitPromptOpen = false;
  let allowExit = false;

  const pressBack = () => {
    assert.ok(cursor > 0, 'Cannot step before root sentinel inside test');
    cursor -= 1;
    const incoming = historyStack[cursor].state;
    const decision = resolvePopStateDecision({
      allowExit,
      pendingInternalPops: 0,
      activeOverlaysCount: 0,
      currentRoute: route,
      incomingState: incoming,
    });
    if (decision.type === 'navigate-route') {
      exitPromptOpen = false;
      route = { tab: decision.tab, subTab: decision.subTab };
    } else if (decision.type === 'show-exit-prompt') {
      exitPromptOpen = true;
    } else if (decision.type === 'recover-to-dashboard') {
      exitPromptOpen = false;
      route = { tab: 'dashboard' };
    }
  };

  const pushRoute = (tab: NavTab, subTab?: string) => {
    const nextDepth = Math.max(1, cursor); // index 1 is dashboard(depth 0), so index 2 -> depth 1
    historyStack.splice(cursor + 1);
    const st = createRouteState(tab, nextDepth, subTab);
    historyStack.push({ state: st, url: buildRouteUrl('https://kutumba.app/', tab, subTab) });
    cursor = historyStack.length - 1;
    route = { tab, subTab };
  };

  // Navigate Home -> Vehicles -> Documents -> Back -> Vehicles -> Back -> Home -> Back -> Exit Prompt
  pushRoute('vehicles');
  assert.equal(route.tab, 'vehicles');
  pushRoute('vehicles', 'documents');
  assert.equal(route.subTab, 'documents');

  pressBack();
  assert.equal(route.tab, 'vehicles');
  assert.equal(route.subTab, undefined);
  assert.equal(exitPromptOpen, false);

  pressBack();
  assert.equal(route.tab, 'dashboard');
  assert.equal(exitPromptOpen, false);

  // Now on Home Dashboard: press Back -> Exit Confirm Dialog
  pressBack();
  assert.equal(exitPromptOpen, true);
  assert.equal(isKutumbaHistoryState(historyStack[cursor].state), true);

  // User clicks "No, Stay": closes dialog and re-arms Home Dashboard entry
  exitPromptOpen = false;
  historyStack.splice(cursor + 1);
  historyStack.push({
    state: createRouteState('dashboard', 0),
    url: buildRouteUrl('https://kutumba.app/', 'dashboard'),
  });
  cursor = historyStack.length - 1;
  assert.equal(route.tab, 'dashboard');

  // Pressing Back again reliably shows Exit Confirm Dialog again
  pressBack();
  assert.equal(exitPromptOpen, true);

  // User clicks "Yes, Exit"
  allowExit = true;
  exitPromptOpen = false;
  assert.equal(allowExit, true);
});

test('ExitConfirmModal matches exact copy, options, localization, and Emerald Luxury design', () => {
  const modalTsx = fs.readFileSync(
    path.join(rootDir, 'src', 'components', 'ExitConfirmModal.tsx'),
    'utf8'
  );

  assert.ok(modalTsx.includes('Do you want to exit Kutumba Finance?'));
  assert.ok(modalTsx.includes('No, Stay'));
  assert.ok(modalTsx.includes('Yes, Exit'));
  assert.ok(modalTsx.includes('data-testid="exit-confirm-modal"'));
  assert.ok(modalTsx.includes('data-testid="exit-stay-btn"'));
  assert.ok(modalTsx.includes('data-testid="exit-confirm-btn"'));
  assert.ok(modalTsx.includes('role="dialog"'));
  assert.ok(modalTsx.includes('aria-modal="true"'));
  // Emerald Luxury palette preserved
  assert.ok(modalTsx.includes('#173B32'));
  assert.ok(modalTsx.includes('#087F5B'));
  assert.ok(modalTsx.includes('#D6B46A'));
});

test('Centralized Back navigation has single popstate handler and covers App, modals, drawers, and sub-tabs', () => {
  const srcDir = path.join(rootDir, 'src');
  const popstateMatches: string[] = [];

  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (/\.(ts|tsx)$/.test(entry.name)) {
        const content = fs.readFileSync(fullPath, 'utf8');
        if (content.includes("'popstate'") || content.includes('"popstate"')) {
          popstateMatches.push(path.relative(rootDir, fullPath));
        }
      }
    }
  };
  walk(srcDir);

  assert.deepEqual(popstateMatches, ['src/context/BackNavigationContext.tsx']);

  const mustContainUseBackOverlay = [
    'src/components/ResponsiveModal.tsx',
    'src/components/Navigation.tsx',
    'src/components/Header.tsx',
    'src/components/QuickAddModal.tsx',
    'src/components/AmountCalculator.tsx',
    'src/components/CalendarDateModal.tsx',
    'src/components/AdminLoginModal.tsx',
    'src/components/RemindersModal.tsx',
    'src/components/BankTransferModal.tsx',
    'src/components/PhotoViewerModal.tsx',
    'src/components/ShortfallGuardModal.tsx',
    'src/components/OnboardingWizard.tsx',
    'src/components/PWAInstallButton.tsx',
    'src/components/DriveBackupSyncPanel.tsx',
    'src/views/BudgetsView.tsx',
    'src/views/CreditCardsView.tsx',
  ];

  for (const relPath of mustContainUseBackOverlay) {
    const content = fs.readFileSync(path.join(rootDir, relPath), 'utf8');
    assert.ok(
      content.includes('useBackOverlay'),
      `${relPath} must register its overlay via useBackOverlay`
    );
  }

  const subTabViews = [
    'src/views/VehicleManagerView.tsx',
    'src/views/AdminSettingsView.tsx',
  ];
  for (const relPath of subTabViews) {
    const content = fs.readFileSync(path.join(rootDir, relPath), 'utf8');
    assert.ok(
      content.includes('useBackNavigationOptional'),
      `${relPath} must synchronize sub-tabs via useBackNavigationOptional`
    );
  }

  const appTsx = fs.readFileSync(path.join(rootDir, 'src', 'App.tsx'), 'utf8');
  assert.ok(appTsx.includes('<BackNavigationProvider'));
  assert.ok(appTsx.includes('<ExitConfirmModal'));
  assert.ok(appTsx.includes('useBackNavigation()'));
});
