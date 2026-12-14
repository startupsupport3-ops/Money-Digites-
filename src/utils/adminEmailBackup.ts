import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import nodemailer from 'nodemailer';
import { FamilyFinanceDB } from '../types/finance';
import { getISTDateString, getISTTimeString, getISTTimestamp } from './dateIST';
import {
  createVerifiedEncryptedBackupZip,
  inspectAndVerifyBackupBuffer,
} from './backupArchive';
import { cloneDb } from './syncEngine';

export type AdminEmailBackupTrigger =
  | 'manual'
  | 'daily_auto'
  | 'weekly_verification'
  | 'monthly_full_archive'
  | 'pre_upgrade';

export type AdminEmailDeliveryMode =
  | 'attachment'
  | 'download_link'
  | 'local_verified_only'
  | 'failed';

export interface AdminEmailBackupSchedules {
  dailyAuto: boolean;
  dailyTimeIST: string;
  weeklyVerification: boolean;
  monthlyFullArchive: boolean;
  preUpgradeTrigger: boolean;
}

export interface AdminEmailBackupHistoryEntry {
  id: string;
  trigger: AdminEmailBackupTrigger;
  createdAt: string;
  recipientEmail: string;
  fileName: string;
  sizeBytes: number;
  sha256: string;
  deliveryMode: AdminEmailDeliveryMode;
  verified: boolean;
  status: 'sent' | 'link_sent' | 'smtp_unconfigured' | 'failed';
  downloadExpiresAt: string | null;
  error: string | null;
  recordTotalCount: number;
}

export interface PendingAdminEmailDownload {
  id: string;
  fileName: string;
  filePath: string;
  sha256: string;
  sizeBytes: number;
  createdAt: string;
  expiresAt: string;
}

export interface AdminEmailBackupState {
  version: 1;
  enabled: boolean;
  adminEmail: string;
  maxAttachmentMb: number;
  schedules: AdminEmailBackupSchedules;
  lastDailyDateIST: string | null;
  lastWeeklyDateIST: string | null;
  lastMonthlyMonthIST: string | null;
  lastAttemptAt: string | null;
  lastSuccessAt: string | null;
  lastStatus: 'never' | 'sent' | 'link_sent' | 'smtp_unconfigured' | 'failed';
  lastError: string | null;
  lastFileName: string | null;
  lastSizeBytes: number | null;
  lastChecksum: string | null;
  history: AdminEmailBackupHistoryEntry[];
  pendingDownloads: Record<string, PendingAdminEmailDownload>;
}

export interface SmtpConfigInspection {
  configured: boolean;
  missingVars: string[];
  host: string | null;
  port: number;
  secure: boolean;
  fromEmail: string | null;
}

export interface PublicAdminEmailBackupStatus {
  enabled: boolean;
  adminEmail: string;
  maxAttachmentMb: number;
  schedules: AdminEmailBackupSchedules;
  smtp: SmtpConfigInspection;
  lastAttemptAt: string | null;
  lastSuccessAt: string | null;
  lastStatus: AdminEmailBackupState['lastStatus'];
  lastError: string | null;
  lastFileName: string | null;
  lastSizeBytes: number | null;
  lastChecksum: string | null;
  history: AdminEmailBackupHistoryEntry[];
}

const DEFAULT_DAILY_TIME_IST = '02:30';
const LINK_EXPIRY_HOURS = 48;

export function getAdminEmailBackupConfigPath(dataDir: string): string {
  return path.join(dataDir, 'admin_email_backup.json');
}

export function getAdminEmailBackupArchiveDir(backupsDir: string): string {
  return path.join(backupsDir, 'admin_email');
}

export function isValidEmailAddress(raw: unknown): boolean {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 160) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed);
}

export function createDefaultAdminEmailBackupState(): AdminEmailBackupState {
  const envEmail = isValidEmailAddress(process.env.ADMIN_BACKUP_EMAIL)
    ? String(process.env.ADMIN_BACKUP_EMAIL).trim()
    : '';
  const envMaxMb = Number(process.env.ADMIN_BACKUP_MAX_ATTACHMENT_MB);
  return {
    version: 1,
    enabled: false,
    adminEmail: envEmail,
    maxAttachmentMb:
      Number.isFinite(envMaxMb) && envMaxMb >= 1 && envMaxMb <= 25 ? Math.round(envMaxMb) : 18,
    schedules: {
      dailyAuto: true,
      dailyTimeIST: DEFAULT_DAILY_TIME_IST,
      weeklyVerification: true,
      monthlyFullArchive: true,
      preUpgradeTrigger: true,
    },
    lastDailyDateIST: null,
    lastWeeklyDateIST: null,
    lastMonthlyMonthIST: null,
    lastAttemptAt: null,
    lastSuccessAt: null,
    lastStatus: 'never',
    lastError: null,
    lastFileName: null,
    lastSizeBytes: null,
    lastChecksum: null,
    history: [],
    pendingDownloads: {},
  };
}

export function loadAdminEmailBackupState(dataDir: string): AdminEmailBackupState {
  const defaults = createDefaultAdminEmailBackupState();
  const filePath = getAdminEmailBackupConfigPath(dataDir);
  try {
    if (!fs.existsSync(filePath)) return defaults;
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as Partial<AdminEmailBackupState>;
    if (!raw || typeof raw !== 'object') return defaults;

    const schedules: AdminEmailBackupSchedules = {
      dailyAuto: raw.schedules?.dailyAuto !== false,
      dailyTimeIST:
        typeof raw.schedules?.dailyTimeIST === 'string' &&
        /^\d{2}:\d{2}$/.test(raw.schedules.dailyTimeIST)
          ? raw.schedules.dailyTimeIST
          : DEFAULT_DAILY_TIME_IST,
      weeklyVerification: raw.schedules?.weeklyVerification !== false,
      monthlyFullArchive: raw.schedules?.monthlyFullArchive !== false,
      preUpgradeTrigger: raw.schedules?.preUpgradeTrigger !== false,
    };

    return {
      ...defaults,
      enabled: raw.enabled === true,
      adminEmail: isValidEmailAddress(raw.adminEmail) ? String(raw.adminEmail).trim() : defaults.adminEmail,
      maxAttachmentMb:
        typeof raw.maxAttachmentMb === 'number' &&
        Number.isFinite(raw.maxAttachmentMb) &&
        raw.maxAttachmentMb >= 1 &&
        raw.maxAttachmentMb <= 25
          ? Math.round(raw.maxAttachmentMb)
          : defaults.maxAttachmentMb,
      schedules,
      lastDailyDateIST: typeof raw.lastDailyDateIST === 'string' ? raw.lastDailyDateIST : null,
      lastWeeklyDateIST: typeof raw.lastWeeklyDateIST === 'string' ? raw.lastWeeklyDateIST : null,
      lastMonthlyMonthIST:
        typeof raw.lastMonthlyMonthIST === 'string' ? raw.lastMonthlyMonthIST : null,
      lastAttemptAt: typeof raw.lastAttemptAt === 'string' ? raw.lastAttemptAt : null,
      lastSuccessAt: typeof raw.lastSuccessAt === 'string' ? raw.lastSuccessAt : null,
      lastStatus:
        raw.lastStatus === 'sent' ||
        raw.lastStatus === 'link_sent' ||
        raw.lastStatus === 'smtp_unconfigured' ||
        raw.lastStatus === 'failed'
          ? raw.lastStatus
          : 'never',
      lastError: typeof raw.lastError === 'string' ? raw.lastError.slice(0, 300) : null,
      lastFileName: typeof raw.lastFileName === 'string' ? raw.lastFileName.slice(0, 180) : null,
      lastSizeBytes:
        typeof raw.lastSizeBytes === 'number' && Number.isFinite(raw.lastSizeBytes)
          ? Math.max(0, Math.floor(raw.lastSizeBytes))
          : null,
      lastChecksum: typeof raw.lastChecksum === 'string' ? raw.lastChecksum.slice(0, 128) : null,
      history: Array.isArray(raw.history) ? raw.history.slice(0, 200) : [],
      pendingDownloads:
        raw.pendingDownloads && typeof raw.pendingDownloads === 'object' ? raw.pendingDownloads : {},
    };
  } catch {
    return defaults;
  }
}

export function saveAdminEmailBackupState(
  dataDir: string,
  state: AdminEmailBackupState
): void {
  try {
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    const filePath = getAdminEmailBackupConfigPath(dataDir);
    const tmpPath = `${filePath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), 'utf-8');
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    console.error('[AdminEmailBackup] Failed to save config/history:', err);
  }
}

export function inspectSmtpConfiguration(): SmtpConfigInspection {
  const host = (process.env.SMTP_HOST || '').trim();
  const user = (process.env.SMTP_USER || '').trim();
  const pass = (process.env.SMTP_PASS || '').trim();
  const rawPort = Number(process.env.SMTP_PORT || '587');
  const port = Number.isFinite(rawPort) && rawPort > 0 && rawPort <= 65535 ? Math.round(rawPort) : 587;
  const secure = process.env.SMTP_SECURE === 'true' || port === 465;
  const fromEmail = (process.env.ADMIN_BACKUP_FROM || user || '').trim() || null;

  const missingVars: string[] = [];
  if (!host) missingVars.push('SMTP_HOST');
  if (!user) missingVars.push('SMTP_USER');
  if (!pass) missingVars.push('SMTP_PASS');

  return {
    configured: missingVars.length === 0,
    missingVars,
    host: host || null,
    port,
    secure,
    fromEmail,
  };
}

/**
 * Removes ALL plaintext secrets, password hashes, salts, recovery answer hashes,
 * device sync tokens, and OAuth credentials before creating a server email archive.
 */
export function sanitizeDbForAdminEmailBackup(db: FamilyFinanceDB): FamilyFinanceDB {
  const sanitized = cloneDb(db);
  if (sanitized.settings) {
    sanitized.settings.passwordHash = '';
    sanitized.settings.salt = '';
    delete sanitized.settings.securityAnswerHash;
    // Clear any accidental token-like properties without touching user financial data
    const sAny = sanitized.settings as unknown as Record<string, unknown>;
    delete sAny.syncTokens;
    delete sAny.driveAccessToken;
    delete sAny.driveRefreshToken;
    delete sAny.oauthToken;
  }
  return sanitized;
}

export function toPublicAdminEmailBackupStatus(
  state: AdminEmailBackupState
): PublicAdminEmailBackupStatus {
  return {
    enabled: state.enabled,
    adminEmail: state.adminEmail,
    maxAttachmentMb: state.maxAttachmentMb,
    schedules: state.schedules,
    smtp: inspectSmtpConfiguration(),
    lastAttemptAt: state.lastAttemptAt,
    lastSuccessAt: state.lastSuccessAt,
    lastStatus: state.lastStatus,
    lastError: state.lastError,
    lastFileName: state.lastFileName,
    lastSizeBytes: state.lastSizeBytes,
    lastChecksum: state.lastChecksum,
    history: state.history.slice(0, 60),
  };
}

function createSmtpTransporter() {
  const cfg = inspectSmtpConfiguration();
  if (!cfg.configured || !cfg.host) {
    return null;
  }
  return nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    auth: {
      user: String(process.env.SMTP_USER || '').trim(),
      pass: String(process.env.SMTP_PASS || '').trim(),
    },
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 30_000,
  });
}

export async function testAdminEmailSmtpConnection(params: {
  recipientEmail?: string;
  sendTestMail?: boolean;
}): Promise<{ ok: boolean; smtp: SmtpConfigInspection; message: string }> {
  const smtp = inspectSmtpConfiguration();
  if (!smtp.configured) {
    return {
      ok: false,
      smtp,
      message: `SMTP is not configured on the server. Missing environment variable(s): ${smtp.missingVars.join(', ')}. Configure SMTP_HOST, SMTP_USER, SMTP_PASS before enabling automated email delivery.`,
    };
  }

  const transporter = createSmtpTransporter();
  if (!transporter) {
    return { ok: false, smtp, message: 'Unable to initialize SMTP transporter.' };
  }

  try {
    await transporter.verify();
    if (params.sendTestMail && isValidEmailAddress(params.recipientEmail)) {
      await transporter.sendMail({
        from: smtp.fromEmail || String(process.env.SMTP_USER),
        to: String(params.recipientEmail).trim(),
        subject: '[TM Cashbook] Master Admin Email Backup SMTP Verification',
        text: `SMTP transport verification succeeded at ${getISTTimestamp()}. Automated Master Admin backups are ready to dispatch.`,
      });
      return {
        ok: true,
        smtp,
        message: `SMTP connection verified and test email sent to ${String(params.recipientEmail).trim()}.`,
      };
    }
    return {
      ok: true,
      smtp,
      message: `SMTP connection to ${smtp.host}:${smtp.port} verified successfully.`,
    };
  } catch (err: any) {
    return {
      ok: false,
      smtp,
      message: err?.message || 'SMTP verification failed.',
    };
  }
}

export async function executeAdminEmailBackup(params: {
  db: FamilyFinanceDB;
  dataDir: string;
  uploadsDir: string;
  backupsDir: string;
  trigger: AdminEmailBackupTrigger;
  appOrigin?: string;
  recipientEmailOverride?: string;
}): Promise<{
  ok: boolean;
  entry: AdminEmailBackupHistoryEntry;
  state: AdminEmailBackupState;
  error?: string;
}> {
  const state = loadAdminEmailBackupState(params.dataDir);
  const recipient = isValidEmailAddress(params.recipientEmailOverride)
    ? String(params.recipientEmailOverride).trim()
    : state.adminEmail;

  const nowIso = new Date().toISOString();
  const id = `embkp_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
  state.lastAttemptAt = nowIso;

  if (!isValidEmailAddress(recipient)) {
    const errMsg = 'Master Admin backup recipient email address is not configured.';
    const failEntry: AdminEmailBackupHistoryEntry = {
      id,
      trigger: params.trigger,
      createdAt: nowIso,
      recipientEmail: recipient || 'unconfigured',
      fileName: '',
      sizeBytes: 0,
      sha256: '',
      deliveryMode: 'failed',
      verified: false,
      status: 'failed',
      downloadExpiresAt: null,
      error: errMsg,
      recordTotalCount: 0,
    };
    state.lastStatus = 'failed';
    state.lastError = errMsg;
    state.history = [failEntry, ...state.history].slice(0, 200);
    saveAdminEmailBackupState(params.dataDir, state);
    return { ok: false, entry: failEntry, state, error: errMsg };
  }

  try {
    // 1. Build strictly sanitized DB (zero password hashes/salts/tokens) & AES-256-GCM ZIP
    const sanitizedDb = sanitizeDbForAdminEmailBackup(params.db);
    const created = await createVerifiedEncryptedBackupZip({
      db: sanitizedDb,
      uploadsDir: params.uploadsDir,
      dataDir: params.dataDir,
      prefix: `kutumba_admin_${params.trigger}`,
    });

    // 2. Cryptographically verify the generated archive BEFORE storing or emailing
    const verification = await inspectAndVerifyBackupBuffer({
      fileBuffer: created.zipBuffer,
      fileName: created.fileName,
      dataDir: params.dataDir,
    });
    if (!verification.report.valid || !verification.report.checksumVerified) {
      throw new Error(
        `Archive integrity verification failed: ${verification.report.errors.join('; ') || 'Checksum mismatch'}`
      );
    }

    const totalRecords = Object.values(verification.report.recordCounts).reduce(
      (sum, count) => sum + (Number(count) || 0),
      0
    );

    // 3. Persist verified local copy in admin_email backup dir
    const archiveDir = getAdminEmailBackupArchiveDir(params.backupsDir);
    if (!fs.existsSync(archiveDir)) {
      fs.mkdirSync(archiveDir, { recursive: true });
    }
    const targetPath = path.join(archiveDir, created.fileName);
    fs.writeFileSync(targetPath, created.zipBuffer);

    const downloadExpiresAt = new Date(
      Date.now() + LINK_EXPIRY_HOURS * 3600 * 1000
    ).toISOString();

    state.pendingDownloads[id] = {
      id,
      fileName: created.fileName,
      filePath: targetPath,
      sha256: created.sha256,
      sizeBytes: created.sizeBytes,
      createdAt: nowIso,
      expiresAt: downloadExpiresAt,
    };

    // Prune expired pending download records > 14 days old
    for (const [k, pending] of Object.entries(state.pendingDownloads)) {
      const expMs = Date.parse(pending.expiresAt);
      if (Number.isFinite(expMs) && Date.now() - expMs > 14 * 24 * 3600 * 1000) {
        delete state.pendingDownloads[k];
      }
    }

    // 4. Inspect SMTP configuration & attachment size limit
    const smtp = inspectSmtpConfiguration();
    const maxBytes = state.maxAttachmentMb * 1024 * 1024;

    if (!smtp.configured) {
      const warnMsg = `Verified backup archive created locally (${created.fileName}), but SMTP env vars (${smtp.missingVars.join(', ')}) are not configured so email dispatch did not run.`;
      const entry: AdminEmailBackupHistoryEntry = {
        id,
        trigger: params.trigger,
        createdAt: nowIso,
        recipientEmail: recipient,
        fileName: created.fileName,
        sizeBytes: created.sizeBytes,
        sha256: created.sha256,
        deliveryMode: 'local_verified_only',
        verified: true,
        status: 'smtp_unconfigured',
        downloadExpiresAt,
        error: warnMsg,
        recordTotalCount: totalRecords,
      };
      state.lastStatus = 'smtp_unconfigured';
      state.lastError = warnMsg;
      state.lastFileName = created.fileName;
      state.lastSizeBytes = created.sizeBytes;
      state.lastChecksum = created.sha256;
      state.history = [entry, ...state.history].slice(0, 200);
      saveAdminEmailBackupState(params.dataDir, state);
      return { ok: false, entry, state, error: warnMsg };
    }

    const transporter = createSmtpTransporter()!;
    const exceedsAttachmentLimit = created.sizeBytes > maxBytes;
    const baseUrl =
      (params.appOrigin || process.env.APP_URL || '').replace(/\/+$/, '') || '';

    if (exceedsAttachmentLimit) {
      const downloadUrl = baseUrl
        ? `${baseUrl}/api/admin/email-backup/download/${id}`
        : `/api/admin/email-backup/download/${id}`;
      await transporter.sendMail({
        from: smtp.fromEmail || String(process.env.SMTP_USER),
        to: recipient,
        subject: `[TM Cashbook] Master Admin Backup Ready (Download Link) — ${created.fileName}`,
        text: [
          `TM Cashbook (Powered by TM Digital) Master Admin Sanitized Backup (${params.trigger})`,
          ``,
          `Status: Verified SHA-256 & AES-256-GCM Encrypted ZIP`,
          `Created (IST): ${getISTTimestamp()}`,
          `File Name: ${created.fileName}`,
          `Archive Size: ${(created.sizeBytes / (1024 * 1024)).toFixed(2)} MB (exceeds ${state.maxAttachmentMb} MB email attachment limit)`,
          `SHA-256 Checksum: ${created.sha256}`,
          `Records Count: ${totalRecords} (all credentials, password hashes, salts, and tokens stripped)`,
          ``,
          `Admin-Authenticated Secure Download Link (expires ${downloadExpiresAt}):`,
          downloadUrl,
          ``,
          `Note: Master Admin authentication is required to download or restore this backup.`,
        ].join('\n'),
      });

      const entry: AdminEmailBackupHistoryEntry = {
        id,
        trigger: params.trigger,
        createdAt: nowIso,
        recipientEmail: recipient,
        fileName: created.fileName,
        sizeBytes: created.sizeBytes,
        sha256: created.sha256,
        deliveryMode: 'download_link',
        verified: true,
        status: 'link_sent',
        downloadExpiresAt,
        error: null,
        recordTotalCount: totalRecords,
      };
      state.lastStatus = 'link_sent';
      state.lastSuccessAt = nowIso;
      state.lastError = null;
      state.lastFileName = created.fileName;
      state.lastSizeBytes = created.sizeBytes;
      state.lastChecksum = created.sha256;
      state.history = [entry, ...state.history].slice(0, 200);
      saveAdminEmailBackupState(params.dataDir, state);
      return { ok: true, entry, state };
    }

    // Dispatch with encrypted ZIP attachment
    await transporter.sendMail({
      from: smtp.fromEmail || String(process.env.SMTP_USER),
      to: recipient,
      subject: `[TM Cashbook] Master Admin Encrypted Backup (${params.trigger}) — ${created.fileName}`,
      text: [
        `TM Cashbook (Powered by TM Digital) Master Admin Sanitized Backup (${params.trigger})`,
        ``,
        `Status: Verified SHA-256 & AES-256-GCM Encrypted ZIP`,
        `Created (IST): ${getISTTimestamp()}`,
        `File Name: ${created.fileName}`,
        `Archive Size: ${(created.sizeBytes / 1024).toFixed(1)} KB`,
        `SHA-256 Checksum: ${created.sha256}`,
        `Records Count: ${totalRecords}`,
        `Security Notice: All password hashes, salts, recovery answer hashes, and auth tokens have been stripped from this backup.`,
      ].join('\n'),
      attachments: [
        {
          filename: created.fileName,
          content: created.zipBuffer,
          contentType: 'application/zip',
        },
      ],
    });

    const entry: AdminEmailBackupHistoryEntry = {
      id,
      trigger: params.trigger,
      createdAt: nowIso,
      recipientEmail: recipient,
      fileName: created.fileName,
      sizeBytes: created.sizeBytes,
      sha256: created.sha256,
      deliveryMode: 'attachment',
      verified: true,
      status: 'sent',
      downloadExpiresAt,
      error: null,
      recordTotalCount: totalRecords,
    };
    state.lastStatus = 'sent';
    state.lastSuccessAt = nowIso;
    state.lastError = null;
    state.lastFileName = created.fileName;
    state.lastSizeBytes = created.sizeBytes;
    state.lastChecksum = created.sha256;
    state.history = [entry, ...state.history].slice(0, 200);
    saveAdminEmailBackupState(params.dataDir, state);
    return { ok: true, entry, state };
  } catch (err: any) {
    const errMsg = err?.message || 'Admin email backup failed.';
    const failEntry: AdminEmailBackupHistoryEntry = {
      id,
      trigger: params.trigger,
      createdAt: nowIso,
      recipientEmail: recipient,
      fileName: '',
      sizeBytes: 0,
      sha256: '',
      deliveryMode: 'failed',
      verified: false,
      status: 'failed',
      downloadExpiresAt: null,
      error: errMsg,
      recordTotalCount: 0,
    };
    state.lastStatus = 'failed';
    state.lastError = errMsg;
    state.history = [failEntry, ...state.history].slice(0, 200);
    saveAdminEmailBackupState(params.dataDir, state);
    return { ok: false, entry: failEntry, state, error: errMsg };
  }
}

export function startAdminEmailBackupScheduler(params: {
  getDb: () => FamilyFinanceDB;
  dataDir: string;
  uploadsDir: string;
  backupsDir: string;
  onAuditLog?: (action: 'backup', entity: string, details: string) => void;
}): NodeJS.Timeout {
  let running = false;

  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const state = loadAdminEmailBackupState(params.dataDir);
      if (!state.enabled || !isValidEmailAddress(state.adminEmail)) return;
      if (!inspectSmtpConfiguration().configured) return;

      const todayIST = getISTDateString();
      const monthIST = todayIST.slice(0, 7);
      const currentHHMM = getISTTimeString();
      const targetHHMM = state.schedules.dailyTimeIST || DEFAULT_DAILY_TIME_IST;

      // Determine due scheduled jobs independently of any browser session
      const nowISTDate = new Date(Date.now() + 330 * 60 * 1000);
      const weekdayIST = nowISTDate.getUTCDay(); // 0 = Sunday
      const dayOfMonth = Number(todayIST.slice(8, 10));

      let dueTrigger: AdminEmailBackupTrigger | null = null;

      if (
        state.schedules.monthlyFullArchive &&
        dayOfMonth === 1 &&
        currentHHMM >= targetHHMM &&
        state.lastMonthlyMonthIST !== monthIST
      ) {
        dueTrigger = 'monthly_full_archive';
      } else if (
        state.schedules.weeklyVerification &&
        weekdayIST === 0 &&
        currentHHMM >= targetHHMM &&
        state.lastWeeklyDateIST !== todayIST
      ) {
        dueTrigger = 'weekly_verification';
      } else if (
        state.schedules.dailyAuto &&
        currentHHMM >= targetHHMM &&
        state.lastDailyDateIST !== todayIST
      ) {
        dueTrigger = 'daily_auto';
      }

      if (!dueTrigger) return;

      const res = await executeAdminEmailBackup({
        db: params.getDb(),
        dataDir: params.dataDir,
        uploadsDir: params.uploadsDir,
        backupsDir: params.backupsDir,
        trigger: dueTrigger,
        appOrigin: (process.env.APP_URL || '').trim() || undefined,
      });

      const refreshed = loadAdminEmailBackupState(params.dataDir);
      if (dueTrigger === 'monthly_full_archive') {
        refreshed.lastMonthlyMonthIST = monthIST;
        refreshed.lastDailyDateIST = todayIST;
      } else if (dueTrigger === 'weekly_verification') {
        refreshed.lastWeeklyDateIST = todayIST;
        refreshed.lastDailyDateIST = todayIST;
      } else {
        refreshed.lastDailyDateIST = todayIST;
      }
      saveAdminEmailBackupState(params.dataDir, refreshed);

      params.onAuditLog?.(
        'backup',
        'Admin Email Backup Scheduler',
        res.ok
          ? `Dispatched ${dueTrigger} email backup (${res.entry.fileName}, ${res.entry.deliveryMode}) to ${res.entry.recipientEmail}`
          : `Admin ${dueTrigger} email backup failed: ${res.error || 'Unknown error'}`
      );
    } catch (err) {
      console.error('[AdminEmailBackupScheduler] Error:', err);
    } finally {
      running = false;
    }
  };

  const timer = setInterval(() => {
    void tick();
  }, 60_000);
  timer.unref?.();
  return timer;
}
