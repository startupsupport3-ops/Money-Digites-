import { User as FirebaseUser } from 'firebase/auth';
import {
  CustomerActivitySortBy,
  DeviceMetadataInfo,
  HistoryDatePreset,
  UsageCalendarMode,
  UsageLimitConfig,
  UserActivityDashboardResponse,
  UserActivityStore,
  UserLoginSessionRecord,
  parseDeviceMetadata,
} from './userActivity';

const DEVICE_ID_STORAGE_KEY = 'kutumba_device_id';
const PENDING_LOGOUTS_KEY = 'kutumba_pending_activity_logouts';
const TAB_SESSION_STORAGE_KEY = 'kutumba_tab_activity_session';

export interface StoredTabActivitySession {
  sessionId: string;
  uid: string;
  closeProof: string | null;
  startedAtMs: number;
  deviceId: string | null;
}

interface PendingActivityLogout {
  sessionId: string;
  closeProof?: string | null;
  reason: 'logout' | 'browser_close';
  queuedAtMs: number;
}

export function createActivitySessionId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `sess_${crypto.randomUUID().replace(/-/g, '')}`;
  }
  return `sess_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}

export function loadStoredTabActivitySession(uid: string): StoredTabActivitySession | null {
  if (typeof window === 'undefined' || !uid) return null;
  try {
    const raw = window.sessionStorage.getItem(TAB_SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredTabActivitySession>;
    if (
      parsed &&
      typeof parsed.sessionId === 'string' &&
      parsed.uid === uid &&
      typeof parsed.startedAtMs === 'number' &&
      Date.now() - parsed.startedAtMs < 24 * 3600 * 1000
    ) {
      return {
        sessionId: parsed.sessionId,
        uid: parsed.uid,
        closeProof: typeof parsed.closeProof === 'string' ? parsed.closeProof : null,
        startedAtMs: parsed.startedAtMs,
        deviceId: typeof parsed.deviceId === 'string' ? parsed.deviceId : null,
      };
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

export function saveStoredTabActivitySession(sess: StoredTabActivitySession): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(TAB_SESSION_STORAGE_KEY, JSON.stringify(sess));
  } catch {
    // ignore storage quota errors
  }
}

export function clearStoredTabActivitySession(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(TAB_SESSION_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

export function getOrCreateClientDeviceId(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    let existing = window.localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    if (!existing) {
      existing =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? `dev_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`
          : `dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
      window.localStorage.setItem(DEVICE_ID_STORAGE_KEY, existing);
    }
    return existing;
  } catch {
    return null;
  }
}

export function getClientDeviceInfo(): DeviceMetadataInfo {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const deviceId = getOrCreateClientDeviceId();
  return parseDeviceMetadata(ua, { deviceId });
}

function readPendingLogouts(): PendingActivityLogout[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(PENDING_LOGOUTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writePendingLogouts(items: PendingActivityLogout[]): void {
  if (typeof window === 'undefined') return;
  try {
    if (items.length === 0) {
      window.localStorage.removeItem(PENDING_LOGOUTS_KEY);
    } else {
      window.localStorage.setItem(PENDING_LOGOUTS_KEY, JSON.stringify(items.slice(-25)));
    }
  } catch {
    // Ignore storage quota errors
  }
}

function queuePendingActivityLogout(entry: PendingActivityLogout): void {
  const existing = readPendingLogouts().filter((item) => item.sessionId !== entry.sessionId);
  existing.push(entry);
  writePendingLogouts(existing);
}

export async function flushPendingActivityLogouts(params?: {
  firebaseUser?: FirebaseUser | null;
  adminToken?: string | null;
}): Promise<number> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return 0;
  const pending = readPendingLogouts();
  if (pending.length === 0) return 0;

  const remaining: PendingActivityLogout[] = [];
  let flushed = 0;

  for (const item of pending) {
    // Drop expired entries older than 7 days
    if (Date.now() - item.queuedAtMs > 7 * 24 * 3600 * 1000) continue;
    try {
      const headers =
        (await resolveAuthHeaders({
          firebaseUser: params?.firebaseUser,
          adminToken: params?.adminToken,
        })) || { 'Content-Type': 'application/json' };
      const res = await fetch('/api/activity/track/logout', {
        method: 'POST',
        keepalive: true,
        credentials: 'same-origin',
        headers,
        body: JSON.stringify({
          sessionId: item.sessionId,
          closeProof: item.closeProof || undefined,
          reason: item.reason,
        }),
      });
      if (res.ok || res.status === 400 || res.status === 401) {
        flushed += 1;
      } else {
        remaining.push(item);
      }
    } catch {
      remaining.push(item);
    }
  }

  writePendingLogouts(remaining);
  return flushed;
}

async function resolveAuthHeaders(params: {
  firebaseUser?: FirebaseUser | null;
  adminToken?: string | null;
}): Promise<Record<string, string> | null> {
  if (params.adminToken && !params.adminToken.startsWith('offline-admin-')) {
    return {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${params.adminToken}`,
    };
  }
  if (params.firebaseUser) {
    try {
      const idToken = await params.firebaseUser.getIdToken();
      if (idToken) {
        return {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        };
      }
    } catch {
      return null;
    }
  }
  return null;
}

export async function sendTrackRegistration(params: {
  firebaseUser: FirebaseUser;
  displayName?: string | null;
}): Promise<void> {
  try {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    const headers = await resolveAuthHeaders({ firebaseUser: params.firebaseUser });
    if (!headers) return;
    await fetch('/api/activity/track/register', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        displayName: params.displayName || params.firebaseUser.displayName || undefined,
      }),
    });
  } catch {
    // Never interrupt authentication flow
  }
}

export interface BackupHealthTelemetryPayload {
  eventType:
    | 'backup_created'
    | 'backup_verified'
    | 'backup_failed'
    | 'restore_initiated'
    | 'restore_completed'
    | 'restore_failed'
    | 'retention_cleanup'
    | 'security_validation_failed';
  destination?: 'firebase_cloud' | 'google_drive' | 'local' | 'upload';
  backupId?: string | null;
  fileName?: string | null;
  sizeBytes?: number | null;
  totalStorageBytes?: number | null;
  backupCount?: number | null;
  chunkedBackupsCount?: number | null;
  encrypted?: boolean;
  encryptionStatus?: 'AES-256-GCM' | 'Auth + Rules + SHA-256' | 'Unencrypted' | 'Unknown';
  integrityStatus?:
    | 'verified'
    | 'chunk_missing'
    | 'checksum_mismatch'
    | 'corrupted'
    | 'unverified';
  missingChunksCount?: number;
  checksumMismatchCount?: number;
  restoreInProgress?: boolean;
  error?: string | null;
  details?: string | null;
}

export async function sendTrackBackupHealth(params: {
  firebaseUser?: FirebaseUser | null;
  adminToken?: string | null;
  payload: BackupHealthTelemetryPayload;
}): Promise<void> {
  try {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    const headers = await resolveAuthHeaders({
      firebaseUser: params.firebaseUser,
      adminToken: params.adminToken,
    });
    if (!headers) return;
    await fetch('/api/activity/track/backup-health', {
      method: 'POST',
      credentials: 'same-origin',
      headers,
      body: JSON.stringify(params.payload),
    });
  } catch {
    // Non-blocking telemetry
  }
}

export async function sendTrackLogin(params: {
  sessionId: string;
  firebaseUser?: FirebaseUser | null;
  adminToken?: string | null;
  displayName?: string | null;
  deviceInfo?: DeviceMetadataInfo | null;
  offlineStartedAtMs?: number;
  resumeOnRefresh?: boolean;
}): Promise<{
  ok: boolean;
  closeProof: string | null;
  session: UserLoginSessionRecord | null;
  usageLimitBlocked?: boolean;
  error?: string;
}> {
  try {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return { ok: false, closeProof: null, session: null };
    }
    const headers = await resolveAuthHeaders({
      firebaseUser: params.firebaseUser,
      adminToken: params.adminToken,
    });
    if (!headers) return { ok: false, closeProof: null, session: null };

    const res = await fetch('/api/activity/track/login', {
      method: 'POST',
      credentials: 'same-origin',
      headers,
      body: JSON.stringify({
        sessionId: params.sessionId,
        displayName: params.displayName || params.firebaseUser?.displayName || undefined,
        deviceInfo: params.deviceInfo || getClientDeviceInfo(),
        offlineStartedAtMs: params.offlineStartedAtMs,
        resumeOnRefresh: params.resumeOnRefresh === true,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      closeProof?: string;
      session?: UserLoginSessionRecord;
      usageLimitBlocked?: boolean;
      error?: string;
    };
    if (!res.ok) {
      return {
        ok: false,
        closeProof: null,
        session: null,
        usageLimitBlocked: Boolean(data.usageLimitBlocked),
        error: data.error,
      };
    }
    return {
      ok: true,
      closeProof: typeof data.closeProof === 'string' ? data.closeProof : null,
      session: data.session || null,
    };
  } catch {
    return { ok: false, closeProof: null, session: null };
  }
}

export async function sendTrackHeartbeat(params: {
  sessionId: string;
  firebaseUser?: FirebaseUser | null;
  adminToken?: string | null;
  usageStats?: {
    dbRecordCount?: number;
    uploadCount?: number;
    storageBytes?: number;
  };
}): Promise<{
  ok: boolean;
  updated?: boolean;
  session?: UserLoginSessionRecord | null;
  usageLimitBlocked?: boolean;
  error?: string;
}> {
  try {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return { ok: false };
    }
    const headers = await resolveAuthHeaders({
      firebaseUser: params.firebaseUser,
      adminToken: params.adminToken,
    });
    if (!headers) return { ok: false };
    const res = await fetch('/api/activity/track/heartbeat', {
      method: 'POST',
      credentials: 'same-origin',
      headers,
      body: JSON.stringify({
        sessionId: params.sessionId,
        usageStats: params.usageStats,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      updated?: boolean;
      session?: UserLoginSessionRecord | null;
      usageLimitBlocked?: boolean;
      error?: string;
    };
    if (!res.ok) {
      return {
        ok: false,
        usageLimitBlocked: Boolean(data.usageLimitBlocked),
        error: data.error,
      };
    }
    return {
      ok: true,
      updated: data.updated,
      session: data.session || null,
    };
  } catch {
    return { ok: false };
  }
}

export async function sendTrackLogout(params: {
  sessionId: string;
  closeProof?: string | null;
  firebaseUser?: FirebaseUser | null;
  adminToken?: string | null;
  reason: 'logout' | 'browser_close';
}): Promise<UserLoginSessionRecord | null> {
  try {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      if (params.closeProof) {
        queuePendingActivityLogout({
          sessionId: params.sessionId,
          closeProof: params.closeProof,
          reason: params.reason,
          queuedAtMs: Date.now(),
        });
      }
      return null;
    }

    const payload = JSON.stringify({
      sessionId: params.sessionId,
      closeProof: params.closeProof || undefined,
      reason: params.reason,
    });

    if (params.reason === 'browser_close') {
      if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
        const sent = navigator.sendBeacon(
          '/api/activity/track/logout',
          new Blob([payload], { type: 'application/json' })
        );
        if (sent) return null;
      }
      await fetch('/api/activity/track/logout', {
        method: 'POST',
        keepalive: true,
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: payload,
      });
      return null;
    }

    const headers =
      (await resolveAuthHeaders({
        firebaseUser: params.firebaseUser,
        adminToken: params.adminToken,
      })) || { 'Content-Type': 'application/json' };

    const res = await fetch('/api/activity/track/logout', {
      method: 'POST',
      keepalive: true,
      credentials: 'same-origin',
      headers,
      body: payload,
    });
    if (!res.ok) return null;
    const data = (await res.json().catch(() => ({}))) as {
      session?: UserLoginSessionRecord | null;
    };
    return data.session || null;
  } catch {
    if (params.closeProof) {
      queuePendingActivityLogout({
        sessionId: params.sessionId,
        closeProof: params.closeProof,
        reason: params.reason,
        queuedAtMs: Date.now(),
      });
    }
    return null;
  }
}

export async function fetchAdminUserActivityReport(params: {
  adminToken: string | null;
  search?: string;
  datePreset?: HistoryDatePreset;
  fromDate?: string;
  toDate?: string;
  weekStart?: string;
  monthKey?: string;
  yearKey?: string;
  calendarMode?: UsageCalendarMode;
  sortBy?: CustomerActivitySortBy;
  uid?: string;
  page?: number;
  pageSize?: number;
  userPage?: number;
  userPageSize?: number;
}): Promise<UserActivityDashboardResponse> {
  const qs = new URLSearchParams();
  if (params.search?.trim()) qs.set('search', params.search.trim());
  if (params.datePreset) qs.set('datePreset', params.datePreset);
  if (params.datePreset === 'custom' && params.fromDate) qs.set('fromDate', params.fromDate);
  if (params.datePreset === 'custom' && params.toDate) qs.set('toDate', params.toDate);
  if (params.weekStart) qs.set('weekStart', params.weekStart);
  if (params.monthKey) qs.set('monthKey', params.monthKey);
  if (params.yearKey) qs.set('yearKey', params.yearKey);
  if (params.calendarMode) qs.set('calendarMode', params.calendarMode);
  if (params.sortBy) qs.set('sortBy', params.sortBy);
  if (params.uid) qs.set('uid', params.uid);
  if (params.page && params.page > 0) qs.set('page', String(params.page));
  if (params.pageSize && params.pageSize > 0) qs.set('pageSize', String(params.pageSize));
  if (params.userPage && params.userPage > 0) qs.set('userPage', String(params.userPage));
  if (params.userPageSize && params.userPageSize > 0) qs.set('userPageSize', String(params.userPageSize));

  const headers: Record<string, string> = {};
  if (params.adminToken && !params.adminToken.startsWith('offline-admin-')) {
    headers.Authorization = `Bearer ${params.adminToken}`;
  }

  const res = await fetch(`/api/admin/user-activity?${qs.toString()}`, {
    method: 'GET',
    credentials: 'same-origin',
    headers,
    cache: 'no-store',
  });

  if (res.status === 401 || res.status === 403) {
    throw new Error('Workspace Admin authorization is required to view User Login Activity.');
  }
  if (!res.ok) {
    throw new Error('Unable to load user login activity right now. Please try again.');
  }
  return (await res.json()) as UserActivityDashboardResponse;
}

export async function mergeAdminCloudActivityToServer(params: {
  adminToken: string | null;
  cloudStore: UserActivityStore;
}): Promise<boolean> {
  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (params.adminToken && !params.adminToken.startsWith('offline-admin-')) {
      headers.Authorization = `Bearer ${params.adminToken}`;
    }
    const res = await fetch('/api/admin/user-activity/merge-cloud', {
      method: 'POST',
      credentials: 'same-origin',
      headers,
      body: JSON.stringify({ cloudStore: params.cloudStore }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function updateAdminActivityConfig(params: {
  adminToken: string | null;
  idleTimeoutMinutes: number;
}): Promise<{ ok: boolean; idleTimeoutMinutes?: number; error?: string }> {
  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (params.adminToken && !params.adminToken.startsWith('offline-admin-')) {
      headers.Authorization = `Bearer ${params.adminToken}`;
    }
    const res = await fetch('/api/admin/user-activity/config', {
      method: 'POST',
      credentials: 'same-origin',
      headers,
      body: JSON.stringify({ idleTimeoutMinutes: params.idleTimeoutMinutes }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      idleTimeoutMinutes?: number;
      error?: string;
    };
    if (!res.ok) {
      return { ok: false, error: data.error || 'Failed to update inactivity timeout.' };
    }
    return { ok: true, idleTimeoutMinutes: data.idleTimeoutMinutes };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Network error updating inactivity timeout.' };
  }
}

export async function updateGlobalUsageLimits(params: {
  adminToken: string | null;
  defaultDailyMinutes: number | null;
  defaultWeeklyMinutes: number | null;
  defaultMonthlyMinutes: number | null;
  nearLimitThresholdPercent?: number;
}): Promise<{ ok: boolean; usageLimits?: UsageLimitConfig; error?: string }> {
  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (params.adminToken && !params.adminToken.startsWith('offline-admin-')) {
      headers.Authorization = `Bearer ${params.adminToken}`;
    }
    const res = await fetch('/api/admin/user-activity/limits', {
      method: 'POST',
      credentials: 'same-origin',
      headers,
      body: JSON.stringify({
        mode: 'global',
        defaultDailyMinutes: params.defaultDailyMinutes,
        defaultWeeklyMinutes: params.defaultWeeklyMinutes,
        defaultMonthlyMinutes: params.defaultMonthlyMinutes,
        nearLimitThresholdPercent: params.nearLimitThresholdPercent,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      usageLimits?: UsageLimitConfig;
      error?: string;
    };
    if (!res.ok) {
      return { ok: false, error: data.error || 'Failed to update global usage limits.' };
    }
    return { ok: true, usageLimits: data.usageLimits };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Network error updating usage limits.' };
  }
}

export async function updateCustomerUsageLimits(params: {
  adminToken: string | null;
  uid: string;
  dailyMinutes?: number | null;
  weeklyMinutes?: number | null;
  monthlyMinutes?: number | null;
  restrictOnLimitReached?: boolean;
  note?: string | null;
  clearOverride?: boolean;
}): Promise<{ ok: boolean; usageLimits?: UsageLimitConfig; error?: string }> {
  try {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (params.adminToken && !params.adminToken.startsWith('offline-admin-')) {
      headers.Authorization = `Bearer ${params.adminToken}`;
    }
    const res = await fetch('/api/admin/user-activity/limits', {
      method: 'POST',
      credentials: 'same-origin',
      headers,
      body: JSON.stringify({
        mode: 'customer',
        uid: params.uid,
        dailyMinutes: params.dailyMinutes,
        weeklyMinutes: params.weeklyMinutes,
        monthlyMinutes: params.monthlyMinutes,
        restrictOnLimitReached: params.restrictOnLimitReached,
        note: params.note,
        clearOverride: params.clearOverride === true,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      usageLimits?: UsageLimitConfig;
      error?: string;
    };
    if (!res.ok) {
      return { ok: false, error: data.error || 'Failed to save customer usage limits.' };
    }
    return { ok: true, usageLimits: data.usageLimits };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Network error updating customer usage limits.' };
  }
}

export async function fetchAdminBackupControlCenter(params: {
  adminToken: string | null;
}): Promise<import('../types/finance').AdminBackupControlCenterResponse> {
  const headers: Record<string, string> = {};
  if (params.adminToken && !params.adminToken.startsWith('offline-admin-')) {
    headers.Authorization = `Bearer ${params.adminToken}`;
  }
  const res = await fetch('/api/admin/backup-control-center', {
    method: 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
    headers,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || 'Failed to load Backup Control Center.');
  }
  return data as import('../types/finance').AdminBackupControlCenterResponse;
}

export async function previewAdminBackupRetentionCleanup(params: {
  adminToken: string | null;
  keepCount?: number;
}): Promise<import('../types/finance').BackupCleanupPreviewResponse> {
  const headers: Record<string, string> = {};
  if (params.adminToken && !params.adminToken.startsWith('offline-admin-')) {
    headers.Authorization = `Bearer ${params.adminToken}`;
  }
  const qs =
    typeof params.keepCount === 'number' && params.keepCount >= 1
      ? `?keepCount=${Math.floor(params.keepCount)}`
      : '';
  const res = await fetch(`/api/backups/retention/preview${qs}`, {
    method: 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
    headers,
  });
  const data = (await res.json().catch(() => ({}))) as {
    preview?: import('../types/finance').BackupCleanupPreviewResponse;
    error?: string;
  };
  if (!res.ok || !data.preview) {
    throw new Error(data.error || 'Failed to preview backup retention cleanup.');
  }
  return data.preview;
}

export async function executeAdminBackupRetentionCleanup(params: {
  adminToken: string | null;
  keepCount?: number;
  fileNames?: string[];
}): Promise<{
  deletedCount: number;
  freedBytes: number;
  protectedLatestBackupName: string | null;
  preview: import('../types/finance').BackupCleanupPreviewResponse;
}> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (params.adminToken && !params.adminToken.startsWith('offline-admin-')) {
    headers.Authorization = `Bearer ${params.adminToken}`;
  }
  const res = await fetch('/api/backups/retention/cleanup', {
    method: 'POST',
    credentials: 'same-origin',
    headers,
    body: JSON.stringify({
      confirmed: true,
      keepCount: params.keepCount,
      fileNames: params.fileNames,
    }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    result?: {
      deletedCount: number;
      freedBytes: number;
      protectedLatestBackupName: string | null;
    };
    preview?: import('../types/finance').BackupCleanupPreviewResponse;
    error?: string;
  };
  if (!res.ok || !data.result || !data.preview) {
    throw new Error(data.error || 'Failed to execute backup retention cleanup.');
  }
  return {
    deletedCount: data.result.deletedCount,
    freedBytes: data.result.freedBytes,
    protectedLatestBackupName: data.result.protectedLatestBackupName,
    preview: data.preview,
  };
}

export interface AdminEmailBackupStatusResponse {
  enabled: boolean;
  adminEmail: string;
  maxAttachmentMb: number;
  schedules: {
    dailyAuto: boolean;
    dailyTimeIST: string;
    weeklyVerification: boolean;
    monthlyFullArchive: boolean;
    preUpgradeTrigger: boolean;
  };
  smtp: {
    configured: boolean;
    missingVars: string[];
    host: string | null;
    port: number;
    secure: boolean;
    fromEmail: string | null;
  };
  lastAttemptAt: string | null;
  lastSuccessAt: string | null;
  lastStatus: 'never' | 'sent' | 'link_sent' | 'smtp_unconfigured' | 'failed';
  lastError: string | null;
  lastFileName: string | null;
  lastSizeBytes: number | null;
  lastChecksum: string | null;
  history: Array<{
    id: string;
    trigger: 'manual' | 'daily_auto' | 'weekly_verification' | 'monthly_full_archive' | 'pre_upgrade';
    createdAt: string;
    recipientEmail: string;
    fileName: string;
    sizeBytes: number;
    sha256: string;
    deliveryMode: 'attachment' | 'download_link' | 'local_verified_only' | 'failed';
    verified: boolean;
    status: 'sent' | 'link_sent' | 'smtp_unconfigured' | 'failed';
    downloadExpiresAt: string | null;
    error: string | null;
    recordTotalCount: number;
  }>;
}

function buildAdminAuthHeaders(adminToken: string | null, withJson: boolean): Record<string, string> {
  const headers: Record<string, string> = {};
  if (withJson) headers['Content-Type'] = 'application/json';
  if (adminToken && !adminToken.startsWith('offline-admin-')) {
    headers.Authorization = `Bearer ${adminToken}`;
  }
  return headers;
}

export async function fetchAdminEmailBackupStatus(params: {
  adminToken: string | null;
}): Promise<AdminEmailBackupStatusResponse> {
  const res = await fetch('/api/admin/email-backup/status', {
    method: 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: buildAdminAuthHeaders(params.adminToken, false),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || 'Failed to load Admin Email Backup status.');
  }
  return data as AdminEmailBackupStatusResponse;
}

export async function updateAdminEmailBackupConfig(params: {
  adminToken: string | null;
  adminEmail?: string;
  enabled?: boolean;
  maxAttachmentMb?: number;
  schedules?: Partial<AdminEmailBackupStatusResponse['schedules']>;
}): Promise<AdminEmailBackupStatusResponse> {
  const res = await fetch('/api/admin/email-backup/config', {
    method: 'POST',
    credentials: 'same-origin',
    headers: buildAdminAuthHeaders(params.adminToken, true),
    body: JSON.stringify({
      adminEmail: params.adminEmail,
      enabled: params.enabled,
      maxAttachmentMb: params.maxAttachmentMb,
      schedules: params.schedules,
    }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    status?: AdminEmailBackupStatusResponse;
    error?: string;
  };
  if (!res.ok || !data.status) {
    throw new Error(data.error || 'Failed to save Admin Email Backup configuration.');
  }
  return data.status;
}

export async function testAdminEmailBackupSmtp(params: {
  adminToken: string | null;
  adminEmail?: string;
  sendTestMail?: boolean;
}): Promise<{ ok: boolean; message: string }> {
  const res = await fetch('/api/admin/email-backup/test', {
    method: 'POST',
    credentials: 'same-origin',
    headers: buildAdminAuthHeaders(params.adminToken, true),
    body: JSON.stringify({
      adminEmail: params.adminEmail,
      sendTestMail: params.sendTestMail === true,
    }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    message?: string;
    error?: string;
  };
  return {
    ok: res.ok && Boolean(data.ok),
    message: data.message || data.error || 'SMTP verification completed.',
  };
}

export async function runAdminEmailBackupNow(params: {
  adminToken: string | null;
  trigger?: 'manual' | 'daily_auto' | 'weekly_verification' | 'monthly_full_archive' | 'pre_upgrade';
  adminEmail?: string;
}): Promise<{ ok: boolean; error?: string; status?: AdminEmailBackupStatusResponse }> {
  const res = await fetch('/api/admin/email-backup/run', {
    method: 'POST',
    credentials: 'same-origin',
    headers: buildAdminAuthHeaders(params.adminToken, true),
    body: JSON.stringify({
      trigger: params.trigger || 'manual',
      adminEmail: params.adminEmail,
    }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    error?: string;
    status?: AdminEmailBackupStatusResponse;
  };
  return {
    ok: res.ok && Boolean(data.ok),
    error: data.error,
    status: data.status,
  };
}

export async function restoreFromAdminEmailBackupArchive(params: {
  adminToken: string | null;
  backupId: string;
}): Promise<{ ok: boolean; fileName?: string; preRestoreFileName?: string; error?: string }> {
  const res = await fetch('/api/admin/email-backup/restore', {
    method: 'POST',
    credentials: 'same-origin',
    headers: buildAdminAuthHeaders(params.adminToken, true),
    body: JSON.stringify({ backupId: params.backupId }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    fileName?: string;
    preRestoreFileName?: string;
    error?: string;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.error || 'Failed to restore from Admin email backup.');
  }
  return {
    ok: true,
    fileName: data.fileName,
    preRestoreFileName: data.preRestoreFileName,
    error: data.error,
  };
}

export async function fetchBackupServiceStatus(params: {
  adminToken: string | null;
}): Promise<import('../types/finance').BackupServiceStatusResponse> {
  const res = await fetch('/api/backup-service/status', {
    method: 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: buildAdminAuthHeaders(params.adminToken, false),
  });
  const data = (await res.json().catch(() => ({}))) as {
    status?: import('../types/finance').BackupServiceStatusResponse;
    error?: string;
  };
  if (!res.ok || !data.status) {
    throw new Error(data.error || 'Failed to load Backup Service status.');
  }
  return data.status;
}

export async function runBackupServiceBackupNow(params: {
  adminToken: string | null;
  uploadToDrive?: boolean;
}): Promise<{
  status: import('../types/finance').BackupServiceStatusResponse;
  fileName?: string;
}> {
  const res = await fetch('/api/backup-service/backup/run', {
    method: 'POST',
    credentials: 'same-origin',
    headers: buildAdminAuthHeaders(params.adminToken, true),
    body: JSON.stringify({ uploadToDrive: Boolean(params.uploadToDrive) }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    status?: import('../types/finance').BackupServiceStatusResponse;
    backup?: { fileName?: string };
    error?: string;
  };
  if (!res.ok || !data.status) {
    throw new Error(data.error || 'Failed to create encrypted backup.');
  }
  return { status: data.status, fileName: data.backup?.fileName };
}

export async function verifyBackupServiceArchive(params: {
  adminToken: string | null;
  source: 'local_file' | 'upload';
  localFileName?: string;
  base64Data?: string;
  fileName?: string;
}): Promise<{
  valid: boolean;
  report: import('../types/finance').RestoreVerificationReport;
  status?: import('../types/finance').BackupServiceStatusResponse;
}> {
  const res = await fetch('/api/backup-service/verify', {
    method: 'POST',
    credentials: 'same-origin',
    headers: buildAdminAuthHeaders(params.adminToken, true),
    body: JSON.stringify({
      source: params.source,
      localFileName: params.localFileName,
      base64Data: params.base64Data,
      fileName: params.fileName,
    }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    success?: boolean;
    report?: import('../types/finance').RestoreVerificationReport;
    status?: import('../types/finance').BackupServiceStatusResponse;
    error?: string;
  };
  if (!res.ok || !data.report) {
    throw new Error(data.error || 'Backup verification failed.');
  }
  return { valid: Boolean(data.success), report: data.report, status: data.status };
}

export async function executeBackupServiceRestore(params: {
  adminToken: string | null;
  adminPassword: string;
  confirmed: boolean;
  source: 'local_file' | 'upload';
  localFileName?: string;
  base64Data?: string;
  fileName?: string;
}): Promise<{
  preRestoreFileName: string;
  report: import('../types/finance').RestoreVerificationReport;
  status: import('../types/finance').BackupServiceStatusResponse;
}> {
  const res = await fetch('/api/backup-service/restore', {
    method: 'POST',
    credentials: 'same-origin',
    headers: buildAdminAuthHeaders(params.adminToken, true),
    body: JSON.stringify({
      adminPassword: params.adminPassword,
      confirmed: params.confirmed,
      source: params.source,
      localFileName: params.localFileName,
      base64Data: params.base64Data,
      fileName: params.fileName,
    }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    success?: boolean;
    preRestoreFileName?: string;
    report?: import('../types/finance').RestoreVerificationReport;
    status?: import('../types/finance').BackupServiceStatusResponse;
    error?: string;
  };
  if (!res.ok || !data.success || !data.status || !data.report) {
    throw new Error(data.error || 'Backup restore failed.');
  }
  return {
    preRestoreFileName: data.preRestoreFileName || '',
    report: data.report,
    status: data.status,
  };
}

export async function deleteBackupServiceArchive(params: {
  adminToken: string | null;
  fileName: string;
  adminPassword: string;
  confirmed: boolean;
}): Promise<{
  deletedFileName: string;
  freedBytes: number;
  status: import('../types/finance').BackupServiceStatusResponse;
}> {
  const res = await fetch(`/api/backup-service/archives/${encodeURIComponent(params.fileName)}`, {
    method: 'DELETE',
    credentials: 'same-origin',
    headers: buildAdminAuthHeaders(params.adminToken, true),
    body: JSON.stringify({
      adminPassword: params.adminPassword,
      confirmed: params.confirmed,
    }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    success?: boolean;
    deletedFileName?: string;
    freedBytes?: number;
    status?: import('../types/finance').BackupServiceStatusResponse;
    error?: string;
  };
  if (!res.ok || !data.success || !data.status) {
    throw new Error(data.error || 'Failed to delete backup archive.');
  }
  return {
    deletedFileName: data.deletedFileName || params.fileName,
    freedBytes: data.freedBytes || 0,
    status: data.status,
  };
}

export async function exportBackupMasterKeyRecovery(params: {
  adminToken: string | null;
  adminPassword: string;
}): Promise<{
  keyHex: string;
  fingerprintSha256: string;
  mode: 'env' | 'disk_file';
  exportedAtIST: string;
  renderInstructions: string[];
}> {
  const res = await fetch('/api/backup-service/key/recovery-export', {
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: buildAdminAuthHeaders(params.adminToken, true),
    body: JSON.stringify({ adminPassword: params.adminPassword }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    success?: boolean;
    bundle?: {
      keyHex: string;
      fingerprintSha256: string;
      mode: 'env' | 'disk_file';
      exportedAtIST: string;
      renderInstructions: string[];
    };
    error?: string;
  };
  if (!res.ok || !data.success || !data.bundle) {
    throw new Error(data.error || 'Failed to export recovery key bundle.');
  }
  return data.bundle;
}

export async function configureBackupMasterKey(params: {
  adminToken: string | null;
  adminPassword: string;
  confirmed: boolean;
  mode: 'generate' | 'custom_hex';
  customKeyHex?: string;
  quarantineExisting?: boolean;
  createImmediateBackup?: boolean;
}): Promise<{
  fingerprintSha256: string;
  quarantinedCount: number;
  createdBackupFileName: string | null;
  envOverrideNote: string | null;
  status: import('../types/finance').BackupServiceStatusResponse;
}> {
  const res = await fetch('/api/backup-service/key/configure', {
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: buildAdminAuthHeaders(params.adminToken, true),
    body: JSON.stringify({
      adminPassword: params.adminPassword,
      confirmed: params.confirmed,
      mode: params.mode,
      customKeyHex: params.customKeyHex,
      quarantineExisting: Boolean(params.quarantineExisting),
      createImmediateBackup: params.createImmediateBackup !== false,
    }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    success?: boolean;
    rotation?: {
      fingerprintSha256: string;
      quarantinedCount: number;
      envOverrideNote: string | null;
    };
    createdBackupFileName?: string | null;
    status?: import('../types/finance').BackupServiceStatusResponse;
    error?: string;
  };
  if (!res.ok || !data.success || !data.status || !data.rotation) {
    throw new Error(data.error || 'Failed to configure backup encryption key.');
  }
  return {
    fingerprintSha256: data.rotation.fingerprintSha256,
    quarantinedCount: data.rotation.quarantinedCount,
    createdBackupFileName: data.createdBackupFileName || null,
    envOverrideNote: data.rotation.envOverrideNote,
    status: data.status,
  };
}

export async function quarantineLegacyBackups(params: {
  adminToken: string | null;
  adminPassword: string;
  confirmed: boolean;
  fileNames?: string[];
}): Promise<{
  quarantinedCount: number;
  status: import('../types/finance').BackupServiceStatusResponse;
}> {
  const res = await fetch('/api/backup-service/quarantine', {
    method: 'POST',
    credentials: 'same-origin',
    headers: buildAdminAuthHeaders(params.adminToken, true),
    body: JSON.stringify({
      adminPassword: params.adminPassword,
      confirmed: params.confirmed,
      fileNames: params.fileNames,
    }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    success?: boolean;
    quarantined?: unknown[];
    status?: import('../types/finance').BackupServiceStatusResponse;
    error?: string;
  };
  if (!res.ok || !data.success || !data.status) {
    throw new Error(data.error || 'Failed to quarantine legacy backups.');
  }
  return {
    quarantinedCount: Array.isArray(data.quarantined) ? data.quarantined.length : 0,
    status: data.status,
  };
}

export async function resolveBackupServiceErrorApi(params: {
  adminToken: string | null;
  errorId: string;
}): Promise<import('../types/finance').BackupServiceStatusResponse> {
  const res = await fetch(`/api/backup-service/errors/${encodeURIComponent(params.errorId)}/resolve`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: buildAdminAuthHeaders(params.adminToken, true),
    body: JSON.stringify({}),
  });
  const data = (await res.json().catch(() => ({}))) as {
    success?: boolean;
    status?: import('../types/finance').BackupServiceStatusResponse;
    error?: string;
  };
  if (!res.ok || !data.success || !data.status) {
    throw new Error(data.error || 'Failed to resolve backup service alert.');
  }
  return data.status;
}

export type AdminUsageDriveAuthMode =
  | 'oauth_refresh_token'
  | 'service_account'
  | 'not_configured';

export interface AdminUsageDriveSyncStatus {
  configured: boolean;
  authMode: AdminUsageDriveAuthMode;
  adminEmail: string | null;
  verifiedDriveEmail: string | null;
  folderName: string;
  fileName: string;
  driveFolderId: string | null;
  driveFileId: string | null;
  startupRestored: boolean;
  startupRestoredAt: string | null;
  startupRestoreMessage: string | null;
  lastSavedAt: string | null;
  lastSaveReason: 'login' | 'scheduled' | 'manual' | 'startup_backfill' | null;
  lastError: string | null;
  saveCount: number;
  syncInProgress: boolean;
  intervalMinutes: number;
  nextScheduledSaveAt: string | null;
  storageMode: 'google_drive_primary';
}

export interface UsageLogLoginEvent {
  id: string;
  sessionId: string;
  uid: string;
  email: string | null;
  userName: string;
  loginMethod: 'Google' | 'Email' | 'Admin';
  dateIST: string;
  timestamp: string;
  isNewUser: boolean;
  userType: 'new' | 'returning';
  deviceLabel: string | null;
}

export interface AdminUsageDailyActivePoint {
  dateIST: string;
  label: string;
  activeUsers: number;
  totalLogins: number;
  newUsers: number;
  returningLogins: number;
}

export interface AdminUsageLiveSummaryResponse {
  generatedAt: string;
  todayDateIST: string;
  totalLoginsSinceStart: number;
  totalUniqueUsers: number;
  loginsToday: number;
  uniqueUsersToday: number;
  newUsersToday: number;
  returningLoginsToday: number;
  last30DaysDailyActiveUsers: AdminUsageDailyActivePoint[];
  recentLogins: UsageLogLoginEvent[];
  driveSync: AdminUsageDriveSyncStatus;
}

export async function fetchAdminUsageTrackingSummary(params: {
  adminToken: string | null;
  limit?: number;
}): Promise<AdminUsageLiveSummaryResponse> {
  const limit = Math.max(1, Math.min(500, params.limit ?? 100));
  const res = await fetch(`/api/admin/usage-tracking?limit=${limit}`, {
    method: 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: buildAdminAuthHeaders(params.adminToken, false),
  });
  const data = (await res.json().catch(() => ({}))) as Partial<AdminUsageLiveSummaryResponse> & {
    error?: string;
  };
  if (!res.ok || typeof data.totalLoginsSinceStart !== 'number') {
    throw new Error(data.error || 'Failed to load live admin usage summary.');
  }
  return data as AdminUsageLiveSummaryResponse;
}

export async function syncAdminUsageTrackingToDrive(params: {
  adminToken: string | null;
}): Promise<{
  ok: boolean;
  error?: string;
  status?: AdminUsageDriveSyncStatus;
  summary?: AdminUsageLiveSummaryResponse;
}> {
  const res = await fetch('/api/admin/usage-tracking/sync', {
    method: 'POST',
    credentials: 'same-origin',
    headers: buildAdminAuthHeaders(params.adminToken, true),
    body: JSON.stringify({}),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    error?: string;
    status?: AdminUsageDriveSyncStatus;
    summary?: AdminUsageLiveSummaryResponse;
  };
  return {
    ok: res.ok && Boolean(data.ok),
    error: data.error,
    status: data.status,
    summary: data.summary,
  };
}

export async function restoreAdminUsageTrackingFromDrive(params: {
  adminToken: string | null;
}): Promise<{
  restored: boolean;
  error?: string;
  summary?: AdminUsageLiveSummaryResponse;
}> {
  const res = await fetch('/api/admin/usage-tracking/restore', {
    method: 'POST',
    credentials: 'same-origin',
    headers: buildAdminAuthHeaders(params.adminToken, true),
    body: JSON.stringify({}),
  });
  const data = (await res.json().catch(() => ({}))) as {
    restored?: boolean;
    error?: string;
    summary?: AdminUsageLiveSummaryResponse;
  };
  return {
    restored: res.ok && Boolean(data.restored),
    error: data.error,
    summary: data.summary,
  };
}
