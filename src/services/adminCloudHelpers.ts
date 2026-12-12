import { FamilyFinanceDB } from '../types/finance';
import {
  MonitoringAuditEntry,
  UsageLimitConfig,
  UserActivityStore,
  createDefaultUsageLimitConfig,
  mergeIntervalSpans,
  normalizeActivityStore,
  normalizeMonitoringAuditLogs,
  normalizeUsageLimitConfig,
} from '../utils/userActivity';

export const AUTHORIZED_ADMIN_CLOUD_EMAIL = 'startupsupport3@gmail.com';
export const MAX_FIRESTORE_ATTACHMENT_DATAURL_LEN = 540_000;
export const MAX_FIRESTORE_ACTIVITY_JSON_LEN = 740_000;

export interface AdminCloudCredentials {
  salt: string;
  passwordHash: string;
  securityQuestion?: string;
  securityAnswerHash?: string;
}

export interface AdminCloudAttachment {
  id: string;
  relativePath: string;
  documentType?: string;
  filename: string;
  mimeType: string;
  dataUrl: string;
}

export interface AdminCloudSyncSnapshot {
  db: FamilyFinanceDB;
  credentials?: AdminCloudCredentials | null;
  userActivityStore?: UserActivityStore | null;
  attachments: AdminCloudAttachment[];
  skippedOversizedFiles?: string[];
  syncRevision: number;
}

export type AdminSyncDecision =
  | 'hydrate_server_from_cloud'
  | 'push_server_to_cloud'
  | 'in_sync'
  | 'skip_empty';

export function isAuthorizedAdminCloudEmail(email?: string | null, emailVerified?: boolean): boolean {
  if (!emailVerified || typeof email !== 'string') return false;
  return email.trim().toLowerCase() === AUTHORIZED_ADMIN_CLOUD_EMAIL;
}

export function isSafeRelativeUploadPath(relPath: string): boolean {
  if (!relPath || typeof relPath !== 'string') return false;
  const normalized = relPath.replace(/\\/g, '/').trim();
  if (!normalized || normalized.startsWith('/') || normalized.includes('\0')) return false;
  const segments = normalized.split('/');
  if (segments.some((seg) => !seg || seg === '.' || seg === '..')) return false;
  if (segments.length > 3) return false;
  return /^[a-zA-Z0-9_.\-/]+$/.test(normalized);
}

export function sanitizeAdminAttachmentId(relativePath: string): string {
  const clean = relativePath
    .replace(/\\/g, '/')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 110);
  return `att_${clean || 'upload'}`;
}

export function isValidAdminCloudDbShape(candidate: unknown): candidate is FamilyFinanceDB {
  if (!candidate || typeof candidate !== 'object') return false;
  const db = candidate as Record<string, any>;
  if (typeof db.version !== 'number') return false;
  if (!Array.isArray(db.bankAccounts)) return false;
  if (!Array.isArray(db.rentalHouses)) return false;
  if (!Array.isArray(db.incomes)) return false;
  if (!Array.isArray(db.expenses)) return false;
  if (!db.settings || typeof db.settings !== 'object') return false;
  return true;
}

export function reconcileAdminSyncDecision(params: {
  serverNeedsHydration: boolean;
  serverSyncRevision: number;
  cloudExists: boolean;
  cloudSyncRevision: number;
}): AdminSyncDecision {
  const { serverNeedsHydration, serverSyncRevision, cloudExists, cloudSyncRevision } = params;

  if (!cloudExists) {
    // CRITICAL ANTI-OVERWRITE GUARD: never push an ephemeral fresh server DB to Firestore
    return serverNeedsHydration ? 'skip_empty' : 'push_server_to_cloud';
  }

  if (serverNeedsHydration) {
    // Ephemeral server restart with empty disk DB -> always restore from cloud
    return 'hydrate_server_from_cloud';
  }

  if (cloudSyncRevision > serverSyncRevision) {
    return 'hydrate_server_from_cloud';
  }

  if (serverSyncRevision > cloudSyncRevision) {
    return 'push_server_to_cloud';
  }

  return 'in_sync';
}

export function mergeUserActivityStores(
  localStore: UserActivityStore,
  incomingStore?: UserActivityStore | null
): UserActivityStore {
  if (!incomingStore || typeof incomingStore !== 'object') {
    return localStore;
  }

  const pickEarlierIso = (a?: string | null, b?: string | null): string | null => {
    if (a && b) return a < b ? a : b;
    return a || b || null;
  };
  const pickLaterIso = (a?: string | null, b?: string | null): string | null => {
    if (a && b) return a > b ? a : b;
    return a || b || null;
  };

  const mergedUsers: UserActivityStore['users'] = { ...(incomingStore.users || {}) };
  for (const [uid, localUser] of Object.entries(localStore.users || {})) {
    const existing = mergedUsers[uid];
    if (!existing) {
      mergedUsers[uid] = { ...localUser };
    } else {
      const earlierReg = pickEarlierIso(existing.registeredAt, localUser.registeredAt) || localUser.registeredAt;
      const earlierRegDate =
        pickEarlierIso(existing.registeredDateIST, localUser.registeredDateIST) ||
        localUser.registeredDateIST;
      mergedUsers[uid] = {
        ...existing,
        userName: localUser.userName || existing.userName,
        email: localUser.email || existing.email,
        loginMethod: localUser.loginMethod || existing.loginMethod,
        registeredAt: earlierReg,
        registeredDateIST: earlierRegDate,
        firstLoginAt: pickEarlierIso(existing.firstLoginAt, localUser.firstLoginAt),
        lastLoginAt: pickLaterIso(existing.lastLoginAt, localUser.lastLoginAt),
        lastActiveAt: pickLaterIso(existing.lastActiveAt, localUser.lastActiveAt),
        totalLogins: Math.max(existing.totalLogins || 0, localUser.totalLogins || 0),
        lastDeviceLabel: localUser.lastDeviceLabel || existing.lastDeviceLabel || null,
      };
    }
  }

  const sessionMap = new Map<string, UserActivityStore['sessions'][number]>();
  for (const s of incomingStore.sessions || []) {
    if (s && s.sessionId) sessionMap.set(s.sessionId, { ...s });
  }
  for (const s of localStore.sessions || []) {
    if (!s || !s.sessionId) continue;
    const prev = sessionMap.get(s.sessionId);
    if (!prev) {
      sessionMap.set(s.sessionId, { ...s });
    } else {
      const laterHeartbeat = pickLaterIso(prev.lastHeartbeatAt, s.lastHeartbeatAt) || s.lastHeartbeatAt;
      const mergedIntervals = mergeIntervalSpans([
        ...(prev.activeIntervals || []),
        ...(s.activeIntervals || []),
      ]);
      const ended = prev.status === 'ended' || s.status === 'ended';
      const timedOut = !ended && (prev.status === 'timed_out' || s.status === 'timed_out');
      sessionMap.set(s.sessionId, {
        ...prev,
        ...s,
        activeSeconds: Math.max(prev.activeSeconds || 0, s.activeSeconds || 0),
        lastHeartbeatAt: laterHeartbeat,
        logoutAt: pickLaterIso(prev.logoutAt, s.logoutAt),
        durationSource:
          prev.durationSource === 'measured' || s.durationSource === 'measured'
            ? 'measured'
            : s.durationSource || prev.durationSource,
        status: ended ? 'ended' : timedOut ? 'timed_out' : s.status || prev.status,
        closeReason: s.closeReason || prev.closeReason || null,
        deviceId: s.deviceId || prev.deviceId || null,
        deviceLabel: s.deviceLabel || prev.deviceLabel || null,
        browserName: s.browserName || prev.browserName || null,
        osName: s.osName || prev.osName || null,
        deviceType: s.deviceType && s.deviceType !== 'Unknown' ? s.deviceType : prev.deviceType || 'Unknown',
        activeIntervals: mergedIntervals.length > 0 ? mergedIntervals : undefined,
      });
    }
  }

  // Compute accurate totalLogins per user from deduplicated sessions as floor
  const sessionCountsByUid = new Map<string, number>();
  for (const sess of sessionMap.values()) {
    sessionCountsByUid.set(sess.uid, (sessionCountsByUid.get(sess.uid) || 0) + 1);
  }
  for (const [uid, count] of sessionCountsByUid.entries()) {
    if (mergedUsers[uid]) {
      mergedUsers[uid].totalLogins = Math.max(mergedUsers[uid].totalLogins || 0, count);
    }
  }

  const mergedSessions = Array.from(sessionMap.values()).sort((a, b) =>
    (b.loginAt || '').localeCompare(a.loginAt || '')
  );

  const localLimits = normalizeUsageLimitConfig(localStore.usageLimits);
  const incomingLimits = normalizeUsageLimitConfig(incomingStore.usageLimits);
  const mergedCustomerLimits = { ...incomingLimits.customerLimits };
  for (const [uid, localOverride] of Object.entries(localLimits.customerLimits)) {
    const prev = mergedCustomerLimits[uid];
    if (!prev) {
      mergedCustomerLimits[uid] = { ...localOverride };
    } else if ((localOverride.updatedAt || '') >= (prev.updatedAt || '')) {
      mergedCustomerLimits[uid] = { ...prev, ...localOverride };
    }
  }
  const hasLocalGlobalLimits =
    localLimits.defaultDailyMinutes !== null ||
    localLimits.defaultWeeklyMinutes !== null ||
    localLimits.defaultMonthlyMinutes !== null;
  const defaults = createDefaultUsageLimitConfig();
  const mergedUsageLimits: UsageLimitConfig = {
    defaultDailyMinutes: hasLocalGlobalLimits
      ? localLimits.defaultDailyMinutes
      : incomingLimits.defaultDailyMinutes ?? defaults.defaultDailyMinutes,
    defaultWeeklyMinutes: hasLocalGlobalLimits
      ? localLimits.defaultWeeklyMinutes
      : incomingLimits.defaultWeeklyMinutes ?? defaults.defaultWeeklyMinutes,
    defaultMonthlyMinutes: hasLocalGlobalLimits
      ? localLimits.defaultMonthlyMinutes
      : incomingLimits.defaultMonthlyMinutes ?? defaults.defaultMonthlyMinutes,
    nearLimitThresholdPercent:
      localLimits.nearLimitThresholdPercent || incomingLimits.nearLimitThresholdPercent,
    customerLimits: mergedCustomerLimits,
  };

  const auditMap = new Map<string, MonitoringAuditEntry>();
  for (const entry of normalizeMonitoringAuditLogs(incomingStore.monitoringAuditLogs)) {
    auditMap.set(entry.id, entry);
  }
  for (const entry of normalizeMonitoringAuditLogs(localStore.monitoringAuditLogs)) {
    auditMap.set(entry.id, entry);
  }
  const mergedAuditLogs = Array.from(auditMap.values())
    .sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''))
    .slice(0, 300);

  return normalizeActivityStore({
    version: 1,
    idleTimeoutMs: localStore.idleTimeoutMs || incomingStore.idleTimeoutMs,
    usageLimits: mergedUsageLimits,
    monitoringAuditLogs: mergedAuditLogs,
    users: mergedUsers,
    sessions: mergedSessions,
  });
}
