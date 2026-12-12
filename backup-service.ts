import 'dotenv/config';
import crypto from 'crypto';
import express, { NextFunction, Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { AuditLog, FamilyFinanceDB } from './src/types/finance';
import { getISTTimestamp } from './src/utils/dateIST';
import { ensureDbMigrations } from './src/utils/migrations';
import { startDailyBackupScheduler } from './src/utils/backupScheduler';
import { recordBackupRecoveryAudit } from './src/utils/userActivity';
import { loadUserActivityStore, saveUserActivityStore } from './src/utils/userActivityServer';
import { verifyAndSyncServiceConfig } from './src/utils/backupService';
import { createBackupServiceRouter } from './src/utils/backupServiceRouter';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.BACKUP_SERVICE_PORT || process.env.PORT || 3001);
const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(__dirname, 'data');
const BACKUPS_DIR = path.join(DATA_DIR, 'backups');
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const DB_FILE = path.join(DATA_DIR, 'family_finance.json');
const SESSIONS_FILE = path.join(DATA_DIR, 'admin_sessions.json');

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(BACKUPS_DIR, { recursive: true });
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

function verifyScryptPassword(password: string, salt: string, expectedHash: string): boolean {
  if (!password || !salt || !expectedHash) return false;
  try {
    const computed = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHash, 'hex');
    return computed.length === expected.length && crypto.timingSafeEqual(computed, expected);
  } catch {
    return false;
  }
}

function readLiveDb(): FamilyFinanceDB {
  if (!fs.existsSync(DB_FILE)) {
    throw new Error('Primary Kutumba Finance database file was not found inside DATA_DIR.');
  }
  const raw = JSON.parse(fs.readFileSync(DB_FILE, 'utf-8'));
  return ensureDbMigrations(raw);
}

function writeRestoredDb(restoredDb: FamilyFinanceDB, auditDetails: string): void {
  const entry: AuditLog = {
    id: `log-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
    timestamp: new Date().toISOString(),
    action: 'backup',
    entity: 'Backup Service',
    details: auditDetails,
    user: 'Master Admin',
  };
  const nextDb: FamilyFinanceDB = {
    ...restoredDb,
    auditLogs: [entry, ...(restoredDb.auditLogs || [])].slice(0, 200),
  };
  const tmpFile = `${DB_FILE}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(nextDb, null, 2), 'utf-8');
  fs.renameSync(tmpFile, DB_FILE);
}

function appendAuditToLiveDb(
  action: AuditLog['action'],
  entity: string,
  details: string,
  actor = 'Master Admin'
): void {
  try {
    if (!fs.existsSync(DB_FILE)) return;
    const current = readLiveDb();
    const entry: AuditLog = {
      id: `log-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
      timestamp: new Date().toISOString(),
      action,
      entity,
      details,
      user: actor,
    };
    current.auditLogs = [entry, ...(current.auditLogs || [])].slice(0, 200);
    const tmpFile = `${DB_FILE}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(current, null, 2), 'utf-8');
    fs.renameSync(tmpFile, DB_FILE);
  } catch {
    // Non-fatal audit write failure
  }
}

function isAuthorizedAdminSession(req: Request): boolean {
  const authHdr = req.headers.authorization;
  const bearer = authHdr && authHdr.startsWith('Bearer ') ? authHdr.slice(7).trim() : '';
  const serviceToken = (process.env.BACKUP_SERVICE_ADMIN_TOKEN || '').trim();
  if (serviceToken && bearer) {
    try {
      const a = Buffer.from(bearer, 'utf-8');
      const b = Buffer.from(serviceToken, 'utf-8');
      if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
        return true;
      }
    } catch {
      // fall through
    }
  }

  if (bearer && fs.existsSync(SESSIONS_FILE)) {
    try {
      const sessions = JSON.parse(fs.readFileSync(SESSIONS_FILE, 'utf-8')) as Record<string, number>;
      const exp = sessions[bearer];
      if (typeof exp === 'number' && exp > Date.now()) {
        return true;
      }
    } catch {
      // ignore
    }
  }
  return false;
}

async function startStandaloneBackupService() {
  await verifyAndSyncServiceConfig({ dataDir: DATA_DIR, backupsDir: BACKUPS_DIR });

  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '50mb' }));
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  const requireAdmin: express.RequestHandler = (req, res, next) => {
    if (!isAuthorizedAdminSession(req)) {
      return res.status(401).json({ error: 'Admin authentication required.' });
    }
    next();
  };

  const router = createBackupServiceRouter({
    getDataDir: () => DATA_DIR,
    getBackupsDir: () => BACKUPS_DIR,
    getUploadsDir: () => UPLOADS_DIR,
    getDb: () => readLiveDb(),
    requireAdmin,
    verifyAdminPassword: (candidatePassword: string) => {
      const current = readLiveDb();
      return verifyScryptPassword(
        candidatePassword,
        current.settings.salt || '',
        current.settings.passwordHash || ''
      );
    },
    applyRestoredDb: (restoredDb, details) => {
      writeRestoredDb(restoredDb, details);
    },
    onAuditLog: (action, entity, details, actor) => {
      appendAuditToLiveDb(action, entity, details, actor);
    },
    recordRecoveryAudit: (entry) => {
      const store = loadUserActivityStore(DATA_DIR);
      recordBackupRecoveryAudit(store, entry);
      saveUserActivityStore(DATA_DIR, store);
    },
    getAuditHistory: () => {
      const store = loadUserActivityStore(DATA_DIR);
      return store.backupAuditLogs || [];
    },
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      service: 'kutumba-backup-service',
      timestamp: getISTTimestamp(),
    });
  });

  app.use('/api/backup-service', router);

  app.use((_req: Request, res: Response) => {
    res.status(404).json({ error: 'Backup service endpoint not found.' });
  });

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Kutumba Independent Backup Service listening on http://0.0.0.0:${PORT}`);
  });

  const timer = startDailyBackupScheduler({
    getDb: () => readLiveDb(),
    dataDir: DATA_DIR,
    uploadsDir: UPLOADS_DIR,
    backupsDir: BACKUPS_DIR,
    onAuditLog: (action, entity, details) => {
      appendAuditToLiveDb(action, entity, details, 'Backup Service Scheduler');
    },
  });

  const shutdown = () => {
    clearInterval(timer);
    server.close(() => process.exit(0));
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}

startStandaloneBackupService().catch((err) => {
  console.error('Fatal Backup Service startup error:', err);
  process.exit(1);
});
