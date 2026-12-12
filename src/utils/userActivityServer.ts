import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import {
  ActivityLoginMethod,
  UserActivityStore,
  createEmptyActivityStore,
  normalizeActivityStore,
} from './userActivity';

const GOOGLE_SECURETOKEN_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

interface CertCacheState {
  certs: Record<string, string>;
  expiresAtMs: number;
}

let certCache: CertCacheState = {
  certs: {},
  expiresAtMs: 0,
};

export interface VerifiedFirebaseTokenUser {
  uid: string;
  email: string | null;
  emailVerified?: boolean;
  displayName: string | null;
  loginMethod: ActivityLoginMethod;
}

export function getActivityFilePath(dataDir: string): string {
  return path.join(dataDir, 'user_activity.json');
}

export function loadUserActivityStore(dataDir: string): UserActivityStore {
  const filePath = getActivityFilePath(dataDir);
  try {
    if (!fs.existsSync(filePath)) {
      return createEmptyActivityStore();
    }
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    return normalizeActivityStore(raw);
  } catch {
    return createEmptyActivityStore();
  }
}

export function saveUserActivityStore(dataDir: string, store: UserActivityStore): void {
  try {
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    const filePath = getActivityFilePath(dataDir);
    const tmpPath = `${filePath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), 'utf-8');
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    console.error('Failed to save user activity store:', err);
  }
}

export function createSessionCloseProof(
  sessionId: string,
  uid: string,
  secret: string
): string {
  return crypto
    .createHmac('sha256', secret)
    .update(`close:${sessionId}:${uid}`)
    .digest('hex');
}

export function verifySessionCloseProof(
  sessionId: string,
  uid: string,
  proof: string,
  secret: string
): boolean {
  if (!sessionId || !uid || !proof || !secret) return false;
  try {
    const expected = createSessionCloseProof(sessionId, uid, secret);
    const a = Buffer.from(expected, 'hex');
    const b = Buffer.from(String(proof).trim(), 'hex');
    return a.length > 0 && a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

async function fetchGoogleSecureTokenCerts(
  fetchImpl: typeof fetch = fetch
): Promise<Record<string, string>> {
  const now = Date.now();
  if (now < certCache.expiresAtMs && Object.keys(certCache.certs).length > 0) {
    return certCache.certs;
  }

  const res = await fetchImpl(GOOGLE_SECURETOKEN_CERTS_URL);
  if (!res.ok) {
    throw new Error(`Unable to fetch Firebase public keys (${res.status})`);
  }
  const certs = (await res.json()) as Record<string, string>;
  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Math.max(60, parseInt(maxAgeMatch[1], 10)) : 3600;
  certCache = {
    certs,
    expiresAtMs: now + maxAgeSec * 1000,
  };
  return certs;
}

export function clearFirebaseCertCacheForTests(): void {
  certCache = { certs: {}, expiresAtMs: 0 };
}

export async function verifyFirebaseIdToken(
  idToken: string,
  expectedProjectId: string,
  options?: {
    fetchFn?: typeof fetch;
    nowSeconds?: number;
  }
): Promise<VerifiedFirebaseTokenUser | null> {
  const token = String(idToken || '').trim();
  if (!token || !expectedProjectId) return null;

  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, signatureB64] = parts;

  try {
    const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8')) as {
      alg?: string;
      kid?: string;
    };
    if (header.alg !== 'RS256' || !header.kid) {
      return null;
    }

    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      aud?: string;
      iss?: string;
      sub?: string;
      user_id?: string;
      exp?: number;
      iat?: number;
      auth_time?: number;
      email?: string;
      email_verified?: boolean;
      name?: string;
      firebase?: { sign_in_provider?: string };
    };

    const nowSec = options?.nowSeconds ?? Math.floor(Date.now() / 1000);
    if (payload.aud !== expectedProjectId) return null;
    if (payload.iss !== `https://securetoken.google.com/${expectedProjectId}`) return null;
    if (typeof payload.sub !== 'string' || payload.sub.length === 0 || payload.sub.length > 128) {
      return null;
    }
    if (typeof payload.exp !== 'number' || payload.exp <= nowSec) return null;
    if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) return null;

    const certs = await fetchGoogleSecureTokenCerts(options?.fetchFn);
    const certPem = certs[header.kid];
    if (!certPem) return null;

    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${headerB64}.${payloadB64}`);
    verifier.end();

    const sigBuf = Buffer.from(signatureB64, 'base64url');
    if (!verifier.verify(certPem, sigBuf)) {
      return null;
    }

    const provider = payload.firebase?.sign_in_provider || '';
    if (provider === 'anonymous') {
      return null;
    }

    const loginMethod: ActivityLoginMethod =
      provider === 'google.com' ? 'Google' : 'Email';

    return {
      uid: payload.sub,
      email: typeof payload.email === 'string' && payload.email.trim() ? payload.email.trim() : null,
      emailVerified: payload.email_verified === true,
      displayName:
        typeof payload.name === 'string' && payload.name.trim() ? payload.name.trim() : null,
      loginMethod,
    };
  } catch {
    return null;
  }
}
