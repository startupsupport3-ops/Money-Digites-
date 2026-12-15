export interface FirebaseClientConfigShape {
  projectId: string;
  appId: string;
  apiKey: string;
  authDomain: string;
  firestoreDatabaseId?: string;
  storageBucket?: string;
  messagingSenderId?: string;
  measurementId?: string;
  oAuthClientId?: string;
  recaptchaSiteKey?: string;
}

export interface RuntimeLocationLike {
  protocol?: string;
  host?: string;
  hostname?: string;
  inIframe?: boolean;
}

const VALID_HOSTNAME_RE = /^[a-z0-9.-]+(?::\d{1,5})?$/i;

export function isLocalHostname(hostname: string): boolean {
  const clean = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  return (
    !clean ||
    clean === 'localhost' ||
    clean === '127.0.0.1' ||
    clean === '0.0.0.0' ||
    clean === '::1' ||
    clean.endsWith('.local')
  );
}

export function isFirebaseManagedHostname(hostname: string): boolean {
  const clean = hostname.trim().toLowerCase();
  return clean.endsWith('.firebaseapp.com') || clean.endsWith('.web.app');
}

export function isEphemeralPreviewHostname(hostname: string): boolean {
  const clean = hostname.trim().toLowerCase();
  return clean.endsWith('.run.app');
}

export function shouldUseSameOriginAuthDomain(
  runtimeLocation?: RuntimeLocationLike | null
): boolean {
  if (!runtimeLocation) return false;
  const protocol = String(runtimeLocation.protocol || '').toLowerCase();
  const host = String(runtimeLocation.host || '').trim().toLowerCase();
  const hostname = String(runtimeLocation.hostname || host.split(':')[0] || '')
    .trim()
    .toLowerCase();

  if (protocol !== 'https:' || !host || !hostname) {
    return false;
  }
  if (runtimeLocation.inIframe) {
    return false;
  }
  if (
    isLocalHostname(hostname) ||
    isFirebaseManagedHostname(hostname) ||
    isEphemeralPreviewHostname(hostname)
  ) {
    return false;
  }
  return VALID_HOSTNAME_RE.test(host);
}

export function resolveFirebaseAuthDomain(
  defaultAuthDomain: string,
  options?: {
    explicitAuthDomain?: string | null;
    runtimeLocation?: RuntimeLocationLike | null;
  }
): string {
  const explicit = String(options?.explicitAuthDomain || '').trim().toLowerCase();
  if (explicit && VALID_HOSTNAME_RE.test(explicit)) {
    return explicit;
  }

  const runtimeLoc: RuntimeLocationLike | null =
    options?.runtimeLocation ??
    (typeof window !== 'undefined' && window.location
      ? {
          protocol: window.location.protocol,
          host: window.location.host,
          hostname: window.location.hostname,
          inIframe: window.self !== window.top,
        }
      : null);

  if (shouldUseSameOriginAuthDomain(runtimeLoc)) {
    return String(runtimeLoc!.host).trim().toLowerCase();
  }

  return defaultAuthDomain;
}

export function resolveFirebaseClientConfig<T extends FirebaseClientConfigShape>(
  baseConfig: T,
  options?: {
    explicitAuthDomain?: string | null;
    runtimeLocation?: RuntimeLocationLike | null;
  }
): T {
  const explicitFromEnv =
    typeof import.meta !== 'undefined' && (import.meta as any)?.env?.VITE_FIREBASE_AUTH_DOMAIN
      ? String((import.meta as any).env.VITE_FIREBASE_AUTH_DOMAIN)
      : undefined;

  const resolvedAuthDomain = resolveFirebaseAuthDomain(baseConfig.authDomain, {
    explicitAuthDomain: options?.explicitAuthDomain ?? explicitFromEnv,
    runtimeLocation: options?.runtimeLocation,
  });

  if (resolvedAuthDomain === baseConfig.authDomain) {
    return baseConfig;
  }

  return {
    ...baseConfig,
    authDomain: resolvedAuthDomain,
  };
}

export const GOOGLE_REDIRECT_PENDING_KEY = 'tm_google_redirect_pending';

export function markGoogleRedirectPending(pending: boolean): void {
  if (typeof window === 'undefined' || !window.sessionStorage) return;
  try {
    if (pending) {
      window.sessionStorage.setItem(GOOGLE_REDIRECT_PENDING_KEY, String(Date.now()));
    } else {
      window.sessionStorage.removeItem(GOOGLE_REDIRECT_PENDING_KEY);
    }
  } catch {
    // Ignore restricted sessionStorage errors in private mode
  }
}

export function hasPendingGoogleRedirectFlag(maxAgeMs: number = 10 * 60 * 1000): boolean {
  if (typeof window === 'undefined' || !window.sessionStorage) return false;
  try {
    const raw = window.sessionStorage.getItem(GOOGLE_REDIRECT_PENDING_KEY);
    if (!raw) return false;
    const ts = Number(raw);
    if (!Number.isFinite(ts) || Date.now() - ts > maxAgeMs) {
      window.sessionStorage.removeItem(GOOGLE_REDIRECT_PENDING_KEY);
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function isMobileOrTouchBrowser(userAgent?: string): boolean {
  const ua =
    userAgent ??
    (typeof navigator !== 'undefined' ? navigator.userAgent || '' : '');
  return /Android|iPhone|iPad|iPod|Mobile|webOS|BlackBerry|IEMobile|Opera Mini/i.test(ua);
}
