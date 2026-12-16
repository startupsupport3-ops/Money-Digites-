import crypto from 'crypto';
import { formatISTDateLabel, getISTDateString } from './dateIST';
import { shiftISTDate } from './dashboardFilters';
import {
  ActivityLoginMethod,
  UserActivityStore,
  createEmptyActivityStore,
  normalizeActivityStore,
  normalizeLoginMethod,
} from './userActivity';
import { mergeUserActivityStores } from '../services/adminCloudHelpers';

export const ADMIN_USAGE_DRIVE_FOLDER_NAME = 'TM Cash Flow Admin';
export const ADMIN_USAGE_LOG_FILE_NAME = 'usage_log.json';
export const ADMIN_USAGE_DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
export const ADMIN_USAGE_SYNC_INTERVAL_MS = 5 * 60 * 1000;
export const MAX_RECENT_USAGE_LOGINS = 5000;

const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_BASE = 'https://www.googleapis.com/upload/drive/v3';
const GOOGLE_TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';

export type AdminUsageDriveAuthMode =
  | 'oauth_refresh_token'
  | 'service_account'
  | 'not_configured';

export interface AdminUsageDriveEnvConfig {
  configured: boolean;
  authMode: AdminUsageDriveAuthMode;
  adminEmail: string | null;
  folderName: string;
  // OAuth refresh token fields (server-only)
  clientId: string;
  clientSecret: string;
  refreshToken: string;
  // Service account fields (server-only)
  serviceAccountEmail: string;
  serviceAccountPrivateKey: string;
  impersonateEmail: string | null;
  missingVariables: string[];
}

export interface UsageLogLoginEvent {
  id: string;
  sessionId: string;
  uid: string;
  email: string | null;
  userName: string;
  loginMethod: ActivityLoginMethod;
  dateIST: string;
  timestamp: string;
  isNewUser: boolean;
  userType: 'new' | 'returning';
  deviceLabel: string | null;
}

export interface UsageLogUserSummary {
  key: string;
  uid: string;
  email: string | null;
  userName: string;
  loginMethod: ActivityLoginMethod;
  firstLoginAt: string;
  lastLoginAt: string;
  totalLogins: number;
}

export interface UsageLogDailyBucket {
  dateIST: string;
  totalLogins: number;
  uniqueUsers: number;
  uniqueKeys: string[];
  newUsersCount: number;
  returningLoginsCount: number;
}

export interface AdminUsageLogDocument {
  version: 1;
  appName: 'TM Cashbook';
  folderName: string;
  adminEmail: string | null;
  startedAt: string;
  updatedAt: string;
  totalLogins: number;
  totalUniqueUsers: number;
  users: Record<string, UsageLogUserSummary>;
  dailyStats: Record<string, UsageLogDailyBucket>;
  recentLogins: UsageLogLoginEvent[];
  activityStoreSnapshot?: UserActivityStore;
}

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

interface ParsedServiceAccountKey {
  clientEmail: string;
  privateKey: string;
}

function parseServiceAccountJsonEnv(raw: string): ParsedServiceAccountKey | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  let candidateJson = trimmed;
  if (!trimmed.startsWith('{')) {
    try {
      const decoded = Buffer.from(trimmed, 'base64').toString('utf-8').trim();
      if (decoded.startsWith('{')) {
        candidateJson = decoded;
      }
    } catch {
      return null;
    }
  }
  try {
    const parsed = JSON.parse(candidateJson) as {
      client_email?: unknown;
      private_key?: unknown;
    };
    const clientEmail = typeof parsed.client_email === 'string' ? parsed.client_email.trim() : '';
    const privateKey =
      typeof parsed.private_key === 'string'
        ? parsed.private_key.replace(/\\n/g, '\n').trim()
        : '';
    if (!clientEmail || !privateKey) return null;
    return { clientEmail, privateKey };
  } catch {
    return null;
  }
}

export function getAdminUsageDriveConfig(
  env: NodeJS.ProcessEnv = process.env
): AdminUsageDriveEnvConfig {
  const adminEmail =
    (env.ADMIN_USAGE_DRIVE_EMAIL || env.ADMIN_DRIVE_EMAIL || '').trim() || null;
  const folderName =
    (env.ADMIN_USAGE_DRIVE_FOLDER || '').trim() || ADMIN_USAGE_DRIVE_FOLDER_NAME;

  const clientId = (env.ADMIN_DRIVE_CLIENT_ID || env.GOOGLE_OAUTH_CLIENT_ID || '').trim();
  const clientSecret = (
    env.ADMIN_DRIVE_CLIENT_SECRET ||
    env.GOOGLE_OAUTH_CLIENT_SECRET ||
    ''
  ).trim();
  const refreshToken = (env.ADMIN_DRIVE_REFRESH_TOKEN || '').trim();

  const parsedJson = parseServiceAccountJsonEnv(env.ADMIN_DRIVE_SERVICE_ACCOUNT_JSON || '');
  const serviceAccountEmail =
    parsedJson?.clientEmail || (env.ADMIN_DRIVE_SERVICE_ACCOUNT_EMAIL || '').trim();
  const serviceAccountPrivateKey =
    parsedJson?.privateKey ||
    (env.ADMIN_DRIVE_SERVICE_ACCOUNT_PRIVATE_KEY || '').replace(/\\n/g, '\n').trim();
  const impersonateEmail = (env.ADMIN_DRIVE_IMPERSONATE_EMAIL || '').trim() || null;

  const hasOAuth = Boolean(clientId && clientSecret && refreshToken);
  const hasServiceAccount = Boolean(serviceAccountEmail && serviceAccountPrivateKey);

  let authMode: AdminUsageDriveAuthMode = 'not_configured';
  if (hasOAuth) {
    authMode = 'oauth_refresh_token';
  } else if (hasServiceAccount) {
    authMode = 'service_account';
  }

  const missingVariables: string[] = [];
  if (!adminEmail) {
    missingVariables.push('ADMIN_USAGE_DRIVE_EMAIL');
  }
  if (!hasOAuth && !hasServiceAccount) {
    if (!clientId) missingVariables.push('GOOGLE_OAUTH_CLIENT_ID (or ADMIN_DRIVE_CLIENT_ID)');
    if (!clientSecret) {
      missingVariables.push('GOOGLE_OAUTH_CLIENT_SECRET (or ADMIN_DRIVE_CLIENT_SECRET)');
    }
    if (!refreshToken) {
      missingVariables.push(
        'ADMIN_DRIVE_REFRESH_TOKEN (or ADMIN_DRIVE_SERVICE_ACCOUNT_JSON)'
      );
    }
  }

  return {
    configured: authMode !== 'not_configured',
    authMode,
    adminEmail,
    folderName,
    clientId,
    clientSecret,
    refreshToken,
    serviceAccountEmail,
    serviceAccountPrivateKey,
    impersonateEmail,
    missingVariables,
  };
}

export function createEmptyAdminUsageLog(
  options?: { adminEmail?: string | null; folderName?: string; nowIso?: string }
): AdminUsageLogDocument {
  const nowIso = options?.nowIso || new Date().toISOString();
  return {
    version: 1,
    appName: 'TM Cashbook',
    folderName: options?.folderName || ADMIN_USAGE_DRIVE_FOLDER_NAME,
    adminEmail: options?.adminEmail ?? null,
    startedAt: nowIso,
    updatedAt: nowIso,
    totalLogins: 0,
    totalUniqueUsers: 0,
    users: {},
    dailyStats: {},
    recentLogins: [],
  };
}

export function normalizeUsageUserKey(email?: string | null, uid?: string | null): string {
  const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (cleanEmail) return `email:${cleanEmail}`;
  const cleanUid = typeof uid === 'string' ? uid.trim() : '';
  return `uid:${cleanUid || 'unknown'}`;
}

export function normalizeAdminUsageLogDocument(raw: unknown): AdminUsageLogDocument {
  const empty = createEmptyAdminUsageLog();
  if (!raw || typeof raw !== 'object') return empty;
  const obj = raw as Record<string, any>;

  const users: Record<string, UsageLogUserSummary> = {};
  if (obj.users && typeof obj.users === 'object') {
    for (const [k, val] of Object.entries(obj.users)) {
      if (!val || typeof val !== 'object') continue;
      const u = val as Record<string, any>;
      const key = typeof u.key === 'string' && u.key.trim() ? u.key.trim() : k;
      const email = typeof u.email === 'string' && u.email.trim() ? u.email.trim() : null;
      const uid = typeof u.uid === 'string' && u.uid.trim() ? u.uid.trim() : key;
      const firstLoginAt =
        typeof u.firstLoginAt === 'string' && u.firstLoginAt
          ? u.firstLoginAt
          : empty.startedAt;
      const lastLoginAt =
        typeof u.lastLoginAt === 'string' && u.lastLoginAt ? u.lastLoginAt : firstLoginAt;
      users[key] = {
        key,
        uid,
        email,
        userName:
          typeof u.userName === 'string' && u.userName.trim()
            ? u.userName.trim()
            : email || uid,
        loginMethod: normalizeLoginMethod(u.loginMethod),
        firstLoginAt,
        lastLoginAt,
        totalLogins: Math.max(1, Math.round(Number(u.totalLogins) || 1)),
      };
    }
  }

  const dailyStats: Record<string, UsageLogDailyBucket> = {};
  if (obj.dailyStats && typeof obj.dailyStats === 'object') {
    for (const [dateKey, val] of Object.entries(obj.dailyStats)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey) || !val || typeof val !== 'object') continue;
      const b = val as Record<string, any>;
      const uniqueKeys = Array.isArray(b.uniqueKeys)
        ? Array.from(
            new Set(
              b.uniqueKeys.filter((item): item is string => typeof item === 'string' && item.length > 0)
            )
          )
        : [];
      const uniqueUsers = Math.max(
        uniqueKeys.length,
        Math.max(0, Math.round(Number(b.uniqueUsers) || 0))
      );
      dailyStats[dateKey] = {
        dateIST: dateKey,
        totalLogins: Math.max(0, Math.round(Number(b.totalLogins) || 0)),
        uniqueUsers,
        uniqueKeys,
        newUsersCount: Math.max(0, Math.round(Number(b.newUsersCount) || 0)),
        returningLoginsCount: Math.max(0, Math.round(Number(b.returningLoginsCount) || 0)),
      };
    }
  }

  const recentLogins: UsageLogLoginEvent[] = [];
  const seenSessions = new Set<string>();
  if (Array.isArray(obj.recentLogins)) {
    for (const rawEv of obj.recentLogins) {
      if (!rawEv || typeof rawEv !== 'object') continue;
      const ev = rawEv as Record<string, any>;
      const sessionId =
        typeof ev.sessionId === 'string' && ev.sessionId.trim()
          ? ev.sessionId.trim()
          : typeof ev.id === 'string' && ev.id.trim()
            ? ev.id.trim()
            : '';
      if (!sessionId || seenSessions.has(sessionId)) continue;
      seenSessions.add(sessionId);
      const timestamp =
        typeof ev.timestamp === 'string' && ev.timestamp ? ev.timestamp : empty.updatedAt;
      const dateIST =
        typeof ev.dateIST === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(ev.dateIST)
          ? ev.dateIST
          : getISTDateString(new Date(Date.parse(timestamp) || Date.now()));
      const isNewUser = Boolean(ev.isNewUser === true || ev.userType === 'new');
      const email = typeof ev.email === 'string' && ev.email.trim() ? ev.email.trim() : null;
      const uid = typeof ev.uid === 'string' && ev.uid.trim() ? ev.uid.trim() : 'unknown';
      recentLogins.push({
        id: typeof ev.id === 'string' && ev.id.trim() ? ev.id.trim() : `login_${sessionId}`,
        sessionId,
        uid,
        email,
        userName:
          typeof ev.userName === 'string' && ev.userName.trim()
            ? ev.userName.trim()
            : email || uid,
        loginMethod: normalizeLoginMethod(ev.loginMethod),
        dateIST,
        timestamp,
        isNewUser,
        userType: isNewUser ? 'new' : 'returning',
        deviceLabel:
          typeof ev.deviceLabel === 'string' && ev.deviceLabel.trim()
            ? ev.deviceLabel.trim()
            : null,
      });
    }
  }
  recentLogins.sort((a, b) => (Date.parse(b.timestamp) || 0) - (Date.parse(a.timestamp) || 0));

  const totalUniqueUsers = Math.max(
    Object.keys(users).length,
    Math.max(0, Math.round(Number(obj.totalUniqueUsers) || 0))
  );
  const dailyLoginSum = Object.values(dailyStats).reduce((acc, b) => acc + b.totalLogins, 0);
  const totalLogins = Math.max(
    recentLogins.length,
    dailyLoginSum,
    Math.max(0, Math.round(Number(obj.totalLogins) || 0))
  );

  const normalized: AdminUsageLogDocument = {
    version: 1,
    appName: 'TM Cashbook',
    folderName:
      typeof obj.folderName === 'string' && obj.folderName.trim()
        ? obj.folderName.trim()
        : ADMIN_USAGE_DRIVE_FOLDER_NAME,
    adminEmail:
      typeof obj.adminEmail === 'string' && obj.adminEmail.trim()
        ? obj.adminEmail.trim()
        : null,
    startedAt: typeof obj.startedAt === 'string' && obj.startedAt ? obj.startedAt : empty.startedAt,
    updatedAt: typeof obj.updatedAt === 'string' && obj.updatedAt ? obj.updatedAt : empty.updatedAt,
    totalLogins,
    totalUniqueUsers,
    users,
    dailyStats,
    recentLogins: recentLogins.slice(0, MAX_RECENT_USAGE_LOGINS),
  };

  if (obj.activityStoreSnapshot && typeof obj.activityStoreSnapshot === 'object') {
    normalized.activityStoreSnapshot = normalizeActivityStore(obj.activityStoreSnapshot);
  }

  return normalized;
}

export function hasUserLoggedInBefore(
  doc: AdminUsageLogDocument,
  params: { uid: string; email?: string | null },
  activityStore?: UserActivityStore | null
): boolean {
  const key = normalizeUsageUserKey(params.email, params.uid);
  if (doc.users[key] && doc.users[key].totalLogins > 0) {
    return true;
  }
  if (
    Object.values(doc.users).some(
      (u) =>
        u.totalLogins > 0 &&
        (u.uid === params.uid ||
          (params.email &&
            u.email &&
            u.email.trim().toLowerCase() === params.email.trim().toLowerCase()))
    )
  ) {
    return true;
  }
  if (activityStore?.users) {
    const existing = activityStore.users[params.uid];
    if (existing && (existing.totalLogins > 0 || Boolean(existing.firstLoginAt))) {
      return true;
    }
    if (params.email) {
      const targetEmail = params.email.trim().toLowerCase();
      for (const u of Object.values(activityStore.users)) {
        if (
          u.email &&
          u.email.trim().toLowerCase() === targetEmail &&
          (u.totalLogins > 0 || Boolean(u.firstLoginAt))
        ) {
          return true;
        }
      }
    }
  }
  return false;
}

export function recordLoginIntoUsageLog(
  doc: AdminUsageLogDocument,
  params: {
    sessionId: string;
    uid: string;
    email?: string | null;
    userName?: string | null;
    loginMethod: ActivityLoginMethod;
    deviceLabel?: string | null;
    knownReturningUser?: boolean;
    nowMs?: number;
  }
): { doc: AdminUsageLogDocument; event: UsageLogLoginEvent; deduplicated: boolean } {
  const existing = doc.recentLogins.find((ev) => ev.sessionId === params.sessionId);
  if (existing) {
    return { doc, event: existing, deduplicated: true };
  }

  const nowMs = params.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const dateIST = getISTDateString(new Date(nowMs));
  const cleanEmail = typeof params.email === 'string' && params.email.trim() ? params.email.trim() : null;
  const cleanName =
    typeof params.userName === 'string' && params.userName.trim()
      ? params.userName.trim()
      : cleanEmail || params.uid;
  const key = normalizeUsageUserKey(cleanEmail, params.uid);
  const method = normalizeLoginMethod(params.loginMethod);

  const alreadyKnown =
    Boolean(params.knownReturningUser) || hasUserLoggedInBefore(doc, { uid: params.uid, email: cleanEmail });
  const isNewUser = !alreadyKnown;
  const userType: 'new' | 'returning' = isNewUser ? 'new' : 'returning';

  const prevUser = doc.users[key];
  if (!prevUser) {
    doc.users[key] = {
      key,
      uid: params.uid,
      email: cleanEmail,
      userName: cleanName,
      loginMethod: method,
      firstLoginAt: nowIso,
      lastLoginAt: nowIso,
      totalLogins: 1,
    };
  } else {
    prevUser.uid = params.uid || prevUser.uid;
    prevUser.email = cleanEmail || prevUser.email;
    prevUser.userName = params.userName?.trim() ? cleanName : prevUser.userName;
    prevUser.loginMethod = method;
    if (!prevUser.firstLoginAt || nowIso < prevUser.firstLoginAt) {
      prevUser.firstLoginAt = nowIso;
    }
    if (!prevUser.lastLoginAt || nowIso > prevUser.lastLoginAt) {
      prevUser.lastLoginAt = nowIso;
    }
    prevUser.totalLogins += 1;
  }

  let dayBucket = doc.dailyStats[dateIST];
  if (!dayBucket) {
    dayBucket = {
      dateIST,
      totalLogins: 0,
      uniqueUsers: 0,
      uniqueKeys: [],
      newUsersCount: 0,
      returningLoginsCount: 0,
    };
    doc.dailyStats[dateIST] = dayBucket;
  }
  dayBucket.totalLogins += 1;
  if (!dayBucket.uniqueKeys.includes(key)) {
    dayBucket.uniqueKeys.push(key);
  }
  dayBucket.uniqueUsers = Math.max(dayBucket.uniqueUsers, dayBucket.uniqueKeys.length);
  if (isNewUser) {
    dayBucket.newUsersCount += 1;
  } else {
    dayBucket.returningLoginsCount += 1;
  }

  const event: UsageLogLoginEvent = {
    id: `login_${params.sessionId}`,
    sessionId: params.sessionId,
    uid: params.uid,
    email: cleanEmail,
    userName: cleanName,
    loginMethod: method,
    dateIST,
    timestamp: nowIso,
    isNewUser,
    userType,
    deviceLabel:
      typeof params.deviceLabel === 'string' && params.deviceLabel.trim()
        ? params.deviceLabel.trim()
        : null,
  };

  doc.recentLogins = [event, ...doc.recentLogins]
    .sort((a, b) => (Date.parse(b.timestamp) || 0) - (Date.parse(a.timestamp) || 0))
    .slice(0, MAX_RECENT_USAGE_LOGINS);

  doc.totalLogins += 1;
  doc.totalUniqueUsers = Object.keys(doc.users).length;
  doc.updatedAt = nowIso;

  return { doc, event, deduplicated: false };
}

export function backfillUsageLogFromActivityStore(
  doc: AdminUsageLogDocument,
  activityStore: UserActivityStore
): boolean {
  let added = false;
  const sortedSessions = [...(activityStore.sessions || [])].sort(
    (a, b) => (Date.parse(a.loginAt) || 0) - (Date.parse(b.loginAt) || 0)
  );
  for (const s of sortedSessions) {
    if (!s || !s.sessionId) continue;
    const alreadyExists = doc.recentLogins.some((ev) => ev.sessionId === s.sessionId);
    if (alreadyExists) continue;
    const uRec = activityStore.users[s.uid];
    const ms = Date.parse(s.loginAt) || Date.now();
    const res = recordLoginIntoUsageLog(doc, {
      sessionId: s.sessionId,
      uid: s.uid,
      email: s.email || uRec?.email || null,
      userName: s.userName || uRec?.userName || null,
      loginMethod: s.loginMethod,
      deviceLabel: s.deviceLabel || null,
      nowMs: ms,
    });
    if (!res.deduplicated) {
      added = true;
    }
  }
  return added;
}

export function mergeAdminUsageLogDocuments(
  current: AdminUsageLogDocument,
  incoming?: AdminUsageLogDocument | null
): AdminUsageLogDocument {
  if (!incoming || typeof incoming !== 'object') return current;

  const pickEarlier = (a?: string, b?: string): string => {
    if (a && b) return a < b ? a : b;
    return a || b || new Date().toISOString();
  };
  const pickLater = (a?: string, b?: string): string => {
    if (a && b) return a > b ? a : b;
    return a || b || new Date().toISOString();
  };

  const mergedEventsMap = new Map<string, UsageLogLoginEvent>();
  for (const ev of incoming.recentLogins || []) {
    if (ev?.sessionId) mergedEventsMap.set(ev.sessionId, { ...ev });
  }
  for (const ev of current.recentLogins || []) {
    if (ev?.sessionId && !mergedEventsMap.has(ev.sessionId)) {
      mergedEventsMap.set(ev.sessionId, { ...ev });
    }
  }

  const mergedUsers: Record<string, UsageLogUserSummary> = {};
  const allUserKeys = new Set([
    ...Object.keys(incoming.users || {}),
    ...Object.keys(current.users || {}),
  ]);
  for (const key of allUserKeys) {
    const a = incoming.users[key];
    const b = current.users[key];
    if (a && !b) {
      mergedUsers[key] = { ...a };
    } else if (b && !a) {
      mergedUsers[key] = { ...b };
    } else if (a && b) {
      mergedUsers[key] = {
        key,
        uid: b.uid || a.uid,
        email: b.email || a.email,
        userName: b.userName || a.userName,
        loginMethod: b.loginMethod || a.loginMethod,
        firstLoginAt: pickEarlier(a.firstLoginAt, b.firstLoginAt),
        lastLoginAt: pickLater(a.lastLoginAt, b.lastLoginAt),
        totalLogins: Math.max(a.totalLogins || 0, b.totalLogins || 0),
      };
    }
  }

  // Merge daily stats while preserving events added to current after startup
  const mergedDaily: Record<string, UsageLogDailyBucket> = {};
  for (const [dateKey, bucket] of Object.entries(incoming.dailyStats || {})) {
    mergedDaily[dateKey] = {
      ...bucket,
      uniqueKeys: [...(bucket.uniqueKeys || [])],
    };
  }
  const incomingSessionSet = new Set((incoming.recentLogins || []).map((e) => e.sessionId));
  let extraCurrentLogins = 0;
  for (const ev of current.recentLogins || []) {
    if (!ev?.sessionId || incomingSessionSet.has(ev.sessionId)) continue;
    extraCurrentLogins += 1;
    const key = normalizeUsageUserKey(ev.email, ev.uid);
    if (!mergedDaily[ev.dateIST]) {
      mergedDaily[ev.dateIST] = {
        dateIST: ev.dateIST,
        totalLogins: 0,
        uniqueUsers: 0,
        uniqueKeys: [],
        newUsersCount: 0,
        returningLoginsCount: 0,
      };
    }
    const b = mergedDaily[ev.dateIST];
    b.totalLogins += 1;
    if (!b.uniqueKeys.includes(key)) {
      b.uniqueKeys.push(key);
    }
    b.uniqueUsers = Math.max(b.uniqueUsers, b.uniqueKeys.length);
    if (ev.isNewUser) b.newUsersCount += 1;
    else b.returningLoginsCount += 1;

    if (mergedUsers[key]) {
      mergedUsers[key].totalLogins += 1;
      if (ev.timestamp > mergedUsers[key].lastLoginAt) {
        mergedUsers[key].lastLoginAt = ev.timestamp;
      }
    }
  }
  // Ensure any purely historical dailyStats in `current` not in `incoming` also carry over
  for (const [dateKey, curBucket] of Object.entries(current.dailyStats || {})) {
    if (!mergedDaily[dateKey]) {
      mergedDaily[dateKey] = {
        ...curBucket,
        uniqueKeys: [...(curBucket.uniqueKeys || [])],
      };
    } else {
      const target = mergedDaily[dateKey];
      for (const uk of curBucket.uniqueKeys || []) {
        if (!target.uniqueKeys.includes(uk)) target.uniqueKeys.push(uk);
      }
      target.totalLogins = Math.max(target.totalLogins, curBucket.totalLogins);
      target.uniqueUsers = Math.max(target.uniqueUsers, target.uniqueKeys.length, curBucket.uniqueUsers);
      target.newUsersCount = Math.max(target.newUsersCount, curBucket.newUsersCount);
      target.returningLoginsCount = Math.max(
        target.returningLoginsCount,
        curBucket.returningLoginsCount
      );
    }
  }

  const mergedEvents = Array.from(mergedEventsMap.values())
    .sort((a, b) => (Date.parse(b.timestamp) || 0) - (Date.parse(a.timestamp) || 0))
    .slice(0, MAX_RECENT_USAGE_LOGINS);

  const dailyLoginSum = Object.values(mergedDaily).reduce((acc, b) => acc + b.totalLogins, 0);
  const totalLogins = Math.max(
    (incoming.totalLogins || 0) + extraCurrentLogins,
    current.totalLogins || 0,
    dailyLoginSum,
    mergedEvents.length
  );

  const mergedSnapshot =
    incoming.activityStoreSnapshot && current.activityStoreSnapshot
      ? mergeUserActivityStores(current.activityStoreSnapshot, incoming.activityStoreSnapshot)
      : incoming.activityStoreSnapshot || current.activityStoreSnapshot;

  return {
    version: 1,
    appName: 'TM Cashbook',
    folderName: incoming.folderName || current.folderName || ADMIN_USAGE_DRIVE_FOLDER_NAME,
    adminEmail: current.adminEmail || incoming.adminEmail || null,
    startedAt: pickEarlier(incoming.startedAt, current.startedAt),
    updatedAt: pickLater(incoming.updatedAt, current.updatedAt),
    totalLogins,
    totalUniqueUsers: Object.keys(mergedUsers).length,
    users: mergedUsers,
    dailyStats: mergedDaily,
    recentLogins: mergedEvents,
    ...(mergedSnapshot ? { activityStoreSnapshot: mergedSnapshot } : {}),
  };
}

export function computeAdminUsageLiveSummary(
  doc: AdminUsageLogDocument,
  driveSync: AdminUsageDriveSyncStatus,
  nowMs: number = Date.now(),
  recentLimit: number = 100
): AdminUsageLiveSummaryResponse {
  const todayIST = getISTDateString(new Date(nowMs));
  const todayBucket = doc.dailyStats[todayIST];

  const last30DaysDailyActiveUsers: AdminUsageDailyActivePoint[] = [];
  for (let offset = -29; offset <= 0; offset += 1) {
    const dateIST = shiftISTDate(todayIST, offset);
    const bucket = doc.dailyStats[dateIST];
    last30DaysDailyActiveUsers.push({
      dateIST,
      label: formatISTDateLabel(dateIST).replace(/, \d{4}$/, ''),
      activeUsers: bucket ? Math.max(bucket.uniqueUsers, bucket.uniqueKeys.length) : 0,
      totalLogins: bucket ? bucket.totalLogins : 0,
      newUsers: bucket ? bucket.newUsersCount : 0,
      returningLogins: bucket ? bucket.returningLoginsCount : 0,
    });
  }

  return {
    generatedAt: new Date(nowMs).toISOString(),
    todayDateIST: todayIST,
    totalLoginsSinceStart: doc.totalLogins,
    totalUniqueUsers: Math.max(doc.totalUniqueUsers, Object.keys(doc.users).length),
    loginsToday: todayBucket ? todayBucket.totalLogins : 0,
    uniqueUsersToday: todayBucket
      ? Math.max(todayBucket.uniqueUsers, todayBucket.uniqueKeys.length)
      : 0,
    newUsersToday: todayBucket ? todayBucket.newUsersCount : 0,
    returningLoginsToday: todayBucket ? todayBucket.returningLoginsCount : 0,
    last30DaysDailyActiveUsers,
    recentLogins: doc.recentLogins.slice(0, Math.max(1, Math.min(500, recentLimit))),
    driveSync: { ...driveSync },
  };
}

// --- SERVER-SIDE GOOGLE DRIVE CREDENTIALS & API HELPERS (drive.file scope) ---

function escapeDriveQueryValue(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function createServiceAccountJwtAssertion(params: {
  clientEmail: string;
  privateKey: string;
  scope: string;
  impersonateEmail?: string | null;
  nowSec?: number;
}): string {
  const iat = params.nowSec ?? Math.floor(Date.now() / 1000);
  const exp = iat + 3600;
  const headerB64 = Buffer.from(
    JSON.stringify({ alg: 'RS256', typ: 'JWT' }),
    'utf-8'
  ).toString('base64url');
  const claimSet: Record<string, any> = {
    iss: params.clientEmail,
    scope: params.scope,
    aud: GOOGLE_TOKEN_ENDPOINT,
    iat,
    exp,
  };
  if (params.impersonateEmail) {
    claimSet.sub = params.impersonateEmail;
  }
  const payloadB64 = Buffer.from(JSON.stringify(claimSet), 'utf-8').toString('base64url');
  const signingInput = `${headerB64}.${payloadB64}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(signingInput);
  signer.end();
  const signatureB64 = signer.sign(params.privateKey).toString('base64url');
  return `${signingInput}.${signatureB64}`;
}

export async function mintAdminUsageDriveAccessToken(params: {
  config: AdminUsageDriveEnvConfig;
  fetchImpl?: typeof fetch;
  nowSec?: number;
}): Promise<{ accessToken: string; expiresInSec: number }> {
  const { config, fetchImpl = fetch } = params;
  if (!config.configured) {
    throw new Error(
      `Admin Google Drive credentials are not configured (${config.missingVariables.join(', ')}).`
    );
  }

  let body: URLSearchParams;
  if (config.authMode === 'oauth_refresh_token') {
    body = new URLSearchParams({
      grant_type: 'refresh_token',
      client_id: config.clientId,
      client_secret: config.clientSecret,
      refresh_token: config.refreshToken,
    });
  } else {
    const assertion = createServiceAccountJwtAssertion({
      clientEmail: config.serviceAccountEmail,
      privateKey: config.serviceAccountPrivateKey,
      scope: ADMIN_USAGE_DRIVE_SCOPE,
      impersonateEmail: config.impersonateEmail,
      nowSec: params.nowSec,
    });
    body = new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    });
  }

  const res = await fetchImpl(GOOGLE_TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  const json = (await res.json().catch(() => ({}))) as Record<string, any>;
  if (!res.ok || typeof json.access_token !== 'string' || !json.access_token) {
    const desc = json.error_description || json.error || `HTTP ${res.status}`;
    throw new Error(`Admin Drive OAuth token error: ${desc}`);
  }
  return {
    accessToken: json.access_token,
    expiresInSec: Math.max(60, Number(json.expires_in) || 3600),
  };
}

export async function findOrCreateAdminUsageDriveFolder(params: {
  accessToken: string;
  folderName?: string;
  fetchImpl?: typeof fetch;
}): Promise<{ folderId: string; folderName: string }> {
  const f = params.fetchImpl || fetch;
  const folderName = (params.folderName || ADMIN_USAGE_DRIVE_FOLDER_NAME).trim();
  const q = encodeURIComponent(
    `name = '${escapeDriveQueryValue(folderName)}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`
  );
  const searchRes = await f(
    `${DRIVE_API_BASE}/files?q=${q}&spaces=drive&fields=files(id,name)&pageSize=10`,
    {
      method: 'GET',
      headers: { Authorization: `Bearer ${params.accessToken}` },
    }
  );
  if (!searchRes.ok) {
    const text = await searchRes.text().catch(() => '');
    throw new Error(
      `Unable to search "${folderName}" folder on Google Drive (${searchRes.status}): ${text.slice(0, 200)}`
    );
  }
  const searchData = (await searchRes.json()) as { files?: Array<{ id?: string; name?: string }> };
  const existing = (searchData.files || []).find((entry) => Boolean(entry.id));
  if (existing?.id) {
    return { folderId: existing.id, folderName: existing.name || folderName };
  }

  const createRes = await f(`${DRIVE_API_BASE}/files?fields=id,name`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${params.accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: folderName,
      mimeType: 'application/vnd.google-apps.folder',
      description: 'TM Cashbook Admin Usage Tracking Logs (separate from customer backups)',
    }),
  });
  if (!createRes.ok) {
    const text = await createRes.text().catch(() => '');
    throw new Error(
      `Failed to create "${folderName}" folder on Google Drive (${createRes.status}): ${text.slice(0, 200)}`
    );
  }
  const created = (await createRes.json()) as { id: string; name?: string };
  return { folderId: created.id, folderName: created.name || folderName };
}

export async function findUsageLogFileInDriveFolder(params: {
  accessToken: string;
  folderId: string;
  fileName?: string;
  fetchImpl?: typeof fetch;
}): Promise<{ fileId: string; name: string; modifiedTime?: string } | null> {
  const f = params.fetchImpl || fetch;
  const fileName = (params.fileName || ADMIN_USAGE_LOG_FILE_NAME).trim();
  const q = encodeURIComponent(
    `name = '${escapeDriveQueryValue(fileName)}' and '${escapeDriveQueryValue(params.folderId)}' in parents and trashed = false`
  );
  const res = await f(
    `${DRIVE_API_BASE}/files?q=${q}&spaces=drive&orderBy=modifiedTime desc&fields=files(id,name,modifiedTime)&pageSize=5`,
    {
      method: 'GET',
      headers: { Authorization: `Bearer ${params.accessToken}` },
    }
  );
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(
      `Unable to search "${fileName}" in Google Drive (${res.status}): ${text.slice(0, 200)}`
    );
  }
  const json = (await res.json()) as {
    files?: Array<{ id?: string; name?: string; modifiedTime?: string }>;
  };
  const first = (json.files || []).find((entry) => Boolean(entry.id));
  if (!first?.id) return null;
  return {
    fileId: first.id,
    name: first.name || fileName,
    modifiedTime: first.modifiedTime,
  };
}

export async function downloadUsageLogFromDrive(params: {
  accessToken: string;
  fileId: string;
  fetchImpl?: typeof fetch;
}): Promise<AdminUsageLogDocument> {
  const f = params.fetchImpl || fetch;
  const res = await f(
    `${DRIVE_API_BASE}/files/${encodeURIComponent(params.fileId)}?alt=media`,
    {
      method: 'GET',
      headers: { Authorization: `Bearer ${params.accessToken}` },
    }
  );
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(
      `Failed to read usage_log.json from Google Drive (${res.status}): ${text.slice(0, 200)}`
    );
  }
  const raw = await res.json();
  return normalizeAdminUsageLogDocument(raw);
}

export async function upsertUsageLogFileToDrive(params: {
  accessToken: string;
  folderId: string;
  existingFileId?: string | null;
  fileName?: string;
  document: AdminUsageLogDocument;
  fetchImpl?: typeof fetch;
}): Promise<{ fileId: string; name: string; modifiedTime?: string }> {
  const f = params.fetchImpl || fetch;
  const fileName = (params.fileName || ADMIN_USAGE_LOG_FILE_NAME).trim();
  const payloadBuffer = Buffer.from(JSON.stringify(params.document, null, 2), 'utf-8');
  const boundary = `tm_admin_usage_${crypto.randomBytes(12).toString('hex')}`;

  const buildMultipartBody = (includeParents: boolean) => {
    const metadata: Record<string, any> = {
      name: fileName,
      mimeType: 'application/json',
      appProperties: {
        tmCashbookApp: 'TMCashbook',
        tmCashbookRole: 'admin_usage_log',
      },
    };
    if (includeParents) {
      metadata.parents = [params.folderId];
    }
    const preamble = Buffer.from(
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n` +
        `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n`,
      'utf-8'
    );
    const epilogue = Buffer.from(`\r\n--${boundary}--`, 'utf-8');
    return Buffer.concat([preamble, payloadBuffer, epilogue]);
  };

  if (params.existingFileId) {
    const body = buildMultipartBody(false);
    const patchRes = await f(
      `${DRIVE_UPLOAD_BASE}/files/${encodeURIComponent(params.existingFileId)}?uploadType=multipart&fields=id,name,modifiedTime`,
      {
        method: 'PATCH',
        headers: {
          Authorization: `Bearer ${params.accessToken}`,
          'Content-Type': `multipart/related; boundary=${boundary}`,
          'Content-Length': String(body.length),
        },
        body,
      }
    );
    if (patchRes.ok) {
      const updated = (await patchRes.json()) as {
        id: string;
        name?: string;
        modifiedTime?: string;
      };
      return {
        fileId: updated.id,
        name: updated.name || fileName,
        modifiedTime: updated.modifiedTime,
      };
    }
    if (patchRes.status !== 404) {
      const text = await patchRes.text().catch(() => '');
      throw new Error(
        `Failed to update usage_log.json on Google Drive (${patchRes.status}): ${text.slice(0, 200)}`
      );
    }
  }

  const createBody = buildMultipartBody(true);
  const createRes = await f(
    `${DRIVE_UPLOAD_BASE}/files?uploadType=multipart&fields=id,name,modifiedTime`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${params.accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
        'Content-Length': String(createBody.length),
      },
      body: createBody,
    }
  );
  if (!createRes.ok) {
    const text = await createRes.text().catch(() => '');
    throw new Error(
      `Failed to create usage_log.json on Google Drive (${createRes.status}): ${text.slice(0, 200)}`
    );
  }
  const created = (await createRes.json()) as {
    id: string;
    name?: string;
    modifiedTime?: string;
  };
  return {
    fileId: created.id,
    name: created.name || fileName,
    modifiedTime: created.modifiedTime,
  };
}

// --- STATEFUL SERVER MANAGER ---

export interface AdminUsageTrackerManager {
  getDocument: () => AdminUsageLogDocument;
  getSyncStatus: () => AdminUsageDriveSyncStatus;
  getLiveSummary: (recentLimit?: number, nowMs?: number) => AdminUsageLiveSummaryResponse;
  restoreFromDriveOnStartup: () => Promise<{ restored: boolean; error?: string }>;
  recordLogin: (params: {
    sessionId: string;
    uid: string;
    email?: string | null;
    userName?: string | null;
    loginMethod: ActivityLoginMethod;
    deviceLabel?: string | null;
    knownReturningUser?: boolean;
    nowMs?: number;
  }) => { event: UsageLogLoginEvent; deduplicated: boolean };
  syncNow: (
    reason?: 'login' | 'scheduled' | 'manual' | 'startup_backfill'
  ) => Promise<{ ok: boolean; error?: string; status: AdminUsageDriveSyncStatus }>;
  startScheduler: () => NodeJS.Timeout | null;
}

export function createAdminUsageTrackerManager(options: {
  getActivityStore: () => UserActivityStore;
  applyMergedActivityStore?: (merged: UserActivityStore) => void;
  env?: NodeJS.ProcessEnv;
  fetchImpl?: typeof fetch;
  intervalMs?: number;
}): AdminUsageTrackerManager {
  const fetchImpl = options.fetchImpl || fetch;
  const intervalMs = options.intervalMs ?? ADMIN_USAGE_SYNC_INTERVAL_MS;
  const initialConfig = getAdminUsageDriveConfig(options.env);

  let usageDoc = createEmptyAdminUsageLog({
    adminEmail: initialConfig.adminEmail,
    folderName: initialConfig.folderName,
  });

  // Backfill if memory/cache already held pre-existing sessions
  backfillUsageLogFromActivityStore(usageDoc, options.getActivityStore());

  let cachedToken: { accessToken: string; expiresAtMs: number } | null = null;
  let verifiedDriveEmail: string | null = null;
  let driveFolderId: string | null = null;
  let driveFileId: string | null = null;
  let startupRestored = false;
  let startupRestoredAt: string | null = null;
  let startupRestoreMessage: string | null = null;
  let lastSavedAt: string | null = null;
  let lastSaveReason: AdminUsageDriveSyncStatus['lastSaveReason'] = null;
  let lastError: string | null = null;
  let saveCount = 0;
  let nextScheduledSaveAt: string | null = null;

  let activeSyncPromise: Promise<{ ok: boolean; error?: string; status: AdminUsageDriveSyncStatus }> | null =
    null;
  let pendingResyncReason: AdminUsageDriveSyncStatus['lastSaveReason'] | null = null;

  const getConfig = () => getAdminUsageDriveConfig(options.env);

  const getAccessToken = async (cfg: AdminUsageDriveEnvConfig): Promise<string> => {
    const nowMs = Date.now();
    if (cachedToken && cachedToken.expiresAtMs > nowMs + 90_000) {
      return cachedToken.accessToken;
    }
    const minted = await mintAdminUsageDriveAccessToken({
      config: cfg,
      fetchImpl,
    });
    cachedToken = {
      accessToken: minted.accessToken,
      expiresAtMs: nowMs + minted.expiresInSec * 1000,
    };
    return minted.accessToken;
  };

  const getSyncStatus = (): AdminUsageDriveSyncStatus => {
    const cfg = getConfig();
    return {
      configured: cfg.configured,
      authMode: cfg.authMode,
      adminEmail: cfg.adminEmail,
      verifiedDriveEmail,
      folderName: cfg.folderName,
      fileName: ADMIN_USAGE_LOG_FILE_NAME,
      driveFolderId,
      driveFileId,
      startupRestored,
      startupRestoredAt,
      startupRestoreMessage,
      lastSavedAt,
      lastSaveReason,
      lastError,
      saveCount,
      syncInProgress: Boolean(activeSyncPromise),
      intervalMinutes: Math.max(1, Math.round(intervalMs / 60_000)),
      nextScheduledSaveAt,
      storageMode: 'google_drive_primary',
    };
  };

  const ensureFolderAndDiscoverEmail = async (
    accessToken: string,
    cfg: AdminUsageDriveEnvConfig
  ): Promise<string> => {
    if (!verifiedDriveEmail) {
      try {
        const aboutRes = await fetchImpl(
          `${DRIVE_API_BASE}/about?fields=user(emailAddress)`,
          {
            method: 'GET',
            headers: { Authorization: `Bearer ${accessToken}` },
          }
        );
        if (aboutRes.ok) {
          const aboutJson = (await aboutRes.json().catch(() => ({}))) as {
            user?: { emailAddress?: string };
          };
          if (aboutJson?.user?.emailAddress) {
            verifiedDriveEmail = aboutJson.user.emailAddress.trim();
            if (!usageDoc.adminEmail) {
              usageDoc.adminEmail = cfg.adminEmail || verifiedDriveEmail;
            }
          }
        }
      } catch {
        // Optional discovery; non-fatal if /about is unavailable under narrowed scope
      }
    }
    if (!driveFolderId) {
      const folder = await findOrCreateAdminUsageDriveFolder({
        accessToken,
        folderName: cfg.folderName,
        fetchImpl,
      });
      driveFolderId = folder.folderId;
    }
    return driveFolderId;
  };

  const restoreFromDriveOnStartup = async (): Promise<{ restored: boolean; error?: string }> => {
    const cfg = getConfig();
    if (!cfg.configured) {
      startupRestoreMessage =
        'Admin Google Drive credentials not set yet; running in-memory until configured.';
      return { restored: false, error: startupRestoreMessage };
    }

    try {
      const accessToken = await getAccessToken(cfg);
      const folderId = await ensureFolderAndDiscoverEmail(accessToken, cfg);
      const foundFile = await findUsageLogFileInDriveFolder({
        accessToken,
        folderId,
        fileName: ADMIN_USAGE_LOG_FILE_NAME,
        fetchImpl,
      });

      if (!foundFile) {
        startupRestored = true;
        startupRestoredAt = new Date().toISOString();
        startupRestoreMessage = `Initialized "${cfg.folderName}" folder; ${ADMIN_USAGE_LOG_FILE_NAME} will be created on first save.`;
        if (usageDoc.totalLogins > 0) {
          await syncNow('startup_backfill');
        }
        return { restored: true };
      }

      driveFileId = foundFile.fileId;
      const remoteDoc = await downloadUsageLogFromDrive({
        accessToken,
        fileId: foundFile.fileId,
        fetchImpl,
      });

      // Hydrate UserActivityStore cleanly from Drive snapshot before continuing
      if (remoteDoc.activityStoreSnapshot && options.applyMergedActivityStore) {
        const mergedActivity = mergeUserActivityStores(
          options.getActivityStore(),
          remoteDoc.activityStoreSnapshot
        );
        options.applyMergedActivityStore(mergedActivity);
      }

      usageDoc = mergeAdminUsageLogDocuments(usageDoc, remoteDoc);
      backfillUsageLogFromActivityStore(usageDoc, options.getActivityStore());

      startupRestored = true;
      startupRestoredAt = new Date().toISOString();
      lastError = null;
      startupRestoreMessage = `Restored ${usageDoc.totalLogins} login(s) and ${usageDoc.totalUniqueUsers} unique user(s) from Google Drive.`;
      return { restored: true };
    } catch (err: any) {
      const msg = err?.message || 'Failed to restore usage_log.json from Google Drive.';
      lastError = msg;
      startupRestoreMessage = msg;
      console.error('[Admin Usage Drive] Startup restore warning:', msg);
      return { restored: false, error: msg };
    }
  };

  const executeUpload = async (
    reason: NonNullable<AdminUsageDriveSyncStatus['lastSaveReason']>
  ): Promise<{ ok: boolean; error?: string; status: AdminUsageDriveSyncStatus }> => {
    const cfg = getConfig();
    if (!cfg.configured) {
      const msg = `Admin Google Drive is not configured (${cfg.missingVariables.join(', ')}).`;
      return { ok: false, error: msg, status: getSyncStatus() };
    }

    try {
      const accessToken = await getAccessToken(cfg);
      const folderId = await ensureFolderAndDiscoverEmail(accessToken, cfg);
      if (!driveFileId) {
        const existingFile = await findUsageLogFileInDriveFolder({
          accessToken,
          folderId,
          fileName: ADMIN_USAGE_LOG_FILE_NAME,
          fetchImpl,
        });
        if (existingFile) {
          driveFileId = existingFile.fileId;
          // Guard against overwriting remote data if startup restore had temporarily failed offline
          if (!startupRestored) {
            const remoteDoc = await downloadUsageLogFromDrive({
              accessToken,
              fileId: existingFile.fileId,
              fetchImpl,
            });
            if (remoteDoc.activityStoreSnapshot && options.applyMergedActivityStore) {
              options.applyMergedActivityStore(
                mergeUserActivityStores(options.getActivityStore(), remoteDoc.activityStoreSnapshot)
              );
            }
            usageDoc = mergeAdminUsageLogDocuments(usageDoc, remoteDoc);
            startupRestored = true;
            startupRestoredAt = new Date().toISOString();
          }
        }
      }

      const currentActivity = normalizeActivityStore(options.getActivityStore());
      backfillUsageLogFromActivityStore(usageDoc, currentActivity);
      const payloadToUpload: AdminUsageLogDocument = {
        ...usageDoc,
        folderName: cfg.folderName,
        adminEmail: cfg.adminEmail || verifiedDriveEmail || usageDoc.adminEmail,
        updatedAt: new Date().toISOString(),
        totalUniqueUsers: Math.max(usageDoc.totalUniqueUsers, Object.keys(usageDoc.users).length),
        activityStoreSnapshot: currentActivity,
      };

      const uploaded = await upsertUsageLogFileToDrive({
        accessToken,
        folderId,
        existingFileId: driveFileId,
        fileName: ADMIN_USAGE_LOG_FILE_NAME,
        document: payloadToUpload,
        fetchImpl,
      });

      driveFileId = uploaded.fileId;
      lastSavedAt = new Date().toISOString();
      lastSaveReason = reason;
      lastError = null;
      saveCount += 1;

      return { ok: true, status: getSyncStatus() };
    } catch (err: any) {
      const msg = err?.message || 'Failed to save usage_log.json to Google Drive.';
      lastError = msg;
      console.error(`[Admin Usage Drive] Save failed (${reason}):`, msg);
      return { ok: false, error: msg, status: getSyncStatus() };
    }
  };

  const syncNow = async (
    reason: NonNullable<AdminUsageDriveSyncStatus['lastSaveReason']> = 'manual'
  ): Promise<{ ok: boolean; error?: string; status: AdminUsageDriveSyncStatus }> => {
    if (activeSyncPromise) {
      pendingResyncReason = reason;
      return activeSyncPromise;
    }

    activeSyncPromise = (async () => {
      let result = await executeUpload(reason);
      while (pendingResyncReason) {
        const nextReason = pendingResyncReason;
        pendingResyncReason = null;
        result = await executeUpload(nextReason);
      }
      return result;
    })().finally(() => {
      activeSyncPromise = null;
    });

    return activeSyncPromise;
  };

  const recordLogin: AdminUsageTrackerManager['recordLogin'] = (params) => {
    const activityStore = options.getActivityStore();
    const knownReturning =
      typeof params.knownReturningUser === 'boolean'
        ? params.knownReturningUser
        : hasUserLoggedInBefore(
            usageDoc,
            { uid: params.uid, email: params.email },
            activityStore
          );
    const res = recordLoginIntoUsageLog(usageDoc, {
      ...params,
      knownReturningUser: knownReturning,
    });
    usageDoc = res.doc;
    return { event: res.event, deduplicated: res.deduplicated };
  };

  const startScheduler = (): NodeJS.Timeout | null => {
    if (intervalMs <= 0) return null;
    nextScheduledSaveAt = new Date(Date.now() + intervalMs).toISOString();
    const timer = setInterval(() => {
      nextScheduledSaveAt = new Date(Date.now() + intervalMs).toISOString();
      const cfg = getConfig();
      if (!cfg.configured) return;
      void syncNow('scheduled');
    }, intervalMs);
    if (typeof timer.unref === 'function') {
      timer.unref();
    }
    return timer;
  };

  return {
    getDocument: () => usageDoc,
    getSyncStatus,
    getLiveSummary: (recentLimit = 100, nowMs = Date.now()) =>
      computeAdminUsageLiveSummary(usageDoc, getSyncStatus(), nowMs, recentLimit),
    restoreFromDriveOnStartup,
    recordLogin,
    syncNow,
    startScheduler,
  };
}
