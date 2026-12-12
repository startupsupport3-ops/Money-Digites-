import express, { Request, RequestHandler, Response, Router } from 'express';
import fs from 'fs';
import path from 'path';
import {
  AdminSettings,
  AuditLog,
  BackupHistoryEntry,
  BackupRecoveryAuditEntry,
  FamilyFinanceDB,
} from '../types/finance';
import { getISTTimestamp } from './dateIST';
import { ensureDbMigrations } from './migrations';
import { inspectAndVerifyBackupBuffer } from './backupArchive';
import {
  addBackupAlert,
  BACKUP_RETENTION_COUNT,
  downloadDriveBackupFile,
  executeVerifiedLocalEncryptedBackup,
  findOrCreateKutumbaDriveFolder,
  loadBackupMetadata,
  pruneDriveBackupsBeyondRetention,
  pruneLocalEncryptedZipBackups,
  resolveGoogleOAuthRedirectUri,
  saveBackupMetadata,
  uploadEncryptedZipToDrive,
  withRestoreLock,
} from './backupScheduler';
import { PublicAdminEmailBackupStatus } from './adminEmailBackup';
import {
  appendBackupServiceError,
  checkPersistentStorageWritable,
  configureOrRotateBackupMasterKey,
  deleteManagedBackupArchive,
  exportMasterKeyRecoveryBundle,
  getBackupServiceStatusSummary,
  getMasterKeyFingerprint,
  getQuarantineDir,
  listBackupServiceErrors,
  loadBackupServiceConfig,
  quarantineLegacyEncryptedArchives,
  resolveBackupServiceError,
  saveBackupServiceConfig,
  verifyArchiveReport,
} from './backupService';

export interface BackupServiceRouterDeps {
  getDataDir: () => string;
  getBackupsDir: () => string;
  getUploadsDir: () => string;
  getDb: () => FamilyFinanceDB;
  requireAdmin: RequestHandler;
  verifyAdminPassword: (candidatePassword: string) => boolean;
  applyRestoredDb: (restoredDb: FamilyFinanceDB, details: string) => void;
  onAuditLog: (action: AuditLog['action'], entity: string, details: string, actor?: string) => void;
  recordRecoveryAudit: (entry: Omit<BackupRecoveryAuditEntry, 'id' | 'timestamp'>) => void;
  getAuditHistory?: () => BackupRecoveryAuditEntry[];
  resolveDriveToken?: (req: Request) => Promise<{
    token: string | null;
    authMode: 'browser_session' | 'server_offline_oauth' | 'none';
    reconnectRequired: boolean;
    reason: string | null;
  }>;
  getEmailBackupStatus?: () => PublicAdminEmailBackupStatus | null;
  getRequestOrigin?: (req: Request) => string;
}

export function createBackupServiceRouter(deps: BackupServiceRouterDeps): Router {
  const router = express.Router();

  const buildStatus = async (req?: Request) => {
    const dataDir = deps.getDataDir();
    const backupsDir = deps.getBackupsDir();
    const origin = req && deps.getRequestOrigin ? deps.getRequestOrigin(req) : undefined;
    const oauthCallbackUrl = origin ? resolveGoogleOAuthRedirectUri(origin) : null;
    const hasBrowserDriveToken = Boolean(
      req && typeof req.headers['x-drive-token'] === 'string' && req.headers['x-drive-token'].trim()
    );
    return getBackupServiceStatusSummary({
      dataDir,
      backupsDir,
      oauthCallbackUrl,
      hasBrowserDriveToken,
      emailBackupStatus: deps.getEmailBackupStatus ? deps.getEmailBackupStatus() : null,
      auditHistory: deps.getAuditHistory ? deps.getAuditHistory() : [],
    });
  };

  const resolveBufferFromInput = async (
    req: Request
  ): Promise<{ buffer: Buffer; fileName: string; isQuarantined?: boolean }> => {
    const dataDir = deps.getDataDir();
    const backupsDir = deps.getBackupsDir();
    const { source, localFileName, base64Data, fileName, fileId } = req.body || {};

    if (source === 'drive') {
      if (!deps.resolveDriveToken) {
        throw new Error('Google Drive resolver is not configured on this service instance.');
      }
      const tokenRes = await deps.resolveDriveToken(req);
      if (!tokenRes.token) {
        throw new Error(tokenRes.reason || 'Google Drive authorization required.');
      }
      if (!fileId) {
        throw new Error('Google Drive fileId is required.');
      }
      return downloadDriveBackupFile(tokenRes.token, String(fileId));
    }

    if (source === 'quarantine') {
      const cleanName = path.basename(String(localFileName || '').trim());
      const qPath = path.join(getQuarantineDir(dataDir), cleanName);
      if (!cleanName || !fs.existsSync(qPath)) {
        throw new Error('Quarantined archive was not found.');
      }
      return { buffer: fs.readFileSync(qPath), fileName: cleanName, isQuarantined: true };
    }

    if (source === 'local_file' || (!source && localFileName)) {
      const cleanName = path.basename(String(localFileName || '').trim());
      const fullPath = path.join(backupsDir, cleanName);
      if (!cleanName || !fs.existsSync(fullPath)) {
        throw new Error('Selected local backup archive was not found.');
      }
      return { buffer: fs.readFileSync(fullPath), fileName: cleanName };
    }

    if ((source === 'upload' || !source) && typeof base64Data === 'string' && base64Data.length > 0) {
      const rawB64 = base64Data.includes(',') ? base64Data.split(',')[1] : base64Data;
      const buf = Buffer.from(rawB64, 'base64');
      if (buf.length === 0) {
        throw new Error('Uploaded backup file is empty.');
      }
      return {
        buffer: buf,
        fileName: path.basename(String(fileName || 'uploaded_backup.zip')),
      };
    }

    throw new Error('Please choose a local backup archive or upload a valid .json/.zip backup file.');
  };

  // Public unauthenticated health probe (strictly zero secrets)
  router.get('/health', (_req: Request, res: Response) => {
    const dataDir = deps.getDataDir();
    const storage = checkPersistentStorageWritable(dataDir);
    const keyInfo = getMasterKeyFingerprint(dataDir);
    const unresolvedErrors = listBackupServiceErrors(dataDir).filter((e) => !e.resolved).length;
    const healthy = storage.writable && keyInfo.configured && keyInfo.severity !== 'error';

    res.setHeader('Cache-Control', 'no-store');
    res.status(storage.writable ? 200 : 503).json({
      ok: storage.writable,
      service: 'kutumba-backup-service',
      status: healthy ? 'operational' : storage.writable ? 'warning' : 'degraded',
      persistentDiskConfigured: Boolean((process.env.DATA_DIR || '').trim()),
      persistentStorageWritable: storage.writable,
      encryptionConfigured: keyInfo.configured,
      encryptionMode: keyInfo.mode,
      unresolvedErrorCount: unresolvedErrors,
      timestamp: getISTTimestamp(),
    });
  });

  // Strict Admin-only gate for all operational, key-management, archive, and restore routes
  router.use(deps.requireAdmin);

  router.get('/status', async (req: Request, res: Response) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const status = await buildStatus(req);
      res.json({ success: true, status });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Unable to inspect backup service status.' });
    }
  });

  router.post('/config', async (req: Request, res: Response) => {
    try {
      const dataDir = deps.getDataDir();
      const existing = loadBackupServiceConfig(dataDir);
      const body = req.body || {};

      const nextCfg = saveBackupServiceConfig(dataDir, {
        ...existing,
        autoScheduleEnabled:
          typeof body.autoScheduleEnabled === 'boolean'
            ? body.autoScheduleEnabled
            : existing.autoScheduleEnabled,
        retentionZipCount:
          typeof body.retentionZipCount === 'number' && Number.isFinite(body.retentionZipCount)
            ? body.retentionZipCount
            : existing.retentionZipCount,
        retentionJsonCount:
          typeof body.retentionJsonCount === 'number' && Number.isFinite(body.retentionJsonCount)
            ? body.retentionJsonCount
            : existing.retentionJsonCount,
      });

      deps.onAuditLog(
        'update',
        'Backup Service Config',
        `Updated backup service settings (Auto Schedule: ${nextCfg.autoScheduleEnabled ? 'ON' : 'OFF'}, Keep ZIP: ${nextCfg.retentionZipCount}, Keep JSON: ${nextCfg.retentionJsonCount})`,
        'Master Admin'
      );

      res.json({ success: true, config: nextCfg, status: await buildStatus(req) });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Failed to update backup service config.' });
    }
  });

  router.post('/backup/run', async (req: Request, res: Response) => {
    const dataDir = deps.getDataDir();
    const backupsDir = deps.getBackupsDir();
    const uploadsDir = deps.getUploadsDir();
    const uploadToDrive = Boolean(req.body?.uploadToDrive);
    const meta = loadBackupMetadata(dataDir);
    const cfg = loadBackupServiceConfig(dataDir);

    try {
      const localRes = await executeVerifiedLocalEncryptedBackup({
        db: deps.getDb(),
        dataDir,
        uploadsDir,
        backupsDir,
        source: 'manual',
        prefix: 'kutumba_manual',
      });
      if (cfg.retentionZipCount && cfg.retentionZipCount !== BACKUP_RETENTION_COUNT) {
        pruneLocalEncryptedZipBackups(backupsDir, cfg.retentionZipCount, [localRes.fileName], dataDir);
      }

      let destination: 'local' | 'google_drive' = 'local';
      let driveFileId: string | undefined;

      if (uploadToDrive && deps.resolveDriveToken) {
        const tokenRes = await deps.resolveDriveToken(req);
        if (!tokenRes.token) {
          throw new Error(tokenRes.reason || 'Google Drive authorization is not active.');
        }
        const folder = await findOrCreateKutumbaDriveFolder(tokenRes.token);
        meta.driveFolderId = folder.folderId;
        meta.driveFolderName = folder.folderName;
        const zipBuffer = fs.readFileSync(localRes.filePath);
        const upRes = await uploadEncryptedZipToDrive({
          accessToken: tokenRes.token,
          folderId: folder.folderId,
          fileName: localRes.fileName,
          zipBuffer,
          sha256: localRes.sha256,
          source: 'manual',
        });
        destination = 'google_drive';
        driveFileId = upRes.fileId;
        await pruneDriveBackupsBeyondRetention(
          tokenRes.token,
          folder.folderId,
          cfg.retentionZipCount || BACKUP_RETENTION_COUNT,
          upRes.fileId,
          undefined,
          dataDir
        );
      }

      const nowIST = getISTTimestamp();
      const historyEntry = {
        id: `bkp-${Date.now()}`,
        fileName: localRes.fileName,
        createdAtIST: nowIST,
        sizeBytes: localRes.sizeBytes,
        sha256: localRes.sha256,
        encrypted: true,
        verified: true,
        source: 'manual' as const,
        slot: 'manual' as const,
        destination,
        driveFileId,
        status: 'success' as const,
      };
      meta.lastManualBackupAt = nowIST;
      meta.lastSuccessfulBackupAt = nowIST;
      meta.lastBackupStatus = 'success';
      meta.lastBackupFileName = localRes.fileName;
      meta.lastBackupFileSize = localRes.sizeBytes;
      meta.lastBackupVerified = true;
      meta.lastBackupDestination = destination;
      meta.lastBackupError = null;
      meta.history = [historyEntry, ...(meta.history || [])].slice(0, 60);
      addBackupAlert(
        meta,
        'info',
        `Backup Service created & SHA-256 verified encrypted archive ${localRes.fileName}.`
      );
      saveBackupMetadata(dataDir, meta);

      saveBackupServiceConfig(dataDir, { ...cfg, lastIntegrityCheckAt: nowIST });

      deps.recordRecoveryAudit({
        eventType: 'backup_created',
        actor: 'Master Admin',
        scope: 'admin_server',
        fileName: localRes.fileName,
        status: 'success',
        encryptionStatus: 'AES-256-GCM',
        integrityStatus: 'verified',
        sizeBytes: localRes.sizeBytes,
        details: `Backup Service created & verified encrypted archive ${localRes.fileName} (${destination})`,
      });
      deps.onAuditLog(
        'backup',
        'Backup Service Run',
        `Created verified AES-256-GCM backup ${localRes.fileName} (${localRes.sizeBytes} bytes)`
      );

      res.json({
        success: true,
        backup: historyEntry,
        status: await buildStatus(req),
      });
    } catch (err: any) {
      const msg = err?.message || 'Backup Service run failed.';
      appendBackupServiceError(dataDir, {
        source: uploadToDrive ? 'drive' : 'manual',
        message: msg,
      });
      meta.lastBackupStatus = 'failed';
      meta.lastBackupError = msg;
      addBackupAlert(meta, 'error', `Backup Service error: ${msg}`);
      saveBackupMetadata(dataDir, meta);

      deps.recordRecoveryAudit({
        eventType: 'backup_failed',
        actor: 'Master Admin',
        scope: 'admin_server',
        status: 'failed',
        integrityStatus: 'corrupted',
        details: msg,
      });

      res.status(500).json({ error: msg, status: await buildStatus(req) });
    }
  });

  router.get('/archives/:fileName/download', (req: Request, res: Response) => {
    const cleanName = path.basename(String(req.params.fileName || '').trim());
    if (!cleanName || cleanName !== String(req.params.fileName || '').trim()) {
      return res.status(400).json({ error: 'Invalid archive filename.' });
    }
    const backupsDir = deps.getBackupsDir();
    const fullPath = path.join(backupsDir, cleanName);
    if (!fs.existsSync(fullPath)) {
      return res.status(404).json({ error: 'Backup archive not found.' });
    }
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader(
      'Content-Type',
      cleanName.toLowerCase().endsWith('.json') ? 'application/json' : 'application/zip'
    );
    res.setHeader('Content-Disposition', `attachment; filename="${cleanName}"`);
    res.sendFile(path.resolve(fullPath));
  });

  router.post('/verify', async (req: Request, res: Response) => {
    const dataDir = deps.getDataDir();
    try {
      const { buffer, fileName } = await resolveBufferFromInput(req);
      const { report, valid } = await verifyArchiveReport({
        dataDir,
        fileBuffer: buffer,
        fileName,
      });

      deps.recordRecoveryAudit({
        eventType: valid
          ? 'backup_verified'
          : report.integrityFailureReason === 'invalid_key'
            ? 'security_validation_failed'
            : 'backup_failed',
        actor: 'Master Admin',
        scope: 'admin_server',
        fileName: report.fileName,
        status: valid ? 'success' : 'failed',
        encryptionStatus: report.encrypted ? 'AES-256-GCM' : 'Unencrypted',
        integrityStatus: valid
          ? 'verified'
          : report.integrityFailureReason === 'checksum_mismatch'
            ? 'checksum_mismatch'
            : 'corrupted',
        sizeBytes: buffer.length,
        details: valid
          ? `Backup Service verified integrity of ${fileName}`
          : report.errors[0] || `Integrity check failed for ${fileName}`,
      });

      if (!valid) {
        appendBackupServiceError(dataDir, {
          source: 'verify',
          fileName,
          message: report.errors[0] || `Verification failed (${report.integrityFailureReason || 'invalid'})`,
        });
      }

      res.json({ success: valid, report, status: await buildStatus(req) });
    } catch (err: any) {
      const msg = err?.message || 'Unable to verify backup archive.';
      appendBackupServiceError(dataDir, { source: 'verify', message: msg });
      res.status(400).json({ error: msg });
    }
  });

  router.post('/restore', async (req: Request, res: Response) => {
    const dataDir = deps.getDataDir();
    const backupsDir = deps.getBackupsDir();
    const uploadsDir = deps.getUploadsDir();

    try {
      const adminPassword = String(req.body?.adminPassword || '');
      if (!adminPassword || !deps.verifyAdminPassword(adminPassword)) {
        deps.onAuditLog(
          'auth',
          'Backup Service Restore',
          'Blocked restore attempt — incorrect Admin password',
          'Guest'
        );
        deps.recordRecoveryAudit({
          eventType: 'security_validation_failed',
          actor: 'Master Admin',
          scope: 'admin_server',
          status: 'blocked',
          details: 'Blocked Backup Service restore attempt due to invalid Admin password.',
        });
        return res.status(401).json({ error: 'Incorrect Admin password. Restore cancelled.' });
      }

      if (req.body?.confirmed !== true) {
        return res
          .status(400)
          .json({ error: 'Explicit confirmation is required before restoring backup data.' });
      }

      const { buffer, fileName, isQuarantined } = await resolveBufferFromInput(req);
      if (isQuarantined) {
        return res.status(400).json({
          error:
            'Quarantined legacy archives cannot be restored because their original BACKUP_MASTER_KEY is unavailable.',
        });
      }

      const extracted = await inspectAndVerifyBackupBuffer({
        fileBuffer: buffer,
        fileName,
        dataDir,
      });

      if (!extracted.report.valid || !extracted.db) {
        const errDetail = extracted.report.errors.join('; ') || 'Invalid backup archive.';
        appendBackupServiceError(dataDir, {
          source: 'restore',
          fileName,
          message: `Restore rejected corrupt/invalid backup: ${errDetail}`,
        });
        deps.recordRecoveryAudit({
          eventType:
            extracted.report.integrityFailureReason === 'invalid_key'
              ? 'security_validation_failed'
              : 'restore_failed',
          actor: 'Master Admin',
          scope: 'admin_server',
          fileName,
          status: 'blocked',
          integrityStatus:
            extracted.report.integrityFailureReason === 'checksum_mismatch'
              ? 'checksum_mismatch'
              : 'corrupted',
          details: `Rejected invalid/corrupt archive during restore: ${errDetail}`,
        });
        return res.status(400).json({
          error: `Backup verification failed: ${errDetail}`,
          report: extracted.report,
        });
      }

      deps.recordRecoveryAudit({
        eventType: 'restore_initiated',
        actor: 'Master Admin',
        scope: 'admin_server',
        fileName,
        status: 'info',
        encryptionStatus: extracted.report.encrypted ? 'AES-256-GCM' : 'Unencrypted',
        integrityStatus: 'verified',
        sizeBytes: buffer.length,
        details: `Initiated confirmed Backup Service restore from ${fileName}`,
      });

      const outcome = await withRestoreLock(dataDir, async () => {
        const currentDb = deps.getDb();
        const preRestore = await executeVerifiedLocalEncryptedBackup({
          db: currentDb,
          dataDir,
          uploadsDir,
          backupsDir,
          source: 'pre_restore',
        });

        const uploadsRootResolved = path.resolve(uploadsDir);
        const rollbackEntries: Array<{
          dest: string;
          existed: boolean;
          prevContent: Buffer | null;
        }> = [];

        try {
          for (const uf of extracted.uploadFiles) {
            const safeRel = path.normalize(uf.relativePath).replace(/^(\.\.[/\\])+/, '');
            const dest = path.resolve(uploadsRootResolved, safeRel);
            if (!dest.startsWith(uploadsRootResolved + path.sep)) continue;
            const existed = fs.existsSync(dest);
            rollbackEntries.push({
              dest,
              existed,
              prevContent: existed ? fs.readFileSync(dest) : null,
            });
            fs.mkdirSync(path.dirname(dest), { recursive: true });
            fs.writeFileSync(dest, uf.content);
          }

          const preservedSettings: AdminSettings = {
            ...currentDb.settings,
            ...(extracted.db!.settings || {}),
            passwordHash: extracted.db!.settings?.passwordHash || currentDb.settings.passwordHash,
            salt: extracted.db!.settings?.salt || currentDb.settings.salt,
            securityAnswerHash:
              extracted.db!.settings?.securityAnswerHash || currentDb.settings.securityAnswerHash,
          };

          const finalRestored = ensureDbMigrations({
            ...extracted.db!,
            settings: preservedSettings,
            syncRevision: (currentDb.syncRevision || 1) + 1,
            lastUpdatedAt: getISTTimestamp(),
          });

          deps.applyRestoredDb(
            finalRestored,
            `Restored via Backup Service from ${fileName} (Pre-restore snapshot: ${preRestore.fileName})`
          );

          return { preRestore };
        } catch (restoreErr) {
          for (const entry of rollbackEntries.reverse()) {
            try {
              if (entry.existed && entry.prevContent) {
                fs.writeFileSync(entry.dest, entry.prevContent);
              } else if (!entry.existed && fs.existsSync(entry.dest)) {
                fs.unlinkSync(entry.dest);
              }
            } catch {
              // best effort rollback
            }
          }
          throw restoreErr;
        }
      });

      const meta = loadBackupMetadata(dataDir);
      addBackupAlert(
        meta,
        'info',
        `Restored workspace from ${fileName}. Safety pre-restore snapshot saved as ${outcome.preRestore.fileName}.`
      );
      saveBackupMetadata(dataDir, meta);

      deps.recordRecoveryAudit({
        eventType: 'restore_completed',
        actor: 'Master Admin',
        scope: 'admin_server',
        fileName,
        status: 'success',
        encryptionStatus: extracted.report.encrypted ? 'AES-256-GCM' : 'Unencrypted',
        integrityStatus: 'verified',
        sizeBytes: buffer.length,
        details: `Restore completed from ${fileName}. Pre-restore snapshot: ${outcome.preRestore.fileName}`,
      });

      res.json({
        success: true,
        preRestoreFileName: outcome.preRestore.fileName,
        report: extracted.report,
        status: await buildStatus(req),
      });
    } catch (err: any) {
      const msg = err?.message || 'Restore failed safely without altering live data.';
      appendBackupServiceError(dataDir, { source: 'restore', message: msg });
      deps.recordRecoveryAudit({
        eventType: 'restore_failed',
        actor: 'Master Admin',
        scope: 'admin_server',
        status: 'failed',
        details: msg,
      });
      res.status(500).json({ error: msg });
    }
  });

  router.delete('/archives/:fileName', async (req: Request, res: Response) => {
    const dataDir = deps.getDataDir();
    const backupsDir = deps.getBackupsDir();

    try {
      const adminPassword =
        (typeof req.headers['x-admin-password'] === 'string' && req.headers['x-admin-password']) ||
        String(req.body?.adminPassword || '');

      if (!adminPassword || !deps.verifyAdminPassword(adminPassword)) {
        deps.recordRecoveryAudit({
          eventType: 'security_validation_failed',
          actor: 'Master Admin',
          scope: 'admin_server',
          fileName: req.params.fileName,
          status: 'blocked',
          details: 'Blocked archive deletion due to invalid Admin password.',
        });
        return res.status(401).json({ error: 'Incorrect Admin password. Deletion cancelled.' });
      }

      if (req.body?.confirmed !== true && req.headers['x-confirm-delete'] !== 'true') {
        return res.status(400).json({ error: 'Explicit deletion confirmation is required.' });
      }

      const deleted = deleteManagedBackupArchive({
        dataDir,
        backupsDir,
        fileName: req.params.fileName,
      });

      deps.recordRecoveryAudit({
        eventType: 'retention_cleanup',
        actor: 'Master Admin',
        scope: 'admin_server',
        fileName: deleted.deletedFileName,
        status: 'success',
        sizeBytes: deleted.freedBytes,
        details: `Master Admin deleted non-protected archive ${deleted.deletedFileName} (${deleted.freedBytes} bytes freed)`,
      });
      deps.onAuditLog(
        'delete',
        'Backup Archive',
        `Deleted archive ${deleted.deletedFileName} (${deleted.freedBytes} bytes freed)`
      );

      res.json({
        success: true,
        ...deleted,
        status: await buildStatus(req),
      });
    } catch (err: any) {
      res.status(409).json({ error: err?.message || 'Unable to delete backup archive.' });
    }
  });

  router.post('/key/recovery-export', (req: Request, res: Response) => {
    const dataDir = deps.getDataDir();
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader('Pragma', 'no-cache');

    try {
      const adminPassword = String(req.body?.adminPassword || '');
      if (!adminPassword || !deps.verifyAdminPassword(adminPassword)) {
        deps.recordRecoveryAudit({
          eventType: 'security_validation_failed',
          actor: 'Master Admin',
          scope: 'admin_server',
          status: 'blocked',
          details: 'Blocked encryption key recovery export due to invalid Admin password.',
        });
        return res.status(401).json({ error: 'Incorrect Admin password. Recovery export blocked.' });
      }

      const bundle = exportMasterKeyRecoveryBundle(dataDir);

      // Log audit metadata only — NEVER record the secret key in logs or storage
      deps.onAuditLog(
        'backup',
        'Master Encryption Key Recovery',
        `Master Admin exported offline recovery key bundle (SHA-256 fingerprint: ${bundle.fingerprintSha256})`
      );
      deps.recordRecoveryAudit({
        eventType: 'backup_verified',
        actor: 'Master Admin',
        scope: 'admin_server',
        status: 'info',
        encryptionStatus: 'AES-256-GCM',
        details: `Offline encryption key recovery exported (Fingerprint: ${bundle.fingerprintSha256})`,
      });

      res.json({ success: true, bundle });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Unable to export recovery key bundle.' });
    }
  });

  router.post('/key/configure', async (req: Request, res: Response) => {
    const dataDir = deps.getDataDir();
    const backupsDir = deps.getBackupsDir();
    const uploadsDir = deps.getUploadsDir();
    res.setHeader('Cache-Control', 'no-store');

    try {
      const adminPassword = String(req.body?.adminPassword || '');
      if (!adminPassword || !deps.verifyAdminPassword(adminPassword)) {
        deps.recordRecoveryAudit({
          eventType: 'security_validation_failed',
          actor: 'Master Admin',
          scope: 'admin_server',
          status: 'blocked',
          details: 'Blocked master encryption key rotation due to invalid Admin password.',
        });
        return res.status(401).json({ error: 'Incorrect Admin password. Key configuration cancelled.' });
      }

      if (req.body?.confirmed !== true) {
        return res.status(400).json({ error: 'Explicit Master Admin confirmation is required.' });
      }

      const mode = req.body?.mode === 'custom_hex' ? 'custom_hex' : 'generate';
      const customKeyHex = typeof req.body?.customKeyHex === 'string' ? req.body.customKeyHex : undefined;
      const quarantineExisting = Boolean(req.body?.quarantineExisting);
      const createImmediateBackup = req.body?.createImmediateBackup !== false;

      const rotation = await configureOrRotateBackupMasterKey({
        dataDir,
        backupsDir,
        mode,
        customKeyHex,
        quarantineExisting,
      });

      let createdBackupFileName: string | null = null;
      if (createImmediateBackup) {
        const created = await executeVerifiedLocalEncryptedBackup({
          db: deps.getDb(),
          dataDir,
          uploadsDir,
          backupsDir,
          source: 'manual',
          prefix: 'kutumba_post_migration',
        });
        createdBackupFileName = created.fileName;

        const meta = loadBackupMetadata(dataDir);
        const nowIST = getISTTimestamp();
        const historyEntry: BackupHistoryEntry = {
          id: `bkp-${Date.now()}`,
          fileName: created.fileName,
          createdAtIST: nowIST,
          sizeBytes: created.sizeBytes,
          sha256: created.sha256,
          encrypted: true,
          verified: true,
          source: 'manual',
          slot: 'manual',
          destination: 'local',
          status: 'success',
        };
        meta.lastManualBackupAt = nowIST;
        meta.lastSuccessfulBackupAt = nowIST;
        meta.lastBackupStatus = 'success';
        meta.lastBackupFileName = created.fileName;
        meta.lastBackupFileSize = created.sizeBytes;
        meta.lastBackupVerified = true;
        meta.lastBackupDestination = 'local';
        meta.lastBackupError = null;
        meta.history = [historyEntry, ...(meta.history || [])].slice(0, 60);
        saveBackupMetadata(dataDir, meta);
      }

      deps.onAuditLog(
        'backup',
        'Backup Master Key Configured',
        `Configured AES-256-GCM master key (Fingerprint: ${rotation.fingerprintSha256}, Quarantined: ${rotation.quarantinedCount})`
      );
      deps.recordRecoveryAudit({
        eventType: 'backup_created',
        actor: 'Master Admin',
        scope: 'admin_server',
        fileName: createdBackupFileName,
        status: 'success',
        encryptionStatus: 'AES-256-GCM',
        integrityStatus: 'verified',
        details: `Master encryption key configured (Fingerprint: ${rotation.fingerprintSha256}, Quarantined ZIPs: ${rotation.quarantinedCount}${createdBackupFileName ? `, Verified snapshot: ${createdBackupFileName}` : ''})`,
      });

      res.json({
        success: true,
        rotation,
        createdBackupFileName,
        status: await buildStatus(req),
      });
    } catch (err: any) {
      const msg = err?.message || 'Unable to configure encryption key.';
      appendBackupServiceError(dataDir, { source: 'key_management', message: msg });
      res.status(400).json({ error: msg });
    }
  });

  router.post('/quarantine', async (req: Request, res: Response) => {
    const dataDir = deps.getDataDir();
    const backupsDir = deps.getBackupsDir();

    try {
      const adminPassword = String(req.body?.adminPassword || '');
      if (!adminPassword || !deps.verifyAdminPassword(adminPassword)) {
        return res.status(401).json({ error: 'Incorrect Admin password. Quarantine cancelled.' });
      }
      if (req.body?.confirmed !== true) {
        return res.status(400).json({ error: 'Explicit confirmation is required before quarantining archives.' });
      }

      const fileNames = Array.isArray(req.body?.fileNames)
        ? req.body.fileNames.filter((x: unknown) => typeof x === 'string')
        : undefined;

      const result = await quarantineLegacyEncryptedArchives({
        dataDir,
        backupsDir,
        fileNames,
        reason: typeof req.body?.reason === 'string' ? req.body.reason : undefined,
      });

      if (result.quarantined.length > 0) {
        deps.onAuditLog(
          'backup',
          'Quarantine Legacy Backups',
          `Safely quarantined ${result.quarantined.length} undecryptable encrypted ZIP archive(s) without deletion`
        );
        deps.recordRecoveryAudit({
          eventType: 'retention_cleanup',
          actor: 'Master Admin',
          scope: 'admin_server',
          status: 'info',
          details: `Safely quarantined ${result.quarantined.length} legacy encrypted ZIP archive(s): ${result.quarantined.map((q) => q.fileName).join(', ')}`,
        });
      }

      res.json({
        success: true,
        ...result,
        status: await buildStatus(req),
      });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Unable to quarantine legacy ZIP archives.' });
    }
  });

  router.post('/errors/:id/resolve', async (req: Request, res: Response) => {
    const dataDir = deps.getDataDir();
    const resolved = resolveBackupServiceError(dataDir, String(req.params.id || '').trim());
    if (!resolved) {
      return res.status(404).json({ error: 'Error log entry not found.' });
    }
    res.json({ success: true, status: await buildStatus(req) });
  });

  return router;
}
