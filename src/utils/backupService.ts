import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  BackupRecoveryAuditEntry,
  BackupServiceArchiveItem,
  BackupServiceConfig,
  BackupServiceErrorEntry,
  BackupServiceQuarantineItem,
  BackupServiceStatusResponse,
  RestoreVerificationReport,
} from '../types/finance';
import { getISTTimestamp } from './dateIST';
import {
  inspectAndVerifyBackupBuffer,
  inspectBackupMasterKeyStatus,
  loadOrCreateBackupMasterKey,
} from './backupArchive';
import {
  BACKUP_RETENTION_COUNT,
  isRestoreInProgress,
  loadBackupMetadata,
  saveBackupMetadata,
  toPublicBackupStatus,
} from './backupScheduler';
import { PublicAdminEmailBackupStatus } from './adminEmailBackup';

const BACKUP_SERVICE_CONFIG_FILE = 'backup_service_config.json';
const BACKUP_SERVICE_ERRORS_FILE = 'backup_service_errors.json';
const BACKUP_QUARANTINE_DIR = 'backup_quarantine';
const QUARANTINE_MANIFEST_FILE = 'QUARANTINE_MANIFEST.json';

export const DEFAULT_BACKUP_SERVICE_CONFIG: BackupServiceConfig = {
  serviceVersion: '1.0.0',
  autoScheduleEnabled: true,
  morningScheduleIST: '06:00',
  eveningScheduleIST: '18:00',
  emailScheduleIST: '02:30',
  retentionZipCount: BACKUP_RETENTION_COUNT,
  retentionJsonCount: 10,
  keyFingerprintSha256: null,
  keyConfiguredAt: null,
  keyRotatedAt: null,
  lastIntegrityCheckAt: null,
};

function writeJsonAtomic(filePath: string, data: unknown, mode: number = 0o600): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), { encoding: 'utf-8', mode });
  fs.renameSync(tmpPath, filePath);
}

export function loadBackupServiceConfig(dataDir: string): BackupServiceConfig {
  const filePath = path.join(dataDir, BACKUP_SERVICE_CONFIG_FILE);
  try {
    if (fs.existsSync(filePath)) {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8')) as Partial<BackupServiceConfig>;
      return {
        ...DEFAULT_BACKUP_SERVICE_CONFIG,
        ...parsed,
        retentionZipCount:
          typeof parsed.retentionZipCount === 'number' && parsed.retentionZipCount >= 1
            ? Math.min(365, Math.floor(parsed.retentionZipCount))
            : DEFAULT_BACKUP_SERVICE_CONFIG.retentionZipCount,
        retentionJsonCount:
          typeof parsed.retentionJsonCount === 'number' && parsed.retentionJsonCount >= 1
            ? Math.min(100, Math.floor(parsed.retentionJsonCount))
            : DEFAULT_BACKUP_SERVICE_CONFIG.retentionJsonCount,
      };
    }
  } catch {
    // Fall back safely to defaults without deleting config file
  }
  return { ...DEFAULT_BACKUP_SERVICE_CONFIG };
}

export function saveBackupServiceConfig(dataDir: string, config: BackupServiceConfig): BackupServiceConfig {
  const normalized: BackupServiceConfig = {
    ...DEFAULT_BACKUP_SERVICE_CONFIG,
    ...config,
    serviceVersion: config.serviceVersion || DEFAULT_BACKUP_SERVICE_CONFIG.serviceVersion,
    retentionZipCount: Math.max(1, Math.min(365, Math.floor(config.retentionZipCount || BACKUP_RETENTION_COUNT))),
    retentionJsonCount: Math.max(1, Math.min(100, Math.floor(config.retentionJsonCount || 10))),
  };
  writeJsonAtomic(path.join(dataDir, BACKUP_SERVICE_CONFIG_FILE), normalized, 0o600);
  return normalized;
}

export function listBackupServiceErrors(dataDir: string): BackupServiceErrorEntry[] {
  const filePath = path.join(dataDir, BACKUP_SERVICE_ERRORS_FILE);
  try {
    if (fs.existsSync(filePath)) {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
      if (Array.isArray(parsed)) {
        return parsed.slice(0, 120) as BackupServiceErrorEntry[];
      }
    }
  } catch {
    // ignore
  }
  return [];
}

export function appendBackupServiceError(
  dataDir: string,
  entry: Omit<BackupServiceErrorEntry, 'id' | 'timestamp' | 'resolved' | 'resolvedAt'>
): BackupServiceErrorEntry {
  const existing = listBackupServiceErrors(dataDir);
  const nextEntry: BackupServiceErrorEntry = {
    id: `bs-err-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
    timestamp: getISTTimestamp(),
    source: entry.source,
    message: entry.message,
    fileName: entry.fileName || null,
    resolved: false,
    resolvedAt: null,
  };
  const updated = [nextEntry, ...existing].slice(0, 120);
  writeJsonAtomic(path.join(dataDir, BACKUP_SERVICE_ERRORS_FILE), updated, 0o600);
  return nextEntry;
}

export function resolveBackupServiceError(dataDir: string, errorId: string): boolean {
  const existing = listBackupServiceErrors(dataDir);
  let found = false;
  const nowIST = getISTTimestamp();
  const updated = existing.map((item) => {
    if (item.id === errorId) {
      found = true;
      return { ...item, resolved: true, resolvedAt: nowIST };
    }
    return item;
  });
  if (found) {
    writeJsonAtomic(path.join(dataDir, BACKUP_SERVICE_ERRORS_FILE), updated, 0o600);
  }
  return found;
}

export function getQuarantineDir(dataDir: string): string {
  return path.join(dataDir, BACKUP_QUARANTINE_DIR);
}

export function loadQuarantineManifest(dataDir: string): BackupServiceQuarantineItem[] {
  const manifestPath = path.join(getQuarantineDir(dataDir), QUARANTINE_MANIFEST_FILE);
  try {
    if (fs.existsSync(manifestPath)) {
      const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
      if (Array.isArray(parsed)) {
        return parsed as BackupServiceQuarantineItem[];
      }
    }
  } catch {
    // ignore
  }
  return [];
}

function saveQuarantineManifest(dataDir: string, items: BackupServiceQuarantineItem[]): void {
  const qDir = getQuarantineDir(dataDir);
  fs.mkdirSync(qDir, { recursive: true, mode: 0o700 });
  writeJsonAtomic(path.join(qDir, QUARANTINE_MANIFEST_FILE), items, 0o600);
}

function computeFileSha256(filePath: string): string {
  const buf = fs.readFileSync(filePath);
  return crypto.createHash('sha256').update(buf).digest('hex');
}

export function checkPersistentStorageWritable(dataDir: string): { writable: boolean; error?: string } {
  const probePath = path.join(dataDir, `.bs_probe_${process.pid}_${crypto.randomBytes(3).toString('hex')}`);
  try {
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(probePath, 'ok', { encoding: 'utf-8', mode: 0o600 });
    fs.unlinkSync(probePath);
    return { writable: true };
  } catch (err: any) {
    try {
      if (fs.existsSync(probePath)) fs.unlinkSync(probePath);
    } catch {
      // ignore
    }
    return { writable: false, error: err?.message || 'Storage directory is not writable' };
  }
}

export interface MasterKeyFingerprintInfo {
  mode: 'env' | 'disk_file' | 'invalid_env' | 'uninitialized';
  configured: boolean;
  persistentEnvConfigured: boolean;
  diskKeyPresent: boolean;
  fingerprintSha256: string | null;
  severity: 'ok' | 'warning' | 'error';
  warning: string | null;
}

export function getMasterKeyFingerprint(dataDir: string): MasterKeyFingerprintInfo {
  const status = inspectBackupMasterKeyStatus(dataDir);
  let fingerprintSha256: string | null = null;
  let configured = false;

  if (status.mode === 'env' || status.mode === 'disk_file') {
    try {
      const keyBuf = loadOrCreateBackupMasterKey(dataDir, { allowCreateIfMissing: false });
      fingerprintSha256 = crypto
        .createHash('sha256')
        .update(keyBuf)
        .digest('hex')
        .slice(0, 16)
        .toUpperCase();
      configured = true;
    } catch {
      fingerprintSha256 = null;
      configured = false;
    }
  }

  return {
    mode: status.mode,
    configured,
    persistentEnvConfigured: status.persistentEnvConfigured,
    diskKeyPresent: status.diskKeyPresent,
    fingerprintSha256,
    severity: status.severity,
    warning: status.warning,
  };
}

export interface MasterKeyRecoveryBundle {
  keyHex: string;
  fingerprintSha256: string;
  mode: 'env' | 'disk_file';
  exportedAtIST: string;
  renderInstructions: string[];
}

export function exportMasterKeyRecoveryBundle(dataDir: string): MasterKeyRecoveryBundle {
  const status = inspectBackupMasterKeyStatus(dataDir);
  if (status.mode !== 'env' && status.mode !== 'disk_file') {
    throw new Error('No valid active BACKUP_MASTER_KEY or disk key file is currently configured.');
  }
  const keyBuf = loadOrCreateBackupMasterKey(dataDir, { allowCreateIfMissing: false });
  const keyHex = keyBuf.toString('hex');
  const fingerprintSha256 = crypto
    .createHash('sha256')
    .update(keyBuf)
    .digest('hex')
    .slice(0, 16)
    .toUpperCase();

  return {
    keyHex,
    fingerprintSha256,
    mode: status.mode,
    exportedAtIST: getISTTimestamp(),
    renderInstructions: [
      'Store this 64-character hex key in a password manager offline vault.',
      'Configure BACKUP_MASTER_KEY in Render -> Environment Variables (never commit it to GitHub).',
      'Matching fingerprint ensures all AES-256-GCM backups created under this key remain decryptable across redeploys.',
    ],
  };
}

export async function quarantineLegacyEncryptedArchives(params: {
  dataDir: string;
  backupsDir: string;
  fileNames?: string[];
  reason?: string;
}): Promise<{
  quarantined: BackupServiceQuarantineItem[];
  skipped: Array<{ fileName: string; reason: string }>;
}> {
  const { dataDir, backupsDir } = params;
  const reason =
    params.reason ||
    'Encrypted archive was created before key migration and cannot be decrypted because original BACKUP_MASTER_KEY is unavailable. Quarantined safely without deletion.';
  const qDir = getQuarantineDir(dataDir);
  fs.mkdirSync(qDir, { recursive: true, mode: 0o700 });

  if (!fs.existsSync(backupsDir)) {
    return { quarantined: [], skipped: [] };
  }

  let candidateFiles: string[] = [];
  if (Array.isArray(params.fileNames) && params.fileNames.length > 0) {
    candidateFiles = params.fileNames
      .map((f) => path.basename(String(f || '').trim()))
      .filter((f) => f.toLowerCase().endsWith('.zip') && !f.startsWith('failed_'));
  } else {
    // Auto-detect ONLY .zip archives that fail verification due to invalid_key / decryption failure
    const allZips = fs
      .readdirSync(backupsDir)
      .filter((f) => f.toLowerCase().endsWith('.zip') && !f.startsWith('failed_'));
    for (const zf of allZips) {
      const fullPath = path.join(backupsDir, zf);
      try {
        const res = await inspectAndVerifyBackupBuffer({
          fileBuffer: fs.readFileSync(fullPath),
          fileName: zf,
          dataDir,
        });
        if (!res.report.valid && res.report.integrityFailureReason === 'invalid_key') {
          candidateFiles.push(zf);
        }
      } catch {
        candidateFiles.push(zf);
      }
    }
  }

  const existingManifest = loadQuarantineManifest(dataDir);
  const newlyQuarantined: BackupServiceQuarantineItem[] = [];
  const skipped: Array<{ fileName: string; reason: string }> = [];
  const quarantinedSet = new Set<string>();

  for (const fileName of candidateFiles) {
    // Safety guard: never quarantine verified JSON backups
    if (!fileName.toLowerCase().endsWith('.zip')) {
      skipped.push({ fileName, reason: 'Only encrypted ZIP archives can be quarantined.' });
      continue;
    }
    const srcPath = path.join(backupsDir, fileName);
    if (!fs.existsSync(srcPath)) {
      skipped.push({ fileName, reason: 'Archive file not found in active backups directory.' });
      continue;
    }
    const st = fs.statSync(srcPath);
    const sha256 = computeFileSha256(srcPath);
    let destName = fileName;
    let destPath = path.join(qDir, destName);
    if (fs.existsSync(destPath)) {
      destName = `${fileName.replace(/\.zip$/i, '')}_${Date.now()}.zip`;
      destPath = path.join(qDir, destName);
    }

    try {
      fs.renameSync(srcPath, destPath);
    } catch {
      fs.copyFileSync(srcPath, destPath);
      fs.unlinkSync(srcPath);
    }
    try {
      fs.chmodSync(destPath, 0o600);
    } catch {
      // ignore on platforms without POSIX chmod
    }

    const item: BackupServiceQuarantineItem = {
      fileName,
      originalPath: srcPath,
      quarantinedPath: destPath,
      sizeBytes: st.size,
      sha256,
      quarantinedAt: getISTTimestamp(),
      reason,
    };
    newlyQuarantined.push(item);
    quarantinedSet.add(fileName);
  }

  if (newlyQuarantined.length > 0) {
    saveQuarantineManifest(dataDir, [...newlyQuarantined, ...existingManifest].slice(0, 120));

    // Cleanly update backup_metadata.json so stale quarantined ZIP references aren't reported as current healthy archives
    const meta = loadBackupMetadata(dataDir);
    let metaDirty = false;

    if (meta.lastBackupFileName && quarantinedSet.has(meta.lastBackupFileName)) {
      meta.lastBackupFileName = null;
      meta.lastBackupFileSize = null;
      meta.lastBackupVerified = false;
      meta.lastBackupStatus = 'never';
      meta.lastBackupError = 'Legacy encrypted ZIP archive quarantined pending fresh backup under active master key.';
      metaDirty = true;
    }

    if (meta.morningSlotState?.fileName && quarantinedSet.has(meta.morningSlotState.fileName)) {
      const prevKey = meta.morningSlotState.dateIST ? `${meta.morningSlotState.dateIST}:morning` : null;
      if (prevKey && Array.isArray(meta.completedSlotKeys)) {
        meta.completedSlotKeys = meta.completedSlotKeys.filter((k) => k !== prevKey);
      }
      meta.morningSlotState = {
        ...meta.morningSlotState,
        status: 'Failed',
        verified: false,
        error: 'Quarantined legacy encrypted archive (missing pre-migration master key).',
      };
      metaDirty = true;
    }

    if (meta.eveningSlotState?.fileName && quarantinedSet.has(meta.eveningSlotState.fileName)) {
      const prevKey = meta.eveningSlotState.dateIST ? `${meta.eveningSlotState.dateIST}:evening` : null;
      if (prevKey && Array.isArray(meta.completedSlotKeys)) {
        meta.completedSlotKeys = meta.completedSlotKeys.filter((k) => k !== prevKey);
      }
      meta.eveningSlotState = {
        ...meta.eveningSlotState,
        status: 'Failed',
        verified: false,
        error: 'Quarantined legacy encrypted archive (missing pre-migration master key).',
      };
      metaDirty = true;
    }

    meta.history = (meta.history || []).map((entry) =>
      quarantinedSet.has(entry.fileName)
        ? {
            ...entry,
            verified: false,
            status: 'failed' as const,
            error: 'Quarantined legacy archive (undecryptable with current master key).',
          }
        : entry
    );
    metaDirty = true;

    if (metaDirty) {
      saveBackupMetadata(dataDir, meta);
    }
  }

  return { quarantined: newlyQuarantined, skipped };
}

export async function configureOrRotateBackupMasterKey(params: {
  dataDir: string;
  backupsDir: string;
  mode: 'generate' | 'custom_hex';
  customKeyHex?: string;
  quarantineExisting?: boolean;
}): Promise<{
  fingerprintSha256: string;
  mode: 'env' | 'disk_file';
  quarantinedCount: number;
  envOverrideNote: string | null;
}> {
  const { dataDir, backupsDir } = params;
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(backupsDir, { recursive: true });

  let nextHex: string;
  if (params.mode === 'custom_hex') {
    const cleaned = String(params.customKeyHex || '').trim();
    if (!/^[a-f0-9]{64}$/i.test(cleaned)) {
      throw new Error('BACKUP_MASTER_KEY must be an exact 64-character hexadecimal (256-bit) string.');
    }
    nextHex = cleaned.toLowerCase();
  } else {
    nextHex = crypto.randomBytes(32).toString('hex');
  }

  const activeZips = fs.existsSync(backupsDir)
    ? fs
        .readdirSync(backupsDir)
        .filter((f) => f.toLowerCase().endsWith('.zip') && !f.startsWith('failed_'))
    : [];

  let quarantinedCount = 0;
  if (activeZips.length > 0) {
    if (!params.quarantineExisting) {
      throw new Error(
        `Cannot configure/rotate master key while ${activeZips.length} active encrypted ZIP backup(s) remain in backups directory. Confirm quarantining legacy ZIPs first.`
      );
    }
    const qRes = await quarantineLegacyEncryptedArchives({
      dataDir,
      backupsDir,
      fileNames: activeZips,
      reason: 'Quarantined safely before Master Admin BACKUP_MASTER_KEY configuration/rotation.',
    });
    quarantinedCount = qRes.quarantined.length;
  }

  // Write local persistent key file (atomic + 0o600) inside DATA_DIR
  const keyFile = path.join(dataDir, 'backup_master.key');
  const tmpKeyFile = `${keyFile}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmpKeyFile, nextHex, { encoding: 'utf-8', mode: 0o600 });
  fs.renameSync(tmpKeyFile, keyFile);
  try {
    fs.chmodSync(keyFile, 0o600);
  } catch {
    // ignore
  }

  // Synchronize runtime env only if process.env.BACKUP_MASTER_KEY was set or unset in current worker
  const hadEnvVar = Boolean((process.env.BACKUP_MASTER_KEY || '').trim());
  process.env.BACKUP_MASTER_KEY = nextHex;

  const fingerprintSha256 = crypto
    .createHash('sha256')
    .update(Buffer.from(nextHex, 'hex'))
    .digest('hex')
    .slice(0, 16)
    .toUpperCase();

  const existingCfg = loadBackupServiceConfig(dataDir);
  const nowIST = getISTTimestamp();
  saveBackupServiceConfig(dataDir, {
    ...existingCfg,
    keyFingerprintSha256: fingerprintSha256,
    keyConfiguredAt: existingCfg.keyConfiguredAt || nowIST,
    keyRotatedAt: existingCfg.keyConfiguredAt ? nowIST : existingCfg.keyRotatedAt,
    lastIntegrityCheckAt: nowIST,
  });

  return {
    fingerprintSha256,
    mode: hadEnvVar ? 'env' : 'disk_file',
    quarantinedCount,
    envOverrideNote: hadEnvVar
      ? 'Also update BACKUP_MASTER_KEY in your Render Dashboard Environment Variables before the next deploy so restarts match this rotated key.'
      : 'If deploying to Render, copy the Recovery Key into Render -> Environment Variables as BACKUP_MASTER_KEY (64 hex chars).',
  };
}

function classifyArchiveType(fileName: string, metaHistoryByFile: Map<string, any>): BackupServiceArchiveItem['backupType'] {
  if (fileName.endsWith('.json')) return 'json_snapshot';
  if (fileName.startsWith('kutumba_prerestore_')) return 'pre_restore';
  if (fileName.startsWith('kutumba_admin_email_')) return 'email_archive';
  const hist = metaHistoryByFile.get(fileName);
  if (hist?.source === 'scheduled' || fileName.startsWith('kutumba_auto_')) return 'scheduled';
  return 'manual';
}

export function listBackupServiceArchives(params: {
  dataDir: string;
  backupsDir: string;
}): BackupServiceArchiveItem[] {
  const { dataDir, backupsDir } = params;
  if (!fs.existsSync(backupsDir)) return [];

  const meta = loadBackupMetadata(dataDir);
  const metaHistoryByFile = new Map<string, any>();
  for (const h of meta.history || []) {
    if (h?.fileName && !metaHistoryByFile.has(h.fileName)) {
      metaHistoryByFile.set(h.fileName, h);
    }
  }

  const rawFiles = fs
    .readdirSync(backupsDir)
    .filter((f) => {
      if (f.startsWith('failed_')) return false;
      return f.toLowerCase().endsWith('.zip') || (f.startsWith('backup_') && f.toLowerCase().endsWith('.json'));
    });

  const items: BackupServiceArchiveItem[] = rawFiles.map((fileName) => {
    const fullPath = path.join(backupsDir, fileName);
    const st = fs.statSync(fullPath);
    const isZip = fileName.toLowerCase().endsWith('.zip');
    const hist = metaHistoryByFile.get(fileName);
    let sha256: string | null = hist?.sha256 || null;
    if (!sha256 && st.size <= 50 * 1024 * 1024) {
      try {
        sha256 = computeFileSha256(fullPath);
      } catch {
        sha256 = null;
      }
    }
    return {
      id: hist?.id || `arch-${fileName}`,
      fileName,
      format: isZip ? 'encrypted_zip' : 'json',
      backupType: classifyArchiveType(fileName, metaHistoryByFile),
      createdAt: hist?.createdAtIST || st.mtime.toISOString(),
      sizeBytes: st.size,
      sha256,
      encrypted: isZip,
      verified: typeof hist?.verified === 'boolean' ? hist.verified : !isZip ? true : null,
      destination: hist?.destination === 'google_drive' ? 'google_drive' : 'local',
      isLatestProtected: false,
    };
  });

  // Sort newest first by createdAt / mtime
  items.sort((a, b) => {
    const tA = Date.parse(a.createdAt) || 0;
    const tB = Date.parse(b.createdAt) || 0;
    return tB - tA || b.fileName.localeCompare(a.fileName);
  });

  // Protect the newest verified archive (or newest archive overall if none flagged)
  const latestVerified = items.find((i) => i.verified !== false) || items[0];
  if (latestVerified) {
    latestVerified.isLatestProtected = true;
  }

  return items;
}

export function deleteManagedBackupArchive(params: {
  dataDir: string;
  backupsDir: string;
  fileName: string;
}): { deletedFileName: string; freedBytes: number } {
  const { dataDir, backupsDir } = params;
  if (isRestoreInProgress(dataDir)) {
    throw new Error('Archive deletion is blocked while a restore operation is active.');
  }

  const cleanName = path.basename(String(params.fileName || '').trim());
  if (!cleanName || cleanName !== String(params.fileName || '').trim()) {
    throw new Error('Invalid archive file name.');
  }
  const fullPath = path.join(backupsDir, cleanName);
  if (!fs.existsSync(fullPath)) {
    throw new Error('Backup archive does not exist.');
  }

  const list = listBackupServiceArchives({ dataDir, backupsDir });
  const target = list.find((a) => a.fileName === cleanName);
  if (!target) {
    throw new Error('Only managed backup archives can be deleted through the Backup Service.');
  }
  if (target.isLatestProtected) {
    throw new Error(
      'Deletion blocked: the newest verified backup archive is permanently protected until a newer verified backup exists.'
    );
  }

  const st = fs.statSync(fullPath);
  fs.unlinkSync(fullPath);

  const meta = loadBackupMetadata(dataDir);
  if (Array.isArray(meta.history)) {
    meta.history = meta.history.filter((h) => h.fileName !== cleanName);
    saveBackupMetadata(dataDir, meta);
  }

  return { deletedFileName: cleanName, freedBytes: st.size };
}

export async function verifyAndSyncServiceConfig(params: {
  dataDir: string;
  backupsDir: string;
}): Promise<{
  config: BackupServiceConfig;
  keyInfo: MasterKeyFingerprintInfo;
  storageCheck: { writable: boolean; error?: string };
}> {
  const { dataDir, backupsDir } = params;
  const storageCheck = checkPersistentStorageWritable(dataDir);
  const keyInfo = getMasterKeyFingerprint(dataDir);
  const existingCfg = loadBackupServiceConfig(dataDir);

  let dirty = false;
  const nextCfg: BackupServiceConfig = { ...existingCfg };

  if (keyInfo.configured && keyInfo.fingerprintSha256 && nextCfg.keyFingerprintSha256 !== keyInfo.fingerprintSha256) {
    nextCfg.keyFingerprintSha256 = keyInfo.fingerprintSha256;
    if (!nextCfg.keyConfiguredAt) nextCfg.keyConfiguredAt = getISTTimestamp();
    dirty = true;
  }

  // Ensure backup_service_config.json exists on disk cleanly
  if (dirty || !fs.existsSync(path.join(dataDir, BACKUP_SERVICE_CONFIG_FILE))) {
    saveBackupServiceConfig(dataDir, nextCfg);
  }

  void backupsDir;
  return { config: nextCfg, keyInfo, storageCheck };
}

export async function getBackupServiceStatusSummary(params: {
  dataDir: string;
  backupsDir: string;
  oauthCallbackUrl?: string | null;
  hasBrowserDriveToken?: boolean;
  emailBackupStatus?: PublicAdminEmailBackupStatus | null;
  auditHistory?: BackupRecoveryAuditEntry[];
}): Promise<BackupServiceStatusResponse> {
  const { dataDir, backupsDir } = params;
  const { config, keyInfo, storageCheck } = await verifyAndSyncServiceConfig({ dataDir, backupsDir });

  const meta = loadBackupMetadata(dataDir);
  const publicStatus = toPublicBackupStatus(meta, {
    dataDir,
    hasBrowserDriveToken: params.hasBrowserDriveToken,
    oauthCallbackUrl: params.oauthCallbackUrl,
  });

  const archives = listBackupServiceArchives({ dataDir, backupsDir });
  const quarantinedArchives = loadQuarantineManifest(dataDir);
  const errorLogs = listBackupServiceErrors(dataDir);
  const unresolvedErrorCount = errorLogs.filter((e) => !e.resolved).length;

  const verifiedJsonCount = archives.filter((a) => a.format === 'json' && a.verified !== false).length;
  const verifiedZipCount = archives.filter((a) => a.format === 'encrypted_zip' && a.verified !== false).length;
  const latestArchive = archives.find((a) => a.verified !== false) || archives[0] || null;

  const lastSuccessTimestamp =
    publicStatus.lastSuccessfulBackupAt || latestArchive?.createdAt || null;

  let overallIntegrity: 'verified' | 'quarantined_legacy' | 'attention_required' = 'verified';
  if (!keyInfo.configured || !storageCheck.writable || (verifiedZipCount === 0 && verifiedJsonCount === 0)) {
    overallIntegrity = 'attention_required';
  } else if (quarantinedArchives.length > 0 && verifiedZipCount === 0) {
    overallIntegrity = 'quarantined_legacy';
  }

  let serviceStatus: 'operational' | 'degraded' | 'warning' = 'operational';
  if (!storageCheck.writable || !keyInfo.configured || keyInfo.severity === 'error') {
    serviceStatus = 'degraded';
  } else if (unresolvedErrorCount > 0 || !keyInfo.persistentEnvConfigured || publicStatus.lastBackupStatus === 'failed') {
    serviceStatus = 'warning';
  }

  const restoreHistory = (params.auditHistory || []).filter(
    (entry) =>
      entry.eventType === 'restore_completed' ||
      entry.eventType === 'restore_initiated' ||
      entry.eventType === 'restore_failed' ||
      entry.eventType === 'backup_verified'
  );

  const emailInfo = params.emailBackupStatus;

  return {
    serviceName: 'Kutumba Backup Service',
    status: serviceStatus,
    dataDir,
    persistentDiskConfigured: Boolean((process.env.DATA_DIR || '').trim()),
    persistentStorageWritable: storageCheck.writable,
    config,
    encryption: {
      algorithm: 'AES-256-GCM',
      mode: keyInfo.mode,
      configured: keyInfo.configured,
      persistentEnvConfigured: keyInfo.persistentEnvConfigured,
      diskKeyPresent: keyInfo.diskKeyPresent,
      fingerprintSha256: keyInfo.fingerprintSha256,
      severity: keyInfo.severity,
      warning: keyInfo.warning,
    },
    lastSuccessfulBackup: {
      timestamp: lastSuccessTimestamp,
      fileName: publicStatus.lastBackupFileName || latestArchive?.fileName || null,
      sizeBytes: publicStatus.lastBackupFileSize || latestArchive?.sizeBytes || null,
      backupType: latestArchive?.backupType || (publicStatus.lastBackupFileName ? 'encrypted_zip' : null),
      destination: publicStatus.lastBackupDestination || latestArchive?.destination || null,
      verified: Boolean(publicStatus.lastBackupVerified || latestArchive?.verified),
    },
    nextScheduledBackup: {
      timestampIST: publicStatus.nextScheduledBackupIST,
      slotLabel: publicStatus.nextScheduledSlotLabel || 'Next 6 AM / 6 PM IST',
      autoScheduleEnabled: config.autoScheduleEnabled,
      emailScheduleIST: emailInfo?.schedules.dailyTimeIST || config.emailScheduleIST,
    },
    integritySummary: {
      totalActiveArchives: archives.length,
      verifiedJsonCount,
      verifiedZipCount,
      quarantinedCount: quarantinedArchives.length,
      lastIntegrityCheckAt: config.lastIntegrityCheckAt,
      overallStatus: overallIntegrity,
    },
    googleDrive: {
      connected: Boolean(publicStatus.driveConnectedAccount),
      accountEmail: publicStatus.driveConnectedAccount,
      connectionState: publicStatus.driveConnectionState || 'disconnected',
      folderName: publicStatus.driveFolderName,
      pendingUploadCount: publicStatus.pendingUploadCount || 0,
    },
    emailBackup: {
      enabled: Boolean(emailInfo?.enabled),
      recipientEmail: emailInfo?.adminEmail || '',
      smtpConfigured: Boolean(emailInfo?.smtp.configured),
      lastStatus: emailInfo?.lastStatus || 'never',
      lastSuccessAt: emailInfo?.lastSuccessAt || null,
      dailyTimeIST: emailInfo?.schedules.dailyTimeIST || config.emailScheduleIST,
    },
    archives,
    quarantinedArchives,
    restoreHistory,
    errorLogs,
    unresolvedErrorCount,
  };
}

export async function verifyArchiveReport(params: {
  dataDir: string;
  fileBuffer: Buffer;
  fileName: string;
}): Promise<{ report: RestoreVerificationReport; valid: boolean }> {
  const res = await inspectAndVerifyBackupBuffer({
    fileBuffer: params.fileBuffer,
    fileName: params.fileName,
    dataDir: params.dataDir,
  });
  const cfg = loadBackupServiceConfig(params.dataDir);
  saveBackupServiceConfig(params.dataDir, {
    ...cfg,
    lastIntegrityCheckAt: getISTTimestamp(),
  });
  return { report: res.report, valid: res.report.valid };
}
