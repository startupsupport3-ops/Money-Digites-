const VALID_FIREBASE_AUTH_HOST_RE = /^[a-z0-9-]+\.(firebaseapp\.com|web\.app)$/i;

const FORWARDED_REQUEST_HEADERS = [
  'accept',
  'accept-language',
  'cache-control',
  'content-type',
  'cookie',
  'origin',
  'pragma',
  'referer',
  'user-agent',
] as const;

const HOP_BY_HOP_OR_CONFLICT_RESPONSE_HEADERS = new Set([
  'connection',
  'content-encoding',
  'content-length',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'strict-transport-security',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'x-frame-options',
]);

export function resolveUpstreamFirebaseAuthHost(config: {
  authDomain?: unknown;
  projectId?: unknown;
}): string | null {
  const rawAuthDomain = typeof config.authDomain === 'string' ? config.authDomain.trim().toLowerCase() : '';
  if (rawAuthDomain && VALID_FIREBASE_AUTH_HOST_RE.test(rawAuthDomain)) {
    return rawAuthDomain;
  }
  const projectId = typeof config.projectId === 'string' ? config.projectId.trim().toLowerCase() : '';
  if (projectId && /^[a-z0-9-]+$/.test(projectId)) {
    const candidate = `${projectId}.firebaseapp.com`;
    if (VALID_FIREBASE_AUTH_HOST_RE.test(candidate)) {
      return candidate;
    }
  }
  return null;
}

export function isAllowedFirebaseProxyPath(rawOriginalUrl: string): boolean {
  if (typeof rawOriginalUrl !== 'string' || !rawOriginalUrl) return false;
  if (/[\r\n\0\\@]/.test(rawOriginalUrl)) return false;
  if (rawOriginalUrl.startsWith('//')) return false;

  const qIdx = rawOriginalUrl.indexOf('?');
  const rawPath = qIdx >= 0 ? rawOriginalUrl.slice(0, qIdx) : rawOriginalUrl;

  let decodedPath = rawPath;
  try {
    decodedPath = decodeURIComponent(rawPath);
  } catch {
    return false;
  }

  if (decodedPath.includes('..') || decodedPath.includes('\\') || /[\r\n\0]/.test(decodedPath)) {
    return false;
  }

  return (
    rawPath === '/__/auth' ||
    rawPath.startsWith('/__/auth/') ||
    rawPath === '/__/firebase/init.json'
  );
}

export function buildUpstreamFirebaseProxyUrl(
  upstreamHost: string,
  originalUrl: string
): URL | null {
  const cleanHost = String(upstreamHost || '').trim().toLowerCase();
  if (!VALID_FIREBASE_AUTH_HOST_RE.test(cleanHost)) return null;
  if (!isAllowedFirebaseProxyPath(originalUrl)) return null;

  try {
    const target = new URL(originalUrl, `https://${cleanHost}`);
    if (target.protocol !== 'https:' || target.hostname.toLowerCase() !== cleanHost) {
      return null;
    }
    return target;
  } catch {
    return null;
  }
}

export function sanitizeProxyRequestHeaders(
  incomingHeaders: Record<string, string | string[] | undefined>
): Record<string, string> {
  const sanitized: Record<string, string> = {};
  for (const key of FORWARDED_REQUEST_HEADERS) {
    const raw = incomingHeaders[key];
    const value = Array.isArray(raw) ? raw.join(', ') : raw;
    if (typeof value === 'string' && value.length > 0) {
      const cleaned = value.replace(/[\r\n]+/g, ' ').trim();
      if (cleaned) {
        sanitized[key] = cleaned;
      }
    }
  }
  return sanitized;
}

export function rewriteSetCookieForFirstParty(
  setCookieHeader: string,
  upstreamHost: string
): string {
  const cleanUpstream = upstreamHost.trim().toLowerCase();
  const segments = setCookieHeader.split(';');
  const rewritten = segments.filter((segment, index) => {
    if (index === 0) return true;
    const trimmed = segment.trim().toLowerCase();
    if (!trimmed.startsWith('domain=')) return true;
    const domainVal = trimmed.slice('domain='.length).replace(/^\./, '');
    if (
      domainVal === cleanUpstream ||
      domainVal.endsWith('.firebaseapp.com') ||
      domainVal.endsWith('.web.app')
    ) {
      return false;
    }
    return true;
  });
  return rewritten.join(';');
}

export function rewriteLocationHeaderForProxy(
  locationHeader: string,
  upstreamHost: string,
  requestOrigin?: string | null
): string {
  const trimmed = String(locationHeader || '').trim();
  if (!trimmed || !requestOrigin) return trimmed;

  try {
    const parsedLoc = new URL(trimmed, `https://${upstreamHost}`);
    if (
      parsedLoc.hostname.toLowerCase() === upstreamHost.toLowerCase() &&
      parsedLoc.pathname.startsWith('/__/')
    ) {
      const originBase = new URL(requestOrigin);
      return `${originBase.origin}${parsedLoc.pathname}${parsedLoc.search}${parsedLoc.hash}`;
    }
    return trimmed;
  } catch {
    return trimmed;
  }
}

export function filterUpstreamResponseHeaders(
  headers: Iterable<[string, string]>,
  upstreamHost: string,
  requestOrigin?: string | null
): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  for (const [rawKey, rawValue] of headers) {
    const key = rawKey.toLowerCase();
    if (HOP_BY_HOP_OR_CONFLICT_RESPONSE_HEADERS.has(key) || key === 'set-cookie') {
      continue;
    }
    if (key === 'location') {
      out.push(['Location', rewriteLocationHeaderForProxy(rawValue, upstreamHost, requestOrigin)]);
      continue;
    }
    out.push([rawKey, rawValue]);
  }
  return out;
}

export function buildPublicFirebaseInitPayload(
  config: {
    projectId: string;
    appId: string;
    apiKey: string;
    authDomain: string;
    storageBucket?: string;
    messagingSenderId?: string;
  },
  requestHost?: string | null
): Record<string, string> {
  const host = String(requestHost || '').trim().toLowerCase();
  const useRequestHost =
    host &&
    !host.startsWith('localhost') &&
    !host.startsWith('127.0.0.1') &&
    !host.endsWith('.run.app') &&
    /^[a-z0-9.-]+(?::\d{1,5})?$/i.test(host);

  return {
    apiKey: config.apiKey,
    appId: config.appId,
    authDomain: useRequestHost ? host : config.authDomain,
    messagingSenderId: config.messagingSenderId || '',
    projectId: config.projectId,
    storageBucket: config.storageBucket || '',
  };
}
