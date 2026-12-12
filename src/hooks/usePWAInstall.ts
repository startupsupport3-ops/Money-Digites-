import { useEffect, useState, useCallback } from 'react';

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform?: string }>;
}

export type InstallAttemptOutcome = 'accepted' | 'dismissed' | 'unavailable' | 'error';

export interface InstallPromptResult {
  installed: boolean;
  outcome: InstallAttemptOutcome;
}

export interface PWAState {
  deferredPrompt: BeforeInstallPromptEvent | null;
  isInstalled: boolean;
  isIOS: boolean;
  isAndroid: boolean;
  isInAppBrowser: boolean;
  swControlled: boolean;
  swRegistered: boolean;
  isSecureContext: boolean;
  isPrompting: boolean;
  lastInstallOutcome: InstallAttemptOutcome | null;
}

export function detectIOSFromUA(ua: string): boolean {
  return /iphone|ipad|ipod/.test(ua.toLowerCase());
}

export function detectAndroidFromUA(ua: string): boolean {
  return /android/.test(ua.toLowerCase());
}

export function detectInAppBrowserFromUA(ua: string): boolean {
  const lower = ua.toLowerCase();
  return /fban|fbav|instagram|whatsapp|line\/|micromessenger|gsa\/|; wv\)|webview/.test(lower);
}

/**
 * Consumes a single-use BeforeInstallPromptEvent safely.
 * Chromium allows calling .prompt() only ONCE per event instance; always clears
 * the event reference even if dismissed or errored so stale prompts never fail silently.
 */
export async function consumeDeferredInstallPrompt(
  promptEvent: BeforeInstallPromptEvent | null | undefined,
  onClearPrompt?: () => void
): Promise<InstallPromptResult> {
  if (!promptEvent || typeof promptEvent.prompt !== 'function') {
    onClearPrompt?.();
    return { installed: false, outcome: 'unavailable' };
  }

  // Clear immediately before awaiting so a second click cannot reuse a single-use event
  onClearPrompt?.();
  try {
    await promptEvent.prompt();
    const choice = await promptEvent.userChoice;
    if (choice?.outcome === 'accepted') {
      return { installed: true, outcome: 'accepted' };
    }
    return { installed: false, outcome: 'dismissed' };
  } catch {
    return { installed: false, outcome: 'error' };
  }
}

export function detectStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const matchDisplayMode = (mode: string) =>
    typeof window.matchMedia === 'function' && window.matchMedia(`(display-mode: ${mode})`).matches;

  return (
    matchDisplayMode('standalone') ||
    matchDisplayMode('fullscreen') ||
    matchDisplayMode('minimal-ui') ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true ||
    document.referrer.startsWith('android-app://')
  );
}

const initialUA = typeof window !== 'undefined' ? window.navigator.userAgent : '';

let globalState: PWAState = {
  deferredPrompt: null,
  isInstalled: detectStandalone(),
  isIOS: detectIOSFromUA(initialUA),
  isAndroid: detectAndroidFromUA(initialUA),
  isInAppBrowser: detectInAppBrowserFromUA(initialUA),
  swControlled:
    typeof navigator !== 'undefined' &&
    'serviceWorker' in navigator &&
    Boolean(navigator.serviceWorker.controller),
  swRegistered: false,
  isSecureContext: typeof window !== 'undefined' ? Boolean(window.isSecureContext) : false,
  isPrompting: false,
  lastInstallOutcome: null,
};

const listeners = new Set<() => void>();
let initialized = false;

function notify() {
  for (const listener of listeners) {
    listener();
  }
}

function updateState(patch: Partial<PWAState>) {
  globalState = { ...globalState, ...patch };
  notify();
}

async function refreshServiceWorkerStatus() {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  try {
    const reg =
      (await navigator.serviceWorker.getRegistration('/')) ||
      (await navigator.serviceWorker.getRegistration());
    updateState({
      swRegistered: Boolean(reg && (reg.active || reg.waiting || reg.installing)),
      swControlled: Boolean(navigator.serviceWorker.controller),
    });
  } catch {
    // Ignore SW inspection failure
  }
}

export function initGlobalPWAListeners() {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  const ua = window.navigator.userAgent || '';
  updateState({
    isInstalled: detectStandalone(),
    isIOS: detectIOSFromUA(ua),
    isAndroid: detectAndroidFromUA(ua),
    isInAppBrowser: detectInAppBrowserFromUA(ua),
    isSecureContext: Boolean(window.isSecureContext),
  });

  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    updateState({
      deferredPrompt: e as BeforeInstallPromptEvent,
      lastInstallOutcome: null,
    });
  });

  window.addEventListener('appinstalled', () => {
    updateState({
      isInstalled: true,
      deferredPrompt: null,
      isPrompting: false,
      lastInstallOutcome: 'accepted',
    });
  });

  const syncStandaloneAndSw = () => {
    updateState({
      isInstalled: detectStandalone(),
      isSecureContext: Boolean(window.isSecureContext),
    });
    void refreshServiceWorkerStatus();
  };

  if (typeof window.matchMedia === 'function') {
    for (const mode of ['standalone', 'fullscreen', 'minimal-ui']) {
      const mq = window.matchMedia(`(display-mode: ${mode})`);
      if (typeof mq.addEventListener === 'function') {
        mq.addEventListener('change', syncStandaloneAndSw);
      }
    }
  }

  window.addEventListener('pageshow', syncStandaloneAndSw);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      syncStandaloneAndSw();
    }
  });

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      updateState({
        swControlled: Boolean(navigator.serviceWorker.controller),
        swRegistered: true,
      });
    });
    navigator.serviceWorker.ready
      .then(() => {
        void refreshServiceWorkerStatus();
      })
      .catch(() => {});
    void refreshServiceWorkerStatus();
  }
}

// Initialize eagerly at module evaluation so beforeinstallprompt is never missed pre-login
initGlobalPWAListeners();

export function usePWAInstall() {
  const [state, setState] = useState<PWAState>(globalState);

  useEffect(() => {
    initGlobalPWAListeners();
    setState(globalState);
    const onChange = () => setState(globalState);
    listeners.add(onChange);
    void refreshServiceWorkerStatus();
    return () => {
      listeners.delete(onChange);
    };
  }, []);

  const install = useCallback(async (): Promise<InstallPromptResult> => {
    if (globalState.isPrompting) {
      return { installed: false, outcome: 'unavailable' };
    }
    const promptEvent = globalState.deferredPrompt;
    if (!promptEvent) {
      updateState({ lastInstallOutcome: 'unavailable' });
      return { installed: false, outcome: 'unavailable' };
    }

    updateState({ isPrompting: true });
    const result = await consumeDeferredInstallPrompt(promptEvent, () => {
      updateState({ deferredPrompt: null });
    });

    updateState({
      isPrompting: false,
      isInstalled: result.installed ? true : detectStandalone(),
      lastInstallOutcome: result.outcome,
    });
    return result;
  }, []);

  return {
    isInstallable: Boolean(state.deferredPrompt),
    isInstalled: state.isInstalled,
    isIOS: state.isIOS,
    isAndroid: state.isAndroid,
    isInAppBrowser: state.isInAppBrowser,
    swControlled: state.swControlled,
    swRegistered: state.swRegistered,
    isSecureContext: state.isSecureContext,
    isPrompting: state.isPrompting,
    lastInstallOutcome: state.lastInstallOutcome,
    install,
  };
}

export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return isOnline;
}
