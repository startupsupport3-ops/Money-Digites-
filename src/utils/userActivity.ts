import {
  formatISTDateLabel,
  formatISTMonthLabel,
  getISTDateString,
  getISTYearMonth,
} from './dateIST';
import { getISTWeekRange, getMonthDateRange, shiftISTDate } from './dashboardFilters';
import type {
  AdminBackupControlCenterResponse,
  BackupCleanupPreviewResponse,
  BackupEncryptionBadge,
  BackupRecoveryAuditEntry,
  BackupRecoveryAuditEventType,
  BackupStatusSummary,
  CustomerBackupHealthRecord,
  CustomerBackupHealthStatus,
  CustomerBackupIntegrityStatus,
} from '../types/finance';

export type ActivityLoginMethod = 'Google' | 'Email' | 'Admin';
export type SessionDurationSource = 'measured' | 'estimated';
export type ActivitySessionStatus = 'active' | 'ended' | 'timed_out';
export type SessionCloseReason = 'logout' | 'browser_close' | 'timeout';
export type DeviceCategory = 'Desktop' | 'Mobile' | 'Tablet' | 'Unknown';
export type CustomerActivitySortBy =
  | 'status'
  | 'latest_login'
  | 'name'
  | 'highest_usage'
  | 'lowest_usage'
  | 'active_days';

export type HistoryDatePreset =
  | 'today'
  | 'yesterday'
  | 'this_week'
  | 'last_7_days'
  | 'this_month'
  | 'last_30_days'
  | 'custom'
  | 'all';

// Sessions without a heartbeat past this window are automatically closed as inactive/estimated
export const IDLE_TIMEOUT_MS = 3 * 60 * 1000;
export const MIN_IDLE_TIMEOUT_MINUTES = 1;
export const MAX_IDLE_TIMEOUT_MINUTES = 60;
// Maximum seconds credited per single active heartbeat interval (prevents sleep inflation)
export const MAX_HEARTBEAT_DELTA_SECONDS = 90;
// Legacy constant retained for backward compatibility; permanent store keeps full history
export const MAX_RETAINED_SESSIONS = 100_000;

export interface ActiveIntervalSpan {
  startMs: number;
  endMs: number;
}

export interface DeviceMetadataInfo {
  deviceId?: string | null;
  deviceLabel?: string | null;
  browserName?: string | null;
  osName?: string | null;
  deviceType?: DeviceCategory;
}

export interface MonitoredUserRecord {
  uid: string;
  userName: string;
  email: string | null;
  emailVerified?: boolean;
  loginMethod: ActivityLoginMethod;
  registeredAt: string;
  registeredDateIST: string;
  firstLoginAt: string | null;
  lastLoginAt: string | null;
  lastActiveAt: string | null;
  totalLogins: number;
  lastDeviceLabel?: string | null;
  usedDevices?: string[];
  dbRecordCount?: number | null;
  storageBytes?: number | null;
  uploadCount?: number | null;
}

export interface UserLoginSessionRecord {
  sessionId: string;
  uid: string;
  userName: string;
  email: string | null;
  loginMethod: ActivityLoginMethod;
  loginAt: string;
  loginDateIST: string;
  logoutAt: string | null;
  lastHeartbeatAt: string;
  activeSeconds: number;
  durationSource: SessionDurationSource;
  status: ActivitySessionStatus;
  closeReason?: SessionCloseReason | null;
  deviceId?: string | null;
  deviceLabel?: string | null;
  browserName?: string | null;
  osName?: string | null;
  deviceType?: DeviceCategory;
  activeIntervals?: ActiveIntervalSpan[];
  isNewUser?: boolean;
  userType?: 'new' | 'returning';
}

export type UsageLimitStatus = 'No limit' | 'Within limit' | 'Near limit' | 'Limit reached';
export type UsageCalendarMode = 'week' | 'month' | 'year';

export interface UsageLimitRule {
  dailyMinutes?: number | null;
  weeklyMinutes?: number | null;
  monthlyMinutes?: number | null;
}

export interface CustomerUsageLimitOverride extends UsageLimitRule {
  restrictOnLimitReached?: boolean;
  updatedAt?: string;
  updatedBy?: string;
  note?: string | null;
}

export interface UsageLimitConfig {
  defaultDailyMinutes: number | null;
  defaultWeeklyMinutes: number | null;
  defaultMonthlyMinutes: number | null;
  nearLimitThresholdPercent: number;
  customerLimits: Record<string, CustomerUsageLimitOverride>;
}

export interface MonitoringAuditEntry {
  id: string;
  timestamp: string;
  action:
    | 'master_admin_login'
    | 'failed_master_admin_login'
    | 'limit_updated'
    | 'config_updated';
  actor: string;
  targetUid?: string | null;
  details: string;
}

export interface UserActivityStore {
  version: 1;
  idleTimeoutMs?: number;
  usageLimits?: UsageLimitConfig;
  monitoringAuditLogs?: MonitoringAuditEntry[];
  backupHealthByUid?: Record<string, CustomerBackupHealthRecord>;
  backupAuditLogs?: BackupRecoveryAuditEntry[];
  users: Record<string, MonitoredUserRecord>;
  sessions: UserLoginSessionRecord[];
}

export interface UserActivitySummaryCards {
  totalRegisteredUsers: number;
  newRegistrationsToday: number;
  newRegistrationsThisWeek: number;
  newRegistrationsThisMonth: number;
  verifiedUsersCount: number;
  unverifiedUsersCount: number;
  totalLoginUsers: number;
  currentlyActiveUsers: number;
  offlineUsers: number;
  notLoggedInRecentlyUsers: number;
  todaysActiveCustomers: number;
  todaysLogins: number;
  totalLoginSessions: number;
  averageUsageSeconds: number;
  totalTodayUsageSeconds: number;
  totalYesterdayUsageSeconds: number;
  totalWeekUsageSeconds: number;
  totalWeekSessions: number;
  totalMonthUsageSeconds: number;
  totalMonthSessions: number;
  limitReachedUsersCount: number;
  nearLimitUsersCount: number;
  totalUniqueDevices: number;
  currentlyActiveDevices: number;
}

export interface DailyUsageSummaryRow {
  dateIST: string;
  sessionCount: number;
  firstLoginAt: string;
  lastLoginAt: string;
  lastActiveAt: string | null;
  durationSeconds: number;
  measuredSeconds: number;
  estimatedSeconds: number;
  devices: string[];
}

export interface CustomerLimitEvaluation {
  effectiveDailyMinutes: number | null;
  effectiveWeeklyMinutes: number | null;
  effectiveMonthlyMinutes: number | null;
  remainingTodaySeconds: number | null;
  remainingWeekSeconds: number | null;
  remainingMonthSeconds: number | null;
  mostConstrainedPercent: number | null;
  limitStatus: UsageLimitStatus;
  hasCustomOverride: boolean;
  restrictOnLimitReached: boolean;
  exceededPeriods: Array<'daily' | 'weekly' | 'monthly'>;
  isBlocked: boolean;
  note: string | null;
  updatedAt: string | null;
}

export interface UserLoginDetailsRow {
  uid: string;
  userName: string;
  email: string | null;
  emailVerified: boolean;
  loginMethod: ActivityLoginMethod;
  registeredAt: string;
  registeredDateIST: string;
  firstLoginAt: string | null;
  lastLoginAt: string | null;
  totalLogins: number;
  todayUsageSeconds: number;
  yesterdayUsageSeconds: number;
  weekUsageSeconds: number;
  weekSessions: number;
  weekActiveDays: number;
  weekAvgDailySeconds: number;
  weekLastLoginAt: string | null;
  monthUsageSeconds: number;
  monthSessions: number;
  monthActiveDays: number;
  monthAvgDailySeconds: number;
  monthLongestSessionSeconds: number;
  monthLastLoginAt: string | null;
  totalUsageSeconds: number;
  totalActiveDays: number;
  longestSessionSeconds: number;
  measuredSeconds: number;
  estimatedSeconds: number;
  lastActiveAt: string | null;
  daysSinceLastLogin: number | null;
  notLoggedInRecently: boolean;
  status: 'Active' | 'Inactive';
  activeSessionsCount: number;
  currentSessionDurationSeconds: number;
  lastDeviceLabel: string | null;
  activeDevices: string[];
  usedDevices: string[];
  deviceCount: number;
  dbRecordCount: number | null;
  storageBytes: number | null;
  uploadCount: number | null;
  backupStatusLabel: CustomerBackupHealthStatus;
  lastBackupAt: string | null;
  limitInfo: CustomerLimitEvaluation;
  dailyHistory: DailyUsageSummaryRow[];
}

export interface DeviceMonitoringEntry {
  deviceLabel: string;
  deviceType: DeviceCategory;
  browserName: string | null;
  osName: string | null;
  totalSessions: number;
  activeSessions: number;
  uniqueUsersCount: number;
  lastSeenAt: string;
  totalUsageSeconds: number;
}

export interface LoginHistoryRow {
  sessionId: string;
  uid: string;
  userName: string;
  email: string | null;
  loginDateIST: string;
  loginAt: string;
  logoutAt: string | null;
  lastHeartbeatAt: string;
  durationSeconds: number;
  durationSource: SessionDurationSource;
  loginMethod: ActivityLoginMethod;
  sessionStatus: 'Active' | 'Logged Out' | 'Timed Out';
  closeReason: SessionCloseReason | null;
  deviceId: string | null;
  deviceLabel: string | null;
  browserName: string | null;
  osName: string | null;
  deviceType: DeviceCategory;
  isNewUser?: boolean;
  userType?: 'new' | 'returning';
}

export interface CalendarCustomerUsageItem {
  uid: string;
  userName: string;
  email: string | null;
  loginMethod: ActivityLoginMethod;
  durationSeconds: number;
  sessionCount: number;
  status: 'Active' | 'Inactive';
}

export interface UsageCalendarDayCell {
  dateIST: string;
  dayNumber: number;
  weekdayIndex: number; // 0 = Monday ... 6 = Sunday
  weekdayShort: string;
  uniqueActiveUsersCount: number;
  totalSessions: number;
  totalUsageSeconds: number;
  users: CalendarCustomerUsageItem[];
}

export interface UsageCalendarWeekdayBucket {
  weekdayIndex: number; // 0 = Monday ... 6 = Sunday
  weekdayShort: string;
  weekdayFull: string;
  activeDatesCount: number;
  uniqueActiveUsersCount: number;
  totalSessions: number;
  totalUsageSeconds: number;
  users: CalendarCustomerUsageItem[];
}

export interface UsageCalendarMonthCell {
  monthKey: string;
  monthShort: string;
  monthLabel: string;
  uniqueActiveUsersCount: number;
  totalSessions: number;
  totalUsageSeconds: number;
  users: CalendarCustomerUsageItem[];
}

export interface UsageChartsData {
  dailyTrend: Array<{
    dateIST: string;
    label: string;
    uniqueUsers: number;
    sessions: number;
    totalSeconds: number;
  }>;
  weeklyWeekdays: Array<{
    weekdayShort: string;
    weekdayFull: string;
    uniqueUsers: number;
    sessions: number;
    totalSeconds: number;
  }>;
  monthlyTrend: Array<{
    monthKey: string;
    label: string;
    uniqueUsers: number;
    sessions: number;
    totalSeconds: number;
  }>;
  usageVsLimitComparison: Array<{
    uid: string;
    userName: string;
    usedSeconds: number;
    limitSeconds: number | null;
    periodLabel: 'Daily' | 'Weekly' | 'Monthly';
    percentUsed: number | null;
    limitStatus: UsageLimitStatus;
  }>;
}

export interface UserActivityDashboardResponse {
  generatedAt: string;
  idleTimeoutMinutes: number;
  usageLimits: UsageLimitConfig;
  periodContext: {
    todayDateIST: string;
    yesterdayDateIST: string;
    selectedWeek: {
      fromDate: string;
      toDate: string;
      label: string;
      elapsedDays: number;
    };
    selectedMonth: {
      monthKey: string;
      label: string;
      fromDate: string;
      toDate: string;
      elapsedDays: number;
    };
    selectedYear: string;
    availableMonths: string[];
    availableYears: string[];
  };
  summary: UserActivitySummaryCards;
  users: UserLoginDetailsRow[];
  userPagination: {
    page: number;
    pageSize: number;
    totalUsersCount: number;
    totalPages: number;
  };
  history: LoginHistoryRow[];
  pagination: {
    page: number;
    pageSize: number;
    totalHistoryCount: number;
    totalPages: number;
  };
  calendarData: {
    mode: UsageCalendarMode;
    weekDays: UsageCalendarDayCell[];
    monthDays: UsageCalendarDayCell[];
    yearMonths: UsageCalendarMonthCell[];
    weekdaySummary: UsageCalendarWeekdayBucket[];
  };
  charts: UsageChartsData;
  deviceMonitoring: DeviceMonitoringEntry[];
  monitoringAuditLogs: MonitoringAuditEntry[];
  appliedFilters: {
    search: string;
    datePreset: HistoryDatePreset;
    fromDate: string;
    toDate: string;
    sortBy: CustomerActivitySortBy;
    weekStart: string;
    monthKey: string;
    yearKey: string;
    calendarMode: UsageCalendarMode;
    uid: string;
  };
}

const IST_OFFSET_MS = 330 * 60 * 1000;
const DAY_MS = 86_400_000;

export function getEffectiveIdleTimeoutMs(store?: Pick<UserActivityStore, 'idleTimeoutMs'> | null): number {
  const configured = Number(store?.idleTimeoutMs);
  if (Number.isFinite(configured)) {
    const minMs = MIN_IDLE_TIMEOUT_MINUTES * 60_000;
    const maxMs = MAX_IDLE_TIMEOUT_MINUTES * 60_000;
    if (configured >= minMs && configured <= maxMs) {
      return Math.round(configured);
    }
  }
  return IDLE_TIMEOUT_MS;
}

export const DEFAULT_NEAR_LIMIT_THRESHOLD_PERCENT = 80;
export const DEFAULT_NOT_LOGGED_IN_RECENT_DAYS = 7;

export function createDefaultUsageLimitConfig(): UsageLimitConfig {
  return {
    defaultDailyMinutes: null,
    defaultWeeklyMinutes: null,
    defaultMonthlyMinutes: null,
    nearLimitThresholdPercent: DEFAULT_NEAR_LIMIT_THRESHOLD_PERCENT,
    customerLimits: {},
  };
}

export function clampLimitMinutes(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return null;
  return Math.max(1, Math.min(44_640, Math.round(num)));
}

export function normalizeUsageLimitConfig(raw: unknown): UsageLimitConfig {
  const defaults = createDefaultUsageLimitConfig();
  if (!raw || typeof raw !== 'object') return defaults;
  const obj = raw as Partial<UsageLimitConfig>;
  const rawThreshold = Number(obj.nearLimitThresholdPercent);
  const nearLimitThresholdPercent =
    Number.isFinite(rawThreshold) && rawThreshold >= 50 && rawThreshold <= 99
      ? Math.round(rawThreshold)
      : DEFAULT_NEAR_LIMIT_THRESHOLD_PERCENT;

  const customerLimits: Record<string, CustomerUsageLimitOverride> = {};
  if (obj.customerLimits && typeof obj.customerLimits === 'object') {
    for (const [uid, entry] of Object.entries(obj.customerLimits)) {
      if (!uid || !entry || typeof entry !== 'object') continue;
      const e = entry as Partial<CustomerUsageLimitOverride>;
      customerLimits[uid] = {
        dailyMinutes: clampLimitMinutes(e.dailyMinutes),
        weeklyMinutes: clampLimitMinutes(e.weeklyMinutes),
        monthlyMinutes: clampLimitMinutes(e.monthlyMinutes),
        restrictOnLimitReached: e.restrictOnLimitReached === true,
        updatedAt: typeof e.updatedAt === 'string' ? e.updatedAt : undefined,
        updatedBy: clampOptStr(e.updatedBy, 80) || undefined,
        note: clampOptStr(e.note, 200),
      };
    }
  }

  return {
    defaultDailyMinutes: clampLimitMinutes(obj.defaultDailyMinutes),
    defaultWeeklyMinutes: clampLimitMinutes(obj.defaultWeeklyMinutes),
    defaultMonthlyMinutes: clampLimitMinutes(obj.defaultMonthlyMinutes),
    nearLimitThresholdPercent,
    customerLimits,
  };
}

export function normalizeMonitoringAuditLogs(raw: unknown): MonitoringAuditEntry[] {
  if (!Array.isArray(raw)) return [];
  const validActions = new Set([
    'master_admin_login',
    'failed_master_admin_login',
    'limit_updated',
    'config_updated',
  ]);
  const out: MonitoringAuditEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const entry = item as Partial<MonitoringAuditEntry>;
    if (!entry.id || !entry.timestamp || !entry.details) continue;
    if (!validActions.has(String(entry.action))) continue;
    out.push({
      id: String(entry.id).slice(0, 80),
      timestamp: String(entry.timestamp).slice(0, 64),
      action: entry.action as MonitoringAuditEntry['action'],
      actor: clampOptStr(entry.actor, 80) || 'Master Admin',
      targetUid: clampOptStr(entry.targetUid, 128),
      details: String(entry.details).slice(0, 400),
    });
  }
  return out.slice(0, 300);
}

export function recordMonitoringAuditLog(
  store: UserActivityStore,
  entry: Omit<MonitoringAuditEntry, 'id' | 'timestamp'> & { timestamp?: string }
): MonitoringAuditEntry {
  const created: MonitoringAuditEntry = {
    id: `ma_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    timestamp: entry.timestamp || new Date().toISOString(),
    action: entry.action,
    actor: clampOptStr(entry.actor, 80) || 'Master Admin',
    targetUid: entry.targetUid ? String(entry.targetUid).slice(0, 128) : null,
    details: String(entry.details || '').slice(0, 400),
  };
  const existing = Array.isArray(store.monitoringAuditLogs) ? store.monitoringAuditLogs : [];
  store.monitoringAuditLogs = [created, ...existing].slice(0, 300);
  return created;
}

export const BACKUP_DELAYED_THRESHOLD_HOURS = 48;

export function sanitizeBackupAuditText(raw: unknown, maxLen: number = 320): string {
  const str = typeof raw === 'string' ? raw : '';
  // Redact any accidental secret hex strings (>= 32 hex chars), key=value tokens, or raw JSON blocks
  const redacted = str
    .replace(/\b[a-f0-9]{32,}\b/gi, '[REDACTED_HEX]')
    .replace(/(password|passphrase|master_?key|secret|token)\s*[:=]\s*\S+/gi, '$1=[REDACTED]')
    .replace(/\{[\s\S]{80,}\}/g, '[REDACTED_PAYLOAD]')
    .trim();
  return redacted.slice(0, maxLen);
}

export function buildRecommendedRecoveryAction(params: {
  status: CustomerBackupHealthStatus;
  integrityStatus: CustomerBackupIntegrityStatus;
  missingChunksCount?: number;
  checksumMismatchCount?: number;
  lastError?: string | null;
}): string {
  if (params.integrityStatus === 'chunk_missing' || (params.missingChunksCount || 0) > 0) {
    return 'Missing snapshot chunks detected. Trigger a fresh Cloud Vault or Google Drive backup immediately; do not restore the incomplete snapshot.';
  }
  if (params.integrityStatus === 'checksum_mismatch' || (params.checksumMismatchCount || 0) > 0) {
    return 'Checksum verification mismatch detected. Verify backup integrity from Cloud Vault / Drive ZIP and create a clean verified snapshot.';
  }
  if (params.integrityStatus === 'corrupted') {
    return 'Corrupted archive or key mismatch detected. Keep live workspace intact and create a fresh verified backup.';
  }
  if (params.status === 'failed') {
    return params.lastError?.toLowerCase().includes('drive')
      ? 'Google Drive backup failed. Ask customer to reconnect Google Drive or run Cloud Vault backup.'
      : 'Latest backup failed. Prompt customer to open Backup & Sync and retry backup.';
  }
  if (params.status === 'delayed') {
    return 'No verified backup in over 48 hours. Prompt customer to open Cloud Vault & verify their backup schedule.';
  }
  if (params.status === 'never') {
    return 'Customer has not completed a verified backup yet. Encourage creating an initial Cloud Vault or Google Drive backup.';
  }
  if (params.status === 'warning') {
    return 'Review latest backup warning and verify restore readiness in sandbox.';
  }
  return 'All backups verified & healthy. No recovery action required.';
}

const VALID_BACKUP_AUDIT_EVENTS = new Set<BackupRecoveryAuditEventType>([
  'backup_created',
  'backup_verified',
  'backup_failed',
  'restore_initiated',
  'restore_completed',
  'restore_failed',
  'retention_cleanup',
  'security_validation_failed',
]);

export function normalizeBackupHealthByUid(
  raw: unknown
): Record<string, CustomerBackupHealthRecord> {
  const out: Record<string, CustomerBackupHealthRecord> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [uid, entry] of Object.entries(raw as Record<string, unknown>)) {
    if (!uid || !entry || typeof entry !== 'object') continue;
    const e = entry as Partial<CustomerBackupHealthRecord>;
    const status: CustomerBackupHealthStatus =
      e.status === 'healthy' ||
      e.status === 'warning' ||
      e.status === 'failed' ||
      e.status === 'delayed' ||
      e.status === 'never'
        ? e.status
        : 'never';
    const integrityStatus: CustomerBackupIntegrityStatus =
      e.integrityStatus === 'verified' ||
      e.integrityStatus === 'chunk_missing' ||
      e.integrityStatus === 'checksum_mismatch' ||
      e.integrityStatus === 'corrupted' ||
      e.integrityStatus === 'unverified'
        ? e.integrityStatus
        : 'unverified';
    const encryptionStatus: BackupEncryptionBadge =
      e.encryptionStatus === 'AES-256-GCM' ||
      e.encryptionStatus === 'Auth + Rules + SHA-256' ||
      e.encryptionStatus === 'Unencrypted' ||
      e.encryptionStatus === 'Unknown'
        ? e.encryptionStatus
        : 'Unknown';

    out[uid] = {
      uid,
      userName: sanitizeDisplayLabel(e.userName, e.email || 'Kutumba User'),
      email: typeof e.email === 'string' && e.email.trim() ? e.email.trim().slice(0, 120) : null,
      lastSuccessfulBackupAt:
        typeof e.lastSuccessfulBackupAt === 'string' ? e.lastSuccessfulBackupAt.slice(0, 64) : null,
      lastVerifiedBackupAt:
        typeof e.lastVerifiedBackupAt === 'string' ? e.lastVerifiedBackupAt.slice(0, 64) : null,
      lastAttemptAt: typeof e.lastAttemptAt === 'string' ? e.lastAttemptAt.slice(0, 64) : null,
      status,
      integrityStatus,
      encryptionStatus,
      destination:
        e.destination === 'firebase_cloud' ||
        e.destination === 'google_drive' ||
        e.destination === 'local'
          ? e.destination
          : null,
      backupCount:
        typeof e.backupCount === 'number' && Number.isFinite(e.backupCount) && e.backupCount >= 0
          ? Math.floor(e.backupCount)
          : 0,
      chunkedBackupsCount:
        typeof e.chunkedBackupsCount === 'number' &&
        Number.isFinite(e.chunkedBackupsCount) &&
        e.chunkedBackupsCount >= 0
          ? Math.floor(e.chunkedBackupsCount)
          : 0,
      totalStorageBytes:
        typeof e.totalStorageBytes === 'number' &&
        Number.isFinite(e.totalStorageBytes) &&
        e.totalStorageBytes >= 0
          ? Math.floor(e.totalStorageBytes)
          : 0,
      missingChunksCount:
        typeof e.missingChunksCount === 'number' &&
        Number.isFinite(e.missingChunksCount) &&
        e.missingChunksCount >= 0
          ? Math.floor(e.missingChunksCount)
          : 0,
      checksumMismatchCount:
        typeof e.checksumMismatchCount === 'number' &&
        Number.isFinite(e.checksumMismatchCount) &&
        e.checksumMismatchCount >= 0
          ? Math.floor(e.checksumMismatchCount)
          : 0,
      lastBackupFileName: clampOptStr(e.lastBackupFileName, 160),
      lastError: e.lastError ? sanitizeBackupAuditText(e.lastError, 260) : null,
      recommendedAction:
        e.recommendedAction && typeof e.recommendedAction === 'string'
          ? sanitizeBackupAuditText(e.recommendedAction, 260)
          : buildRecommendedRecoveryAction({
              status,
              integrityStatus,
              missingChunksCount: e.missingChunksCount,
              checksumMismatchCount: e.checksumMismatchCount,
              lastError: e.lastError,
            }),
      restoreInProgress: e.restoreInProgress === true,
      updatedAt: typeof e.updatedAt === 'string' ? e.updatedAt.slice(0, 64) : new Date().toISOString(),
    };
  }
  return out;
}

export function normalizeBackupAuditLogs(raw: unknown): BackupRecoveryAuditEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: BackupRecoveryAuditEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const e = item as Partial<BackupRecoveryAuditEntry>;
    if (!e.id || !e.timestamp || !VALID_BACKUP_AUDIT_EVENTS.has(e.eventType as BackupRecoveryAuditEventType)) {
      continue;
    }
    out.push({
      id: String(e.id).slice(0, 80),
      timestamp: String(e.timestamp).slice(0, 64),
      eventType: e.eventType as BackupRecoveryAuditEventType,
      actor: clampOptStr(e.actor, 100) || 'System',
      scope: e.scope === 'admin_server' ? 'admin_server' : 'customer',
      targetUid: clampOptStr(e.targetUid, 128),
      backupId: clampOptStr(e.backupId, 128),
      fileName: clampOptStr(e.fileName, 180),
      status:
        e.status === 'success' || e.status === 'failed' || e.status === 'blocked' || e.status === 'info'
          ? e.status
          : 'info',
      encryptionStatus: e.encryptionStatus,
      integrityStatus: e.integrityStatus,
      sizeBytes:
        typeof e.sizeBytes === 'number' && Number.isFinite(e.sizeBytes) && e.sizeBytes >= 0
          ? Math.floor(e.sizeBytes)
          : null,
      details: sanitizeBackupAuditText(e.details || '', 340),
    });
  }
  return out.slice(0, 400);
}

export function recordBackupRecoveryAudit(
  store: UserActivityStore,
  entry: Omit<BackupRecoveryAuditEntry, 'id' | 'timestamp'> & { id?: string; timestamp?: string }
): BackupRecoveryAuditEntry {
  const created: BackupRecoveryAuditEntry = {
    id:
      entry.id ||
      `bkpaud_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    timestamp: entry.timestamp || new Date().toISOString(),
    eventType: entry.eventType,
    actor: clampOptStr(entry.actor, 100) || 'System',
    scope: entry.scope === 'admin_server' ? 'admin_server' : 'customer',
    targetUid: entry.targetUid ? String(entry.targetUid).slice(0, 128) : null,
    backupId: entry.backupId ? String(entry.backupId).slice(0, 128) : null,
    fileName: entry.fileName ? String(entry.fileName).slice(0, 180) : null,
    status: entry.status,
    encryptionStatus: entry.encryptionStatus,
    integrityStatus: entry.integrityStatus,
    sizeBytes:
      typeof entry.sizeBytes === 'number' && Number.isFinite(entry.sizeBytes) && entry.sizeBytes >= 0
        ? Math.floor(entry.sizeBytes)
        : null,
    details: sanitizeBackupAuditText(entry.details, 340),
  };
  const existing = Array.isArray(store.backupAuditLogs) ? store.backupAuditLogs : [];
  store.backupAuditLogs = [created, ...existing].slice(0, 400);
  return created;
}

export function createEmptyActivityStore(idleTimeoutMinutes?: number): UserActivityStore {
  const timeoutMs =
    typeof idleTimeoutMinutes === 'number' && Number.isFinite(idleTimeoutMinutes)
      ? Math.max(MIN_IDLE_TIMEOUT_MINUTES, Math.min(MAX_IDLE_TIMEOUT_MINUTES, Math.round(idleTimeoutMinutes))) * 60_000
      : IDLE_TIMEOUT_MS;
  return {
    version: 1,
    idleTimeoutMs: timeoutMs,
    usageLimits: createDefaultUsageLimitConfig(),
    monitoringAuditLogs: [],
    backupHealthByUid: {},
    backupAuditLogs: [],
    users: {},
    sessions: [],
  };
}

export function normalizeLoginMethod(raw: unknown): ActivityLoginMethod {
  if (raw === 'Google' || raw === 'google.com' || raw === 'google') return 'Google';
  if (raw === 'Admin' || raw === 'admin') return 'Admin';
  return 'Email';
}

function sanitizeDisplayLabel(name: unknown, fallback: string): string {
  const cleaned = typeof name === 'string' ? name.trim().slice(0, 120) : '';
  if (cleaned) return cleaned;
  const fb = String(fallback || 'Kutumba User').trim();
  if (fb.includes('@')) {
    return fb.split('@')[0].slice(0, 80) || fb;
  }
  return fb.slice(0, 80) || 'Kutumba User';
}

function clampOptStr(val: unknown, maxLen: number): string | null {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim().slice(0, maxLen);
  return trimmed.length > 0 ? trimmed : null;
}

function normalizeDeviceType(val: unknown): DeviceCategory {
  if (val === 'Desktop' || val === 'Mobile' || val === 'Tablet') return val;
  return 'Unknown';
}

export function parseDeviceMetadata(
  userAgent?: string | null,
  explicit?: Partial<DeviceMetadataInfo> | null
): DeviceMetadataInfo {
  const ua = typeof userAgent === 'string' ? userAgent : '';
  let browserName = clampOptStr(explicit?.browserName, 60);
  if (!browserName && ua) {
    if (/Edg\//i.test(ua)) browserName = 'Edge';
    else if (/OPR\/|Opera/i.test(ua)) browserName = 'Opera';
    else if (/SamsungBrowser/i.test(ua)) browserName = 'Samsung Internet';
    else if (/CriOS|Chrome\//i.test(ua) && !/Edg\//i.test(ua)) browserName = 'Chrome';
    else if (/FxiOS|Firefox\//i.test(ua)) browserName = 'Firefox';
    else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browserName = 'Safari';
    else browserName = 'Browser';
  }

  let osName = clampOptStr(explicit?.osName, 60);
  if (!osName && ua) {
    if (/Android/i.test(ua)) osName = 'Android';
    else if (/iPhone|iPad|iPod/i.test(ua)) osName = 'iOS';
    else if (/Windows/i.test(ua)) osName = 'Windows';
    else if (/Macintosh|Mac OS X/i.test(ua)) osName = 'macOS';
    else if (/CrOS/i.test(ua)) osName = 'ChromeOS';
    else if (/Linux/i.test(ua)) osName = 'Linux';
  }

  let deviceType: DeviceCategory = explicit?.deviceType
    ? normalizeDeviceType(explicit.deviceType)
    : 'Unknown';
  if (deviceType === 'Unknown' && ua) {
    if (/iPad|Tablet|PlayBook|Silk/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua))) {
      deviceType = 'Tablet';
    } else if (/Mobile|iPhone|iPod|Android/i.test(ua)) {
      deviceType = 'Mobile';
    } else if (/Windows|Macintosh|Mac OS X|Linux|CrOS/i.test(ua)) {
      deviceType = 'Desktop';
    }
  }

  const deviceId = clampOptStr(explicit?.deviceId, 128);
  let deviceLabel = clampOptStr(explicit?.deviceLabel, 120);
  if (!deviceLabel) {
    if (browserName && osName) {
      deviceLabel =
        deviceType !== 'Unknown'
          ? `${browserName} on ${osName} (${deviceType})`
          : `${browserName} on ${osName}`;
    } else if (browserName || osName) {
      deviceLabel = browserName || osName || null;
    } else if (deviceType !== 'Unknown') {
      deviceLabel = `${deviceType} Browser`;
    }
  }

  return {
    deviceId,
    deviceLabel,
    browserName,
    osName,
    deviceType,
  };
}

function normalizeActiveIntervals(raw: unknown): ActiveIntervalSpan[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const cleaned: ActiveIntervalSpan[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const startMs = Number((item as Partial<ActiveIntervalSpan>).startMs);
    const endMs = Number((item as Partial<ActiveIntervalSpan>).endMs);
    if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs) {
      cleaned.push({ startMs: Math.round(startMs), endMs: Math.round(endMs) });
    }
  }
  return cleaned.length > 0 ? mergeIntervalSpans(cleaned) : undefined;
}

export function mergeIntervalSpans(spans: ActiveIntervalSpan[]): ActiveIntervalSpan[] {
  if (spans.length === 0) return [];
  const sorted = spans
    .filter((s) => Number.isFinite(s.startMs) && Number.isFinite(s.endMs) && s.endMs > s.startMs)
    .map((s) => ({ startMs: s.startMs, endMs: s.endMs }))
    .sort((a, b) => a.startMs - b.startMs);
  if (sorted.length === 0) return [];

  const merged: ActiveIntervalSpan[] = [sorted[0]];
  for (let i = 1; i < sorted.length; i += 1) {
    const next = sorted[i];
    const prev = merged[merged.length - 1];
    if (next.startMs <= prev.endMs + 1000) {
      prev.endMs = Math.max(prev.endMs, next.endMs);
    } else {
      merged.push(next);
    }
  }
  return merged;
}

function getISTDayStartMs(dateIST: string): number {
  return Date.parse(`${dateIST}T00:00:00+05:30`);
}

function msToISTDateString(ms: number): string {
  const shifted = new Date(ms + IST_OFFSET_MS);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Splits a merged [startMs, endMs] span along exact Asia/Kolkata midnight boundaries.
 */
export function splitIntervalByISTDays(
  span: ActiveIntervalSpan
): Array<{ dateIST: string; seconds: number }> {
  const result: Array<{ dateIST: string; seconds: number }> = [];
  if (!Number.isFinite(span.startMs) || !Number.isFinite(span.endMs) || span.endMs <= span.startMs) {
    return result;
  }

  let cursor = span.startMs;
  while (cursor < span.endMs) {
    const dateIST = msToISTDateString(cursor);
    const dayStart = getISTDayStartMs(dateIST);
    const nextMidnight = dayStart + DAY_MS;
    const chunkEnd = Math.min(span.endMs, nextMidnight);
    const seconds = Math.max(0, (chunkEnd - cursor) / 1000);
    if (seconds > 0) {
      result.push({ dateIST, seconds });
    }
    cursor = chunkEnd;
  }
  return result;
}

function resolveSessionIntervals(session: UserLoginSessionRecord): ActiveIntervalSpan[] {
  if (session.activeIntervals && session.activeIntervals.length > 0) {
    return session.activeIntervals;
  }
  const sec = Math.max(0, Math.round(session.activeSeconds || 0));
  if (sec <= 0) return [];

  const loginMs = Date.parse(session.loginAt);
  const rawEndMs = Date.parse(session.logoutAt || session.lastHeartbeatAt || session.loginAt);
  const safeLogin = Number.isFinite(loginMs) ? loginMs : 0;
  const safeEnd = Number.isFinite(rawEndMs) ? rawEndMs : safeLogin + sec * 1000;

  if (safeEnd - safeLogin >= sec * 1000) {
    const startMs = Math.max(safeLogin, safeEnd - sec * 1000);
    return [{ startMs, endMs: safeEnd }];
  }
  return [{ startMs: safeLogin, endMs: safeLogin + sec * 1000 }];
}

function appendActiveInterval(
  session: UserLoginSessionRecord,
  segStartMs: number,
  segEndMs: number
): void {
  if (!(segEndMs > segStartMs)) return;
  const list = Array.isArray(session.activeIntervals) ? [...session.activeIntervals] : [];
  if (list.length > 0) {
    const last = list[list.length - 1];
    if (segStartMs <= last.endMs + 5000) {
      last.endMs = Math.max(last.endMs, segEndMs);
      session.activeIntervals = list;
      return;
    }
  }
  list.push({ startMs: Math.round(segStartMs), endMs: Math.round(segEndMs) });
  session.activeIntervals = list;
}

export function normalizeActivityStore(raw: unknown): UserActivityStore {
  if (!raw || typeof raw !== 'object') return createEmptyActivityStore();
  const obj = raw as Partial<UserActivityStore>;
  const users: Record<string, MonitoredUserRecord> = {};
  if (obj.users && typeof obj.users === 'object') {
    for (const [uid, rec] of Object.entries(obj.users)) {
      if (!uid || !rec || typeof rec !== 'object') continue;
      const r = rec as Partial<MonitoredUserRecord>;
      users[uid] = {
        uid,
        userName: sanitizeDisplayLabel(r.userName, r.email || 'Kutumba User'),
        email: typeof r.email === 'string' && r.email.trim() ? r.email.trim() : null,
        emailVerified: r.emailVerified === true,
        loginMethod: normalizeLoginMethod(r.loginMethod),
        registeredAt: typeof r.registeredAt === 'string' ? r.registeredAt : new Date().toISOString(),
        registeredDateIST:
          typeof r.registeredDateIST === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.registeredDateIST)
            ? r.registeredDateIST
            : getISTDateString(),
        firstLoginAt: typeof r.firstLoginAt === 'string' ? r.firstLoginAt : null,
        lastLoginAt: typeof r.lastLoginAt === 'string' ? r.lastLoginAt : null,
        lastActiveAt: typeof r.lastActiveAt === 'string' ? r.lastActiveAt : null,
        totalLogins:
          typeof r.totalLogins === 'number' && Number.isFinite(r.totalLogins) && r.totalLogins >= 0
            ? Math.floor(r.totalLogins)
            : 0,
        lastDeviceLabel: clampOptStr(r.lastDeviceLabel, 120),
        usedDevices: Array.isArray(r.usedDevices)
          ? Array.from(new Set(r.usedDevices.map((d) => clampOptStr(d, 120)).filter((d): d is string => Boolean(d)))).slice(0, 25)
          : undefined,
        dbRecordCount:
          typeof r.dbRecordCount === 'number' && Number.isFinite(r.dbRecordCount) && r.dbRecordCount >= 0
            ? Math.floor(r.dbRecordCount)
            : null,
        storageBytes:
          typeof r.storageBytes === 'number' && Number.isFinite(r.storageBytes) && r.storageBytes >= 0
            ? Math.floor(r.storageBytes)
            : null,
        uploadCount:
          typeof r.uploadCount === 'number' && Number.isFinite(r.uploadCount) && r.uploadCount >= 0
            ? Math.floor(r.uploadCount)
            : null,
      };
    }
  }

  const sessionMap = new Map<string, UserLoginSessionRecord>();
  if (Array.isArray(obj.sessions)) {
    for (const item of obj.sessions) {
      if (!item || typeof item !== 'object') continue;
      const s = item as Partial<UserLoginSessionRecord>;
      if (typeof s.sessionId !== 'string' || !s.sessionId || typeof s.uid !== 'string' || !s.uid) {
        continue;
      }
      const loginAt = typeof s.loginAt === 'string' ? s.loginAt : new Date().toISOString();
      const loginDateIST =
        typeof s.loginDateIST === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s.loginDateIST)
          ? s.loginDateIST
          : getISTDateString(new Date(Date.parse(loginAt) || Date.now()));
      const normalized: UserLoginSessionRecord = {
        sessionId: s.sessionId,
        uid: s.uid,
        userName: sanitizeDisplayLabel(s.userName, s.email || 'Kutumba User'),
        email: typeof s.email === 'string' && s.email.trim() ? s.email.trim() : null,
        loginMethod: normalizeLoginMethod(s.loginMethod),
        loginAt,
        loginDateIST,
        logoutAt: typeof s.logoutAt === 'string' ? s.logoutAt : null,
        lastHeartbeatAt: typeof s.lastHeartbeatAt === 'string' ? s.lastHeartbeatAt : loginAt,
        activeSeconds:
          typeof s.activeSeconds === 'number' &&
          Number.isFinite(s.activeSeconds) &&
          s.activeSeconds >= 0
            ? Math.round(s.activeSeconds)
            : 0,
        durationSource: s.durationSource === 'measured' ? 'measured' : 'estimated',
        status:
          s.status === 'active' || s.status === 'ended' || s.status === 'timed_out'
            ? s.status
            : 'ended',
        closeReason:
          s.closeReason === 'logout' || s.closeReason === 'browser_close' || s.closeReason === 'timeout'
            ? s.closeReason
            : null,
        deviceId: clampOptStr(s.deviceId, 128),
        deviceLabel: clampOptStr(s.deviceLabel, 120),
        browserName: clampOptStr(s.browserName, 60),
        osName: clampOptStr(s.osName, 60),
        deviceType: normalizeDeviceType(s.deviceType),
        activeIntervals: normalizeActiveIntervals(s.activeIntervals),
        ...(typeof s.isNewUser === 'boolean' ? { isNewUser: s.isNewUser } : {}),
        ...(s.userType === 'new' || s.userType === 'returning' ? { userType: s.userType } : {}),
      };
      sessionMap.set(normalized.sessionId, normalized);
    }
  }

  // Reconcile missing user records from orphaned sessions gracefully
  const sessions = Array.from(sessionMap.values());
  for (const s of sessions) {
    if (!users[s.uid]) {
      users[s.uid] = {
        uid: s.uid,
        userName: s.userName,
        email: s.email,
        loginMethod: s.loginMethod,
        registeredAt: s.loginAt,
        registeredDateIST: s.loginDateIST,
        firstLoginAt: s.loginAt,
        lastLoginAt: s.loginAt,
        lastActiveAt: s.logoutAt || s.lastHeartbeatAt || s.loginAt,
        totalLogins: 0,
        lastDeviceLabel: s.deviceLabel || null,
      };
    }
  }

  const rawTimeout = Number(obj.idleTimeoutMs);
  const idleTimeoutMs =
    Number.isFinite(rawTimeout) &&
    rawTimeout >= MIN_IDLE_TIMEOUT_MINUTES * 60_000 &&
    rawTimeout <= MAX_IDLE_TIMEOUT_MINUTES * 60_000
      ? Math.round(rawTimeout)
      : IDLE_TIMEOUT_MS;

  return {
    version: 1,
    idleTimeoutMs,
    usageLimits: normalizeUsageLimitConfig(obj.usageLimits),
    monitoringAuditLogs: normalizeMonitoringAuditLogs(obj.monitoringAuditLogs),
    backupHealthByUid: normalizeBackupHealthByUid(obj.backupHealthByUid),
    backupAuditLogs: normalizeBackupAuditLogs(obj.backupAuditLogs),
    users,
    sessions,
  };
}

export interface CustomerBackupHealthReportInput {
  uid: string;
  userName?: string | null;
  email?: string | null;
  eventType: BackupRecoveryAuditEventType;
  destination?: 'firebase_cloud' | 'google_drive' | 'local' | null;
  backupId?: string | null;
  fileName?: string | null;
  sizeBytes?: number | null;
  totalStorageBytes?: number | null;
  backupCount?: number | null;
  chunkedBackupsCount?: number | null;
  encrypted?: boolean;
  encryptionStatus?: BackupEncryptionBadge;
  integrityStatus?: CustomerBackupIntegrityStatus;
  missingChunksCount?: number;
  checksumMismatchCount?: number;
  restoreInProgress?: boolean;
  error?: string | null;
  details?: string | null;
  timestamp?: string;
}

export function recordCustomerBackupHealthEvent(
  store: UserActivityStore,
  input: CustomerBackupHealthReportInput
): CustomerBackupHealthRecord {
  const nowIso = input.timestamp || new Date().toISOString();
  if (!store.backupHealthByUid) store.backupHealthByUid = {};
  const existingUser = store.users?.[input.uid];
  const prev = store.backupHealthByUid[input.uid];

  const userName = sanitizeDisplayLabel(
    input.userName || prev?.userName || existingUser?.userName,
    input.email || existingUser?.email || 'Kutumba User'
  );
  const email =
    clampOptStr(input.email, 120) ?? prev?.email ?? existingUser?.email ?? null;

  const encryptionStatus: BackupEncryptionBadge =
    input.encryptionStatus ||
    (input.encrypted === true
      ? 'AES-256-GCM'
      : input.destination === 'firebase_cloud' || input.destination === 'google_drive'
        ? 'Auth + Rules + SHA-256'
        : prev?.encryptionStatus || 'Auth + Rules + SHA-256');

  let status: CustomerBackupHealthStatus = prev?.status || 'never';
  let integrityStatus: CustomerBackupIntegrityStatus = prev?.integrityStatus || 'unverified';
  let lastSuccessfulBackupAt = prev?.lastSuccessfulBackupAt || null;
  let lastVerifiedBackupAt = prev?.lastVerifiedBackupAt || null;
  let missingChunksCount = prev?.missingChunksCount || 0;
  let checksumMismatchCount = prev?.checksumMismatchCount || 0;
  let lastError = prev?.lastError || null;
  let restoreInProgress =
    input.restoreInProgress !== undefined ? input.restoreInProgress : Boolean(prev?.restoreInProgress);

  if (input.missingChunksCount !== undefined) {
    missingChunksCount = Math.max(0, Math.floor(input.missingChunksCount));
  }
  if (input.checksumMismatchCount !== undefined) {
    checksumMismatchCount = Math.max(0, Math.floor(input.checksumMismatchCount));
  }

  if (input.eventType === 'backup_created' || input.eventType === 'backup_verified') {
    if (input.integrityStatus && input.integrityStatus !== 'verified') {
      integrityStatus = input.integrityStatus;
      status = 'failed';
      lastError = input.error ? sanitizeBackupAuditText(input.error, 260) : lastError;
      if (integrityStatus === 'chunk_missing' && missingChunksCount === 0) missingChunksCount = 1;
      if (integrityStatus === 'checksum_mismatch' && checksumMismatchCount === 0) checksumMismatchCount = 1;
    } else {
      status = 'healthy';
      integrityStatus = 'verified';
      if (input.eventType === 'backup_created') {
        lastSuccessfulBackupAt = nowIso;
      }
      lastVerifiedBackupAt = nowIso;
      if (!lastSuccessfulBackupAt) lastSuccessfulBackupAt = nowIso;
      missingChunksCount = 0;
      checksumMismatchCount = 0;
      lastError = null;
    }
  } else if (
    input.eventType === 'backup_failed' ||
    input.eventType === 'restore_failed' ||
    input.eventType === 'security_validation_failed'
  ) {
    status = 'failed';
    if (input.integrityStatus) {
      integrityStatus = input.integrityStatus;
    }
    if (integrityStatus === 'chunk_missing' && missingChunksCount === 0) missingChunksCount += 1;
    if (integrityStatus === 'checksum_mismatch' && checksumMismatchCount === 0) checksumMismatchCount += 1;
    lastError = input.error ? sanitizeBackupAuditText(input.error, 260) : 'Verification or backup failed';
    if (input.eventType === 'restore_failed') restoreInProgress = false;
  } else if (input.eventType === 'restore_initiated') {
    restoreInProgress = true;
  } else if (input.eventType === 'restore_completed') {
    restoreInProgress = false;
    status = 'healthy';
    integrityStatus = 'verified';
    lastVerifiedBackupAt = nowIso;
    lastError = null;
  }

  const nextRecord: CustomerBackupHealthRecord = {
    uid: input.uid,
    userName,
    email,
    lastSuccessfulBackupAt,
    lastVerifiedBackupAt,
    lastAttemptAt: nowIso,
    status,
    integrityStatus,
    encryptionStatus,
    destination: input.destination ?? prev?.destination ?? 'firebase_cloud',
    backupCount:
      typeof input.backupCount === 'number' && Number.isFinite(input.backupCount)
        ? Math.max(0, Math.floor(input.backupCount))
        : prev?.backupCount ?? 0,
    chunkedBackupsCount:
      typeof input.chunkedBackupsCount === 'number' && Number.isFinite(input.chunkedBackupsCount)
        ? Math.max(0, Math.floor(input.chunkedBackupsCount))
        : prev?.chunkedBackupsCount ?? 0,
    totalStorageBytes:
      typeof input.totalStorageBytes === 'number' && Number.isFinite(input.totalStorageBytes)
        ? Math.max(0, Math.floor(input.totalStorageBytes))
        : prev?.totalStorageBytes ?? 0,
    missingChunksCount,
    checksumMismatchCount,
    lastBackupFileName: clampOptStr(input.fileName, 160) ?? prev?.lastBackupFileName ?? null,
    lastError,
    recommendedAction: buildRecommendedRecoveryAction({
      status,
      integrityStatus,
      missingChunksCount,
      checksumMismatchCount,
      lastError,
    }),
    restoreInProgress,
    updatedAt: nowIso,
  };

  store.backupHealthByUid[input.uid] = nextRecord;

  const auditStatus: BackupRecoveryAuditEntry['status'] =
    input.eventType === 'security_validation_failed'
      ? 'blocked'
      : input.eventType === 'backup_failed' || input.eventType === 'restore_failed'
        ? 'failed'
        : input.eventType === 'restore_initiated' || input.eventType === 'retention_cleanup'
          ? 'info'
          : 'success';

  recordBackupRecoveryAudit(store, {
    timestamp: nowIso,
    eventType: input.eventType,
    actor: email || userName,
    scope: 'customer',
    targetUid: input.uid,
    backupId: input.backupId || null,
    fileName: input.fileName || null,
    status: auditStatus,
    encryptionStatus,
    integrityStatus,
    sizeBytes: input.sizeBytes ?? null,
    details:
      input.details ||
      input.error ||
      `${input.eventType.replace(/_/g, ' ')}${input.fileName ? ` (${input.fileName})` : ''}`,
  });

  return nextRecord;
}

export function computeBackupControlCenterSummary(
  store: UserActivityStore,
  options?: {
    nowMs?: number;
    serverBackupStatus?: BackupStatusSummary | null;
    serverCleanupPreview?: BackupCleanupPreviewResponse | null;
  }
): AdminBackupControlCenterResponse {
  const nowMs = options?.nowMs ?? Date.now();
  const delayedCutoffMs = BACKUP_DELAYED_THRESHOLD_HOURS * 3600 * 1000;
  const healthMap = store.backupHealthByUid || {};
  const customerUids = new Set<string>([
    ...Object.keys(store.users || {}).filter((uid) => store.users[uid]?.loginMethod !== 'Admin'),
    ...Object.keys(healthMap),
  ]);

  const customers: CustomerBackupHealthRecord[] = [];
  let customersWithVerifiedBackups = 0;
  let customersWithFailures = 0;
  let customersDelayedOrNever = 0;
  let customersWithChunkedBackups = 0;
  let totalCustomerStorageBytes = 0;
  let activeRestoreOperations = 0;

  for (const uid of customerUids) {
    const userRec = store.users?.[uid];
    if (userRec?.loginMethod === 'Admin') continue;
    const rawHealth = healthMap[uid];

    if (!rawHealth) {
      const rec: CustomerBackupHealthRecord = {
        uid,
        userName: userRec?.userName || 'Kutumba User',
        email: userRec?.email || null,
        lastSuccessfulBackupAt: null,
        lastVerifiedBackupAt: null,
        lastAttemptAt: null,
        status: 'never',
        integrityStatus: 'unverified',
        encryptionStatus: 'Unknown',
        destination: null,
        backupCount: 0,
        chunkedBackupsCount: 0,
        totalStorageBytes: 0,
        missingChunksCount: 0,
        checksumMismatchCount: 0,
        lastBackupFileName: null,
        lastError: null,
        recommendedAction: buildRecommendedRecoveryAction({
          status: 'never',
          integrityStatus: 'unverified',
        }),
        restoreInProgress: false,
        updatedAt: userRec?.registeredAt || new Date(nowMs).toISOString(),
      };
      customers.push(rec);
      customersDelayedOrNever += 1;
      continue;
    }

    let derivedStatus: CustomerBackupHealthStatus = rawHealth.status;
    if (
      derivedStatus === 'healthy' &&
      rawHealth.lastSuccessfulBackupAt
    ) {
      const lastSuccessMs = Date.parse(rawHealth.lastSuccessfulBackupAt);
      if (Number.isFinite(lastSuccessMs) && nowMs - lastSuccessMs > delayedCutoffMs) {
        derivedStatus = 'delayed';
      }
    }

    const row: CustomerBackupHealthRecord = {
      ...rawHealth,
      userName: rawHealth.userName || userRec?.userName || 'Kutumba User',
      email: rawHealth.email || userRec?.email || null,
      status: derivedStatus,
      recommendedAction:
        derivedStatus !== rawHealth.status
          ? buildRecommendedRecoveryAction({
              status: derivedStatus,
              integrityStatus: rawHealth.integrityStatus,
              missingChunksCount: rawHealth.missingChunksCount,
              checksumMismatchCount: rawHealth.checksumMismatchCount,
              lastError: rawHealth.lastError,
            })
          : rawHealth.recommendedAction,
    };

    if (row.lastVerifiedBackupAt && row.integrityStatus === 'verified') {
      customersWithVerifiedBackups += 1;
    }
    if (
      row.status === 'failed' ||
      row.integrityStatus === 'chunk_missing' ||
      row.integrityStatus === 'checksum_mismatch' ||
      row.integrityStatus === 'corrupted'
    ) {
      customersWithFailures += 1;
    } else if (row.status === 'delayed' || row.status === 'never') {
      customersDelayedOrNever += 1;
    }
    if (row.chunkedBackupsCount > 0) {
      customersWithChunkedBackups += 1;
    }
    if (row.restoreInProgress) {
      activeRestoreOperations += 1;
    }
    totalCustomerStorageBytes += row.totalStorageBytes || 0;
    customers.push(row);
  }

  // Sort failures/delayed first so admins immediately spot at-risk accounts
  const severityRank: Record<CustomerBackupHealthStatus, number> = {
    failed: 0,
    delayed: 1,
    warning: 2,
    never: 3,
    healthy: 4,
  };
  customers.sort((a, b) => {
    const diff = severityRank[a.status] - severityRank[b.status];
    if (diff !== 0) return diff;
    return (b.updatedAt || '').localeCompare(a.updatedAt || '');
  });

  const serverStorageBytes = options?.serverCleanupPreview?.totalStorageBytes || 0;
  if (options?.serverCleanupPreview?.restoreInProgress) {
    activeRestoreOperations += 1;
  }

  return {
    generatedAt: new Date(nowMs).toISOString(),
    summary: {
      totalRegisteredCustomers: customers.length,
      customersWithVerifiedBackups,
      customersWithFailures,
      customersDelayedOrNever,
      customersWithChunkedBackups,
      totalCustomerStorageBytes,
      serverStorageBytes,
      totalStorageUsedBytes: totalCustomerStorageBytes + serverStorageBytes,
      activeRestoreOperations,
    },
    serverBackupStatus: options?.serverBackupStatus || null,
    serverCleanupPreview: options?.serverCleanupPreview || null,
    customers,
    auditHistory: normalizeBackupAuditLogs(store.backupAuditLogs),
  };
}

export function evaluateCustomerUsageLimit(
  store: Pick<UserActivityStore, 'usageLimits'>,
  params: {
    uid: string;
    todayUsageSeconds: number;
    weekUsageSeconds: number;
    monthUsageSeconds: number;
  }
): CustomerLimitEvaluation {
  const cfg = normalizeUsageLimitConfig(store.usageLimits);
  const override = cfg.customerLimits[params.uid];

  const effectiveDailyMinutes =
    override && override.dailyMinutes !== undefined ? override.dailyMinutes : cfg.defaultDailyMinutes;
  const effectiveWeeklyMinutes =
    override && override.weeklyMinutes !== undefined ? override.weeklyMinutes : cfg.defaultWeeklyMinutes;
  const effectiveMonthlyMinutes =
    override && override.monthlyMinutes !== undefined
      ? override.monthlyMinutes
      : cfg.defaultMonthlyMinutes;

  const hasCustomOverride = Boolean(
    override &&
      (override.dailyMinutes !== undefined ||
        override.weeklyMinutes !== undefined ||
        override.monthlyMinutes !== undefined ||
        override.restrictOnLimitReached === true ||
        override.note)
  );

  const remainingTodaySeconds =
    effectiveDailyMinutes !== null
      ? Math.max(0, effectiveDailyMinutes * 60 - Math.max(0, params.todayUsageSeconds))
      : null;
  const remainingWeekSeconds =
    effectiveWeeklyMinutes !== null
      ? Math.max(0, effectiveWeeklyMinutes * 60 - Math.max(0, params.weekUsageSeconds))
      : null;
  const remainingMonthSeconds =
    effectiveMonthlyMinutes !== null
      ? Math.max(0, effectiveMonthlyMinutes * 60 - Math.max(0, params.monthUsageSeconds))
      : null;

  const exceededPeriods: Array<'daily' | 'weekly' | 'monthly'> = [];
  let maxPercent: number | null = null;

  const checkRatio = (usedSec: number, limitMins: number | null, period: 'daily' | 'weekly' | 'monthly') => {
    if (limitMins === null || limitMins <= 0) return;
    const limitSec = limitMins * 60;
    const pct = Math.round((Math.max(0, usedSec) / limitSec) * 100);
    maxPercent = maxPercent === null ? pct : Math.max(maxPercent, pct);
    if (usedSec >= limitSec) {
      exceededPeriods.push(period);
    }
  };

  checkRatio(params.todayUsageSeconds, effectiveDailyMinutes, 'daily');
  checkRatio(params.weekUsageSeconds, effectiveWeeklyMinutes, 'weekly');
  checkRatio(params.monthUsageSeconds, effectiveMonthlyMinutes, 'monthly');

  let limitStatus: UsageLimitStatus = 'No limit';
  if (maxPercent !== null) {
    if (exceededPeriods.length > 0 || maxPercent >= 100) {
      limitStatus = 'Limit reached';
    } else if (maxPercent >= cfg.nearLimitThresholdPercent) {
      limitStatus = 'Near limit';
    } else {
      limitStatus = 'Within limit';
    }
  }

  const restrictOnLimitReached = override?.restrictOnLimitReached === true;
  const isBlocked = restrictOnLimitReached && exceededPeriods.length > 0;

  return {
    effectiveDailyMinutes,
    effectiveWeeklyMinutes,
    effectiveMonthlyMinutes,
    remainingTodaySeconds,
    remainingWeekSeconds,
    remainingMonthSeconds,
    mostConstrainedPercent: maxPercent,
    limitStatus,
    hasCustomOverride,
    restrictOnLimitReached,
    exceededPeriods,
    isBlocked,
    note: override?.note || null,
    updatedAt: override?.updatedAt || null,
  };
}

/**
 * Computes live today/week/month deduplicated active usage for a single user
 * to enforce explicit optional usage restrictions (NEVER auto-blocks by default).
 */
export function checkUserUsageAccess(
  store: UserActivityStore,
  uid: string,
  nowMs: number = Date.now()
): CustomerLimitEvaluation {
  const cfg = normalizeUsageLimitConfig(store.usageLimits);
  const override = cfg.customerLimits[uid];
  const hasAnyLimit =
    cfg.defaultDailyMinutes !== null ||
    cfg.defaultWeeklyMinutes !== null ||
    cfg.defaultMonthlyMinutes !== null ||
    (override &&
      (override.dailyMinutes != null ||
        override.weeklyMinutes != null ||
        override.monthlyMinutes != null));

  if (!hasAnyLimit) {
    return evaluateCustomerUsageLimit(store, {
      uid,
      todayUsageSeconds: 0,
      weekUsageSeconds: 0,
      monthUsageSeconds: 0,
    });
  }

  const refDateIST = getISTDateString(new Date(nowMs));
  const weekRange = getISTWeekRange(refDateIST);
  const monthKey = getISTYearMonth(new Date(nowMs));

  const allSpans: ActiveIntervalSpan[] = [];
  for (const s of store.sessions) {
    if (s.uid !== uid) continue;
    for (const sp of resolveSessionIntervals(s)) {
      allSpans.push(sp);
    }
  }
  const merged = mergeIntervalSpans(allSpans);
  let todayUsageSeconds = 0;
  let weekUsageSeconds = 0;
  let monthUsageSeconds = 0;

  for (const sp of merged) {
    for (const piece of splitIntervalByISTDays(sp)) {
      if (piece.dateIST === refDateIST) todayUsageSeconds += piece.seconds;
      if (piece.dateIST >= weekRange.fromDate && piece.dateIST <= weekRange.toDate) {
        weekUsageSeconds += piece.seconds;
      }
      if (piece.dateIST.startsWith(monthKey)) {
        monthUsageSeconds += piece.seconds;
      }
    }
  }

  return evaluateCustomerUsageLimit(store, {
    uid,
    todayUsageSeconds: Math.round(todayUsageSeconds),
    weekUsageSeconds: Math.round(weekUsageSeconds),
    monthUsageSeconds: Math.round(monthUsageSeconds),
  });
}

export function setGlobalUsageLimits(
  store: UserActivityStore,
  input: {
    defaultDailyMinutes?: number | null;
    defaultWeeklyMinutes?: number | null;
    defaultMonthlyMinutes?: number | null;
    nearLimitThresholdPercent?: number;
  },
  actor: string = 'Master Admin'
): UsageLimitConfig {
  const cfg = normalizeUsageLimitConfig(store.usageLimits);
  if ('defaultDailyMinutes' in input) {
    cfg.defaultDailyMinutes = clampLimitMinutes(input.defaultDailyMinutes);
  }
  if ('defaultWeeklyMinutes' in input) {
    cfg.defaultWeeklyMinutes = clampLimitMinutes(input.defaultWeeklyMinutes);
  }
  if ('defaultMonthlyMinutes' in input) {
    cfg.defaultMonthlyMinutes = clampLimitMinutes(input.defaultMonthlyMinutes);
  }
  if (typeof input.nearLimitThresholdPercent === 'number' && Number.isFinite(input.nearLimitThresholdPercent)) {
    cfg.nearLimitThresholdPercent = Math.max(50, Math.min(99, Math.round(input.nearLimitThresholdPercent)));
  }
  store.usageLimits = cfg;
  recordMonitoringAuditLog(store, {
    action: 'limit_updated',
    actor,
    details: `Updated global limits: Daily=${cfg.defaultDailyMinutes ?? 'None'}m, Weekly=${cfg.defaultWeeklyMinutes ?? 'None'}m, Monthly=${cfg.defaultMonthlyMinutes ?? 'None'}m (Near threshold ${cfg.nearLimitThresholdPercent}%)`,
  });
  return cfg;
}

export function setCustomerUsageLimit(
  store: UserActivityStore,
  uid: string,
  input: {
    dailyMinutes?: number | null;
    weeklyMinutes?: number | null;
    monthlyMinutes?: number | null;
    restrictOnLimitReached?: boolean;
    note?: string | null;
    clearOverride?: boolean;
  },
  actor: string = 'Master Admin'
): CustomerUsageLimitOverride | null {
  const cfg = normalizeUsageLimitConfig(store.usageLimits);
  const targetUser = store.users[uid];
  const targetLabel = targetUser ? `${targetUser.userName} (${targetUser.email || uid})` : uid;

  if (input.clearOverride) {
    delete cfg.customerLimits[uid];
    store.usageLimits = cfg;
    recordMonitoringAuditLog(store, {
      action: 'limit_updated',
      actor,
      targetUid: uid,
      details: `Cleared custom usage limit override for ${targetLabel}`,
    });
    return null;
  }

  const prev = cfg.customerLimits[uid] || {};
  const next: CustomerUsageLimitOverride = {
    dailyMinutes: 'dailyMinutes' in input ? clampLimitMinutes(input.dailyMinutes) : prev.dailyMinutes ?? null,
    weeklyMinutes: 'weeklyMinutes' in input ? clampLimitMinutes(input.weeklyMinutes) : prev.weeklyMinutes ?? null,
    monthlyMinutes:
      'monthlyMinutes' in input ? clampLimitMinutes(input.monthlyMinutes) : prev.monthlyMinutes ?? null,
    restrictOnLimitReached:
      typeof input.restrictOnLimitReached === 'boolean'
        ? input.restrictOnLimitReached
        : Boolean(prev.restrictOnLimitReached),
    note: 'note' in input ? clampOptStr(input.note, 200) : prev.note ?? null,
    updatedAt: new Date().toISOString(),
    updatedBy: actor,
  };
  cfg.customerLimits[uid] = next;
  store.usageLimits = cfg;
  recordMonitoringAuditLog(store, {
    action: 'limit_updated',
    actor,
    targetUid: uid,
    details: `Updated limits for ${targetLabel}: Daily=${next.dailyMinutes ?? 'Default'}m, Weekly=${next.weeklyMinutes ?? 'Default'}m, Monthly=${next.monthlyMinutes ?? 'Default'}m, EnforceLock=${next.restrictOnLimitReached ? 'Yes' : 'No'}`,
  });
  return next;
}

export function formatDurationHuman(totalSeconds: number): string {
  const sec = Math.max(0, Math.round(Number(totalSeconds) || 0));
  if (sec === 0) return '0m';
  if (sec < 60) return `${sec}s`;
  const totalMinutes = Math.round(sec / 60);
  if (totalMinutes < 60) return `${totalMinutes}m`;
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (hours >= 24) {
    const days = Math.floor(hours / 24);
    const remHours = hours % 24;
    return remHours > 0 ? `${days}d ${remHours}h` : `${days}d`;
  }
  return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
}

export function updateCustomerCapacityTelemetry(
  store: UserActivityStore,
  uid: string,
  telemetry?: {
    dbRecordCount?: number | null;
    storageBytes?: number | null;
    uploadCount?: number | null;
  } | null
): void {
  const user = store.users?.[uid];
  if (!user || !telemetry) return;
  if (typeof telemetry.dbRecordCount === 'number' && Number.isFinite(telemetry.dbRecordCount) && telemetry.dbRecordCount >= 0) {
    user.dbRecordCount = Math.min(10_000_000, Math.floor(telemetry.dbRecordCount));
  }
  if (typeof telemetry.storageBytes === 'number' && Number.isFinite(telemetry.storageBytes) && telemetry.storageBytes >= 0) {
    user.storageBytes = Math.min(100_000_000_000, Math.floor(telemetry.storageBytes));
  }
  if (typeof telemetry.uploadCount === 'number' && Number.isFinite(telemetry.uploadCount) && telemetry.uploadCount >= 0) {
    user.uploadCount = Math.min(1_000_000, Math.floor(telemetry.uploadCount));
  }
}

export function recordUserRegistration(
  store: UserActivityStore,
  params: {
    uid: string;
    userName?: string | null;
    email?: string | null;
    emailVerified?: boolean;
    loginMethod: ActivityLoginMethod;
    nowMs?: number;
  }
): { store: UserActivityStore; created: boolean } {
  const nowMs = params.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const nowDateIST = getISTDateString(new Date(nowMs));
  const cleanEmail = params.email?.trim() || null;
  const cleanName = sanitizeDisplayLabel(params.userName, cleanEmail || 'Kutumba User');

  const existing = store.users[params.uid];
  if (existing) {
    store.users[params.uid] = {
      ...existing,
      userName: params.userName?.trim() ? cleanName : existing.userName,
      email: cleanEmail || existing.email,
      emailVerified:
        typeof params.emailVerified === 'boolean'
          ? params.emailVerified || Boolean(existing.emailVerified)
          : Boolean(existing.emailVerified),
    };
    return { store, created: false };
  }

  store.users[params.uid] = {
    uid: params.uid,
    userName: cleanName,
    email: cleanEmail,
    emailVerified: params.emailVerified === true,
    loginMethod: normalizeLoginMethod(params.loginMethod),
    registeredAt: nowIso,
    registeredDateIST: nowDateIST,
    firstLoginAt: null,
    lastLoginAt: null,
    lastActiveAt: null,
    totalLogins: 0,
    lastDeviceLabel: null,
    usedDevices: [],
  };
  return { store, created: true };
}

export function recordUserLogin(
  store: UserActivityStore,
  params: {
    sessionId: string;
    uid: string;
    userName?: string | null;
    email?: string | null;
    emailVerified?: boolean;
    loginMethod: ActivityLoginMethod;
    deviceInfo?: DeviceMetadataInfo | null;
    userAgent?: string | null;
    resumeOnRefresh?: boolean;
    knownReturningUser?: boolean;
    nowMs?: number;
  }
): { store: UserActivityStore; session: UserLoginSessionRecord; deduplicated: boolean } {
  const nowMs = params.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const loginDateIST = getISTDateString(new Date(nowMs));
  const cleanEmail = params.email?.trim() || null;
  const cleanName = sanitizeDisplayLabel(params.userName, cleanEmail || 'Kutumba User');
  const method = normalizeLoginMethod(params.loginMethod);
  const parsedDevice = parseDeviceMetadata(params.userAgent, params.deviceInfo);
  const effectiveIdleTimeoutMs = getEffectiveIdleTimeoutMs(store);

  const preExistingUser = store.users[params.uid];
  const hadPriorLoginInStore = Boolean(
    preExistingUser && (preExistingUser.totalLogins > 0 || Boolean(preExistingUser.firstLoginAt))
  );
  const isReturningUser = Boolean(params.knownReturningUser) || hadPriorLoginInStore;

  recordUserRegistration(store, {
    uid: params.uid,
    userName: cleanName,
    email: cleanEmail,
    emailVerified: params.emailVerified,
    loginMethod: method,
    nowMs,
  });

  // Strict session deduplication by sessionId (also supports seamless same-tab F5 refresh recovery)
  const existingSession = store.sessions.find((s) => s.sessionId === params.sessionId);
  if (existingSession) {
    existingSession.userName = params.userName?.trim() ? cleanName : existingSession.userName;
    existingSession.email = cleanEmail || existingSession.email;
    if (!existingSession.deviceLabel && parsedDevice.deviceLabel) {
      existingSession.deviceId = parsedDevice.deviceId || existingSession.deviceId;
      existingSession.deviceLabel = parsedDevice.deviceLabel;
      existingSession.browserName = parsedDevice.browserName;
      existingSession.osName = parsedDevice.osName;
      existingSession.deviceType = parsedDevice.deviceType;
    }
    if (
      params.resumeOnRefresh &&
      existingSession.uid === params.uid &&
      existingSession.closeReason === 'browser_close'
    ) {
      const closedAtMs = Date.parse(existingSession.logoutAt || existingSession.lastHeartbeatAt) || 0;
      if (closedAtMs > 0 && nowMs - closedAtMs <= 30_000) {
        existingSession.status = 'active';
        existingSession.logoutAt = null;
        existingSession.closeReason = null;
        existingSession.lastHeartbeatAt = nowIso;
        const userRec = store.users[params.uid];
        if (userRec && (!userRec.lastActiveAt || nowIso > userRec.lastActiveAt)) {
          userRec.lastActiveAt = nowIso;
        }
      }
    }
    return { store, session: existingSession, deduplicated: true };
  }

  // Close stale/abandoned sessions for the same user on previous browser runs if they missed heartbeats,
  // while leaving active concurrent multi-device sessions within effectiveIdleTimeoutMs open!
  for (const s of store.sessions) {
    if (s.uid === params.uid && s.status === 'active') {
      const lastHbMs = Date.parse(s.lastHeartbeatAt) || Date.parse(s.loginAt) || nowMs;
      if (nowMs - lastHbMs > effectiveIdleTimeoutMs) {
        s.status = 'timed_out';
        s.durationSource = 'estimated';
        s.closeReason = 'timeout';
        s.logoutAt = s.lastHeartbeatAt;
      }
    }
  }

  const user = store.users[params.uid];
  user.userName = params.userName?.trim() ? cleanName : user.userName;
  user.email = cleanEmail || user.email;
  if (typeof params.emailVerified === 'boolean') {
    user.emailVerified = params.emailVerified || Boolean(user.emailVerified);
  }
  user.loginMethod = method;
  if (!user.firstLoginAt || nowIso < user.firstLoginAt) {
    user.firstLoginAt = nowIso;
  }
  if (!user.lastLoginAt || nowIso > user.lastLoginAt) {
    user.lastLoginAt = nowIso;
  }
  if (!user.lastActiveAt || nowIso > user.lastActiveAt) {
    user.lastActiveAt = nowIso;
  }
  if (parsedDevice.deviceLabel) {
    user.lastDeviceLabel = parsedDevice.deviceLabel;
    const prevDevices = Array.isArray(user.usedDevices) ? user.usedDevices : [];
    if (!prevDevices.includes(parsedDevice.deviceLabel)) {
      user.usedDevices = [parsedDevice.deviceLabel, ...prevDevices].slice(0, 25);
    }
  }
  user.totalLogins += 1;

  const newSession: UserLoginSessionRecord = {
    sessionId: params.sessionId,
    uid: params.uid,
    userName: user.userName,
    email: user.email,
    loginMethod: method,
    loginAt: nowIso,
    loginDateIST,
    logoutAt: null,
    lastHeartbeatAt: nowIso,
    activeSeconds: 0,
    durationSource: 'estimated',
    status: 'active',
    closeReason: null,
    deviceId: parsedDevice.deviceId || null,
    deviceLabel: parsedDevice.deviceLabel || null,
    browserName: parsedDevice.browserName || null,
    osName: parsedDevice.osName || null,
    deviceType: parsedDevice.deviceType || 'Unknown',
    activeIntervals: [],
    isNewUser: !isReturningUser,
    userType: isReturningUser ? 'returning' : 'new',
  };

  store.sessions.push(newSession);

  return { store, session: newSession, deduplicated: false };
}

export function recordSessionHeartbeat(
  store: UserActivityStore,
  params: {
    sessionId: string;
    uid: string;
    nowMs?: number;
  }
): { store: UserActivityStore; updated: boolean; timedOutIdleGap: boolean } {
  const nowMs = params.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const effectiveIdleTimeoutMs = getEffectiveIdleTimeoutMs(store);
  const session = store.sessions.find(
    (s) => s.sessionId === params.sessionId && s.uid === params.uid
  );
  if (!session || session.status === 'ended') {
    return { store, updated: false, timedOutIdleGap: false };
  }

  const lastHbMs = Date.parse(session.lastHeartbeatAt) || Date.parse(session.loginAt) || nowMs;
  const elapsedMs = Math.max(0, nowMs - lastHbMs);

  // If the device slept or was idle past effectiveIdleTimeoutMs, do NOT credit idle gap
  let timedOutIdleGap = false;
  if (elapsedMs > effectiveIdleTimeoutMs) {
    timedOutIdleGap = true;
  } else {
    const creditSeconds = Math.min(MAX_HEARTBEAT_DELTA_SECONDS, Math.round(elapsedMs / 1000));
    session.activeSeconds += creditSeconds;
    const segEndMs = Math.min(nowMs, lastHbMs + creditSeconds * 1000);
    const segStartMs = segEndMs - creditSeconds * 1000;
    appendActiveInterval(session, segStartMs, segEndMs);
  }

  session.status = 'active';
  session.logoutAt = null;
  session.closeReason = null;
  session.lastHeartbeatAt = nowIso;

  const user = store.users[params.uid];
  if (user && (!user.lastActiveAt || nowIso > user.lastActiveAt)) {
    user.lastActiveAt = nowIso;
  }

  return { store, updated: true, timedOutIdleGap };
}

export function closeUserSession(
  store: UserActivityStore,
  params: {
    sessionId: string;
    uid: string;
    reason: 'logout' | 'browser_close';
    nowMs?: number;
  }
): { store: UserActivityStore; closed: boolean; session?: UserLoginSessionRecord } {
  const nowMs = params.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const effectiveIdleTimeoutMs = getEffectiveIdleTimeoutMs(store);
  const session = store.sessions.find(
    (s) => s.sessionId === params.sessionId && s.uid === params.uid
  );
  if (!session) {
    return { store, closed: false };
  }

  if (session.status === 'active') {
    const lastHbMs = Date.parse(session.lastHeartbeatAt) || Date.parse(session.loginAt) || nowMs;
    const elapsedMs = Math.max(0, nowMs - lastHbMs);
    if (elapsedMs <= effectiveIdleTimeoutMs) {
      const creditSeconds = Math.min(MAX_HEARTBEAT_DELTA_SECONDS, Math.round(elapsedMs / 1000));
      session.activeSeconds += creditSeconds;
      const segEndMs = Math.min(nowMs, lastHbMs + creditSeconds * 1000);
      const segStartMs = segEndMs - creditSeconds * 1000;
      appendActiveInterval(session, segStartMs, segEndMs);
      session.logoutAt = nowIso;
    } else {
      // Closed after an undetected long idle sleep: cap end time at last active heartbeat
      session.logoutAt = session.lastHeartbeatAt;
    }
    session.lastHeartbeatAt = session.logoutAt;
    session.status = 'ended';
    session.durationSource =
      params.reason === 'logout' && elapsedMs <= effectiveIdleTimeoutMs ? 'measured' : 'estimated';
    session.closeReason =
      params.reason === 'logout'
        ? 'logout'
        : elapsedMs <= effectiveIdleTimeoutMs
          ? 'browser_close'
          : 'timeout';
  } else if (params.reason === 'logout' && !session.logoutAt) {
    session.logoutAt = nowIso;
    session.durationSource = 'measured';
    session.closeReason = 'logout';
  }

  const user = store.users[params.uid];
  if (user && session.logoutAt && (!user.lastActiveAt || session.logoutAt > user.lastActiveAt)) {
    user.lastActiveAt = session.logoutAt;
  }

  return { store, closed: true, session };
}

export function sweepStaleActivitySessions(
  store: UserActivityStore,
  nowMs: number = Date.now()
): { store: UserActivityStore; sweptCount: number } {
  let sweptCount = 0;
  const effectiveIdleTimeoutMs = getEffectiveIdleTimeoutMs(store);
  for (const session of store.sessions) {
    if (session.status !== 'active') continue;
    const lastHbMs = Date.parse(session.lastHeartbeatAt) || Date.parse(session.loginAt) || nowMs;
    if (nowMs - lastHbMs > effectiveIdleTimeoutMs) {
      session.status = 'timed_out';
      session.durationSource = 'estimated';
      session.closeReason = 'timeout';
      session.logoutAt = session.lastHeartbeatAt;
      sweptCount += 1;
    }
  }
  return { store, sweptCount };
}

export function resolveHistoryDateRange(
  preset: HistoryDatePreset,
  options?: {
    referenceDateIST?: string;
    fromDate?: string;
    toDate?: string;
  }
): { fromDate: string; toDate: string } {
  const refToday = options?.referenceDateIST || getISTDateString();
  switch (preset) {
    case 'today':
      return { fromDate: refToday, toDate: refToday };
    case 'yesterday': {
      const yest = shiftISTDate(refToday, -1);
      return { fromDate: yest, toDate: yest };
    }
    case 'this_week':
      return getISTWeekRange(refToday);
    case 'last_7_days':
      return { fromDate: shiftISTDate(refToday, -6), toDate: refToday };
    case 'this_month':
      return getMonthDateRange(refToday.slice(0, 7));
    case 'last_30_days':
      return { fromDate: shiftISTDate(refToday, -29), toDate: refToday };
    case 'custom': {
      const a = options?.fromDate && /^\d{4}-\d{2}-\d{2}$/.test(options.fromDate) ? options.fromDate : refToday;
      const b = options?.toDate && /^\d{4}-\d{2}-\d{2}$/.test(options.toDate) ? options.toDate : refToday;
      return a <= b ? { fromDate: a, toDate: b } : { fromDate: b, toDate: a };
    }
    case 'all':
    default:
      return { fromDate: '1970-01-01', toDate: '2999-12-31' };
  }
}

function countOverlapDays(fromA: string, toA: string, capMaxDate: string): number {
  const cappedTo = toA < capMaxDate ? toA : capMaxDate;
  if (cappedTo < fromA) return 0;
  const start = getISTDayStartMs(fromA);
  const end = getISTDayStartMs(cappedTo);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return 1;
  return Math.max(1, Math.round((end - start) / DAY_MS) + 1);
}

const WEEKDAY_LABELS_MON_FIRST: Array<{ short: string; full: string }> = [
  { short: 'Mon', full: 'Monday' },
  { short: 'Tue', full: 'Tuesday' },
  { short: 'Wed', full: 'Wednesday' },
  { short: 'Thu', full: 'Thursday' },
  { short: 'Fri', full: 'Friday' },
  { short: 'Sat', full: 'Saturday' },
  { short: 'Sun', full: 'Sunday' },
];

const MONTH_SHORT_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function getMondayFirstWeekdayIndex(dateIST: string): number {
  const ms = Date.parse(`${dateIST}T12:00:00+05:30`);
  if (!Number.isFinite(ms)) return 0;
  const jsDay = new Date(ms).getUTCDay(); // 0=Sun, 1=Mon, ... 6=Sat
  return (jsDay + 6) % 7; // 0=Mon ... 6=Sun
}

export function computeActivityDashboardData(
  store: UserActivityStore,
  options?: {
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
    notLoggedInDays?: number;
    nowMs?: number;
  }
): UserActivityDashboardResponse {
  const nowMs = options?.nowMs ?? Date.now();
  const refDateIST = getISTDateString(new Date(nowMs));
  const yesterdayDateIST = shiftISTDate(refDateIST, -1);
  const defaultMonthIST = getISTYearMonth(new Date(nowMs));
  const defaultYearIST = defaultMonthIST.slice(0, 4);
  const defaultWeek = getISTWeekRange(refDateIST);

  const selectedWeekStart =
    options?.weekStart && /^\d{4}-\d{2}-\d{2}$/.test(options.weekStart)
      ? getISTWeekRange(options.weekStart).fromDate
      : defaultWeek.fromDate;
  const weekRange = getISTWeekRange(selectedWeekStart);
  const weekElapsedDays = countOverlapDays(weekRange.fromDate, weekRange.toDate, refDateIST);

  const selectedMonthKey =
    options?.monthKey && /^\d{4}-\d{2}$/.test(options.monthKey)
      ? options.monthKey
      : defaultMonthIST;
  const monthRange = getMonthDateRange(selectedMonthKey);
  const monthElapsedDays = countOverlapDays(monthRange.fromDate, monthRange.toDate, refDateIST);

  const selectedYearKey =
    options?.yearKey && /^\d{4}$/.test(options.yearKey)
      ? options.yearKey
      : selectedMonthKey.slice(0, 4) || defaultYearIST;
  const calendarMode: UsageCalendarMode =
    options?.calendarMode === 'week' || options?.calendarMode === 'year'
      ? options.calendarMode
      : 'month';

  // Always sweep stale sessions before reading status
  sweepStaleActivitySessions(store, nowMs);

  const usageLimits = normalizeUsageLimitConfig(store.usageLimits);
  const notLoggedInThresholdDays = Math.max(1, options?.notLoggedInDays ?? DEFAULT_NOT_LOGGED_IN_RECENT_DAYS);
  const search = (options?.search || '').trim();
  const searchLower = search.toLowerCase();
  const filterUid = (options?.uid || '').trim();
  const sortBy: CustomerActivitySortBy = options?.sortBy || 'status';
  const datePreset: HistoryDatePreset = options?.datePreset || 'last_7_days';
  const resolvedRange = resolveHistoryDateRange(datePreset, {
    referenceDateIST: refDateIST,
    fromDate: options?.fromDate,
    toDate: options?.toDate,
  });

  // Group sessions per user for accurate non-overlapping interval math
  const sessionsByUid = new Map<string, UserLoginSessionRecord[]>();
  const monthSet = new Set<string>([defaultMonthIST, selectedMonthKey]);
  const yearSet = new Set<string>([defaultYearIST, selectedYearKey]);
  let todaysLogins = 0;

  for (const session of store.sessions) {
    if (session.loginDateIST === refDateIST) {
      todaysLogins += 1;
    }
    if (session.loginDateIST && /^\d{4}-\d{2}-\d{2}$/.test(session.loginDateIST)) {
      monthSet.add(session.loginDateIST.slice(0, 7));
      yearSet.add(session.loginDateIST.slice(0, 4));
    }
    const arr = sessionsByUid.get(session.uid);
    if (arr) {
      arr.push(session);
    } else {
      sessionsByUid.set(session.uid, [session]);
    }
  }

  interface UserAnalytics {
    activeSessionsCount: number;
    currentSessionDurationSeconds: number;
    activeDevices: string[];
    lastDeviceLabel: string | null;
    todaySec: number;
    yesterdaySec: number;
    weekSec: number;
    weekSessions: number;
    weekActiveDays: number;
    weekAvgDailySeconds: number;
    weekLastLoginAt: string | null;
    monthSec: number;
    monthSessions: number;
    monthActiveDays: number;
    monthAvgDailySeconds: number;
    monthLongestSessionSeconds: number;
    monthLastLoginAt: string | null;
    totalSec: number;
    totalActiveDays: number;
    longestSessionSeconds: number;
    measuredSec: number;
    estimatedSec: number;
    actualTotalLogins: number;
    derivedFirstLoginAt: string | null;
    derivedLastLoginAt: string | null;
    derivedLastActiveAt: string | null;
    daysSinceLastLogin: number | null;
    notLoggedInRecently: boolean;
    limitInfo: CustomerLimitEvaluation;
    dailyHistory: DailyUsageSummaryRow[];
  }

  const userAnalyticsMap = new Map<string, UserAnalytics & { usedDevices: string[] }>();
  // Calendar map indexed by dateIST -> Map<uid, { durationSeconds, sessionCount }>
  const calendarDayUserMap = new Map<string, Map<string, { durationSeconds: number; sessionCount: number }>>();

  let totalTodayUsageSeconds = 0;
  let totalYesterdayUsageSeconds = 0;
  let totalWeekUsageSeconds = 0;
  let totalWeekSessions = 0;
  let totalMonthUsageSeconds = 0;
  let totalMonthSessions = 0;
  let activeUsersCount = 0;
  let todaysActiveCustomers = 0;
  let notLoggedInRecentlyUsers = 0;
  let limitReachedUsersCount = 0;
  let nearLimitUsersCount = 0;

  const allUsers = Object.values(store.users);

  let newRegistrationsToday = 0;
  let newRegistrationsThisWeek = 0;
  let newRegistrationsThisMonth = 0;
  let verifiedUsersCount = 0;
  let unverifiedUsersCount = 0;

  const deviceAggMap = new Map<
    string,
    {
      deviceLabel: string;
      deviceType: DeviceCategory;
      browserName: string | null;
      osName: string | null;
      totalSessions: number;
      activeSessions: number;
      uids: Set<string>;
      lastSeenAt: string;
      totalUsageSeconds: number;
    }
  >();

  for (const sess of store.sessions) {
    const devLabel = sess.deviceLabel || `${sess.deviceType || 'Unknown'} Browser`;
    const prevDev = deviceAggMap.get(devLabel);
    const seenAt = sess.logoutAt || sess.lastHeartbeatAt || sess.loginAt;
    if (prevDev) {
      prevDev.totalSessions += 1;
      if (sess.status === 'active') prevDev.activeSessions += 1;
      prevDev.uids.add(sess.uid);
      if (seenAt > prevDev.lastSeenAt) prevDev.lastSeenAt = seenAt;
      prevDev.totalUsageSeconds += Math.max(0, Math.round(sess.activeSeconds || 0));
      if (!prevDev.browserName && sess.browserName) prevDev.browserName = sess.browserName;
      if (!prevDev.osName && sess.osName) prevDev.osName = sess.osName;
      if (prevDev.deviceType === 'Unknown' && sess.deviceType && sess.deviceType !== 'Unknown') {
        prevDev.deviceType = sess.deviceType;
      }
    } else {
      deviceAggMap.set(devLabel, {
        deviceLabel: devLabel,
        deviceType: sess.deviceType || 'Unknown',
        browserName: sess.browserName || null,
        osName: sess.osName || null,
        totalSessions: 1,
        activeSessions: sess.status === 'active' ? 1 : 0,
        uids: new Set([sess.uid]),
        lastSeenAt: seenAt,
        totalUsageSeconds: Math.max(0, Math.round(sess.activeSeconds || 0)),
      });
    }
  }

  for (const u of allUsers) {
    if (u.registeredDateIST === refDateIST) newRegistrationsToday += 1;
    if (u.registeredDateIST >= defaultWeek.fromDate && u.registeredDateIST <= defaultWeek.toDate) {
      newRegistrationsThisWeek += 1;
    }
    if (u.registeredDateIST.startsWith(defaultMonthIST)) newRegistrationsThisMonth += 1;
    if (u.emailVerified === true || u.loginMethod === 'Google') verifiedUsersCount += 1;
    else unverifiedUsersCount += 1;

    const userSessions = sessionsByUid.get(u.uid) || [];
    const activeSessions = userSessions.filter((s) => s.status === 'active');
    const isActiveNow = activeSessions.length > 0;
    if (isActiveNow) activeUsersCount += 1;

    // Collect intervals tagged by durationSource for accurate deduplication
    const measuredSpans: ActiveIntervalSpan[] = [];
    const allSpans: ActiveIntervalSpan[] = [];
    const activeDevicesSet = new Set<string>();
    const usedDevicesSet = new Set<string>(Array.isArray(u.usedDevices) ? u.usedDevices : []);
    if (u.lastDeviceLabel) usedDevicesSet.add(u.lastDeviceLabel);

    let weekSessCount = 0;
    let weekLastLogin: string | null = null;
    let monthSessCount = 0;
    let monthLongest = 0;
    let monthLastLogin: string | null = null;
    let lifetimeLongest = 0;
    let derivedFirstLogin: string | null = u.firstLoginAt;
    let derivedLastLogin: string | null = u.lastLoginAt;
    let derivedLastActive: string | null = u.lastActiveAt;
    let latestDeviceLabel: string | null = u.lastDeviceLabel || null;
    let latestDeviceTime = 0;

    // Track per-day login counts & login boundaries from session starts
    const dayMeta = new Map<
      string,
      {
        sessionCount: number;
        firstLoginAt: string;
        lastLoginAt: string;
        lastActiveAt: string | null;
        measuredSecExact: number;
        totalSecExact: number;
        devices: Set<string>;
      }
    >();

    const ensureDayMeta = (dateIST: string) => {
      let entry = dayMeta.get(dateIST);
      if (!entry) {
        entry = {
          sessionCount: 0,
          firstLoginAt: '',
          lastLoginAt: '',
          lastActiveAt: null,
          measuredSecExact: 0,
          totalSecExact: 0,
          devices: new Set<string>(),
        };
        dayMeta.set(dateIST, entry);
      }
      return entry;
    };

    const sortedSessionsAsc = [...userSessions].sort(
      (a, b) => (Date.parse(a.loginAt) || 0) - (Date.parse(b.loginAt) || 0)
    );

    for (const s of sortedSessionsAsc) {
      const dur = Math.max(0, Math.round(s.activeSeconds || 0));
      if (dur > lifetimeLongest) lifetimeLongest = dur;
      if (!derivedFirstLogin || s.loginAt < derivedFirstLogin) derivedFirstLogin = s.loginAt;
      if (!derivedLastLogin || s.loginAt > derivedLastLogin) derivedLastLogin = s.loginAt;
      const effActive = s.logoutAt || s.lastHeartbeatAt || s.loginAt;
      if (!derivedLastActive || effActive > derivedLastActive) derivedLastActive = effActive;

      const loginMs = Date.parse(s.loginAt) || 0;
      if (s.deviceLabel) {
        usedDevicesSet.add(s.deviceLabel);
        if (loginMs >= latestDeviceTime) {
          latestDeviceTime = loginMs;
          latestDeviceLabel = s.deviceLabel;
        }
      }
      if (s.status === 'active' && s.deviceLabel) {
        activeDevicesSet.add(s.deviceLabel);
      }

      const dEntry = ensureDayMeta(s.loginDateIST);
      dEntry.sessionCount += 1;
      if (!dEntry.firstLoginAt || s.loginAt < dEntry.firstLoginAt) dEntry.firstLoginAt = s.loginAt;
      if (!dEntry.lastLoginAt || s.loginAt > dEntry.lastLoginAt) dEntry.lastLoginAt = s.loginAt;
      if (!dEntry.lastActiveAt || effActive > dEntry.lastActiveAt) dEntry.lastActiveAt = effActive;
      if (s.deviceLabel) dEntry.devices.add(s.deviceLabel);

      if (s.loginDateIST >= weekRange.fromDate && s.loginDateIST <= weekRange.toDate) {
        weekSessCount += 1;
        if (!weekLastLogin || s.loginAt > weekLastLogin) weekLastLogin = s.loginAt;
      }
      if (s.loginDateIST.startsWith(selectedMonthKey)) {
        monthSessCount += 1;
        if (dur > monthLongest) monthLongest = dur;
        if (!monthLastLogin || s.loginAt > monthLastLogin) monthLastLogin = s.loginAt;
      }

      const spans = resolveSessionIntervals(s);
      for (const sp of spans) {
        allSpans.push(sp);
        if (s.durationSource === 'measured') {
          measuredSpans.push(sp);
        }
      }
    }

    // Merge spans across devices so concurrent sessions NEVER double-count usage duration
    const mergedAll = mergeIntervalSpans(allSpans);
    const mergedMeasured = mergeIntervalSpans(measuredSpans);

    for (const sp of mergedAll) {
      for (const piece of splitIntervalByISTDays(sp)) {
        const dEntry = ensureDayMeta(piece.dateIST);
        dEntry.totalSecExact += piece.seconds;
      }
    }
    for (const sp of mergedMeasured) {
      for (const piece of splitIntervalByISTDays(sp)) {
        const dEntry = ensureDayMeta(piece.dateIST);
        dEntry.measuredSecExact += piece.seconds;
      }
    }

    let todaySec = 0;
    let yesterdaySec = 0;
    let weekSec = 0;
    let weekActiveDays = 0;
    let monthSec = 0;
    let monthActiveDays = 0;
    let totalSec = 0;
    let measuredSec = 0;
    let estimatedSec = 0;
    let activeTodayForCustomer = false;

    const dailyHistory: DailyUsageSummaryRow[] = [];
    const sortedDatesDesc = Array.from(dayMeta.keys()).sort((a, b) => b.localeCompare(a));

    for (const dateIST of sortedDatesDesc) {
      const meta = dayMeta.get(dateIST)!;
      const dayTotalSec = Math.round(meta.totalSecExact);
      const dayMeasuredSec = Math.min(dayTotalSec, Math.round(meta.measuredSecExact));
      const dayEstimatedSec = Math.max(0, dayTotalSec - dayMeasuredSec);

      totalSec += dayTotalSec;
      measuredSec += dayMeasuredSec;
      estimatedSec += dayEstimatedSec;

      if (dateIST === refDateIST) {
        todaySec += dayTotalSec;
        if (meta.sessionCount > 0 || dayTotalSec > 0) activeTodayForCustomer = true;
      }
      if (dateIST === yesterdayDateIST) yesterdaySec += dayTotalSec;
      if (dateIST >= weekRange.fromDate && dateIST <= weekRange.toDate) {
        weekSec += dayTotalSec;
        if (meta.sessionCount > 0 || dayTotalSec > 0) weekActiveDays += 1;
      }
      if (dateIST.startsWith(selectedMonthKey)) {
        monthSec += dayTotalSec;
        if (meta.sessionCount > 0 || dayTotalSec > 0) monthActiveDays += 1;
      }

      if (meta.sessionCount > 0 || dayTotalSec > 0) {
        let dayMap = calendarDayUserMap.get(dateIST);
        if (!dayMap) {
          dayMap = new Map();
          calendarDayUserMap.set(dateIST, dayMap);
        }
        dayMap.set(u.uid, {
          durationSeconds: dayTotalSec,
          sessionCount: meta.sessionCount,
        });
      }

      dailyHistory.push({
        dateIST,
        sessionCount: meta.sessionCount,
        firstLoginAt: meta.firstLoginAt || `${dateIST}T00:00:00+05:30`,
        lastLoginAt: meta.lastLoginAt || meta.lastActiveAt || `${dateIST}T00:00:00+05:30`,
        lastActiveAt: meta.lastActiveAt,
        durationSeconds: dayTotalSec,
        measuredSeconds: dayMeasuredSec,
        estimatedSeconds: dayEstimatedSec,
        devices: Array.from(meta.devices),
      });
    }

    if (activeTodayForCustomer || isActiveNow) {
      todaysActiveCustomers += 1;
    }

    const lastLoginMs = derivedLastLogin ? Date.parse(derivedLastLogin) : NaN;
    const daysSinceLastLogin = Number.isFinite(lastLoginMs)
      ? Math.max(0, Math.floor((nowMs - lastLoginMs) / DAY_MS))
      : null;
    const notLoggedInRecently =
      !isActiveNow &&
      (daysSinceLastLogin === null || daysSinceLastLogin >= notLoggedInThresholdDays);
    if (notLoggedInRecently) notLoggedInRecentlyUsers += 1;

    const limitInfo = evaluateCustomerUsageLimit(
      { usageLimits },
      {
        uid: u.uid,
        todayUsageSeconds: todaySec,
        weekUsageSeconds: weekSec,
        monthUsageSeconds: monthSec,
      }
    );
    if (limitInfo.limitStatus === 'Limit reached') limitReachedUsersCount += 1;
    else if (limitInfo.limitStatus === 'Near limit') nearLimitUsersCount += 1;

    const totalActiveDays = dailyHistory.filter((d) => d.sessionCount > 0 || d.durationSeconds > 0).length;
    const weekAvgDailySeconds = weekActiveDays > 0 ? Math.round(weekSec / weekActiveDays) : 0;
    const monthAvgDailySeconds = monthActiveDays > 0 ? Math.round(monthSec / monthActiveDays) : 0;

    const currentSessionDurationSeconds = activeSessions.reduce(
      (maxSec, s) => Math.max(maxSec, Math.round(s.activeSeconds || 0)),
      0
    );

    totalTodayUsageSeconds += todaySec;
    totalYesterdayUsageSeconds += yesterdaySec;
    totalWeekUsageSeconds += weekSec;
    totalWeekSessions += weekSessCount;
    totalMonthUsageSeconds += monthSec;
    totalMonthSessions += monthSessCount;

    userAnalyticsMap.set(u.uid, {
      activeSessionsCount: activeSessions.length,
      currentSessionDurationSeconds,
      activeDevices: Array.from(activeDevicesSet),
      usedDevices: Array.from(usedDevicesSet),
      lastDeviceLabel: latestDeviceLabel,
      todaySec,
      yesterdaySec,
      weekSec,
      weekSessions: weekSessCount,
      weekActiveDays,
      weekAvgDailySeconds,
      weekLastLoginAt: weekLastLogin,
      monthSec,
      monthSessions: monthSessCount,
      monthActiveDays,
      monthAvgDailySeconds,
      monthLongestSessionSeconds: monthLongest,
      monthLastLoginAt: monthLastLogin,
      totalSec,
      totalActiveDays,
      longestSessionSeconds: lifetimeLongest,
      measuredSec,
      estimatedSec,
      actualTotalLogins: Math.max(u.totalLogins || 0, userSessions.length),
      derivedFirstLoginAt: derivedFirstLogin,
      derivedLastLoginAt: derivedLastLogin,
      derivedLastActiveAt: derivedLastActive,
      daysSinceLastLogin,
      notLoggedInRecently,
      limitInfo,
      dailyHistory,
    });
  }

  const loggedInUsersCount = allUsers.filter((u) => {
    const a = userAnalyticsMap.get(u.uid);
    return (a?.actualTotalLogins ?? u.totalLogins) > 0;
  }).length;
  const totalLifetimeSecAll = Array.from(userAnalyticsMap.values()).reduce(
    (sum, a) => sum + a.totalSec,
    0
  );
  const averageUsageSeconds =
    loggedInUsersCount > 0 ? Math.round(totalLifetimeSecAll / loggedInUsersCount) : 0;

  const filteredUsersAll: UserLoginDetailsRow[] = allUsers
    .filter((u) => {
      if (filterUid && u.uid !== filterUid) return false;
      if (!searchLower) return true;
      const a = userAnalyticsMap.get(u.uid);
      return (
        u.userName.toLowerCase().includes(searchLower) ||
        (u.email || '').toLowerCase().includes(searchLower) ||
        u.uid.toLowerCase().includes(searchLower) ||
        (a?.lastDeviceLabel || '').toLowerCase().includes(searchLower)
      );
    })
    .map((u) => {
      const a = userAnalyticsMap.get(u.uid)!;
      const bkpHealth = store.backupHealthByUid?.[u.uid];
      return {
        uid: u.uid,
        userName: u.userName,
        email: u.email,
        emailVerified: u.emailVerified === true || u.loginMethod === 'Google',
        loginMethod: u.loginMethod,
        registeredAt: u.registeredAt,
        registeredDateIST: u.registeredDateIST,
        firstLoginAt: a.derivedFirstLoginAt,
        lastLoginAt: a.derivedLastLoginAt,
        totalLogins: a.actualTotalLogins,
        todayUsageSeconds: a.todaySec,
        yesterdayUsageSeconds: a.yesterdaySec,
        weekUsageSeconds: a.weekSec,
        weekSessions: a.weekSessions,
        weekActiveDays: a.weekActiveDays,
        weekAvgDailySeconds: a.weekAvgDailySeconds,
        weekLastLoginAt: a.weekLastLoginAt,
        monthUsageSeconds: a.monthSec,
        monthSessions: a.monthSessions,
        monthActiveDays: a.monthActiveDays,
        monthAvgDailySeconds: a.monthAvgDailySeconds,
        monthLongestSessionSeconds: a.monthLongestSessionSeconds,
        monthLastLoginAt: a.monthLastLoginAt,
        totalUsageSeconds: a.totalSec,
        totalActiveDays: a.totalActiveDays,
        longestSessionSeconds: a.longestSessionSeconds,
        measuredSeconds: a.measuredSec,
        estimatedSeconds: a.estimatedSec,
        lastActiveAt: a.derivedLastActiveAt,
        daysSinceLastLogin: a.daysSinceLastLogin,
        notLoggedInRecently: a.notLoggedInRecently,
        status: a.activeSessionsCount > 0 ? ('Active' as const) : ('Inactive' as const),
        activeSessionsCount: a.activeSessionsCount,
        currentSessionDurationSeconds: a.currentSessionDurationSeconds,
        lastDeviceLabel: a.lastDeviceLabel,
        activeDevices: a.activeDevices,
        usedDevices: a.usedDevices,
        deviceCount: a.usedDevices.length,
        dbRecordCount: typeof u.dbRecordCount === 'number' ? u.dbRecordCount : null,
        storageBytes:
          typeof u.storageBytes === 'number'
            ? u.storageBytes
            : typeof bkpHealth?.totalStorageBytes === 'number' && bkpHealth.totalStorageBytes > 0
              ? bkpHealth.totalStorageBytes
              : null,
        uploadCount: typeof u.uploadCount === 'number' ? u.uploadCount : null,
        backupStatusLabel: bkpHealth?.status || 'never',
        lastBackupAt: bkpHealth?.lastSuccessfulBackupAt || bkpHealth?.lastVerifiedBackupAt || null,
        limitInfo: a.limitInfo,
        dailyHistory: a.dailyHistory,
      };
    })
    .sort((a, b) => {
      switch (sortBy) {
        case 'name':
          return a.userName.localeCompare(b.userName);
        case 'highest_usage':
          if (b.totalUsageSeconds !== a.totalUsageSeconds) {
            return b.totalUsageSeconds - a.totalUsageSeconds;
          }
          return a.userName.localeCompare(b.userName);
        case 'lowest_usage':
          if (a.totalUsageSeconds !== b.totalUsageSeconds) {
            return a.totalUsageSeconds - b.totalUsageSeconds;
          }
          return a.userName.localeCompare(b.userName);
        case 'active_days':
          if (b.totalActiveDays !== a.totalActiveDays) {
            return b.totalActiveDays - a.totalActiveDays;
          }
          return b.totalUsageSeconds - a.totalUsageSeconds;
        case 'latest_login': {
          const aT = Date.parse(a.lastLoginAt || a.lastActiveAt || a.registeredAt) || 0;
          const bT = Date.parse(b.lastLoginAt || b.lastActiveAt || b.registeredAt) || 0;
          return bT - aT;
        }
        case 'status':
        default: {
          if (a.status !== b.status) return a.status === 'Active' ? -1 : 1;
          const aTime = Date.parse(a.lastActiveAt || a.lastLoginAt || a.registeredAt) || 0;
          const bTime = Date.parse(b.lastActiveAt || b.lastLoginAt || b.registeredAt) || 0;
          return bTime - aTime;
        }
      }
    });

  // Paginate customer list when userPage/userPageSize requested; preserve full slice by default for backward compatibility
  const totalUsersCount = filteredUsersAll.length;
  const effectiveUserPageSize =
    options?.userPageSize && options.userPageSize > 0
      ? Math.max(1, Math.min(200, Math.floor(options.userPageSize)))
      : Math.max(1, totalUsersCount || 25);
  const totalUserPages = Math.max(1, Math.ceil(totalUsersCount / effectiveUserPageSize));
  const rawUserPage = options?.userPage
    ? Math.max(1, Math.min(totalUserPages, Math.floor(options.userPage)))
    : 1;
  const userStartIdx = (rawUserPage - 1) * effectiveUserPageSize;
  const userRows =
    options?.userPage !== undefined || options?.userPageSize !== undefined
      ? filteredUsersAll.slice(userStartIdx, userStartIdx + effectiveUserPageSize)
      : filteredUsersAll;

  // Build Calendar-Wise Monitoring Data (Asia/Kolkata IST)
  const scopedUserIds = new Set(
    filterUid
      ? [filterUid]
      : searchLower
        ? filteredUsersAll.map((u) => u.uid)
        : allUsers.map((u) => u.uid)
  );

  const buildDayCell = (dateIST: string): UsageCalendarDayCell => {
    const weekdayIndex = getMondayFirstWeekdayIndex(dateIST);
    const dayMap = calendarDayUserMap.get(dateIST);
    const usersList: CalendarCustomerUsageItem[] = [];
    let totalUsageSeconds = 0;
    let totalSessions = 0;
    if (dayMap) {
      for (const [uid, stats] of dayMap.entries()) {
        if (!scopedUserIds.has(uid)) continue;
        const uRec = store.users[uid];
        const analytics = userAnalyticsMap.get(uid);
        if (!uRec) continue;
        totalUsageSeconds += stats.durationSeconds;
        totalSessions += stats.sessionCount;
        usersList.push({
          uid,
          userName: uRec.userName,
          email: uRec.email,
          loginMethod: uRec.loginMethod,
          durationSeconds: stats.durationSeconds,
          sessionCount: stats.sessionCount,
          status: analytics && analytics.activeSessionsCount > 0 ? 'Active' : 'Inactive',
        });
      }
    }
    usersList.sort((a, b) => b.durationSeconds - a.durationSeconds);
    return {
      dateIST,
      dayNumber: Number(dateIST.slice(8, 10)) || 1,
      weekdayIndex,
      weekdayShort: WEEKDAY_LABELS_MON_FIRST[weekdayIndex].short,
      uniqueActiveUsersCount: usersList.length,
      totalSessions,
      totalUsageSeconds,
      users: usersList,
    };
  };

  // Week days (Mon-Sun)
  const weekDays: UsageCalendarDayCell[] = [];
  for (let i = 0; i < 7; i += 1) {
    weekDays.push(buildDayCell(shiftISTDate(weekRange.fromDate, i)));
  }

  // Month days (1st..last day of selectedMonthKey)
  const monthDays: UsageCalendarDayCell[] = [];
  const totalMonthDaysCount = Number(monthRange.toDate.slice(8, 10)) || 30;
  for (let d = 1; d <= totalMonthDaysCount; d += 1) {
    const dateIST = `${selectedMonthKey}-${String(d).padStart(2, '0')}`;
    monthDays.push(buildDayCell(dateIST));
  }

  // Year months (01..12 of selectedYearKey)
  const yearMonths: UsageCalendarMonthCell[] = [];
  const yearDayCells: UsageCalendarDayCell[] = [];
  for (let m = 1; m <= 12; m += 1) {
    const mKey = `${selectedYearKey}-${String(m).padStart(2, '0')}`;
    const mRange = getMonthDateRange(mKey);
    const mDaysCount = Number(mRange.toDate.slice(8, 10)) || 30;
    const perUserMonth = new Map<string, CalendarCustomerUsageItem>();
    let mTotalSeconds = 0;
    let mTotalSessions = 0;
    for (let d = 1; d <= mDaysCount; d += 1) {
      const cell = buildDayCell(`${mKey}-${String(d).padStart(2, '0')}`);
      yearDayCells.push(cell);
      mTotalSeconds += cell.totalUsageSeconds;
      mTotalSessions += cell.totalSessions;
      for (const uItem of cell.users) {
        const existing = perUserMonth.get(uItem.uid);
        if (existing) {
          existing.durationSeconds += uItem.durationSeconds;
          existing.sessionCount += uItem.sessionCount;
        } else {
          perUserMonth.set(uItem.uid, { ...uItem });
        }
      }
    }
    const usersSorted = Array.from(perUserMonth.values()).sort(
      (a, b) => b.durationSeconds - a.durationSeconds
    );
    yearMonths.push({
      monthKey: mKey,
      monthShort: MONTH_SHORT_NAMES[m - 1] || mKey,
      monthLabel: formatISTMonthLabel(mKey, 'long'),
      uniqueActiveUsersCount: usersSorted.length,
      totalSessions: mTotalSessions,
      totalUsageSeconds: mTotalSeconds,
      users: usersSorted,
    });
  }

  // Aggregate Monday-Sunday summary across currently active calendarMode
  const activeCalendarDays =
    calendarMode === 'week' ? weekDays : calendarMode === 'year' ? yearDayCells : monthDays;
  const weekdayBuckets: UsageCalendarWeekdayBucket[] = WEEKDAY_LABELS_MON_FIRST.map((lbl, idx) => ({
    weekdayIndex: idx,
    weekdayShort: lbl.short,
    weekdayFull: lbl.full,
    activeDatesCount: 0,
    uniqueActiveUsersCount: 0,
    totalSessions: 0,
    totalUsageSeconds: 0,
    users: [],
  }));
  const weekdayUserAggMaps: Array<Map<string, CalendarCustomerUsageItem>> = Array.from(
    { length: 7 },
    () => new Map()
  );

  for (const cell of activeCalendarDays) {
    const b = weekdayBuckets[cell.weekdayIndex];
    const uMap = weekdayUserAggMaps[cell.weekdayIndex];
    if (cell.uniqueActiveUsersCount > 0 || cell.totalSessions > 0) {
      b.activeDatesCount += 1;
    }
    b.totalSessions += cell.totalSessions;
    b.totalUsageSeconds += cell.totalUsageSeconds;
    for (const uItem of cell.users) {
      const prev = uMap.get(uItem.uid);
      if (prev) {
        prev.durationSeconds += uItem.durationSeconds;
        prev.sessionCount += uItem.sessionCount;
      } else {
        uMap.set(uItem.uid, { ...uItem });
      }
    }
  }
  for (let idx = 0; idx < 7; idx += 1) {
    const sorted = Array.from(weekdayUserAggMaps[idx].values()).sort(
      (a, b) => b.durationSeconds - a.durationSeconds
    );
    weekdayBuckets[idx].users = sorted;
    weekdayBuckets[idx].uniqueActiveUsersCount = sorted.length;
  }

  // Charts Series Data strictly from real recorded data
  const dailyTrend: UsageChartsData['dailyTrend'] = [];
  for (let offset = -13; offset <= 0; offset += 1) {
    const dIST = shiftISTDate(refDateIST, offset);
    const cell = buildDayCell(dIST);
    dailyTrend.push({
      dateIST: dIST,
      label: formatISTDateLabel(dIST).replace(/, \d{4}$/, ''),
      uniqueUsers: cell.uniqueActiveUsersCount,
      sessions: cell.totalSessions,
      totalSeconds: cell.totalUsageSeconds,
    });
  }

  const weeklyWeekdayBuckets: UsageChartsData['weeklyWeekdays'] = weekDays.map((d) => ({
    weekdayShort: d.weekdayShort,
    weekdayFull: WEEKDAY_LABELS_MON_FIRST[d.weekdayIndex].full,
    uniqueUsers: d.uniqueActiveUsersCount,
    sessions: d.totalSessions,
    totalSeconds: d.totalUsageSeconds,
  }));

  const monthlyTrend: UsageChartsData['monthlyTrend'] = yearMonths.map((ym) => ({
    monthKey: ym.monthKey,
    label: ym.monthShort,
    uniqueUsers: ym.uniqueActiveUsersCount,
    sessions: ym.totalSessions,
    totalSeconds: ym.totalUsageSeconds,
  }));

  const usageVsLimitComparison: UsageChartsData['usageVsLimitComparison'] = [...filteredUsersAll]
    .sort((a, b) => b.todayUsageSeconds + b.monthUsageSeconds - (a.todayUsageSeconds + a.monthUsageSeconds))
    .slice(0, 12)
    .map((u) => {
      const li = u.limitInfo;
      if (li.effectiveDailyMinutes !== null) {
        return {
          uid: u.uid,
          userName: u.userName,
          usedSeconds: u.todayUsageSeconds,
          limitSeconds: li.effectiveDailyMinutes * 60,
          periodLabel: 'Daily' as const,
          percentUsed: li.mostConstrainedPercent,
          limitStatus: li.limitStatus,
        };
      }
      if (li.effectiveWeeklyMinutes !== null) {
        return {
          uid: u.uid,
          userName: u.userName,
          usedSeconds: u.weekUsageSeconds,
          limitSeconds: li.effectiveWeeklyMinutes * 60,
          periodLabel: 'Weekly' as const,
          percentUsed: li.mostConstrainedPercent,
          limitStatus: li.limitStatus,
        };
      }
      return {
        uid: u.uid,
        userName: u.userName,
        usedSeconds: u.monthUsageSeconds,
        limitSeconds: li.effectiveMonthlyMinutes !== null ? li.effectiveMonthlyMinutes * 60 : null,
        periodLabel: 'Monthly' as const,
        percentUsed: li.mostConstrainedPercent,
        limitStatus: li.limitStatus,
      };
    });

  const filteredHistoryAll: LoginHistoryRow[] = store.sessions
    .filter((s) => {
      if (filterUid && s.uid !== filterUid) return false;
      if (datePreset !== 'all') {
        if (s.loginDateIST < resolvedRange.fromDate || s.loginDateIST > resolvedRange.toDate) {
          return false;
        }
      }
      if (!searchLower) return true;
      return (
        s.userName.toLowerCase().includes(searchLower) ||
        (s.email || '').toLowerCase().includes(searchLower) ||
        s.uid.toLowerCase().includes(searchLower) ||
        (s.deviceLabel || '').toLowerCase().includes(searchLower)
      );
    })
    .sort((a, b) => (Date.parse(b.loginAt) || 0) - (Date.parse(a.loginAt) || 0))
    .map((s) => ({
      sessionId: s.sessionId,
      uid: s.uid,
      userName: s.userName,
      email: s.email,
      loginDateIST: s.loginDateIST,
      loginAt: s.loginAt,
      logoutAt: s.logoutAt,
      lastHeartbeatAt: s.lastHeartbeatAt,
      durationSeconds: s.activeSeconds,
      durationSource: s.durationSource,
      loginMethod: s.loginMethod,
      sessionStatus:
        s.status === 'active'
          ? 'Active'
          : s.status === 'timed_out'
            ? 'Timed Out'
            : 'Logged Out',
      closeReason: s.closeReason || null,
      deviceId: s.deviceId || null,
      deviceLabel: s.deviceLabel || null,
      browserName: s.browserName || null,
      osName: s.osName || null,
      deviceType: s.deviceType || 'Unknown',
      isNewUser: typeof s.isNewUser === 'boolean' ? s.isNewUser : undefined,
      userType: s.userType || (typeof s.isNewUser === 'boolean' ? (s.isNewUser ? 'new' : 'returning') : undefined),
    }));

  const rawPageSize = options?.pageSize ? Math.max(1, Math.min(200, Math.floor(options.pageSize))) : 50;
  const totalHistoryCount = filteredHistoryAll.length;
  const totalPages = Math.max(1, Math.ceil(totalHistoryCount / rawPageSize));
  const rawPage = options?.page ? Math.max(1, Math.min(totalPages, Math.floor(options.page))) : 1;
  const startIdx = (rawPage - 1) * rawPageSize;
  const paginatedHistory = filteredHistoryAll.slice(startIdx, startIdx + rawPageSize);

  const deviceMonitoring: DeviceMonitoringEntry[] = Array.from(deviceAggMap.values())
    .map((d) => ({
      deviceLabel: d.deviceLabel,
      deviceType: d.deviceType,
      browserName: d.browserName,
      osName: d.osName,
      totalSessions: d.totalSessions,
      activeSessions: d.activeSessions,
      uniqueUsersCount: d.uids.size,
      lastSeenAt: d.lastSeenAt,
      totalUsageSeconds: d.totalUsageSeconds,
    }))
    .sort((a, b) => {
      if (b.activeSessions !== a.activeSessions) return b.activeSessions - a.activeSessions;
      return b.totalSessions - a.totalSessions;
    });

  const currentlyActiveDevices = deviceMonitoring.filter((d) => d.activeSessions > 0).length;

  return {
    generatedAt: new Date(nowMs).toISOString(),
    idleTimeoutMinutes: Math.round(getEffectiveIdleTimeoutMs(store) / 60000),
    usageLimits,
    periodContext: {
      todayDateIST: refDateIST,
      yesterdayDateIST,
      selectedWeek: {
        fromDate: weekRange.fromDate,
        toDate: weekRange.toDate,
        label: `${formatISTDateLabel(weekRange.fromDate)} – ${formatISTDateLabel(weekRange.toDate)}`,
        elapsedDays: weekElapsedDays,
      },
      selectedMonth: {
        monthKey: selectedMonthKey,
        label: formatISTMonthLabel(selectedMonthKey, 'long'),
        fromDate: monthRange.fromDate,
        toDate: monthRange.toDate,
        elapsedDays: monthElapsedDays,
      },
      selectedYear: selectedYearKey,
      availableMonths: Array.from(monthSet).sort((a, b) => b.localeCompare(a)),
      availableYears: Array.from(yearSet).sort((a, b) => b.localeCompare(a)),
    },
    summary: {
      totalRegisteredUsers: allUsers.length,
      newRegistrationsToday,
      newRegistrationsThisWeek,
      newRegistrationsThisMonth,
      verifiedUsersCount,
      unverifiedUsersCount,
      totalLoginUsers: loggedInUsersCount,
      currentlyActiveUsers: activeUsersCount,
      offlineUsers: Math.max(0, allUsers.length - activeUsersCount),
      notLoggedInRecentlyUsers,
      todaysActiveCustomers,
      todaysLogins,
      totalLoginSessions: store.sessions.length,
      averageUsageSeconds,
      totalTodayUsageSeconds,
      totalYesterdayUsageSeconds,
      totalWeekUsageSeconds,
      totalWeekSessions,
      totalMonthUsageSeconds,
      totalMonthSessions,
      limitReachedUsersCount,
      nearLimitUsersCount,
      totalUniqueDevices: deviceMonitoring.length,
      currentlyActiveDevices,
    },
    users: userRows,
    userPagination: {
      page: rawUserPage,
      pageSize: effectiveUserPageSize,
      totalUsersCount,
      totalPages: totalUserPages,
    },
    history: paginatedHistory,
    pagination: {
      page: rawPage,
      pageSize: rawPageSize,
      totalHistoryCount,
      totalPages,
    },
    calendarData: {
      mode: calendarMode,
      weekDays,
      monthDays,
      yearMonths,
      weekdaySummary: weekdayBuckets,
    },
    charts: {
      dailyTrend,
      weeklyWeekdays: weeklyWeekdayBuckets,
      monthlyTrend,
      usageVsLimitComparison,
    },
    deviceMonitoring,
    monitoringAuditLogs: normalizeMonitoringAuditLogs(store.monitoringAuditLogs).slice(0, 60),
    appliedFilters: {
      search,
      datePreset,
      fromDate: resolvedRange.fromDate,
      toDate: resolvedRange.toDate,
      sortBy,
      weekStart: weekRange.fromDate,
      monthKey: selectedMonthKey,
      yearKey: selectedYearKey,
      calendarMode,
      uid: filterUid,
    },
  };
}
