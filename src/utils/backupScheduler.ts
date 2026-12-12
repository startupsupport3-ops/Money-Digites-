import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import {
  BackupAlert,
  BackupCleanupCandidate,
  BackupCleanupPreviewResponse,
  BackupHistoryEntry,
  BackupSlotLifecycleStatus,
  BackupSlotName,
  BackupSlotSummary,
  BackupStatusSummary,
  BackupUploadProgress,
  DriveBackupFileItem,
  DriveConnectionState,
  FamilyFinanceDB,
  ServerOAuthReadiness,
} from '../types/finance';
import { getISTTimestamp } from './dateIST';
import {
  createVerifiedEncryptedBackupZip,
  inspectAndVerifyBackupBuffer,
  inspectBackupMasterKeyStatus,
  loadOrCreateBackupMasterKey,
} from './backupArchive';

export const DRIVE_BACKUP_FOLDER_NAME = 'Kutumba Finance Backups';
export const BACKUP_RETENTION_COUNT = 30;
export const GOOGLE_DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';

const DRIVE_OAUTH_TOKENS_FILE = 'drive_oauth_tokens.enc.json';
const PERSISTENT_RETRY_BACKOFF_MS = [60_000, 180_000, 300_000, 600_000, 900_000];
const DEFAULT_TRANSIENT_RETRY_DELAYS_MS = [1500, 4000, 9000];

export interface PersistedSlotState {
  slot: BackupSlotName;
  dateIST: string | null;
  status: BackupSlotLifecycleStatus;
  lastAttemptAtIST: string | null;
  lastSuccessAtIST: string | null;
  fileName: string | null;
  sizeBytes: number | null;
  checksumSha256: string | null;
  verified: boolean;
  destination: 'google_drive' | 'local' | null;
  driveFileId?: string | null;
  error: string | null;
  retryCount: number;
  nextRetryAtIST: string | null;
}

export interface PendingDriveUploadItem {
  id: string;
  fileName: string;
  filePath: string;
  sizeBytes: number;
  sha256: string;
  source: 'manual' | 'scheduled';
  slot?: BackupSlotName;
  slotKey?: string;
  dateIST?: string;
  createdAtIST: string;
  retryCount: number;
  nextRetryAtMs: number;
  lastError: string | null;
  uploadedDriveFileId?: string | null;
}

export interface PersistedBackupMetadata {
  driveConnectedAccount: string | null;
  driveDisplayName: string | null;
  driveConnectedAt: string | null;
  driveFolderId: string | null;
  driveFolderName: string;
  lastManualBackupAt: string | null;
  lastAutoBackupAt: string | null;
  lastSuccessfulBackupAt?: string | null;
  lastAutoBackupDateIST: string | null;
  completedSlotKeys?: string[];
  morningSlotState?: PersistedSlotState;
  eveningSlotState?: PersistedSlotState;
  pendingDriveUploads?: PendingDriveUploadItem[];
  lastBackupStatus: 'success' | 'failed' | 'never';
  lastBackupFileName: string | null;
  lastBackupFileSize: number | null;
  lastBackupVerified: boolean;
  lastBackupDestination: 'google_drive' | 'local' | null;
  lastBackupError: string | null;
  history: BackupHistoryEntry[];
  alerts: BackupAlert[];
}

export interface StoredDriveOAuthTokens {
  refreshToken: string;
  accessToken: string | null;
  accessTokenExpiresAt: number;
  scope: string;
  email: string | null;
  displayName: string | null;
  obtainedAtIST: string;
  lastRefreshedAtIST?: string | null;
  reconnectRequired?: boolean;
  reconnectReason?: string | null;
}

export class DriveReconnectRequiredError extends Error {
  readonly code = 'DRIVE_RECONNECT_REQUIRED';
  constructor(message: string) {
    super(message);
    this.name = 'DriveReconnectRequiredError';
  }
}

export interface SchedulerRuntimeState {
  runningSlot: BackupSlotName | null;
  uploadInProgress: boolean;
  uploadProgress: BackupUploadProgress;
  wasOffline: boolean;
}

const defaultRuntimeState: SchedulerRuntimeState = {
  runningSlot: null,
  uploadInProgress: false,
  uploadProgress: { active: false, stage: 'idle', fileName: null, percent: 0, message: null },
  wasOffline: false,
};

const runtimeStateByDataDir = new Map<string, SchedulerRuntimeState>();

export function getSchedulerRuntimeState(dataDir: string): SchedulerRuntimeState {
  const key = path.resolve(dataDir);
  let st = runtimeStateByDataDir.get(key);
  if (!st) {
    st = {
      runningSlot: null,
      uploadInProgress: false,
      uploadProgress: { ...defaultRuntimeState.uploadProgress },
      wasOffline: false,
    };
    runtimeStateByDataDir.set(key, st);
  }
  return st;
}

function updateRuntimeProgress(
  dataDir: string,
  patch: Partial<SchedulerRuntimeState> & { uploadProgress?: BackupUploadProgress }
): void {
  const st = getSchedulerRuntimeState(dataDir);
  if (patch.runningSlot !== undefined) st.runningSlot = patch.runningSlot;
  if (patch.uploadInProgress !== undefined) st.uploadInProgress = patch.uploadInProgress;
  if (patch.uploadProgress !== undefined) st.uploadProgress = patch.uploadProgress;
  if (patch.wasOffline !== undefined) st.wasOffline = patch.wasOffline;
}

const activeBackupLocks = new Map<string, Promise<unknown>>();
const activeRestoreCountsByDir = new Map<string, number>();

export function acquireRestoreLock(dataDir: string): () => void {
  const key = path.resolve(dataDir);
  activeRestoreCountsByDir.set(key, (activeRestoreCountsByDir.get(key) || 0) + 1);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const current = activeRestoreCountsByDir.get(key) || 0;
    if (current <= 1) {
      activeRestoreCountsByDir.delete(key);
    } else {
      activeRestoreCountsByDir.set(key, current - 1);
    }
  };
}

export function isRestoreInProgress(dataDir?: string): boolean {
  if (!dataDir) {
    return activeRestoreCountsByDir.size > 0;
  }
  const key = path.resolve(dataDir);
  return (activeRestoreCountsByDir.get(key) || 0) > 0;
}

export async function withRestoreLock<T>(dataDir: string, fn: () => Promise<T>): Promise<T> {
  const release = acquireRestoreLock(dataDir);
  try {
    return await fn();
  } finally {
    release();
  }
}

async function withBackupLock<T>(dataDir: string, fn: () => Promise<T>): Promise<T> {
  const key = path.resolve(dataDir);
  const prev = activeBackupLocks.get(key) || Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((res) => {
    release = res;
  });
  const chained = prev.then(() => gate, () => gate);
  activeBackupLocks.set(key, chained);
  await prev.catch(() => undefined);
  try {
    return await fn();
  } finally {
    release();
    if (activeBackupLocks.get(key) === chained) {
      activeBackupLocks.delete(key);
    }
  }
}

function defaultSlotState(slot: BackupSlotName): PersistedSlotState {
  return {
    slot,
    dateIST: null,
    status: 'Pending',
    lastAttemptAtIST: null,
    lastSuccessAtIST: null,
    fileName: null,
    sizeBytes: null,
    checksumSha256: null,
    verified: false,
    destination: null,
    driveFileId: null,
    error: null,
    retryCount: 0,
    nextRetryAtIST: null,
  };
}

function defaultMetadata(): PersistedBackupMetadata {
  return {
    driveConnectedAccount: null,
    driveDisplayName: null,
    driveConnectedAt: null,
    driveFolderId: null,
    driveFolderName: DRIVE_BACKUP_FOLDER_NAME,
    lastManualBackupAt: null,
    lastAutoBackupAt: null,
    lastSuccessfulBackupAt: null,
    lastAutoBackupDateIST: null,
    completedSlotKeys: [],
    morningSlotState: defaultSlotState('morning'),
    eveningSlotState: defaultSlotState('evening'),
    pendingDriveUploads: [],
    lastBackupStatus: 'never',
    lastBackupFileName: null,
    lastBackupFileSize: null,
    lastBackupVerified: false,
    lastBackupDestination: null,
    lastBackupError: null,
    history: [],
    alerts: [],
  };
}

export function getISTClockParts(date: Date = new Date()): {
  dateIST: string;
  hour: number;
  minute: number;
  second: number;
} {
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const parts = formatter.formatToParts(date);
  const get = (t: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === t)?.value || '00';
  return {
    dateIST: `${get('year')}-${get('month')}-${get('day')}`,
    hour: Number(get('hour')) % 24,
    minute: Number(get('minute')),
    second: Number(get('second')),
  };
}

/**
 * Formats an arbitrary UTC epoch ms cleanly as an IST timestamp (+05:30).
 */
export function formatEpochMsAsIST(epochMs: number): string {
  const istMs = epochMs + 5.5 * 60 * 60 * 1000;
  return `${new Date(istMs).toISOString().replace('Z', '')}+05:30`;
}

/**
 * Computes the next scheduled twice-daily backup in Asia/Kolkata: 06:00 AM IST or 06:00 PM IST.
 */
export function getNextScheduledSlotIST(now: Date = new Date()): {
  iso: string;
  slot: BackupSlotName;
  label: string;
} {
  const { dateIST } = getISTClockParts(now);
  const [y, m, d] = dateIST.split('-').map(Number);
  const sixAmUtcMs = Date.UTC(y, m - 1, d, 6 - 5, -30, 0);
  const sixPmUtcMs = Date.UTC(y, m - 1, d, 18 - 5, -30, 0);
  const nextDaySixAmUtcMs = sixAmUtcMs + 24 * 60 * 60 * 1000;

  if (now.getTime() < sixAmUtcMs) {
    return {
      iso: `${dateIST}T06:00:00+05:30`,
      slot: 'morning',
      label: 'Morning (6:00 AM IST)',
    };
  }
  if (now.getTime() < sixPmUtcMs) {
    return {
      iso: `${dateIST}T18:00:00+05:30`,
      slot: 'evening',
      label: 'Evening (6:00 PM IST)',
    };
  }
  const tomorrowIstDate = new Date(nextDaySixAmUtcMs + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
  return {
    iso: `${tomorrowIstDate}T06:00:00+05:30`,
    slot: 'morning',
    label: 'Morning (6:00 AM IST)',
  };
}

export function getNext2AmISTIso(now: Date = new Date()): string {
  return getNextScheduledSlotIST(now).iso;
}

/**
 * Determines which IST scheduled backup slots (6:00 AM IST & 6:00 PM IST) are due right now
 * (either right at the scheduled window or via server catch-up after downtime) without repeating completed slots.
 */
export function getDueBackupSlots(
  meta: PersistedBackupMetadata,
  now: Date = new Date()
): { slot: BackupSlotName; dateIST: string; slotKey: string }[] {
  const { dateIST, hour } = getISTClockParts(now);
  const completed = new Set(meta.completedSlotKeys || []);
  const due: { slot: BackupSlotName; dateIST: string; slotKey: string }[] = [];

  if (hour >= 6) {
    const morningKey = `${dateIST}:morning`;
    if (!completed.has(morningKey)) {
      due.push({ slot: 'morning', dateIST, slotKey: morningKey });
    }
  }
  if (hour >= 18) {
    const eveningKey = `${dateIST}:evening`;
    if (!completed.has(eveningKey)) {
      due.push({ slot: 'evening', dateIST, slotKey: eveningKey });
    }
  }
  return due;
}

export function loadBackupMetadata(dataDir: string): PersistedBackupMetadata {
  const metaPath = path.join(dataDir, 'backup_metadata.json');
  try {
    if (fs.existsSync(metaPath)) {
      const parsed = JSON.parse(fs.readFileSync(metaPath, 'utf-8'));
      return {
        ...defaultMetadata(),
        ...parsed,
        driveFolderName: DRIVE_BACKUP_FOLDER_NAME,
        completedSlotKeys: Array.isArray(parsed.completedSlotKeys) ? parsed.completedSlotKeys : [],
        morningSlotState: {
          ...defaultSlotState('morning'),
          ...(parsed.morningSlotState || {}),
        },
        eveningSlotState: {
          ...defaultSlotState('evening'),
          ...(parsed.eveningSlotState || {}),
        },
        pendingDriveUploads: Array.isArray(parsed.pendingDriveUploads)
          ? parsed.pendingDriveUploads
          : [],
        history: Array.isArray(parsed.history) ? parsed.history : [],
        alerts: Array.isArray(parsed.alerts) ? parsed.alerts : [],
      };
    }
  } catch {
    // Fall through cleanly
  }
  return defaultMetadata();
}

export function saveBackupMetadata(dataDir: string, meta: PersistedBackupMetadata): void {
  const metaPath = path.join(dataDir, 'backup_metadata.json');
  const tmpPath = `${metaPath}.tmp`;
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(tmpPath, JSON.stringify(meta, null, 2), { encoding: 'utf-8', mode: 0o600 });
  fs.renameSync(tmpPath, metaPath);
}

// --- SERVER-SIDE ENCRYPTED GOOGLE OAUTH 2.0 REFRESH TOKEN STORE ---

export function getServerOAuthConfig(): {
  clientId: string;
  clientSecret: string;
  redirectUriOverride: string;
  configured: boolean;
} {
  const clientId = (process.env.GOOGLE_OAUTH_CLIENT_ID || '').trim();
  const clientSecret = (process.env.GOOGLE_OAUTH_CLIENT_SECRET || '').trim();
  const redirectUriOverride = (
    process.env.GOOGLE_OAUTH_REDIRECT_URI ||
    process.env.GOOGLE_REDIRECT_URI ||
    ''
  ).trim();
  return {
    clientId,
    clientSecret,
    redirectUriOverride,
    configured: clientId.length > 0 && clientSecret.length > 0,
  };
}

export function resolveGoogleOAuthRedirectUri(originHint?: string | null): string {
  const { redirectUriOverride } = getServerOAuthConfig();
  if (redirectUriOverride) return redirectUriOverride;

  const envAppUrl = (process.env.APP_URL || '').trim();
  const base =
    originHint && /^https?:\/\//i.test(originHint)
      ? originHint
      : envAppUrl && envAppUrl !== 'MY_APP_URL' && /^https?:\/\//i.test(envAppUrl)
        ? envAppUrl
        : 'http://127.0.0.1:3000';

  return `${base.replace(/\/+$/, '')}/api/backups/drive/oauth/callback`;
}

export function getServerOAuthReadiness(options?: {
  originHint?: string | null;
  oauthCallbackUrl?: string | null;
}): ServerOAuthReadiness {
  const { clientId, clientSecret, redirectUriOverride, configured } = getServerOAuthConfig();
  const envAppUrl = (process.env.APP_URL || '').trim();
  const appUrlConfigured = Boolean(
    envAppUrl && envAppUrl !== 'MY_APP_URL' && /^https?:\/\//i.test(envAppUrl)
  );
  const clientIdConfigured = clientId.length > 0;
  const clientSecretConfigured = clientSecret.length > 0;
  const redirectUriOverrideConfigured = redirectUriOverride.length > 0;
  const resolvedRedirectUri =
    options?.oauthCallbackUrl || resolveGoogleOAuthRedirectUri(options?.originHint);

  const missingVariables: string[] = [];
  if (!appUrlConfigured) missingVariables.push('APP_URL');
  if (!clientIdConfigured) missingVariables.push('GOOGLE_OAUTH_CLIENT_ID');
  if (!clientSecretConfigured) missingVariables.push('GOOGLE_OAUTH_CLIENT_SECRET');
  if (!redirectUriOverrideConfigured) missingVariables.push('GOOGLE_OAUTH_REDIRECT_URI');

  return {
    appUrlConfigured,
    clientIdConfigured,
    clientSecretConfigured,
    redirectUriOverrideConfigured,
    resolvedRedirectUri,
    missingVariables,
    readyForUnattendedOAuth: configured,
  };
}

export function buildGoogleOAuthConsentUrl(params: {
  state: string;
  redirectUri: string;
}): string {
  const { clientId } = getServerOAuthConfig();
  if (!clientId) {
    throw new Error('GOOGLE_OAUTH_CLIENT_ID is not configured on the server.');
  }
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('redirect_uri', params.redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', GOOGLE_DRIVE_FILE_SCOPE);
  url.searchParams.set('access_type', 'offline');
  url.searchParams.set('prompt', 'consent');
  url.searchParams.set('include_granted_scopes', 'true');
  url.searchParams.set('state', params.state);
  return url.toString();
}

function deriveOAuthTokenKey(masterKey: Buffer, saltHex: string): Buffer {
  const derived = crypto.hkdfSync(
    'sha256',
    masterKey,
    Buffer.from(saltHex, 'hex'),
    Buffer.from('kutumba-finance-drive-oauth-v1', 'utf-8'),
    32
  );
  return Buffer.from(derived);
}

export function saveEncryptedDriveTokens(dataDir: string, tokens: StoredDriveOAuthTokens): void {
  fs.mkdirSync(dataDir, { recursive: true });
  const masterKey = loadOrCreateBackupMasterKey(dataDir);
  const saltHex = crypto.randomBytes(16).toString('hex');
  const iv = crypto.randomBytes(12);
  const aesKey = deriveOAuthTokenKey(masterKey, saltHex);

  const cipher = crypto.createCipheriv('aes-256-gcm', aesKey, iv);
  const plaintext = Buffer.from(JSON.stringify(tokens), 'utf-8');
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();

  const envelope = {
    version: 1,
    algorithm: 'aes-256-gcm',
    saltHex,
    ivHex: iv.toString('hex'),
    tagHex: tag.toString('hex'),
    ciphertextBase64: ciphertext.toString('base64'),
  };

  const target = path.join(dataDir, DRIVE_OAUTH_TOKENS_FILE);
  const tmp = `${target}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(envelope, null, 2), { encoding: 'utf-8', mode: 0o600 });
  fs.renameSync(tmp, target);
}

export function loadEncryptedDriveTokens(dataDir: string): StoredDriveOAuthTokens | null {
  const target = path.join(dataDir, DRIVE_OAUTH_TOKENS_FILE);
  if (!fs.existsSync(target)) return null;
  try {
    const raw = JSON.parse(fs.readFileSync(target, 'utf-8'));
    if (!raw || raw.algorithm !== 'aes-256-gcm' || !raw.saltHex || !raw.ivHex || !raw.tagHex) {
      return null;
    }
    const masterKey = loadOrCreateBackupMasterKey(dataDir);
    const aesKey = deriveOAuthTokenKey(masterKey, String(raw.saltHex));
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      aesKey,
      Buffer.from(String(raw.ivHex), 'hex')
    );
    decipher.setAuthTag(Buffer.from(String(raw.tagHex), 'hex'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(String(raw.ciphertextBase64), 'base64')),
      decipher.final(),
    ]);
    return JSON.parse(decrypted.toString('utf-8')) as StoredDriveOAuthTokens;
  } catch {
    return null;
  }
}

export function clearEncryptedDriveTokens(dataDir: string): void {
  const target = path.join(dataDir, DRIVE_OAUTH_TOKENS_FILE);
  try {
    if (fs.existsSync(target)) {
      fs.unlinkSync(target);
    }
  } catch {
    // Ignore file unlink failure
  }
}

export async function exchangeGoogleAuthCode(params: {
  code: string;
  redirectUri: string;
  fetchImpl?: typeof fetch;
}): Promise<{
  accessToken: string;
  refreshToken: string;
  expiresInSec: number;
  scope: string;
}> {
  const { clientId, clientSecret, configured } = getServerOAuthConfig();
  if (!configured) {
    throw new Error('Google OAuth client credentials are not configured on the server.');
  }
  const f = params.fetchImpl || fetch;
  const body = new URLSearchParams({
    code: params.code,
    client_id: clientId,
    client_secret: clientSecret,
    redirect_uri: params.redirectUri,
    grant_type: 'authorization_code',
  });

  const res = await f('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  const json = (await res.json().catch(() => ({}))) as any;
  if (!res.ok || !json?.access_token) {
    const desc = json?.error_description || json?.error || `HTTP ${res.status}`;
    throw new Error(`Google OAuth token exchange failed: ${desc}`);
  }
  if (!json.refresh_token) {
    throw new Error(
      'Google did not return an offline refresh_token. Please reconnect with consent approval.'
    );
  }
  return {
    accessToken: String(json.access_token),
    refreshToken: String(json.refresh_token),
    expiresInSec: Number(json.expires_in || 3600),
    scope: String(json.scope || GOOGLE_DRIVE_FILE_SCOPE),
  };
}

export async function refreshGoogleAccessToken(params: {
  refreshToken: string;
  fetchImpl?: typeof fetch;
}): Promise<{
  accessToken: string;
  refreshToken?: string;
  expiresInSec: number;
  scope?: string;
}> {
  const { clientId, clientSecret, configured } = getServerOAuthConfig();
  if (!configured) {
    throw new Error('Google OAuth client credentials are not configured on the server.');
  }
  const f = params.fetchImpl || fetch;
  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: params.refreshToken,
    grant_type: 'refresh_token',
  });

  const res = await f('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  const json = (await res.json().catch(() => ({}))) as any;
  if (!res.ok || !json?.access_token) {
    const errCode = String(json?.error || '').toLowerCase();
    const errDesc = String(json?.error_description || json?.error || `HTTP ${res.status}`);
    if (
      res.status === 400 ||
      res.status === 401 ||
      errCode === 'invalid_grant' ||
      errCode === 'unauthorized_client' ||
      errCode === 'invalid_client'
    ) {
      throw new DriveReconnectRequiredError(
        `Google Drive authorization expired or revoked (${errDesc}). Reconnect Google Drive in Admin -> Backup.`
      );
    }
    throw new Error(`Temporary failure refreshing Google Drive token (${res.status}): ${errDesc}`);
  }
  return {
    accessToken: String(json.access_token),
    refreshToken: json.refresh_token ? String(json.refresh_token) : undefined,
    expiresInSec: Number(json.expires_in || 3600),
    scope: json.scope ? String(json.scope) : undefined,
  };
}

export async function getValidServerDriveAccessToken(params: {
  dataDir: string;
  meta?: PersistedBackupMetadata;
  fetchImpl?: typeof fetch;
  nowMs?: number;
}): Promise<{
  accessToken: string | null;
  tokens: StoredDriveOAuthTokens | null;
  reconnectRequired: boolean;
  reason: string | null;
}> {
  const tokens = loadEncryptedDriveTokens(params.dataDir);
  if (!tokens) {
    return { accessToken: null, tokens: null, reconnectRequired: false, reason: null };
  }
  if (tokens.reconnectRequired || !tokens.refreshToken) {
    return {
      accessToken: null,
      tokens,
      reconnectRequired: true,
      reason: tokens.reconnectReason || 'Google Drive authorization requires reconnection.',
    };
  }

  const nowMs = params.nowMs ?? Date.now();
  if (tokens.accessToken && tokens.accessTokenExpiresAt > nowMs + 90_000) {
    return { accessToken: tokens.accessToken, tokens, reconnectRequired: false, reason: null };
  }

  try {
    const refreshed = await refreshGoogleAccessToken({
      refreshToken: tokens.refreshToken,
      fetchImpl: params.fetchImpl,
    });
    const updated: StoredDriveOAuthTokens = {
      ...tokens,
      accessToken: refreshed.accessToken,
      refreshToken: refreshed.refreshToken || tokens.refreshToken,
      accessTokenExpiresAt: nowMs + Math.max(60, refreshed.expiresInSec) * 1000,
      scope: refreshed.scope || tokens.scope,
      lastRefreshedAtIST: getISTTimestamp(),
      reconnectRequired: false,
      reconnectReason: null,
    };
    saveEncryptedDriveTokens(params.dataDir, updated);
    return { accessToken: updated.accessToken, tokens: updated, reconnectRequired: false, reason: null };
  } catch (err: any) {
    if (err instanceof DriveReconnectRequiredError) {
      const revoked: StoredDriveOAuthTokens = {
        ...tokens,
        accessToken: null,
        refreshToken: '',
        accessTokenExpiresAt: 0,
        reconnectRequired: true,
        reconnectReason: err.message,
      };
      saveEncryptedDriveTokens(params.dataDir, revoked);
      if (params.meta) {
        params.meta.lastBackupError = err.message;
        addBackupAlert(params.meta, 'error', err.message);
      }
      return {
        accessToken: null,
        tokens: revoked,
        reconnectRequired: true,
        reason: err.message,
      };
    }
    throw err;
  }
}

function buildPublicSlotSummary(
  slot: BackupSlotName,
  persisted: PersistedSlotState | undefined,
  pendingQueue: PendingDriveUploadItem[],
  runtime: SchedulerRuntimeState,
  todayIST: string
): BackupSlotSummary {
  const isMorning = slot === 'morning';
  const label = isMorning ? 'Morning Backup (6:00 AM IST)' : 'Evening Backup (6:00 PM IST)';
  const scheduledTimeIST = isMorning ? '06:00 AM IST' : '06:00 PM IST';
  const pendingForSlot = pendingQueue.find((item) => item.slot === slot);

  let status: BackupSlotLifecycleStatus = 'Pending';
  if (runtime.runningSlot === slot) {
    status = 'Running';
  } else if (pendingForSlot) {
    status = 'Retry Required';
  } else if (persisted && persisted.dateIST === todayIST) {
    status = persisted.status;
  }

  return {
    slot,
    label,
    scheduledTimeIST,
    status,
    lastAttemptAtIST:
      persisted?.dateIST === todayIST ? persisted.lastAttemptAtIST : persisted?.lastAttemptAtIST || null,
    lastSuccessAtIST: persisted?.lastSuccessAtIST || null,
    fileName:
      pendingForSlot?.fileName ||
      (persisted?.dateIST === todayIST ? persisted.fileName : persisted?.fileName || null),
    sizeBytes:
      pendingForSlot?.sizeBytes ??
      (persisted?.dateIST === todayIST ? persisted.sizeBytes : persisted?.sizeBytes ?? null),
    checksumSha256:
      pendingForSlot?.sha256 ||
      (persisted?.dateIST === todayIST ? persisted.checksumSha256 : persisted?.checksumSha256 || null),
    verified:
      pendingForSlot
        ? true
        : persisted?.dateIST === todayIST
          ? persisted.verified
          : Boolean(persisted?.verified),
    destination: persisted?.destination || null,
    driveFileId: persisted?.driveFileId || null,
    error: pendingForSlot?.lastError || (persisted?.dateIST === todayIST ? persisted.error : null),
    retryCount: pendingForSlot ? pendingForSlot.retryCount : persisted?.dateIST === todayIST ? persisted.retryCount : 0,
    nextRetryAtIST: pendingForSlot
      ? formatEpochMsAsIST(pendingForSlot.nextRetryAtMs)
      : persisted?.dateIST === todayIST
        ? persisted.nextRetryAtIST
        : null,
  };
}

export function toPublicBackupStatus(
  meta: PersistedBackupMetadata,
  options?: {
    dataDir?: string;
    hasBrowserDriveToken?: boolean;
    oauthCallbackUrl?: string | null;
    now?: Date;
  }
): BackupStatusSummary {
  const now = options?.now || new Date();
  const todayIST = getISTClockParts(now).dateIST;
  const { configured: serverOAuthConfigured } = getServerOAuthConfig();
  const storedTokens = options?.dataDir ? loadEncryptedDriveTokens(options.dataDir) : null;
  const runtime = options?.dataDir ? getSchedulerRuntimeState(options.dataDir) : defaultRuntimeState;

  const hasValidServerToken = Boolean(storedTokens && storedTokens.refreshToken && !storedTokens.reconnectRequired);
  const reconnectRequired = Boolean(storedTokens?.reconnectRequired);

  let driveConnectionState: DriveConnectionState = 'not_connected';
  let driveTokenAuthMode: 'server_offline_oauth' | 'browser_session' | 'none' = 'none';
  if (hasValidServerToken) {
    driveConnectionState = 'connected';
    driveTokenAuthMode = 'server_offline_oauth';
  } else if (options?.hasBrowserDriveToken) {
    driveConnectionState = 'connected';
    driveTokenAuthMode = 'browser_session';
  } else if (reconnectRequired || meta.driveConnectedAccount) {
    driveConnectionState = 'reconnect_required';
  }

  const pendingQueue = meta.pendingDriveUploads || [];
  const nextSched = getNextScheduledSlotIST(now);
  const lastSuccess =
    meta.lastSuccessfulBackupAt ||
    meta.history.find((h) => h.status === 'success' && h.verified)?.createdAtIST ||
    meta.lastManualBackupAt ||
    meta.lastAutoBackupAt ||
    null;

  const oauthCallbackUrl = options?.oauthCallbackUrl ?? resolveGoogleOAuthRedirectUri();
  const serverOAuthReadiness = getServerOAuthReadiness({ oauthCallbackUrl });
  const backupMasterKeyStatus = inspectBackupMasterKeyStatus(
    options?.dataDir || path.resolve(process.cwd(), 'data')
  );

  return {
    driveConnectedAccount: meta.driveConnectedAccount,
    driveDisplayName: meta.driveDisplayName,
    driveConnectedAt: meta.driveConnectedAt,
    driveFolderId: meta.driveFolderId,
    driveFolderName: meta.driveFolderName || DRIVE_BACKUP_FOLDER_NAME,
    driveConnectionState,
    driveTokenAuthMode,
    serverOAuthConfigured,
    serverOAuthReadiness,
    backupMasterKeyStatus,
    oauthCallbackUrl,
    driveReconnectReason: storedTokens?.reconnectReason || null,
    lastManualBackupAt: meta.lastManualBackupAt,
    lastAutoBackupAt: meta.lastAutoBackupAt,
    lastSuccessfulBackupAt: lastSuccess,
    lastBackupStatus: meta.lastBackupStatus,
    lastBackupFileName: meta.lastBackupFileName,
    lastBackupFileSize: meta.lastBackupFileSize,
    lastBackupVerified: meta.lastBackupVerified,
    lastBackupDestination: meta.lastBackupDestination,
    lastBackupError: meta.lastBackupError,
    nextScheduledBackupIST: nextSched.iso,
    nextScheduledSlotLabel: nextSched.label,
    autoScheduleEnabled: true,
    retentionDays: BACKUP_RETENTION_COUNT,
    morningBackup: buildPublicSlotSummary('morning', meta.morningSlotState, pendingQueue, runtime, todayIST),
    eveningBackup: buildPublicSlotSummary('evening', meta.eveningSlotState, pendingQueue, runtime, todayIST),
    pendingUploadCount: pendingQueue.length,
    uploadInProgress: runtime.uploadInProgress,
    uploadProgress: runtime.uploadProgress,
    history: meta.history.slice(0, 60),
    alerts: meta.alerts.slice(0, 10),
  };
}

export function addBackupAlert(
  meta: PersistedBackupMetadata,
  severity: BackupAlert['severity'],
  message: string
): void {
  const alert: BackupAlert = {
    id: `alert-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    timestamp: getISTTimestamp(),
    severity,
    message,
  };
  meta.alerts = [alert, ...(meta.alerts || [])].slice(0, 10);
}

// --- GOOGLE DRIVE REST API v3 HELPERS ---

function driveHeaders(accessToken: string, extra?: Record<string, string>) {
  return {
    Authorization: `Bearer ${accessToken}`,
    ...extra,
  };
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isTransientHttpStatus(status: number): boolean {
  return status === 408 || status === 429 || status === 500 || status === 502 || status === 503 || status === 504;
}

export async function driveFetchWithBackoff(
  url: string,
  init: RequestInit,
  options?: { fetchImpl?: typeof fetch; retryDelaysMs?: number[] }
): Promise<Response> {
  const f = options?.fetchImpl || fetch;
  const delays = options?.retryDelaysMs || DEFAULT_TRANSIENT_RETRY_DELAYS_MS;
  let lastErr: any = null;

  for (let attempt = 0; attempt <= delays.length; attempt++) {
    try {
      const res = await f(url, init);
      if (res.ok || !isTransientHttpStatus(res.status) || attempt === delays.length) {
        return res;
      }
      lastErr = new Error(`Transient Google Drive HTTP ${res.status}`);
    } catch (err: any) {
      lastErr = err;
      if (attempt === delays.length) {
        throw err;
      }
    }
    const jitter = Math.floor(Math.random() * 150);
    await sleepMs(delays[attempt] + jitter);
  }
  throw lastErr || new Error('Google Drive network request failed');
}

export async function verifyGoogleUserProfile(
  accessToken: string,
  fetchImpl?: typeof fetch
): Promise<{ email: string | null; displayName: string | null }> {
  const res = await driveFetchWithBackoff(
    'https://www.googleapis.com/drive/v3/about?fields=user(emailAddress,displayName)',
    { headers: driveHeaders(accessToken) },
    { fetchImpl }
  );
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Google Drive authorization check failed (${res.status}): ${errText || res.statusText}`);
  }
  const data = (await res.json()) as any;
  return {
    email: data?.user?.emailAddress || null,
    displayName: data?.user?.displayName || null,
  };
}

export async function findOrCreateKutumbaDriveFolder(
  accessToken: string,
  fetchImpl?: typeof fetch
): Promise<{ folderId: string; folderName: string }> {
  const q = encodeURIComponent(
    `name='${DRIVE_BACKUP_FOLDER_NAME}' and mimeType='application/vnd.google-apps.folder' and trashed=false`
  );
  const searchRes = await driveFetchWithBackoff(
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)&spaces=drive`,
    { headers: driveHeaders(accessToken) },
    { fetchImpl }
  );
  if (!searchRes.ok) {
    const text = await searchRes.text().catch(() => '');
    throw new Error(`Unable to inspect Google Drive folders (${searchRes.status}): ${text}`);
  }
  const searchData = (await searchRes.json()) as { files?: { id: string; name: string }[] };
  const existing = searchData.files?.[0];
  if (existing?.id) {
    return { folderId: existing.id, folderName: existing.name || DRIVE_BACKUP_FOLDER_NAME };
  }

  const createRes = await driveFetchWithBackoff(
    'https://www.googleapis.com/drive/v3/files?fields=id,name',
    {
      method: 'POST',
      headers: driveHeaders(accessToken, { 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        name: DRIVE_BACKUP_FOLDER_NAME,
        mimeType: 'application/vnd.google-apps.folder',
        description: 'Encrypted verified backups for Kutumba Finance',
      }),
    },
    { fetchImpl }
  );
  if (!createRes.ok) {
    const text = await createRes.text().catch(() => '');
    throw new Error(`Failed to create "${DRIVE_BACKUP_FOLDER_NAME}" folder (${createRes.status}): ${text}`);
  }
  const created = (await createRes.json()) as { id: string; name: string };
  return { folderId: created.id, folderName: created.name || DRIVE_BACKUP_FOLDER_NAME };
}

export async function uploadEncryptedZipToDrive(params: {
  accessToken: string;
  folderId: string;
  fileName: string;
  zipBuffer: Buffer;
  sha256: string;
  source: 'manual' | 'scheduled';
  slot?: BackupSlotName;
  fetchImpl?: typeof fetch;
  retryDelaysMs?: number[];
}): Promise<{ fileId: string; name: string; sizeBytes: number; verified: boolean }> {
  const { accessToken, folderId, fileName, zipBuffer, sha256, source, slot, fetchImpl, retryDelaysMs } = params;

  // Duplicate upload prevention: verify whether identical archive + sha256 already exists in Drive folder
  try {
    const existingFiles = await listDriveBackupsInFolder(accessToken, folderId, fetchImpl);
    const matchingExisting = existingFiles.find(
      (f) =>
        f.name === fileName &&
        f.sizeBytes === zipBuffer.length &&
        f.appProperties?.sha256 === sha256
    );
    if (matchingExisting) {
      return {
        fileId: matchingExisting.id,
        name: matchingExisting.name,
        sizeBytes: matchingExisting.sizeBytes,
        verified: true,
      };
    }
  } catch {
    // Proceed cleanly to upload if pre-flight listing is unavailable
  }

  const boundary = `kutumba_${crypto.randomBytes(12).toString('hex')}`;
  const metadata = {
    name: fileName,
    parents: [folderId],
    mimeType: 'application/zip',
    appProperties: {
      kutumbaApp: 'KutumbaFinance',
      encrypted: 'aes-256-gcm',
      sha256,
      source,
      ...(slot ? { slot } : {}),
    },
  };

  const preamble = Buffer.from(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n` +
      `--${boundary}\r\nContent-Type: application/zip\r\n\r\n`,
    'utf-8'
  );
  const epilogue = Buffer.from(`\r\n--${boundary}--`, 'utf-8');
  const multipartBody = Buffer.concat([preamble, zipBuffer, epilogue]);

  const uploadRes = await driveFetchWithBackoff(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,size,appProperties',
    {
      method: 'POST',
      headers: driveHeaders(accessToken, {
        'Content-Type': `multipart/related; boundary=${boundary}`,
        'Content-Length': String(multipartBody.length),
      }),
      body: multipartBody,
    },
    { fetchImpl, retryDelaysMs }
  );
  if (!uploadRes.ok) {
    const text = await uploadRes.text().catch(() => '');
    throw new Error(`Google Drive upload failed (${uploadRes.status}): ${text}`);
  }
  const uploaded = (await uploadRes.json()) as {
    id: string;
    name: string;
    size?: string;
    appProperties?: Record<string, string>;
  };

  const verifyRes = await driveFetchWithBackoff(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(uploaded.id)}?fields=id,name,size,appProperties`,
    { headers: driveHeaders(accessToken) },
    { fetchImpl, retryDelaysMs }
  );
  if (!verifyRes.ok) {
    throw new Error('Uploaded backup verification failed on Google Drive.');
  }
  const verifiedMeta = (await verifyRes.json()) as {
    id: string;
    name: string;
    size?: string;
    appProperties?: Record<string, string>;
  };
  const remoteSize = Number(verifiedMeta.size || 0);
  const verified = remoteSize === zipBuffer.length && verifiedMeta.appProperties?.sha256 === sha256;
  if (!verified) {
    throw new Error(
      `Drive upload size/checksum mismatch (expected ${zipBuffer.length} bytes, got ${remoteSize}).`
    );
  }

  return {
    fileId: verifiedMeta.id,
    name: verifiedMeta.name || fileName,
    sizeBytes: remoteSize,
    verified: true,
  };
}

export async function listDriveBackupsInFolder(
  accessToken: string,
  folderId: string,
  fetchImpl?: typeof fetch
): Promise<DriveBackupFileItem[]> {
  const q = encodeURIComponent(`'${folderId}' in parents and trashed=false`);
  const res = await driveFetchWithBackoff(
    `https://www.googleapis.com/drive/v3/files?q=${q}&orderBy=createdTime desc&pageSize=100&fields=files(id,name,size,createdTime,modifiedTime,appProperties)`,
    { headers: driveHeaders(accessToken) },
    { fetchImpl }
  );
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Unable to list Google Drive backups (${res.status}): ${text}`);
  }
  const data = (await res.json()) as { files?: any[] };
  return (data.files || []).map((f) => ({
    id: f.id,
    name: f.name,
    sizeBytes: Number(f.size || 0),
    createdTime: f.createdTime,
    modifiedTime: f.modifiedTime,
    appProperties: f.appProperties,
  }));
}

export async function downloadDriveBackupFile(
  accessToken: string,
  fileId: string,
  fetchImpl?: typeof fetch
): Promise<{ buffer: Buffer; fileName: string }> {
  const metaRes = await driveFetchWithBackoff(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=id,name`,
    { headers: driveHeaders(accessToken) },
    { fetchImpl }
  );
  if (!metaRes.ok) {
    throw new Error(`Backup file not found on Google Drive (${metaRes.status}).`);
  }
  const meta = (await metaRes.json()) as { id: string; name?: string };

  const dlRes = await driveFetchWithBackoff(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`,
    { headers: driveHeaders(accessToken) },
    { fetchImpl }
  );
  if (!dlRes.ok) {
    throw new Error(`Failed to download backup from Google Drive (${dlRes.status}).`);
  }
  const arrBuf = await dlRes.arrayBuffer();
  return {
    buffer: Buffer.from(arrBuf),
    fileName: meta.name || `kutumba_drive_backup_${fileId}.zip`,
  };
}

export async function pruneDriveBackupsBeyondRetention(
  accessToken: string,
  folderId: string,
  keepCount: number = BACKUP_RETENTION_COUNT,
  protectedLatestFileId?: string,
  fetchImpl?: typeof fetch,
  dataDir?: string
): Promise<number> {
  if (dataDir && isRestoreInProgress(dataDir)) {
    return 0;
  }
  const safeKeepCount = Math.max(1, keepCount);
  const files = await listDriveBackupsInFolder(accessToken, folderId, fetchImpl);
  if (files.length <= safeKeepCount) return 0;

  const sorted = [...files].sort((a, b) =>
    String(b.createdTime || '').localeCompare(String(a.createdTime || ''))
  );
  const newestId = sorted[0]?.id;
  const toDelete = sorted
    .slice(safeKeepCount)
    .filter((f) => f.id !== newestId && (!protectedLatestFileId || f.id !== protectedLatestFileId));

  const f = fetchImpl || fetch;
  let deleted = 0;
  for (const oldFile of toDelete) {
    if (dataDir && isRestoreInProgress(dataDir)) break;
    try {
      const delRes = await f(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(oldFile.id)}`,
        { method: 'DELETE', headers: driveHeaders(accessToken) }
      );
      if (delRes.ok) deleted++;
    } catch {
      // Never fail primary backup if cleanup hits transient error
    }
  }
  return deleted;
}

export function pruneLocalEncryptedZipBackups(
  backupsDir: string,
  keepCount: number = BACKUP_RETENTION_COUNT,
  protectedFileNames: string[] = [],
  dataDir?: string
): number {
  try {
    const resolvedLockDir = dataDir || path.dirname(backupsDir);
    if (isRestoreInProgress(resolvedLockDir) || (dataDir && isRestoreInProgress(dataDir))) {
      return 0;
    }
    const safeKeepCount = Math.max(1, keepCount);
    const protectedSet = new Set(protectedFileNames.filter(Boolean));
    const files = fs
      .readdirSync(backupsDir)
      .filter((f) => f.startsWith('kutumba_auto_') && f.endsWith('.zip'))
      .sort()
      .reverse();
    if (files.length <= safeKeepCount) return 0;
    const newest = files[0];
    let deletedCount = 0;
    for (const stale of files.slice(safeKeepCount)) {
      if (stale === newest || protectedSet.has(stale)) continue;
      fs.unlinkSync(path.join(backupsDir, stale));
      deletedCount += 1;
    }
    return deletedCount;
  } catch {
    return 0;
  }
}

export function previewLocalRetentionCleanup(params: {
  dataDir: string;
  backupsDir: string;
  keepCount?: number;
}): BackupCleanupPreviewResponse {
  const { dataDir, backupsDir } = params;
  const keepCount = Math.max(1, params.keepCount ?? BACKUP_RETENTION_COUNT);
  const restoreInProgress = isRestoreInProgress(dataDir);
  const meta = loadBackupMetadata(dataDir);
  const pendingNames = new Set((meta.pendingDriveUploads || []).map((q) => q.fileName));
  const latestSuccessName =
    meta.history.find((h) => h.status === 'success' && h.verified)?.fileName ||
    meta.lastBackupFileName ||
    null;

  if (!fs.existsSync(backupsDir)) {
    return {
      generatedAt: getISTTimestamp(),
      retentionKeepCount: keepCount,
      restoreInProgress,
      protectedLatestBackupName: latestSuccessName,
      totalBackupsCount: 0,
      totalStorageBytes: 0,
      recoverableBytes: 0,
      candidates: [],
    };
  }

  const entries = fs.readdirSync(backupsDir, { withFileTypes: true }).filter((e) => e.isFile());
  let totalStorageBytes = 0;
  const allArchives: Array<{ name: string; sizeBytes: number; modifiedAt: string }> = [];
  const orphanedOrTemp: Array<{ name: string; sizeBytes: number; modifiedAt: string; reason: 'orphaned_temp' | 'failed_artifact' }> = [];

  for (const entry of entries) {
    const full = path.join(backupsDir, entry.name);
    let stat: fs.Stats;
    try {
      stat = fs.statSync(full);
    } catch {
      continue;
    }
    totalStorageBytes += stat.size;
    const modifiedAt = stat.mtime.toISOString();
    if (entry.name.endsWith('.tmp') || entry.name.endsWith('.part') || entry.name.startsWith('tmp_')) {
      orphanedOrTemp.push({
        name: entry.name,
        sizeBytes: stat.size,
        modifiedAt,
        reason: 'orphaned_temp',
      });
    } else if (entry.name.startsWith('failed_') && entry.name.endsWith('.zip')) {
      orphanedOrTemp.push({
        name: entry.name,
        sizeBytes: stat.size,
        modifiedAt,
        reason: 'failed_artifact',
      });
    } else if (entry.name.toLowerCase().endsWith('.zip')) {
      allArchives.push({
        name: entry.name,
        sizeBytes: stat.size,
        modifiedAt,
      });
    }
  }

  const autoArchives = allArchives
    .filter((a) => a.name.startsWith('kutumba_auto_'))
    .sort((a, b) => b.name.localeCompare(a.name));

  const newestAutoName = autoArchives[0]?.name || null;
  const sortedVerifiedOrAll = [...allArchives].sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
  const protectedLatestBackupName = latestSuccessName || newestAutoName || sortedVerifiedOrAll[0]?.name || null;

  const candidates: BackupCleanupCandidate[] = [];
  if (autoArchives.length > keepCount) {
    for (const stale of autoArchives.slice(keepCount)) {
      if (stale.name === protectedLatestBackupName || stale.name === newestAutoName || pendingNames.has(stale.name)) {
        continue;
      }
      candidates.push({
        id: `local:${stale.name}`,
        name: stale.name,
        sizeBytes: stale.sizeBytes,
        modifiedAt: stale.modifiedAt,
        reason: 'beyond_retention',
        destination: 'local_server',
      });
    }
  }

  for (const extra of orphanedOrTemp) {
    candidates.push({
      id: `local:${extra.name}`,
      name: extra.name,
      sizeBytes: extra.sizeBytes,
      modifiedAt: extra.modifiedAt,
      reason: extra.reason,
      destination: 'local_server',
    });
  }

  const recoverableBytes = candidates.reduce((sum, c) => sum + c.sizeBytes, 0);
  return {
    generatedAt: getISTTimestamp(),
    retentionKeepCount: keepCount,
    restoreInProgress,
    protectedLatestBackupName,
    totalBackupsCount: allArchives.length,
    totalStorageBytes,
    recoverableBytes,
    candidates,
  };
}

export function executeLocalRetentionCleanup(params: {
  dataDir: string;
  backupsDir: string;
  keepCount?: number;
  fileNames?: string[];
}): {
  deletedCount: number;
  freedBytes: number;
  deletedFiles: string[];
  protectedLatestBackupName: string | null;
} {
  const { dataDir, backupsDir, keepCount, fileNames } = params;
  if (isRestoreInProgress(dataDir)) {
    throw new Error('Retention cleanup blocked: a restore operation is currently running.');
  }
  const preview = previewLocalRetentionCleanup({ dataDir, backupsDir, keepCount });
  const requestedSet =
    Array.isArray(fileNames) && fileNames.length > 0 ? new Set(fileNames.map((n) => path.basename(n))) : null;

  const deletedFiles: string[] = [];
  let freedBytes = 0;

  for (const cand of preview.candidates) {
    if (isRestoreInProgress(dataDir)) break;
    if (cand.name === preview.protectedLatestBackupName) continue;
    if (requestedSet && !requestedSet.has(cand.name)) continue;
    const target = path.join(backupsDir, path.basename(cand.name));
    try {
      if (fs.existsSync(target)) {
        fs.unlinkSync(target);
        deletedFiles.push(cand.name);
        freedBytes += cand.sizeBytes;
      }
    } catch {
      // Skip locked or missing file cleanly
    }
  }

  return {
    deletedCount: deletedFiles.length,
    freedBytes,
    deletedFiles,
    protectedLatestBackupName: preview.protectedLatestBackupName,
  };
}

export async function executeVerifiedLocalEncryptedBackup(params: {
  db: FamilyFinanceDB;
  dataDir: string;
  uploadsDir: string;
  backupsDir: string;
  source: 'manual' | 'scheduled' | 'pre_restore';
  prefix?: string;
  protectedFileNames?: string[];
}): Promise<{
  filePath: string;
  fileName: string;
  zipBuffer: Buffer;
  sizeBytes: number;
  sha256: string;
  verified: boolean;
}> {
  const { db, dataDir, uploadsDir, backupsDir, source, prefix, protectedFileNames = [] } = params;
  const archivePrefix =
    prefix ||
    (source === 'scheduled'
      ? 'kutumba_auto'
      : source === 'pre_restore'
        ? 'kutumba_pre_restore'
        : 'kutumba_manual');

  const created = await createVerifiedEncryptedBackupZip({
    db,
    uploadsDir,
    dataDir,
    prefix: archivePrefix,
  });

  const verification = await inspectAndVerifyBackupBuffer({
    fileBuffer: created.zipBuffer,
    fileName: created.fileName,
    dataDir,
  });
  if (!verification.report.valid) {
    throw new Error(
      `Generated backup failed sandbox verification: ${verification.report.errors.join('; ')}`
    );
  }

  fs.mkdirSync(backupsDir, { recursive: true });
  const filePath = path.join(backupsDir, created.fileName);
  fs.writeFileSync(filePath, created.zipBuffer, { mode: 0o600 });

  if (source === 'scheduled') {
    pruneLocalEncryptedZipBackups(
      backupsDir,
      BACKUP_RETENTION_COUNT,
      [created.fileName, ...protectedFileNames],
      dataDir
    );
  }

  return {
    filePath,
    fileName: created.fileName,
    zipBuffer: created.zipBuffer,
    sizeBytes: created.sizeBytes,
    sha256: created.sha256,
    verified: true,
  };
}

export function enqueuePendingDriveUpload(
  meta: PersistedBackupMetadata,
  item: Omit<PendingDriveUploadItem, 'retryCount' | 'nextRetryAtMs' | 'lastError'>,
  initialError: string | null = null,
  nowMs: number = Date.now()
): PendingDriveUploadItem {
  const queue = meta.pendingDriveUploads || [];
  const existing = queue.find(
    (q) =>
      q.fileName === item.fileName ||
      (item.slotKey && q.slotKey === item.slotKey)
  );
  if (existing) {
    existing.lastError = initialError ?? existing.lastError;
    return existing;
  }
  const delayMs = PERSISTENT_RETRY_BACKOFF_MS[0];
  const entry: PendingDriveUploadItem = {
    ...item,
    retryCount: 0,
    nextRetryAtMs: initialError ? nowMs + delayMs : nowMs,
    lastError: initialError,
  };
  meta.pendingDriveUploads = [...queue, entry];
  return entry;
}

/**
 * Processes any queued encrypted backups awaiting Google Drive upload using stored offline OAuth tokens
 * (or optional explicit accessToken). Handles transient failures with persistent exponential backoff,
 * prevents duplicate uploads, and verifies remote size + SHA-256 checksums.
 */
export async function processPendingDriveUploads(params: {
  dataDir: string;
  backupsDir: string;
  explicitAccessToken?: string | null;
  forceImmediate?: boolean;
  onAuditLog?: (action: 'backup', entity: string, details: string) => void;
  fetchImpl?: typeof fetch;
  retryDelaysMs?: number[];
  nowMs?: number;
}): Promise<{
  uploadedCount: number;
  remainingCount: number;
  reconnectRequired: boolean;
  lastError: string | null;
}> {
  return withBackupLock(params.dataDir, async () => {
    const meta = loadBackupMetadata(params.dataDir);
    const queue = meta.pendingDriveUploads || [];
    if (queue.length === 0) {
      return { uploadedCount: 0, remainingCount: 0, reconnectRequired: false, lastError: null };
    }

    const nowMs = params.nowMs ?? Date.now();
    let accessToken = params.explicitAccessToken || null;
    if (!accessToken) {
      try {
        const tokenRes = await getValidServerDriveAccessToken({
          dataDir: params.dataDir,
          meta,
          fetchImpl: params.fetchImpl,
          nowMs,
        });
        if (tokenRes.reconnectRequired) {
          saveBackupMetadata(params.dataDir, meta);
          return {
            uploadedCount: 0,
            remainingCount: queue.length,
            reconnectRequired: true,
            lastError: tokenRes.reason,
          };
        }
        accessToken = tokenRes.accessToken;
      } catch (err: any) {
        const msg = err?.message || 'Unable to refresh Google Drive access token';
        meta.lastBackupError = msg;
        for (const q of queue) {
          if (params.forceImmediate || q.nextRetryAtMs <= nowMs) {
            q.retryCount += 1;
            const backoffIdx = Math.min(q.retryCount - 1, PERSISTENT_RETRY_BACKOFF_MS.length - 1);
            q.nextRetryAtMs = nowMs + PERSISTENT_RETRY_BACKOFF_MS[backoffIdx];
            q.lastError = msg;
          }
        }
        updateSlotStatesFromQueue(meta, queue);
        saveBackupMetadata(params.dataDir, meta);
        return { uploadedCount: 0, remainingCount: queue.length, reconnectRequired: false, lastError: msg };
      }
    }

    if (!accessToken) {
      return {
        uploadedCount: 0,
        remainingCount: queue.length,
        reconnectRequired: false,
        lastError: 'Google Drive offline OAuth is not connected yet.',
      };
    }

    updateRuntimeProgress(params.dataDir, {
      uploadInProgress: true,
      uploadProgress: {
        active: true,
        stage: 'retrying',
        fileName: queue[0]?.fileName || null,
        percent: 25,
        message: `Uploading ${queue.length} queued backup(s) to Google Drive...`,
      },
    });

    let uploadedCount = 0;
    let lastError: string | null = null;
    const remaining: PendingDriveUploadItem[] = [];

    try {
      const folder = await findOrCreateKutumbaDriveFolder(accessToken, params.fetchImpl);
      meta.driveFolderId = folder.folderId;
      meta.driveFolderName = folder.folderName;

      for (const item of queue) {
        if (!params.forceImmediate && item.nextRetryAtMs > nowMs) {
          remaining.push(item);
          continue;
        }
        if (item.uploadedDriveFileId) {
          uploadedCount++;
          continue;
        }
        const resolvedPath = fs.existsSync(item.filePath)
          ? item.filePath
          : path.join(params.backupsDir, item.fileName);

        if (!fs.existsSync(resolvedPath)) {
          lastError = `Queued archive ${item.fileName} is missing from disk and was removed from retry queue.`;
          addBackupAlert(meta, 'error', lastError);
          continue;
        }

        const zipBuffer = fs.readFileSync(resolvedPath);
        const actualSha256 = crypto.createHash('sha256').update(zipBuffer).digest('hex');
        if (actualSha256 !== item.sha256) {
          lastError = `Queued archive ${item.fileName} failed local SHA-256 verification before upload.`;
          addBackupAlert(meta, 'error', lastError);
          continue;
        }

        try {
          updateRuntimeProgress(params.dataDir, {
            uploadInProgress: true,
            uploadProgress: {
              active: true,
              stage: 'uploading',
              fileName: item.fileName,
              percent: 65,
              message: `Uploading ${item.fileName} to Google Drive...`,
            },
          });

          const uploadRes = await uploadEncryptedZipToDrive({
            accessToken,
            folderId: folder.folderId,
            fileName: item.fileName,
            zipBuffer,
            sha256: item.sha256,
            source: item.source,
            slot: item.slot,
            fetchImpl: params.fetchImpl,
            retryDelaysMs: params.retryDelaysMs,
          });

          await pruneDriveBackupsBeyondRetention(
            accessToken,
            folder.folderId,
            BACKUP_RETENTION_COUNT,
            uploadRes.fileId,
            params.fetchImpl,
            params.dataDir
          );

          uploadedCount++;
          const nowIST = getISTTimestamp();
          meta.lastSuccessfulBackupAt = nowIST;
          if (item.source === 'scheduled') {
            meta.lastAutoBackupAt = nowIST;
          } else {
            meta.lastManualBackupAt = nowIST;
          }
          meta.lastBackupStatus = 'success';
          meta.lastBackupFileName = item.fileName;
          meta.lastBackupFileSize = uploadRes.sizeBytes;
          meta.lastBackupVerified = true;
          meta.lastBackupDestination = 'google_drive';
          meta.lastBackupError = null;

          // Update existing history entry or prepend new success entry
          const existingHistIdx = meta.history.findIndex(
            (h) => h.fileName === item.fileName || (item.slotKey && h.slotKey === item.slotKey)
          );
          const successEntry: BackupHistoryEntry = {
            id: existingHistIdx >= 0 ? meta.history[existingHistIdx].id : `bkp-${Date.now()}`,
            fileName: item.fileName,
            createdAtIST: nowIST,
            sizeBytes: uploadRes.sizeBytes,
            sha256: item.sha256,
            encrypted: true,
            verified: true,
            source: item.source,
            slot: item.slot || (item.source === 'manual' ? 'manual' : undefined),
            slotKey: item.slotKey,
            destination: 'google_drive',
            driveFileId: uploadRes.fileId,
            status: 'success',
          };
          if (existingHistIdx >= 0) {
            meta.history[existingHistIdx] = successEntry;
          } else {
            meta.history = [successEntry, ...meta.history].slice(0, 60);
          }

          if (item.slot === 'morning') {
            meta.morningSlotState = {
              slot: 'morning',
              dateIST: item.dateIST || meta.morningSlotState?.dateIST || null,
              status: 'Successful',
              lastAttemptAtIST: nowIST,
              lastSuccessAtIST: nowIST,
              fileName: item.fileName,
              sizeBytes: uploadRes.sizeBytes,
              checksumSha256: item.sha256,
              verified: true,
              destination: 'google_drive',
              driveFileId: uploadRes.fileId,
              error: null,
              retryCount: item.retryCount,
              nextRetryAtIST: null,
            };
          } else if (item.slot === 'evening') {
            meta.eveningSlotState = {
              slot: 'evening',
              dateIST: item.dateIST || meta.eveningSlotState?.dateIST || null,
              status: 'Successful',
              lastAttemptAtIST: nowIST,
              lastSuccessAtIST: nowIST,
              fileName: item.fileName,
              sizeBytes: uploadRes.sizeBytes,
              checksumSha256: item.sha256,
              verified: true,
              destination: 'google_drive',
              driveFileId: uploadRes.fileId,
              error: null,
              retryCount: item.retryCount,
              nextRetryAtIST: null,
            };
          }

          addBackupAlert(
            meta,
            'info',
            `Queued backup "${item.fileName}" uploaded & SHA-256 verified on Google Drive.`
          );
          params.onAuditLog?.(
            'backup',
            'Google Drive Retry Upload',
            `Uploaded & verified queued backup ${item.fileName} (Drive ID: ${uploadRes.fileId})`
          );
        } catch (err: any) {
          lastError = err?.message || 'Google Drive retry upload failed';
          const nextAttemptCount = item.retryCount + 1;
          const backoffIdx = Math.min(nextAttemptCount - 1, PERSISTENT_RETRY_BACKOFF_MS.length - 1);
          remaining.push({
            ...item,
            retryCount: nextAttemptCount,
            nextRetryAtMs: nowMs + PERSISTENT_RETRY_BACKOFF_MS[backoffIdx],
            lastError,
          });
          meta.lastBackupError = lastError;
        }
      }
    } catch (err: any) {
      lastError = err?.message || 'Google Drive upload connection error';
      for (const item of queue) {
        if (item.uploadedDriveFileId) continue;
        const nextAttemptCount = item.retryCount + 1;
        const backoffIdx = Math.min(nextAttemptCount - 1, PERSISTENT_RETRY_BACKOFF_MS.length - 1);
        remaining.push({
          ...item,
          retryCount: nextAttemptCount,
          nextRetryAtMs: nowMs + PERSISTENT_RETRY_BACKOFF_MS[backoffIdx],
          lastError,
        });
      }
      meta.lastBackupError = lastError;
    } finally {
      updateRuntimeProgress(params.dataDir, {
        uploadInProgress: false,
        uploadProgress: { active: false, stage: 'idle', fileName: null, percent: 0, message: null },
      });
    }

    meta.pendingDriveUploads = remaining;
    updateSlotStatesFromQueue(meta, remaining);
    saveBackupMetadata(params.dataDir, meta);

    return {
      uploadedCount,
      remainingCount: remaining.length,
      reconnectRequired: false,
      lastError,
    };
  });
}

function updateSlotStatesFromQueue(
  meta: PersistedBackupMetadata,
  remaining: PendingDriveUploadItem[]
): void {
  for (const item of remaining) {
    if (item.slot === 'morning' && meta.morningSlotState) {
      meta.morningSlotState.status = 'Retry Required';
      meta.morningSlotState.error = item.lastError;
      meta.morningSlotState.retryCount = item.retryCount;
      meta.morningSlotState.nextRetryAtIST = formatEpochMsAsIST(item.nextRetryAtMs);
    } else if (item.slot === 'evening' && meta.eveningSlotState) {
      meta.eveningSlotState.status = 'Retry Required';
      meta.eveningSlotState.error = item.lastError;
      meta.eveningSlotState.retryCount = item.retryCount;
      meta.eveningSlotState.nextRetryAtIST = formatEpochMsAsIST(item.nextRetryAtMs);
    }
  }
}

/**
 * Executes a single scheduled slot ('morning' 6 AM IST or 'evening' 6 PM IST) with:
 * - Strict duplicate-slot prevention
 * - AES-256-GCM encrypted ZIP creation & sandbox checksum verification
 * - Unattended server-side Google Drive upload via encrypted offline refresh token
 * - Persistent retry queue when offline or Drive upload fails (without losing lastSuccessfulBackupAt)
 */
export async function runScheduledSlotBackup(params: {
  slot: BackupSlotName;
  dateIST: string;
  slotKey: string;
  getDb: () => FamilyFinanceDB;
  dataDir: string;
  uploadsDir: string;
  backupsDir: string;
  onAuditLog?: (action: 'backup', entity: string, details: string) => void;
  fetchImpl?: typeof fetch;
  retryDelaysMs?: number[];
  nowMs?: number;
}): Promise<{
  skippedDuplicate: boolean;
  uploadedToDrive: boolean;
  queuedForRetry: boolean;
  fileName?: string;
  driveFileId?: string;
  error?: string;
}> {
  const { slot, dateIST, slotKey, getDb, dataDir, uploadsDir, backupsDir, onAuditLog } = params;
  const slotTitle = slot === 'morning' ? '6:00 AM IST Morning' : '6:00 PM IST Evening';

  return withBackupLock(dataDir, async () => {
    const meta = loadBackupMetadata(dataDir);
    const completedSet = new Set(meta.completedSlotKeys || []);
    if (completedSet.has(slotKey)) {
      return { skippedDuplicate: true, uploadedToDrive: false, queuedForRetry: false };
    }

    const nowMs = params.nowMs ?? Date.now();
    updateRuntimeProgress(dataDir, {
      runningSlot: slot,
      uploadInProgress: true,
      uploadProgress: {
        active: true,
        stage: 'encrypting',
        fileName: null,
        percent: 20,
        message: `Encrypting ${slotTitle} backup snapshot...`,
      },
    });

    const slotStateKey = slot === 'morning' ? 'morningSlotState' : 'eveningSlotState';
    const prevSuccessAt = meta[slotStateKey]?.lastSuccessAtIST || null;

    try {
      const protectedNames = (meta.pendingDriveUploads || []).map((q) => q.fileName);
      const localRes = await executeVerifiedLocalEncryptedBackup({
        db: getDb(),
        dataDir,
        uploadsDir,
        backupsDir,
        source: 'scheduled',
        prefix: `kutumba_auto_${slot}`,
        protectedFileNames: protectedNames,
      });

      updateRuntimeProgress(dataDir, {
        runningSlot: slot,
        uploadInProgress: true,
        uploadProgress: {
          active: true,
          stage: 'verifying',
          fileName: localRes.fileName,
          percent: 45,
          message: `Verified AES-256-GCM + SHA-256 for ${localRes.fileName}`,
        },
      });

      // Slot archive has now been generated & verified cleanly: prevent duplicate archive creation for same slotKey
      meta.completedSlotKeys = [...Array.from(completedSet), slotKey].slice(-120);
      meta.lastAutoBackupDateIST = dateIST;

      const nowIST = getISTTimestamp();
      let destination: 'google_drive' | 'local' = 'local';
      let driveFileId: string | undefined;
      let queuedForRetry = false;
      let uploadError: string | null = null;
      let reconnectRequired = false;

      // Attempt server-side Google Drive upload if server OAuth tokens exist
      let accessToken: string | null = null;
      try {
        const tokenRes = await getValidServerDriveAccessToken({
          dataDir,
          meta,
          fetchImpl: params.fetchImpl,
          nowMs,
        });
        reconnectRequired = tokenRes.reconnectRequired;
        if (tokenRes.reconnectRequired) {
          uploadError = tokenRes.reason || 'Google Drive authorization expired/revoked. Reconnect required.';
        } else {
          accessToken = tokenRes.accessToken;
        }
      } catch (tokenErr: any) {
        uploadError = tokenErr?.message || 'Unable to refresh Google Drive access token.';
      }

      if (accessToken) {
        updateRuntimeProgress(dataDir, {
          runningSlot: slot,
          uploadInProgress: true,
          uploadProgress: {
            active: true,
            stage: 'uploading',
            fileName: localRes.fileName,
            percent: 75,
            message: `Uploading ${localRes.fileName} to Google Drive...`,
          },
        });
        try {
          const folder = await findOrCreateKutumbaDriveFolder(accessToken, params.fetchImpl);
          meta.driveFolderId = folder.folderId;
          meta.driveFolderName = folder.folderName;

          const uploadRes = await uploadEncryptedZipToDrive({
            accessToken,
            folderId: folder.folderId,
            fileName: localRes.fileName,
            zipBuffer: localRes.zipBuffer,
            sha256: localRes.sha256,
            source: 'scheduled',
            slot,
            fetchImpl: params.fetchImpl,
            retryDelaysMs: params.retryDelaysMs,
          });
          destination = 'google_drive';
          driveFileId = uploadRes.fileId;

          updateRuntimeProgress(dataDir, {
            runningSlot: slot,
            uploadInProgress: true,
            uploadProgress: {
              active: true,
              stage: 'pruning',
              fileName: localRes.fileName,
              percent: 95,
              message: `Applying 30-backup Google Drive retention...`,
            },
          });

          await pruneDriveBackupsBeyondRetention(
            accessToken,
            folder.folderId,
            BACKUP_RETENTION_COUNT,
            uploadRes.fileId,
            params.fetchImpl,
            dataDir
          );
        } catch (upErr: any) {
          uploadError = upErr?.message || 'Google Drive upload failed';
          queuedForRetry = true;
        }
      } else if (reconnectRequired || meta.driveConnectedAccount) {
        queuedForRetry = true;
        uploadError =
          uploadError ||
          'Google Drive server offline OAuth session is not connected. Saved encrypted ZIP locally and queued for upload.';
      }

      if (queuedForRetry) {
        const queued = enqueuePendingDriveUpload(
          meta,
          {
            id: `q-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
            fileName: localRes.fileName,
            filePath: localRes.filePath,
            sizeBytes: localRes.sizeBytes,
            sha256: localRes.sha256,
            source: 'scheduled',
            slot,
            slotKey,
            dateIST,
            createdAtIST: nowIST,
          },
          uploadError,
          nowMs
        );

        const failedCloudEntry: BackupHistoryEntry = {
          id: `bkp-${Date.now()}`,
          fileName: localRes.fileName,
          createdAtIST: nowIST,
          sizeBytes: localRes.sizeBytes,
          sha256: localRes.sha256,
          encrypted: true,
          verified: true,
          source: 'scheduled',
          slot,
          slotKey,
          destination: 'local',
          status: 'failed',
          error: uploadError || 'Queued for Google Drive retry',
        };

        meta.lastAutoBackupAt = nowIST;
        // Preserve meta.lastSuccessfulBackupAt — do NOT overwrite with un-uploaded run when Drive failed
        meta.lastBackupStatus = 'failed';
        meta.lastBackupError = uploadError;
        meta.history = [failedCloudEntry, ...(meta.history || [])].slice(0, 60);
        meta[slotStateKey] = {
          slot,
          dateIST,
          status: reconnectRequired ? 'Failed' : 'Retry Required',
          lastAttemptAtIST: nowIST,
          lastSuccessAtIST: prevSuccessAt,
          fileName: localRes.fileName,
          sizeBytes: localRes.sizeBytes,
          checksumSha256: localRes.sha256,
          verified: true,
          destination: 'local',
          driveFileId: null,
          error: uploadError,
          retryCount: queued.retryCount,
          nextRetryAtIST: formatEpochMsAsIST(queued.nextRetryAtMs),
        };

        addBackupAlert(
          meta,
          reconnectRequired ? 'error' : 'warning',
          `${slotTitle} backup (${localRes.fileName}) was encrypted & verified locally, and queued for Google Drive retry: ${uploadError}`
        );
        saveBackupMetadata(dataDir, meta);
        onAuditLog?.(
          'backup',
          `Scheduled ${slotTitle} Backup`,
          `Local encrypted ZIP verified (${localRes.fileName}), Drive upload queued for retry: ${uploadError}`
        );
        return {
          skippedDuplicate: false,
          uploadedToDrive: false,
          queuedForRetry: true,
          fileName: localRes.fileName,
          error: uploadError || undefined,
        };
      }

      // Full success (either Drive + local when connected, or clean local-only if Drive never connected)
      const entry: BackupHistoryEntry = {
        id: `bkp-${Date.now()}`,
        fileName: localRes.fileName,
        createdAtIST: nowIST,
        sizeBytes: localRes.sizeBytes,
        sha256: localRes.sha256,
        encrypted: true,
        verified: localRes.verified,
        source: 'scheduled',
        slot,
        slotKey,
        destination,
        driveFileId,
        status: 'success',
      };

      meta.lastAutoBackupAt = nowIST;
      meta.lastSuccessfulBackupAt = nowIST;
      meta.lastBackupStatus = 'success';
      meta.lastBackupFileName = localRes.fileName;
      meta.lastBackupFileSize = localRes.sizeBytes;
      meta.lastBackupVerified = true;
      meta.lastBackupDestination = destination;
      meta.lastBackupError = null;
      meta.history = [entry, ...(meta.history || [])].slice(0, 60);
      meta[slotStateKey] = {
        slot,
        dateIST,
        status: 'Successful',
        lastAttemptAtIST: nowIST,
        lastSuccessAtIST: nowIST,
        fileName: localRes.fileName,
        sizeBytes: localRes.sizeBytes,
        checksumSha256: localRes.sha256,
        verified: true,
        destination,
        driveFileId: driveFileId || null,
        error: null,
        retryCount: 0,
        nextRetryAtIST: null,
      };

      addBackupAlert(
        meta,
        destination === 'google_drive' ? 'info' : 'info',
        destination === 'google_drive'
          ? `${slotTitle} backup (${localRes.fileName}) encrypted, SHA-256 verified, and uploaded to Google Drive.`
          : `${slotTitle} encrypted backup (${localRes.fileName}) created & verified locally (Connect Google Drive for automatic cloud sync).`
      );
      saveBackupMetadata(dataDir, meta);
      onAuditLog?.(
        'backup',
        `Scheduled ${slotTitle} Backup`,
        destination === 'google_drive'
          ? `${slotTitle} backup verified & uploaded to Google Drive (${localRes.fileName}, ${localRes.sizeBytes} bytes)`
          : `${slotTitle} encrypted verified backup saved locally (${localRes.fileName}, ${localRes.sizeBytes} bytes)`
      );

      return {
        skippedDuplicate: false,
        uploadedToDrive: destination === 'google_drive',
        queuedForRetry: false,
        fileName: localRes.fileName,
        driveFileId,
      };
    } catch (err: any) {
      const nowIST = getISTTimestamp();
      const errMsg = err?.message || `${slotTitle} automatic backup failed`;
      const failedEntry: BackupHistoryEntry = {
        id: `bkp-${Date.now()}`,
        fileName: `failed_${dateIST}_${slot}.zip`,
        createdAtIST: nowIST,
        sizeBytes: 0,
        sha256: '',
        encrypted: false,
        verified: false,
        source: 'scheduled',
        slot,
        slotKey,
        destination: 'local',
        status: 'failed',
        error: errMsg,
      };
      // Preserve meta.lastSuccessfulBackupAt and do NOT mark completedSlotKeys so scheduler retries!
      meta.lastBackupStatus = 'failed';
      meta.lastBackupError = errMsg;
      meta.history = [failedEntry, ...(meta.history || [])].slice(0, 60);
      meta[slotStateKey] = {
        slot,
        dateIST,
        status: 'Failed',
        lastAttemptAtIST: nowIST,
        lastSuccessAtIST: prevSuccessAt,
        fileName: null,
        sizeBytes: null,
        checksumSha256: null,
        verified: false,
        destination: null,
        driveFileId: null,
        error: errMsg,
        retryCount: (meta[slotStateKey]?.retryCount || 0) + 1,
        nextRetryAtIST: null,
      };
      addBackupAlert(meta, 'error', `${slotTitle} automatic backup failed: ${errMsg}`);
      saveBackupMetadata(dataDir, meta);
      onAuditLog?.('backup', `Scheduled ${slotTitle} Backup`, `FAILED: ${errMsg}`);
      return {
        skippedDuplicate: false,
        uploadedToDrive: false,
        queuedForRetry: false,
        error: errMsg,
      };
    } finally {
      updateRuntimeProgress(dataDir, {
        runningSlot: null,
        uploadInProgress: false,
        uploadProgress: { active: false, stage: 'idle', fileName: null, percent: 0, message: null },
      });
    }
  });
}

/**
 * Checks whether Google APIs are reachable over HTTPS (used to detect internet reconnection cleanly).
 */
export async function checkInternetConnectivity(fetchImpl?: typeof fetch): Promise<boolean> {
  const f = fetchImpl || fetch;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await f('https://www.googleapis.com/generate_204', {
      method: 'HEAD',
      signal: controller.signal,
    });
    clearTimeout(timer);
    return res.status >= 200 && res.status < 500;
  } catch {
    return false;
  }
}

export function startDailyBackupScheduler(params: {
  getDb: () => FamilyFinanceDB;
  dataDir: string;
  uploadsDir: string;
  backupsDir: string;
  onAuditLog: (action: 'backup', entity: string, details: string) => void;
}): NodeJS.Timeout {
  const { getDb, dataDir, uploadsDir, backupsDir, onAuditLog } = params;
  let tickBusy = false;

  const tick = async () => {
    if (tickBusy) return;
    tickBusy = true;
    try {
      const runtime = getSchedulerRuntimeState(dataDir);
      const meta = loadBackupMetadata(dataDir);

      // 1. Run any due scheduled slots (6:00 AM IST morning, 6:00 PM IST evening) with catch-up
      const dueSlots = getDueBackupSlots(meta, new Date());
      for (const due of dueSlots) {
        await runScheduledSlotBackup({
          slot: due.slot,
          dateIST: due.dateIST,
          slotKey: due.slotKey,
          getDb,
          dataDir,
          uploadsDir,
          backupsDir,
          onAuditLog,
        });
      }

      // 2. Process persistent Google Drive retry queue (and accelerate immediately on internet reconnection)
      const latestMeta = loadBackupMetadata(dataDir);
      const pending = latestMeta.pendingDriveUploads || [];
      if (pending.length > 0) {
        const hasServerTokens = Boolean(loadEncryptedDriveTokens(dataDir)?.refreshToken);
        if (hasServerTokens) {
          const online = await checkInternetConnectivity();
          if (!online) {
            runtime.wasOffline = true;
          } else {
            const reconnectedNow = runtime.wasOffline;
            runtime.wasOffline = false;
            await processPendingDriveUploads({
              dataDir,
              backupsDir,
              forceImmediate: reconnectedNow,
              onAuditLog,
            });
          }
        }
      }
    } finally {
      tickBusy = false;
    }
  };

  setTimeout(() => {
    void tick();
  }, 5000);

  return setInterval(() => {
    void tick();
  }, 30_000);
}
