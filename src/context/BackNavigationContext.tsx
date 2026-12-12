import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { NavTab } from '../components/Navigation';
import {
  buildRouteUrl,
  createOverlayState,
  createRouteState,
  parseRouteFromLocation,
  resolveInitialHistoryEntries,
  resolvePopStateDecision,
  RouteTarget,
  sanitizeSubTab,
} from '../utils/backNavigation';

interface RegisteredOverlay {
  id: string;
  onClose: () => void;
}

interface BackNavigationContextValue {
  currentTab: NavTab;
  currentSubTab?: string;
  navigateToTab: (tab: NavTab, subTab?: string) => void;
  navigateToSubTab: (subTab: string | undefined, defaultSubTab?: string) => void;
  registerOverlay: (overlayId: string, onClose: () => void) => () => void;
  exitPromptOpen: boolean;
  exitFallbackNotice: string | null;
  dismissExitFallbackNotice: () => void;
  stayInApp: () => void;
  confirmExitApp: () => void;
}

const BackNavigationContext = createContext<BackNavigationContextValue | null>(null);

interface BackNavigationProviderProps {
  isWorkspaceActive: boolean;
  children: React.ReactNode;
}

let overlayCounter = 0;

function triggerSupportedPlatformExit(): void {
  if (typeof window === 'undefined') return;
  const win = window as unknown as {
    Android?: { exitApp?: () => void };
    Capacitor?: { Plugins?: { App?: { exitApp?: () => void } } };
  };
  const nav = window.navigator as unknown as {
    app?: { exitApp?: () => void };
  };

  try {
    if (typeof win.Capacitor?.Plugins?.App?.exitApp === 'function') {
      win.Capacitor.Plugins.App.exitApp();
      return;
    }
  } catch {
    // Continue to next exit strategy
  }

  try {
    if (typeof win.Android?.exitApp === 'function') {
      win.Android.exitApp();
      return;
    }
  } catch {
    // Continue to next exit strategy
  }

  try {
    if (typeof nav.app?.exitApp === 'function') {
      nav.app.exitApp();
      return;
    }
  } catch {
    // Continue to web/PWA exit strategy
  }

  try {
    window.close();
  } catch {
    // Ignore browser close restrictions
  }

  try {
    window.history.back();
  } catch {
    // Ignore history back restrictions
  }
}

export const BackNavigationProvider: React.FC<BackNavigationProviderProps> = ({
  isWorkspaceActive,
  children,
}) => {
  const initialParsedRef = useRef<RouteTarget | null>(null);
  if (initialParsedRef.current === null) {
    initialParsedRef.current =
      typeof window !== 'undefined'
        ? parseRouteFromLocation(window.location.search, window.location.hash)
        : { tab: 'dashboard' };
  }

  const [route, setRoute] = useState<RouteTarget>(initialParsedRef.current);
  const [exitPromptOpen, setExitPromptOpen] = useState(false);
  const [exitFallbackNotice, setExitFallbackNotice] = useState<string | null>(null);

  const routeRef = useRef<RouteTarget>(route);
  routeRef.current = route;

  const isActiveRef = useRef(isWorkspaceActive);
  isActiveRef.current = isWorkspaceActive;

  const historyInitializedRef = useRef(false);
  const wasActiveRef = useRef(isWorkspaceActive);
  const currentDepthRef = useRef(0);
  const overlaysRef = useRef<RegisteredOverlay[]>([]);
  const pushedOverlayCountRef = useRef(0);
  const closedByPopIdsRef = useRef<Set<string>>(new Set());
  const consumedByNavIdsRef = useRef<Set<string>>(new Set());
  const pendingUiPopStepsRef = useRef(0);
  const pendingInternalPopsRef = useRef(0);
  const pendingReplaceAfterPopRef = useRef<{ tab: NavTab; subTab?: string; depth: number } | null>(
    null
  );
  const allowExitRef = useRef(false);
  const exitPromptOpenRef = useRef(false);
  exitPromptOpenRef.current = exitPromptOpen;

  const safeReplaceState = useCallback((stateObj: any, tab: NavTab, subTab?: string) => {
    if (typeof window === 'undefined') return;
    try {
      window.history.replaceState(stateObj, '', buildRouteUrl(window.location.href, tab, subTab));
    } catch {
      // Ignore sandboxed history errors
    }
  }, []);

  const safePushState = useCallback((stateObj: any, tab: NavTab, subTab?: string) => {
    if (typeof window === 'undefined') return;
    try {
      window.history.pushState(stateObj, '', buildRouteUrl(window.location.href, tab, subTab));
    } catch {
      // Ignore sandboxed history errors
    }
  }, []);

  const armDashboardGuard = useCallback(() => {
    const sentinel = resolveInitialHistoryEntries({ tab: 'dashboard' })[0];
    const homeState = createRouteState('dashboard', 0);
    safeReplaceState(sentinel, 'dashboard');
    safePushState(homeState, 'dashboard');
    currentDepthRef.current = 0;
    routeRef.current = { tab: 'dashboard' };
    setRoute({ tab: 'dashboard' });
  }, [safePushState, safeReplaceState]);

  // Initialize history guard when authenticated workspace becomes active; reset cleanly on logout
  useEffect(() => {
    if (!isWorkspaceActive) {
      const wasActive = wasActiveRef.current;
      wasActiveRef.current = false;
      historyInitializedRef.current = false;
      overlaysRef.current = [];
      pushedOverlayCountRef.current = 0;
      closedByPopIdsRef.current.clear();
      consumedByNavIdsRef.current.clear();
      pendingUiPopStepsRef.current = 0;
      pendingInternalPopsRef.current = 0;
      pendingReplaceAfterPopRef.current = null;
      allowExitRef.current = false;
      setExitPromptOpen(false);
      setExitFallbackNotice(null);
      routeRef.current = { tab: 'dashboard' };
      setRoute({ tab: 'dashboard' });
      if (wasActive && typeof window !== 'undefined') {
        try {
          if (window.history.state?.kutumbaBackGuard === true) {
            window.history.replaceState(null, '', buildRouteUrl(window.location.href, 'dashboard'));
          }
        } catch {
          // Ignore history reset error
        }
      }
      return;
    }

    wasActiveRef.current = true;

    if (historyInitializedRef.current || typeof window === 'undefined') return;
    historyInitializedRef.current = true;

    const currentHistoryState = window.history.state;
    if (
      currentHistoryState &&
      currentHistoryState.kutumbaBackGuard === true &&
      currentHistoryState.kind === 'route'
    ) {
      // Preserving an already-armed Kutumba history stack (e.g. browser reload/remount)
      const existingRoute: RouteTarget = {
        tab: currentHistoryState.tab,
        subTab: sanitizeSubTab(currentHistoryState.subTab),
      };
      currentDepthRef.current = Math.max(0, Number(currentHistoryState.depth || 0));
      setRoute(existingRoute);
      return;
    }

    const startRoute = parseRouteFromLocation(window.location.search, window.location.hash);
    const entries = resolveInitialHistoryEntries(startRoute);
    const baseSentinel = entries[0];
    safeReplaceState(baseSentinel, 'dashboard');
    for (let i = 1; i < entries.length; i += 1) {
      const entry = entries[i];
      safePushState(entry, entry.tab, entry.subTab);
      currentDepthRef.current = entry.depth;
    }
    setRoute(startRoute);
  }, [isWorkspaceActive, safePushState, safeReplaceState]);

  // Ensure Chrome Android History Manipulation Intervention trusts the Home exit guard
  // once the user has interacted with the app at least once.
  useEffect(() => {
    if (!isWorkspaceActive || typeof window === 'undefined') return;

    const ensureGestureArmed = () => {
      if (!isActiveRef.current || exitPromptOpenRef.current || allowExitRef.current) return;
      const st = window.history.state;
      if (st && st.kutumbaBackGuard === true && st.kind === 'exit-sentinel') {
        const homeState = createRouteState('dashboard', 0);
        safePushState(homeState, 'dashboard');
        currentDepthRef.current = 0;
      }
    };

    window.addEventListener('pointerdown', ensureGestureArmed, { passive: true });
    window.addEventListener('keydown', ensureGestureArmed, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', ensureGestureArmed);
      window.removeEventListener('keydown', ensureGestureArmed);
    };
  }, [isWorkspaceActive, safePushState]);

  // Single centralized popstate listener for the entire application
  useEffect(() => {
    if (!isWorkspaceActive || typeof window === 'undefined') return;

    const handlePopState = (event: PopStateEvent) => {
      const decision = resolvePopStateDecision({
        allowExit: allowExitRef.current,
        pendingInternalPops: pendingInternalPopsRef.current,
        activeOverlaysCount: overlaysRef.current.length,
        currentRoute: routeRef.current,
        incomingState: event.state,
      });

      switch (decision.type) {
        case 'ignore-exit-allowed':
          return;

        case 'consume-internal-pop': {
          pendingInternalPopsRef.current = Math.max(0, pendingInternalPopsRef.current - 1);
          const pendingReplace = pendingReplaceAfterPopRef.current;
          if (pendingReplace && pendingInternalPopsRef.current === 0) {
            pendingReplaceAfterPopRef.current = null;
            currentDepthRef.current = pendingReplace.depth;
            safeReplaceState(
              createRouteState(pendingReplace.tab, pendingReplace.depth, pendingReplace.subTab),
              pendingReplace.tab,
              pendingReplace.subTab
            );
            return;
          }
          currentDepthRef.current = decision.nextDepth;
          return;
        }

        case 'close-top-overlay': {
          const top = overlaysRef.current.pop();
          pushedOverlayCountRef.current = Math.max(0, pushedOverlayCountRef.current - 1);
          currentDepthRef.current = decision.nextDepth;
          if (top) {
            closedByPopIdsRef.current.add(top.id);
            top.onClose();
          }
          return;
        }

        case 'show-exit-prompt':
          currentDepthRef.current = -1;
          setExitFallbackNotice(null);
          setExitPromptOpen(true);
          return;

        case 'recover-to-dashboard':
          setExitPromptOpen(false);
          armDashboardGuard();
          return;

        case 'navigate-route':
          setExitPromptOpen(false);
          currentDepthRef.current = decision.nextDepth;
          setRoute({ tab: decision.tab, subTab: decision.subTab });
          return;
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, [isWorkspaceActive, armDashboardGuard]);

  const consumeActiveOverlaysForNavigation = useCallback(() => {
    pendingUiPopStepsRef.current = 0;
    const active = overlaysRef.current;
    if (active.length > 0) {
      for (const item of active) {
        consumedByNavIdsRef.current.add(item.id);
      }
      overlaysRef.current = [];
    }
  }, []);

  const navigateToTab = useCallback(
    (nextTab: NavTab, nextSubTab?: string) => {
      const cleanSub = sanitizeSubTab(nextSubTab);
      const prev = routeRef.current;
      const hadPushedOverlays = pushedOverlayCountRef.current > 0;

      setExitPromptOpen(false);
      setExitFallbackNotice(null);
      consumeActiveOverlaysForNavigation();

      if (prev.tab === nextTab && prev.subTab === cleanSub) {
        // Same destination clicked (e.g., from a drawer): simply unwind any pushed overlays
        if (hadPushedOverlays && typeof window !== 'undefined') {
          const steps = pushedOverlayCountRef.current;
          pushedOverlayCountRef.current = 0;
          pendingInternalPopsRef.current += 1;
          currentDepthRef.current = Math.max(0, currentDepthRef.current - steps);
          try {
            window.history.go(-steps);
          } catch {
            // Ignore
          }
        }
        return;
      }

      if (nextTab === 'dashboard' && !cleanSub) {
        const currentDepth = currentDepthRef.current;
        pushedOverlayCountRef.current = 0;
        routeRef.current = { tab: 'dashboard' };
        setRoute({ tab: 'dashboard' });

        if (currentDepth > 0 && typeof window !== 'undefined') {
          pendingInternalPopsRef.current += 1;
          currentDepthRef.current = 0;
          try {
            window.history.go(-currentDepth);
          } catch {
            armDashboardGuard();
          }
        } else if (currentDepth < 0) {
          armDashboardGuard();
        } else {
          safeReplaceState(createRouteState('dashboard', 0), 'dashboard');
        }
        return;
      }

      const nextRoute: RouteTarget = { tab: nextTab, subTab: cleanSub };
      routeRef.current = nextRoute;
      setRoute(nextRoute);

      if (hadPushedOverlays) {
        // Collapse extra overlays cleanly into the target module slot so Back exits straight to prior screen / Home
        const excessOverlays = Math.max(0, pushedOverlayCountRef.current - 1);
        pushedOverlayCountRef.current = 0;
        const targetDepth = Math.max(1, currentDepthRef.current - excessOverlays);
        currentDepthRef.current = targetDepth;
        if (excessOverlays > 0 && typeof window !== 'undefined') {
          pendingReplaceAfterPopRef.current = {
            tab: nextTab,
            subTab: cleanSub,
            depth: targetDepth,
          };
          pendingInternalPopsRef.current += 1;
          try {
            window.history.go(-excessOverlays);
          } catch {
            pendingReplaceAfterPopRef.current = null;
            safeReplaceState(createRouteState(nextTab, targetDepth, cleanSub), nextTab, cleanSub);
          }
        } else {
          safeReplaceState(createRouteState(nextTab, targetDepth, cleanSub), nextTab, cleanSub);
        }
        return;
      }

      const nextDepth = Math.max(1, currentDepthRef.current + 1);
      currentDepthRef.current = nextDepth;
      safePushState(createRouteState(nextTab, nextDepth, cleanSub), nextTab, cleanSub);
    },
    [armDashboardGuard, consumeActiveOverlaysForNavigation, safePushState, safeReplaceState]
  );

  const navigateToSubTab = useCallback(
    (nextSubTab: string | undefined, defaultSubTab = 'overview') => {
      const normalized =
        nextSubTab && nextSubTab !== defaultSubTab ? sanitizeSubTab(nextSubTab) : undefined;
      const prev = routeRef.current;
      if (prev.subTab === normalized) return;

      const hadDefault = !prev.subTab;
      const nextRoute: RouteTarget = { tab: prev.tab, subTab: normalized };
      routeRef.current = nextRoute;
      setRoute(nextRoute);

      if (!normalized) {
        // Returning from a nested subTab back to the module's default view
        if (currentDepthRef.current > 1 && typeof window !== 'undefined') {
          pendingInternalPopsRef.current += 1;
          currentDepthRef.current = Math.max(1, currentDepthRef.current - 1);
          try {
            window.history.back();
          } catch {
            safeReplaceState(createRouteState(prev.tab, 1), prev.tab);
          }
        } else {
          safeReplaceState(createRouteState(prev.tab, currentDepthRef.current), prev.tab);
        }
        return;
      }

      if (hadDefault) {
        const nextDepth = Math.max(1, currentDepthRef.current + 1);
        currentDepthRef.current = nextDepth;
        safePushState(createRouteState(prev.tab, nextDepth, normalized), prev.tab, normalized);
      } else {
        // Switching directly between sibling sub-tabs replaces the subTab history slot
        // so one Back returns cleanly to the module root / Home Dashboard.
        safeReplaceState(
          createRouteState(prev.tab, currentDepthRef.current, normalized),
          prev.tab,
          normalized
        );
      }
    },
    [safePushState, safeReplaceState]
  );

  const flushPendingUiPops = useCallback(() => {
    const steps = pendingUiPopStepsRef.current;
    pendingUiPopStepsRef.current = 0;
    if (steps <= 0 || typeof window === 'undefined') return;

    const actualSteps = Math.min(steps, pushedOverlayCountRef.current);
    if (actualSteps <= 0) return;

    pushedOverlayCountRef.current -= actualSteps;
    pendingInternalPopsRef.current += 1;
    currentDepthRef.current = Math.max(0, currentDepthRef.current - actualSteps);
    try {
      window.history.go(-actualSteps);
    } catch {
      // Ignore
    }
  }, []);

  const registerOverlay = useCallback(
    (overlayId: string, onClose: () => void) => {
      if (!isActiveRef.current) return () => {};

      overlaysRef.current.push({ id: overlayId, onClose });
      pushedOverlayCountRef.current += 1;
      const nextDepth = Math.max(1, currentDepthRef.current + 1);
      currentDepthRef.current = nextDepth;
      safePushState(
        createOverlayState(overlayId, routeRef.current.tab, nextDepth, routeRef.current.subTab),
        routeRef.current.tab,
        routeRef.current.subTab
      );

      return () => {
        if (closedByPopIdsRef.current.has(overlayId)) {
          closedByPopIdsRef.current.delete(overlayId);
          return;
        }
        if (consumedByNavIdsRef.current.has(overlayId)) {
          consumedByNavIdsRef.current.delete(overlayId);
          return;
        }

        const idx = overlaysRef.current.findIndex((o) => o.id === overlayId);
        if (idx >= 0) {
          overlaysRef.current.splice(idx, 1);
          pendingUiPopStepsRef.current += 1;
          queueMicrotask(flushPendingUiPops);
        }
      };
    },
    [flushPendingUiPops, safePushState]
  );

  const stayInApp = useCallback(() => {
    setExitPromptOpen(false);
    setExitFallbackNotice(null);
    routeRef.current = { tab: 'dashboard' };
    setRoute({ tab: 'dashboard' });
    if (typeof window !== 'undefined') {
      const st = window.history.state;
      if (!st || st.kutumbaBackGuard !== true || st.kind === 'exit-sentinel') {
        const homeState = createRouteState('dashboard', 0);
        safePushState(homeState, 'dashboard');
        currentDepthRef.current = 0;
      }
    }
  }, [safePushState]);

  const confirmExitApp = useCallback(() => {
    allowExitRef.current = true;
    setExitPromptOpen(false);
    triggerSupportedPlatformExit();

    // If running in a standalone browser tab opened directly to /, window.close() may be ignored
    // and history.back() at index 0 is a no-op. Re-arm safely instead of trapping the tab.
    if (typeof window !== 'undefined') {
      window.setTimeout(() => {
        if (!window.closed && isActiveRef.current) {
          allowExitRef.current = false;
          const homeState = createRouteState('dashboard', 0);
          safePushState(homeState, 'dashboard');
          currentDepthRef.current = 0;
          setExitFallbackNotice(
            'To exit on a browser tab, close this tab or browser window.'
          );
        }
      }, 350);
    }
  }, [safePushState]);

  const dismissExitFallbackNotice = useCallback(() => {
    setExitFallbackNotice(null);
  }, []);

  return (
    <BackNavigationContext.Provider
      value={{
        currentTab: route.tab,
        currentSubTab: route.subTab,
        navigateToTab,
        navigateToSubTab,
        registerOverlay,
        exitPromptOpen,
        exitFallbackNotice,
        dismissExitFallbackNotice,
        stayInApp,
        confirmExitApp,
      }}
    >
      {children}
    </BackNavigationContext.Provider>
  );
};

export function useBackNavigation(): BackNavigationContextValue {
  const ctx = useContext(BackNavigationContext);
  if (!ctx) {
    throw new Error('useBackNavigation must be used inside BackNavigationProvider');
  }
  return ctx;
}

export function useBackNavigationOptional(): BackNavigationContextValue | null {
  return useContext(BackNavigationContext);
}

/**
 * Registers an open modal, drawer, or popup with the centralized Back button stack
 * so pressing Back dismisses the topmost overlay cleanly before navigating routes.
 * Safe no-op when rendered outside BackNavigationProvider (e.g., unit tests).
 */
export function useBackOverlay(isOpen: boolean, onClose: () => void): void {
  const backNav = useContext(BackNavigationContext);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const idRef = useRef<string | null>(null);
  if (idRef.current === null) {
    overlayCounter += 1;
    idRef.current = `overlay-${overlayCounter}`;
  }

  useEffect(() => {
    if (!isOpen || !backNav) return;
    const unregister = backNav.registerOverlay(idRef.current!, () => {
      onCloseRef.current();
    });
    return unregister;
  }, [isOpen, backNav]);
}
