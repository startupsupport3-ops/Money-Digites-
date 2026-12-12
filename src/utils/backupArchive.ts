import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import JSZip from 'jszip';
import { BackupMasterKeyStatus, FamilyFinanceDB, RestoreVerificationReport } from '../types/finance';
import { getISTTimestamp } from './dateIST';
import { ensureDbMigrations } from './migrations';

const warnedMasterKeyStates = new Set<string>();

export interface BackupFileManifestEntry {
  path: string;
  size: number;
  sha256: string;
}

export interface EncryptedBackupManifest {
  format: 'kutumba-encrypted-zip-v1';
  createdAtIST: string;
  encrypted: boolean;
  algorithm: 'aes-256-gcm';
  saltHex: string;
  ivHex: string;
  tagHex: string;
  payloadSha256: string;
  fileCount: number;
  uploadFileCount: number;
  hasAdminCredentials: boolean;
  hasRecoveryQuestion: boolean;
  recordCounts: RestoreVerificationReport['recordCounts'];
  files: BackupFileManifestEntry[];
}

function countExistingZipBackups(backupsDir?: string): number {
  if (!backupsDir) return 0;
  try {
    if (!fs.existsSync(backupsDir)) return 0;
    return fs
      .readdirSync(backupsDir)
      .filter((f) => f.toLowerCase().endsWith('.zip') && !f.startsWith('failed_')).length;
  } catch {
    return 0;
  }
}

/**
 * Inspects BACKUP_MASTER_KEY configuration without revealing any secret bytes.
 */
export function inspectBackupMasterKeyStatus(dataDir?: string): BackupMasterKeyStatus {
  const rawEnv = (process.env.BACKUP_MASTER_KEY || '').trim();
  const dataDirConfigured = Boolean((process.env.DATA_DIR || '').trim());
  const keyFile = dataDir ? path.join(dataDir, 'backup_master.key') : '';
  const backupsDir = dataDir ? path.join(dataDir, 'backups') : '';
  const existingArchivesCount = countExistingZipBackups(backupsDir);

  let diskKeyPresent = false;
  let diskKeyCorrupt = false;
  if (keyFile) {
    try {
      if (fs.existsSync(keyFile)) {
        const hex = fs.readFileSync(keyFile, 'utf-8').trim();
        if (/^[a-f0-9]{64}$/i.test(hex)) {
          diskKeyPresent = true;
        } else {
          diskKeyCorrupt = true;
        }
      }
    } catch {
      diskKeyCorrupt = true;
    }
  }

  if (/^[a-f0-9]{64}$/i.test(rawEnv)) {
    return {
      mode: 'env',
      persistentEnvConfigured: true,
      diskKeyPresent,
      dataDirConfigured,
      severity: 'ok',
      warning: null,
    };
  }

  if (rawEnv.length > 0) {
    return {
      mode: 'invalid_env',
      persistentEnvConfigured: false,
      diskKeyPresent,
      dataDirConfigured,
      severity: 'error',
      warning:
        'BACKUP_MASTER_KEY env var is invalid (must be a 64-character hex string). Fix BACKUP_MASTER_KEY before creating or restoring encrypted ZIP backups; automatic fallback generation is disabled to keep existing backups recoverable.',
    };
  }

  if (diskKeyCorrupt) {
    return {
      mode: 'invalid_env',
      persistentEnvConfigured: false,
      diskKeyPresent: false,
      dataDirConfigured,
      severity: 'error',
      warning:
        'Local backup_master.key file is unreadable or malformed. Restore the original key or configure BACKUP_MASTER_KEY env var; overwriting it automatically is blocked.',
    };
  }

  if (diskKeyPresent) {
    return {
      mode: 'disk_file',
      persistentEnvConfigured: false,
      diskKeyPresent: true,
      dataDirConfigured,
      severity: 'warning',
      warning: dataDirConfigured
        ? 'BACKUP_MASTER_KEY env var is not configured; using backup_master.key inside DATA_DIR. Set a persistent 64-char hex BACKUP_MASTER_KEY environment variable so encrypted server ZIPs remain portable across storage migrations.'
        : 'BACKUP_MASTER_KEY env var and DATA_DIR persistent storage are not configured; encrypted ZIP backups rely on an ephemeral local key file that may be lost on redeploy.',
    };
  }

  if (existingArchivesCount > 0) {
    return {
      mode: 'uninitialized',
      persistentEnvConfigured: false,
      diskKeyPresent: false,
      dataDirConfigured,
      severity: 'error',
      warning: `BACKUP_MASTER_KEY (or backup_master.key) is missing while ${existingArchivesCount} encrypted ZIP backup(s) already exist. Configure the original BACKUP_MASTER_KEY before continuing; auto-generating a replacement key is disabled.`,
    };
  }

  return {
    mode: 'uninitialized',
    persistentEnvConfigured: false,
    diskKeyPresent: false,
    dataDirConfigured,
    severity: 'warning',
    warning:
      'BACKUP_MASTER_KEY (64-char hex) environment variable is not configured yet. Set BACKUP_MASTER_KEY before relying on encrypted server ZIP backups across redeploys.',
  };
}

export function loadOrCreateBackupMasterKey(
  dataDir: string,
  options?: { allowCreateIfMissing?: boolean; backupsDir?: string }
): Buffer {
  const allowCreateIfMissing = options?.allowCreateIfMissing !== false;
  const envHex = (process.env.BACKUP_MASTER_KEY || '').trim();
  if (/^[a-f0-9]{64}$/i.test(envHex)) {
    return Buffer.from(envHex, 'hex');
  }

  if (envHex.length > 0) {
    if (!warnedMasterKeyStates.has(`invalid:${dataDir}`)) {
      warnedMasterKeyStates.add(`invalid:${dataDir}`);
      console.error(
        '[Backup Security] BACKUP_MASTER_KEY env var is malformed (expected 64 hex chars). Refusing fallback generation.'
      );
    }
    throw new Error(
      'BACKUP_MASTER_KEY environment variable is invalid (must be a 64-character hex string). Fix BACKUP_MASTER_KEY rather than generating a replacement key.'
    );
  }

  const keyFile = path.join(dataDir, 'backup_master.key');
  if (fs.existsSync(keyFile)) {
    let hex = '';
    try {
      hex = fs.readFileSync(keyFile, 'utf-8').trim();
    } catch {
      throw new Error(
        'Existing backup_master.key cannot be read. Refusing to generate a replacement key so existing backups are not rendered unrecoverable.'
      );
    }
    if (!/^[a-f0-9]{64}$/i.test(hex)) {
      throw new Error(
        'Existing backup_master.key is corrupted or malformed. Restore the original key or set BACKUP_MASTER_KEY; automatic replacement is disabled.'
      );
    }
    if (!warnedMasterKeyStates.has(`disk:${dataDir}`)) {
      warnedMasterKeyStates.add(`disk:${dataDir}`);
      console.warn(
        '[Backup Security] BACKUP_MASTER_KEY env var is not set; using local backup_master.key inside DATA_DIR.'
      );
    }
    return Buffer.from(hex, 'hex');
  }

  const existingArchivesCount = countExistingZipBackups(
    options?.backupsDir || path.join(dataDir, 'backups')
  );
  if (existingArchivesCount > 0) {
    throw new Error(
      `BACKUP_MASTER_KEY is missing while ${existingArchivesCount} existing encrypted ZIP backup(s) already exist. Configure the original BACKUP_MASTER_KEY rather than generating a replacement key.`
    );
  }

  if (!allowCreateIfMissing) {
    throw new Error(
      'BACKUP_MASTER_KEY (or backup_master.key) is missing; cannot decrypt backup without the original key.'
    );
  }

  const key = crypto.randomBytes(32);
  try {
    fs.mkdirSync(dataDir, { recursive: true });
    // Use 'wx' exclusive creation so an existing key file is NEVER overwritten
    fs.writeFileSync(keyFile, key.toString('hex'), {
      encoding: 'utf-8',
      mode: 0o600,
      flag: 'wx',
    });
    if (!warnedMasterKeyStates.has(`created:${dataDir}`)) {
      warnedMasterKeyStates.add(`created:${dataDir}`);
      console.warn(
        '[Backup Security] Generated local backup_master.key because BACKUP_MASTER_KEY env var is not set. Configure BACKUP_MASTER_KEY (64-char hex) for persistent key protection across redeploys.'
      );
    }
  } catch (err: any) {
    if (err?.code === 'EEXIST' && fs.existsSync(keyFile)) {
      const existingHex = fs.readFileSync(keyFile, 'utf-8').trim();
      if (/^[a-f0-9]{64}$/i.test(existingHex)) {
        return Buffer.from(existingHex, 'hex');
      }
    }
  }
  return key;
}

function deriveArchiveAesKey(masterKey: Buffer, saltHex: string): Buffer {
  const derived = crypto.hkdfSync(
    'sha256',
    masterKey,
    Buffer.from(saltHex, 'hex'),
    Buffer.from('kutumba-finance-backup-aes-256-gcm', 'utf-8'),
    32
  );
  return Buffer.from(derived);
}

function sha256Hex(buf: Buffer | string): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function collectFilesRecursively(baseDir: string, currentDir: string): string[] {
  if (!fs.existsSync(currentDir)) return [];
  const entries = fs.readdirSync(currentDir, { withFileTypes: true });
  const results: string[] = [];
  for (const entry of entries) {
    const full = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFilesRecursively(baseDir, full));
    } else if (entry.isFile()) {
      results.push(full);
    }
  }
  return results.sort();
}

export function computeDbRecordCounts(db: FamilyFinanceDB): RestoreVerificationReport['recordCounts'] {
  return {
    bankAccounts: Array.isArray(db.bankAccounts) ? db.bankAccounts.length : 0,
    rentalHouses: Array.isArray(db.rentalHouses) ? db.rentalHouses.length : 0,
    incomes: Array.isArray(db.incomes) ? db.incomes.length : 0,
    expenses: Array.isArray(db.expenses) ? db.expenses.length : 0,
    businessRecords: Array.isArray(db.businessRecords) ? db.businessRecords.length : 0,
    savingsGoals: Array.isArray(db.savingsGoals) ? db.savingsGoals.length : 0,
    loans: Array.isArray(db.loans) ? db.loans.length : 0,
    moneyGiven: Array.isArray(db.moneyGiven) ? db.moneyGiven.length : 0,
    recurringReminders: Array.isArray(db.recurringReminders) ? db.recurringReminders.length : 0,
    categories: Array.isArray(db.categories) ? db.categories.length : 0,
    vehicles: Array.isArray(db.vehicles) ? db.vehicles.length : 0,
    chittis: Array.isArray(db.chittis) ? db.chittis.length : 0,
    creditCards: Array.isArray(db.creditCards) ? db.creditCards.length : 0,
    budgets: Array.isArray(db.budgets) ? db.budgets.length : 0,
    rentLeaseEntries: Array.isArray(db.rentLeaseEntries) ? db.rentLeaseEntries.length : 0,
    bankTransfers: Array.isArray(db.bankTransfers) ? db.bankTransfers.length : 0,
    businessProfiles: Array.isArray(db.businessProfiles) ? db.businessProfiles.length : 0,
    businessParties: Array.isArray(db.businessParties) ? db.businessParties.length : 0,
    businessInventory: Array.isArray(db.businessInventory) ? db.businessInventory.length : 0,
  };
}

export function isValidFinanceDbShape(candidate: any): candidate is FamilyFinanceDB {
  if (!candidate || typeof candidate !== 'object') return false;
  if (typeof candidate.version !== 'number') return false;
  if (!Array.isArray(candidate.rentalHouses)) return false;
  if (!Array.isArray(candidate.bankAccounts)) return false;
  if (!Array.isArray(candidate.incomes)) return false;
  if (!Array.isArray(candidate.expenses)) return false;
  if (!candidate.settings || typeof candidate.settings !== 'object') return false;
  return true;
}

export interface CreatedEncryptedBackup {
  fileName: string;
  zipBuffer: Buffer;
  sizeBytes: number;
  sha256: string;
  manifest: EncryptedBackupManifest;
}

/**
 * Create a checksummed, AES-256-GCM encrypted ZIP archive containing the complete
 * database (with recovery & password metadata preserved inside the encrypted payload)
 * plus all uploaded receipt photos and custom branding logos.
 */
export async function createVerifiedEncryptedBackupZip(params: {
  db: FamilyFinanceDB;
  uploadsDir: string;
  dataDir: string;
  prefix?: string;
}): Promise<CreatedEncryptedBackup> {
  const { db, uploadsDir, dataDir, prefix = 'kutumba_backup' } = params;
  const masterKey = loadOrCreateBackupMasterKey(dataDir);
  const createdAtIST = getISTTimestamp();
  const stamp = createdAtIST
    .replace(/[-:]/g, '')
    .replace('T', '_')
    .slice(0, 15);
  const fileName = `${prefix}_${stamp}.zip`;

  const innerZip = new JSZip();
  const filesManifest: BackupFileManifestEntry[] = [];

  const dbJsonStr = JSON.stringify(db, null, 2);
  const dbBuf = Buffer.from(dbJsonStr, 'utf-8');
  innerZip.file('data/family_finance.json', dbBuf);
  filesManifest.push({
    path: 'data/family_finance.json',
    size: dbBuf.length,
    sha256: sha256Hex(dbBuf),
  });

  const uploadFiles = collectFilesRecursively(uploadsDir, uploadsDir);
  for (const fullPath of uploadFiles) {
    const relFromUploads = path.relative(uploadsDir, fullPath).replace(/\\/g, '/');
    const relZipPath = `data/uploads/${relFromUploads}`;
    const bytes = fs.readFileSync(fullPath);
    innerZip.file(relZipPath, bytes);
    filesManifest.push({
      path: relZipPath,
      size: bytes.length,
      sha256: sha256Hex(bytes),
    });
  }

  const innerZipBuf = await innerZip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  const saltHex = crypto.randomBytes(16).toString('hex');
  const iv = crypto.randomBytes(12);
  const aesKey = deriveArchiveAesKey(masterKey, saltHex);
  const cipher = crypto.createCipheriv('aes-256-gcm', aesKey, iv);
  const encryptedBuf = Buffer.concat([cipher.update(innerZipBuf), cipher.final()]);
  const authTag = cipher.getAuthTag();

  const manifest: EncryptedBackupManifest = {
    format: 'kutumba-encrypted-zip-v1',
    createdAtIST,
    encrypted: true,
    algorithm: 'aes-256-gcm',
    saltHex,
    ivHex: iv.toString('hex'),
    tagHex: authTag.toString('hex'),
    payloadSha256: sha256Hex(encryptedBuf),
    fileCount: filesManifest.length,
    uploadFileCount: uploadFiles.length,
    hasAdminCredentials: Boolean(db.settings?.passwordHash && db.settings?.salt),
    hasRecoveryQuestion: Boolean(db.settings?.securityQuestion && db.settings?.securityAnswerHash),
    recordCounts: computeDbRecordCounts(db),
    files: filesManifest,
  };

  const outerZip = new JSZip();
  outerZip.file('BACKUP_MANIFEST.json', JSON.stringify(manifest, null, 2));
  outerZip.file('encrypted_payload.bin', encryptedBuf);

  const zipBuffer = await outerZip.generateAsync({
    type: 'nodebuffer',
    compression: 'STORE', // encrypted payload is already compressed & incompressible
  });

  return {
    fileName,
    zipBuffer,
    sizeBytes: zipBuffer.length,
    sha256: sha256Hex(zipBuffer),
    manifest,
  };
}

export interface ExtractedRestorePayload {
  report: RestoreVerificationReport;
  db: FamilyFinanceDB | null;
  uploadFiles: { relativePath: string; content: Buffer }[];
}

/**
 * Inspect, decrypt, verify checksums, and test-restore a backup buffer inside an
 * isolated temporary directory BEFORE touching the live database or uploads folder.
 * Supports:
 * - Encrypted ZIP backups (`kutumba-encrypted-zip-v1`)
 * - Plain complete ZIP backups (like `kutumba_finance_complete_backup_20261114_0659.zip`)
 * - JSON database backups (`.json`)
 */
export async function inspectAndVerifyBackupBuffer(params: {
  fileBuffer: Buffer;
  fileName: string;
  dataDir: string;
}): Promise<ExtractedRestorePayload> {
  const { fileBuffer, fileName, dataDir } = params;
  const warnings: string[] = [];
  const errors: string[] = [];

  const emptyCounts: RestoreVerificationReport['recordCounts'] = {
    bankAccounts: 0,
    rentalHouses: 0,
    incomes: 0,
    expenses: 0,
    businessRecords: 0,
    savingsGoals: 0,
    loans: 0,
    moneyGiven: 0,
    recurringReminders: 0,
    categories: 0,
    vehicles: 0,
    chittis: 0,
    creditCards: 0,
    budgets: 0,
    rentLeaseEntries: 0,
    bankTransfers: 0,
    businessProfiles: 0,
    businessParties: 0,
    businessInventory: 0,
  };

  const isZip =
    fileName.toLowerCase().endsWith('.zip') ||
    (fileBuffer.length >= 4 &&
      fileBuffer[0] === 0x50 &&
      fileBuffer[1] === 0x4b &&
      fileBuffer[2] === 0x03 &&
      fileBuffer[3] === 0x04);

  if (!isZip) {
    // Plain JSON database backup
    try {
      const parsed = JSON.parse(fileBuffer.toString('utf-8'));
      if (!isValidFinanceDbShape(parsed)) {
        return {
          report: {
            valid: false,
            format: 'json',
            fileName,
            encrypted: false,
            checksumVerified: false,
            fileCount: 1,
            uploadFileCount: 0,
            hasAdminCredentials: false,
            hasRecoveryQuestion: false,
            recordCounts: emptyCounts,
            warnings,
            errors: ['Invalid Kutumba Finance JSON backup structure.'],
          },
          db: null,
          uploadFiles: [],
        };
      }
      const migrated = ensureDbMigrations(parsed);
      const hasAdminCredentials = Boolean(migrated.settings?.passwordHash && migrated.settings?.salt);
      const hasRecoveryQuestion = Boolean(
        migrated.settings?.securityQuestion && migrated.settings?.securityAnswerHash
      );
      if (!hasAdminCredentials) {
        warnings.push('JSON backup omits admin password hash; existing admin login will be preserved.');
      }
      return {
        report: {
          valid: true,
          format: 'json',
          fileName,
          createdAtIST: migrated.lastUpdatedAt,
          encrypted: false,
          checksumVerified: true,
          fileCount: 1,
          uploadFileCount: 0,
          hasAdminCredentials,
          hasRecoveryQuestion,
          hasBrandingSettings: Boolean(migrated.settings?.branding?.appName || migrated.settings?.appTitle),
          hasModuleSettings: Boolean(migrated.settings?.modules && migrated.settings?.dashboardCards),
          recordCounts: computeDbRecordCounts(migrated),
          warnings,
          errors: [],
        },
        db: migrated,
        uploadFiles: [],
      };
    } catch (err: any) {
      return {
        report: {
          valid: false,
          format: 'json',
          fileName,
          encrypted: false,
          checksumVerified: false,
          fileCount: 0,
          uploadFileCount: 0,
          hasAdminCredentials: false,
          hasRecoveryQuestion: false,
          recordCounts: emptyCounts,
          warnings,
          errors: [err?.message || 'Failed to parse JSON backup file.'],
        },
        db: null,
        uploadFiles: [],
      };
    }
  }

  // Isolate ZIP inspection inside a disposable sandbox temp directory
  const sandboxDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kutumba_restore_verify_'));
  try {
    const outerZip = await JSZip.loadAsync(fileBuffer);
    const manifestEntry = outerZip.file('BACKUP_MANIFEST.json');
    const encryptedEntry = outerZip.file('encrypted_payload.bin');

    let innerZip: JSZip = outerZip;
    let format: RestoreVerificationReport['format'] = 'plain_zip';
    let encrypted = false;
    let checksumVerified = true;
    let manifestFiles: BackupFileManifestEntry[] = [];
    let createdAtIST: string | undefined;

    if (manifestEntry) {
      const manifestRaw = JSON.parse(await manifestEntry.async('string'));
      createdAtIST = manifestRaw.createdAtIST;
      if (Array.isArray(manifestRaw.files)) {
        manifestFiles = manifestRaw.files;
      }

      if (encryptedEntry && manifestRaw.format === 'kutumba-encrypted-zip-v1') {
        format = 'encrypted_zip';
        encrypted = true;
        const encryptedBuf = await encryptedEntry.async('nodebuffer');
        const actualPayloadSha = sha256Hex(encryptedBuf);
        if (manifestRaw.payloadSha256 && actualPayloadSha !== manifestRaw.payloadSha256) {
          errors.push('Encrypted payload SHA-256 checksum mismatch.');
          checksumVerified = false;
        }

        let masterKey: Buffer;
        try {
          masterKey = loadOrCreateBackupMasterKey(dataDir, { allowCreateIfMissing: false });
        } catch (keyErr: any) {
          errors.push(keyErr?.message || 'Backup encryption key is missing or invalid.');
          return {
            report: {
              valid: false,
              format: 'encrypted_zip',
              fileName,
              createdAtIST,
              encrypted: true,
              checksumVerified: false,
              fileCount: 0,
              uploadFileCount: 0,
              hasAdminCredentials: false,
              hasRecoveryQuestion: false,
              integrityFailureReason: 'invalid_key',
              recordCounts: emptyCounts,
              warnings,
              errors,
            },
            db: null,
            uploadFiles: [],
          };
        }

        const aesKey = deriveArchiveAesKey(masterKey, String(manifestRaw.saltHex || ''));
        try {
          const decipher = crypto.createDecipheriv(
            'aes-256-gcm',
            aesKey,
            Buffer.from(String(manifestRaw.ivHex || ''), 'hex')
          );
          decipher.setAuthTag(Buffer.from(String(manifestRaw.tagHex || ''), 'hex'));
          const decryptedInnerBuf = Buffer.concat([decipher.update(encryptedBuf), decipher.final()]);
          innerZip = await JSZip.loadAsync(decryptedInnerBuf);
        } catch {
          errors.push(
            'Unable to decrypt archive with this server key (wrong key or tampered backup).'
          );
          return {
            report: {
              valid: false,
              format: 'encrypted_zip',
              fileName,
              createdAtIST,
              encrypted: true,
              checksumVerified: false,
              fileCount: 0,
              uploadFileCount: 0,
              hasAdminCredentials: false,
              hasRecoveryQuestion: false,
              integrityFailureReason: !checksumVerified ? 'checksum_mismatch' : 'invalid_key',
              recordCounts: emptyCounts,
              warnings,
              errors,
            },
            db: null,
            uploadFiles: [],
          };
        }
      }
    } else {
      warnings.push('Archive does not include BACKUP_MANIFEST.json; verifying raw entries directly.');
    }

    // Extract into isolated sandbox & verify every checksum if listed in manifest
    const manifestChecksumMap = new Map<string, string>();
    for (const mf of manifestFiles) {
      manifestChecksumMap.set(mf.path, mf.sha256);
    }

    let dbEntryPath: string | null = null;
    const uploadFiles: { relativePath: string; content: Buffer }[] = [];
    let extractedFileCount = 0;

    const entryNames = Object.keys(innerZip.files).sort();
    for (const entryName of entryNames) {
      const zipObj = innerZip.files[entryName];
      if (!zipObj || zipObj.dir) continue;

      const normalized = entryName.replace(/\\/g, '/').replace(/^\/+/, '');
      if (normalized.includes('..')) {
        errors.push(`Unsafe path detected in archive: ${normalized}`);
        continue;
      }
      if (normalized === 'BACKUP_MANIFEST.json') continue;

      const content = await zipObj.async('nodebuffer');
      extractedFileCount++;

      // Write to sandbox temp folder to verify clean filesystem extraction
      const sandboxTarget = path.join(sandboxDir, normalized);
      fs.mkdirSync(path.dirname(sandboxTarget), { recursive: true });
      fs.writeFileSync(sandboxTarget, content);

      const expectedSha = manifestChecksumMap.get(normalized);
      if (expectedSha && sha256Hex(content) !== expectedSha) {
        errors.push(`Checksum mismatch for ${normalized}`);
        checksumVerified = false;
      }

      if (normalized === 'data/family_finance.json' || normalized === 'family_finance.json') {
        dbEntryPath = sandboxTarget;
      } else if (normalized.startsWith('data/uploads/')) {
        const rel = normalized.slice('data/uploads/'.length);
        if (rel) uploadFiles.push({ relativePath: rel, content });
      }
    }

    if (!dbEntryPath || !fs.existsSync(dbEntryPath)) {
      errors.push('Core database file (data/family_finance.json) is missing in backup archive.');
      return {
        report: {
          valid: false,
          format,
          fileName,
          createdAtIST,
          encrypted,
          checksumVerified: false,
          fileCount: extractedFileCount,
          uploadFileCount: uploadFiles.length,
          hasAdminCredentials: false,
          hasRecoveryQuestion: false,
          recordCounts: emptyCounts,
          warnings,
          errors,
        },
        db: null,
        uploadFiles: [],
      };
    }

    const parsedDb = JSON.parse(fs.readFileSync(dbEntryPath, 'utf-8'));
    if (!isValidFinanceDbShape(parsedDb)) {
      errors.push('Backup database JSON failed structural schema validation.');
      return {
        report: {
          valid: false,
          format,
          fileName,
          createdAtIST,
          encrypted,
          checksumVerified,
          fileCount: extractedFileCount,
          uploadFileCount: uploadFiles.length,
          hasAdminCredentials: false,
          hasRecoveryQuestion: false,
          recordCounts: emptyCounts,
          warnings,
          errors,
        },
        db: null,
        uploadFiles: [],
      };
    }

    const migratedDb = ensureDbMigrations(parsedDb);
    const hasAdminCredentials = Boolean(
      migratedDb.settings?.passwordHash && migratedDb.settings?.salt
    );
    const hasRecoveryQuestion = Boolean(
      migratedDb.settings?.securityQuestion && migratedDb.settings?.securityAnswerHash
    );
    if (!hasAdminCredentials) {
      warnings.push('Admin password hash not present in archive; current credentials will be kept.');
    }

    return {
      report: {
        valid: errors.length === 0,
        format,
        fileName,
        createdAtIST: createdAtIST || migratedDb.lastUpdatedAt,
        encrypted,
        checksumVerified,
        fileCount: extractedFileCount,
        uploadFileCount: uploadFiles.length,
        hasAdminCredentials,
        hasRecoveryQuestion,
        hasBrandingSettings: Boolean(
          migratedDb.settings?.branding?.appName || migratedDb.settings?.appTitle
        ),
        hasModuleSettings: Boolean(
          migratedDb.settings?.modules && migratedDb.settings?.dashboardCards
        ),
        recordCounts: computeDbRecordCounts(migratedDb),
        warnings,
        errors,
      },
      db: errors.length === 0 ? migratedDb : null,
      uploadFiles: errors.length === 0 ? uploadFiles : [],
    };
  } catch (err: any) {
    errors.push(err?.message || 'Backup archive is corrupt or unreadable.');
    return {
      report: {
        valid: false,
        format: 'plain_zip',
        fileName,
        encrypted: false,
        checksumVerified: false,
        fileCount: 0,
        uploadFileCount: 0,
        hasAdminCredentials: false,
        hasRecoveryQuestion: false,
        recordCounts: emptyCounts,
        warnings,
        errors,
      },
      db: null,
      uploadFiles: [],
    };
  } finally {
    try {
      fs.rmSync(sandboxDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors in temp directory
    }
  }
}
