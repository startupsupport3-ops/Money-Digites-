export const WELCOME_SPLASH_MESSAGE = 'TM Cashbook';
export const WELCOME_SPLASH_TAGLINE = 'Powered by TM Digital';
export const SPLASH_STATUS_MESSAGE = 'Preparing your secure cashbook...';
export const SLOW_SERVER_MESSAGE =
  'Server is taking longer than usual. Please wait or try again.';
export const CONNECTION_RETRY_MESSAGE =
  'TM Cashbook is temporarily unavailable. Please try again.';

export class ColdStartTransientError extends Error {
  readonly isTransient = true;
  readonly status?: number;

  constructor(message: string = SLOW_SERVER_MESSAGE, status?: number) {
    super(message);
    this.name = 'ColdStartTransientError';
    this.status = status;
  }
}

export function isTransientColdStartStatus(status: number): boolean {
  return status === 408 || status === 429 || (status >= 500 && status <= 599);
}

export function isTransientStartupError(err: unknown): boolean {
  if (!err) return false;
  if (err instanceof ColdStartTransientError) return true;
  if (typeof err === 'object' && err !== null) {
    const anyErr = err as { isTransient?: boolean; status?: number; name?: string };
    if (anyErr.isTransient) return true;
    if (typeof anyErr.status === 'number' && isTransientColdStartStatus(anyErr.status)) {
      return true;
    }
    if (anyErr.name === 'AbortError') return true;
  }
  const msg = String((err as { message?: string })?.message || err || '').toLowerCase();
  return (
    msg.includes('failed to fetch') ||
    msg.includes('network') ||
    msg.includes('aborted') ||
    msg.includes('timeout') ||
    msg.includes('502') ||
    msg.includes('503') ||
    msg.includes('504') ||
    msg.includes('initializing')
  );
}

export function looksLikeHtmlPayload(text: string): boolean {
  const sample = text.trim().slice(0, 256).toLowerCase();
  return (
    sample.startsWith('<') ||
    sample.includes('<!doctype html') ||
    sample.includes('<html') ||
    sample.includes('<body')
  );
}

export async function parseJsonResponseSafe<T = unknown>(res: Response): Promise<T> {
  if (isTransientColdStartStatus(res.status)) {
    throw new ColdStartTransientError(SLOW_SERVER_MESSAGE, res.status);
  }
  const text = await res.text();
  const trimmed = text.trim();
  if (!trimmed) {
    throw new ColdStartTransientError(SLOW_SERVER_MESSAGE, res.status);
  }
  if (looksLikeHtmlPayload(trimmed)) {
    throw new ColdStartTransientError(SLOW_SERVER_MESSAGE, res.status);
  }
  try {
    return JSON.parse(trimmed) as T;
  } catch {
    throw new ColdStartTransientError(SLOW_SERVER_MESSAGE, res.status);
  }
}

export async function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit = {},
  timeoutMs: number = 15_000
): Promise<Response> {
  const controller = new AbortController();
  const externalSignal = init.signal;
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      throw new ColdStartTransientError(SLOW_SERVER_MESSAGE);
    }
    throw err;
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

export function sanitizeCustomerErrorMessage(
  raw: unknown,
  fallback: string = CONNECTION_RETRY_MESSAGE
): string {
  const text = String(
    typeof raw === 'string' ? raw : (raw as { message?: string })?.message || ''
  ).trim();
  if (!text) return fallback;

  const lower = text.toLowerCase();
  const exposesTechnicalDetail =
    lower.includes('http ') ||
    lower.includes('502') ||
    lower.includes('503') ||
    lower.includes('504') ||
    lower.includes('<!doctype') ||
    lower.includes('<html') ||
    lower.includes('json') ||
    lower.includes('render') ||
    lower.includes('localhost') ||
    lower.includes('127.0.0.1') ||
    lower.includes('firebase') ||
    lower.includes('firestore') ||
    lower.includes('stack') ||
    lower.includes('syntaxerror') ||
    lower.includes('typeerror') ||
    lower.includes('econn') ||
    lower.includes('/api/') ||
    lower.includes('process.env') ||
    lower.includes('offline shell') ||
    lower.includes('database connection');

  if (exposesTechnicalDetail) {
    return lower.includes('timeout') ||
      lower.includes('502') ||
      lower.includes('503') ||
      lower.includes('504') ||
      lower.includes('initializing')
      ? SLOW_SERVER_MESSAGE
      : fallback;
  }

  return text;
}

export interface ReadinessPollOptions {
  fetchFn?: typeof fetch;
  healthUrl?: string;
  maxWaitMs?: number;
  probeTimeoutMs?: number;
  slowThresholdMs?: number;
  onSlowServer?: () => void;
  signal?: AbortSignal;
}

export async function waitForServerReadiness(
  options: ReadinessPollOptions = {}
): Promise<boolean> {
  const fetchImpl = options.fetchFn || fetch;
  const healthUrl = options.healthUrl || '/api/health';
  const maxWaitMs = options.maxWaitMs ?? 35_000;
  const probeTimeoutMs = options.probeTimeoutMs ?? 8_000;
  const slowThresholdMs = options.slowThresholdMs ?? 6_000;

  const startedAt = Date.now();
  let notifiedSlow = false;
  let attempt = 0;

  while (Date.now() - startedAt < maxWaitMs) {
    if (options.signal?.aborted) return false;

    if (!notifiedSlow && Date.now() - startedAt >= slowThresholdMs) {
      notifiedSlow = true;
      options.onSlowServer?.();
    }

    attempt += 1;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), probeTimeoutMs);
    try {
      const res = await fetchImpl(healthUrl, {
        cache: 'no-store',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      if (res.ok) {
        const data = await parseJsonResponseSafe<{ ok?: boolean }>(res);
        if (data && data.ok === true) {
          return true;
        }
      }
    } catch {
      // Transient cold start; wait and probe again
    } finally {
      clearTimeout(timer);
    }

    if (options.signal?.aborted) return false;
    const elapsed = Date.now() - startedAt;
    if (!notifiedSlow && elapsed >= slowThresholdMs) {
      notifiedSlow = true;
      options.onSlowServer?.();
    }
    if (elapsed >= maxWaitMs) break;

    const delayMs = Math.min(4_000, 1_000 + attempt * 600);
    await new Promise<void>((resolve) => {
      const t = setTimeout(resolve, delayMs);
      if (options.signal) {
        options.signal.addEventListener(
          'abort',
          () => {
            clearTimeout(t);
            resolve();
          },
          { once: true }
        );
      }
    });
  }

  return false;
}
