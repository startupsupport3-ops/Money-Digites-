import type { NavTab } from '../components/Navigation';

export const VALID_NAV_TABS: readonly NavTab[] = [
  'dashboard',
  'calendar',
  'rentalHouses',
  'expenses',
  'credits',
  'bankAccounts',
  'creditCards',
  'budgets',
  'business',
  'vehicles',
  'savings',
  'loans',
  'chitti',
  'moneyGiven',
  'csvImport',
  'aiCoach',
  'reminders',
  'reports',
  'admin',
] as const;

const VALID_TAB_SET = new Set<string>(VALID_NAV_TABS);

export type KutumbaHistoryEntryKind = 'exit-sentinel' | 'route' | 'overlay';

export interface KutumbaHistoryState {
  kutumbaBackGuard: true;
  kind: KutumbaHistoryEntryKind;
  tab: NavTab;
  subTab?: string;
  overlayId?: string;
  depth: number;
}

export interface RouteTarget {
  tab: NavTab;
  subTab?: string;
}

export function isValidNavTab(value: unknown): value is NavTab {
  return typeof value === 'string' && VALID_TAB_SET.has(value);
}

export function isKutumbaHistoryState(raw: unknown): raw is KutumbaHistoryState {
  if (!raw || typeof raw !== 'object') return false;
  const obj = raw as Record<string, unknown>;
  if (obj.kutumbaBackGuard !== true) return false;
  if (obj.kind !== 'exit-sentinel' && obj.kind !== 'route' && obj.kind !== 'overlay') return false;
  if (!isValidNavTab(obj.tab)) return false;
  if (typeof obj.depth !== 'number' || !Number.isFinite(obj.depth)) return false;
  return true;
}

export function hasOAuthCallbackParams(search: string, hash: string): boolean {
  const combined = `${search || ''}&${hash || ''}`;
  return /(?:[?&#])(code|state|access_token|id_token|oobCode|mode=resetPassword)=/i.test(combined);
}

export function sanitizeSubTab(subTab?: string | null): string | undefined {
  if (!subTab || typeof subTab !== 'string') return undefined;
  const cleaned = subTab.trim().replace(/[^a-zA-Z0-9_-]/g, '');
  return cleaned || undefined;
}

export function parseRouteFromLocation(search: string, hash: string): RouteTarget {
  if (hasOAuthCallbackParams(search, hash)) {
    return { tab: 'dashboard' };
  }

  // 1. Check hash first (#vehicles, #/vehicles/documents, #expenses/house_rent)
  const rawHash = String(hash || '').replace(/^#\/?/, '').trim();
  if (rawHash && !rawHash.includes('=')) {
    const [rawTab, rawSub] = rawHash.split('/').filter(Boolean);
    if (isValidNavTab(rawTab)) {
      return { tab: rawTab, subTab: sanitizeSubTab(rawSub) };
    }
  }

  // 2. Check query parameters (?tab=vehicles&section=fuel)
  try {
    const params = new URLSearchParams(search || '');
    const qTab = params.get('tab');
    const qSub = params.get('section') || params.get('subTab');
    if (isValidNavTab(qTab)) {
      return { tab: qTab, subTab: sanitizeSubTab(qSub) };
    }
  } catch {
    // Ignore malformed query strings
  }

  return { tab: 'dashboard' };
}

export function buildRouteHash(tab: NavTab, subTab?: string): string {
  const safeSub = sanitizeSubTab(subTab);
  if (tab === 'dashboard' && !safeSub) return '#dashboard';
  return safeSub ? `#${tab}/${safeSub}` : `#${tab}`;
}

export function buildRouteUrl(currentHref: string, tab: NavTab, subTab?: string): string {
  const targetHash = buildRouteHash(tab, subTab);
  try {
    const url = new URL(currentHref);
    if (hasOAuthCallbackParams(url.search, url.hash)) {
      return currentHref;
    }
    url.hash = targetHash;
    return url.toString();
  } catch {
    return targetHash;
  }
}

export function createExitSentinelState(): KutumbaHistoryState {
  return {
    kutumbaBackGuard: true,
    kind: 'exit-sentinel',
    tab: 'dashboard',
    depth: -1,
  };
}

export function createRouteState(tab: NavTab, depth: number, subTab?: string): KutumbaHistoryState {
  return {
    kutumbaBackGuard: true,
    kind: 'route',
    tab,
    subTab: sanitizeSubTab(subTab),
    depth: Math.max(0, depth),
  };
}

export function createOverlayState(
  overlayId: string,
  tab: NavTab,
  depth: number,
  subTab?: string
): KutumbaHistoryState {
  return {
    kutumbaBackGuard: true,
    kind: 'overlay',
    tab,
    subTab: sanitizeSubTab(subTab),
    overlayId,
    depth: Math.max(0, depth),
  };
}

/**
 * Computes the deterministic initial history stack when the authenticated workspace starts.
 * Deep links to any module automatically get a Home Dashboard entry underneath so Back
 * returns to Home Dashboard instead of exiting the application.
 */
export function resolveInitialHistoryEntries(initialRoute: RouteTarget): KutumbaHistoryState[] {
  const entries: KutumbaHistoryState[] = [
    createExitSentinelState(),
    createRouteState('dashboard', 0),
  ];

  if (initialRoute.tab !== 'dashboard') {
    entries.push(createRouteState(initialRoute.tab, 1));
    if (initialRoute.subTab) {
      entries.push(createRouteState(initialRoute.tab, 2, initialRoute.subTab));
    }
  } else if (initialRoute.subTab) {
    entries.push(createRouteState('dashboard', 1, initialRoute.subTab));
  }

  return entries;
}

export type PopStateDecision =
  | { type: 'ignore-exit-allowed' }
  | { type: 'consume-internal-pop'; nextDepth: number }
  | { type: 'close-top-overlay'; nextDepth: number }
  | { type: 'show-exit-prompt'; nextDepth: -1 }
  | { type: 'navigate-route'; tab: NavTab; subTab?: string; nextDepth: number }
  | { type: 'recover-to-dashboard'; nextDepth: 0 };

export function resolvePopStateDecision(params: {
  allowExit: boolean;
  pendingInternalPops: number;
  activeOverlaysCount: number;
  currentRoute: RouteTarget;
  incomingState: unknown;
}): PopStateDecision {
  const { allowExit, pendingInternalPops, activeOverlaysCount, currentRoute, incomingState } = params;

  if (allowExit) {
    return { type: 'ignore-exit-allowed' };
  }

  const parsedIncoming = isKutumbaHistoryState(incomingState) ? incomingState : null;

  if (pendingInternalPops > 0) {
    return {
      type: 'consume-internal-pop',
      nextDepth: parsedIncoming ? parsedIncoming.depth : 0,
    };
  }

  if (activeOverlaysCount > 0) {
    return {
      type: 'close-top-overlay',
      nextDepth: parsedIncoming ? Math.max(0, parsedIncoming.depth) : 0,
    };
  }

  if (parsedIncoming) {
    if (parsedIncoming.kind === 'exit-sentinel') {
      if (currentRoute.tab !== 'dashboard' || Boolean(currentRoute.subTab)) {
        // Safety guard: if a user somehow landed on exit-sentinel while still inside a module,
        // redirect cleanly to Home Dashboard instead of showing an exit confirmation prematurely.
        return { type: 'recover-to-dashboard', nextDepth: 0 };
      }
      return { type: 'show-exit-prompt', nextDepth: -1 };
    }

    return {
      type: 'navigate-route',
      tab: parsedIncoming.tab,
      subTab: parsedIncoming.subTab,
      nextDepth: Math.max(0, parsedIncoming.depth),
    };
  }

  // Foreign or null browser state when popping back inside an active workspace
  if (currentRoute.tab !== 'dashboard' || Boolean(currentRoute.subTab)) {
    return { type: 'recover-to-dashboard', nextDepth: 0 };
  }

  return { type: 'show-exit-prompt', nextDepth: -1 };
}
