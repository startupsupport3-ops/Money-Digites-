import fs from 'fs';
import path from 'path';
import { AdminSettings, FamilyFinanceDB } from '../types/finance';
import { mergeBrandingWithDefaults } from './branding';
import { getISTTimestamp } from './dateIST';
import { ensureDbMigrations } from './migrations';
import { UserActivityStore } from './userActivity';
import {
  AdminCloudAttachment,
  AdminCloudCredentials,
  MAX_FIRESTORE_ATTACHMENT_DATAURL_LEN,
  isSafeRelativeUploadPath,
  isValidAdminCloudDbShape,
  mergeUserActivityStores,
  sanitizeAdminAttachmentId,
} from '../services/adminCloudHelpers';

export function shouldNeedAdminCloudHydration(
  dbLoadedFromExistingDisk: boolean,
  hasAdminMutationSinceBoot: boolean
): boolean {
  return !dbLoadedFromExistingDisk && !hasAdminMutationSinceBoot;
}

function inferMimeType(filename: string): string {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.pdf')) return 'application/pdf';
  return 'application/octet-stream';
}

function walkFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full));
    } else if (entry.isFile()) {
      results.push(full);
    }
  }
  return results.sort();
}

export function collectUploadAttachmentsForCloud(uploadsDir: string): {
  attachments: AdminCloudAttachment[];
  skippedOversizedFiles: string[];
} {
  const attachments: AdminCloudAttachment[] = [];
  const skippedOversizedFiles: string[] = [];
  if (!fs.existsSync(uploadsDir)) {
    return { attachments, skippedOversizedFiles };
  }

  for (const fullPath of walkFiles(uploadsDir)) {
    const rel = path.relative(uploadsDir, fullPath).replace(/\\/g, '/');
    if (!isSafeRelativeUploadPath(rel)) continue;
    try {
      const buf = fs.readFileSync(fullPath);
      const mimeType = inferMimeType(rel);
      const dataUrl = `data:${mimeType};base64,${buf.toString('base64')}`;
      if (dataUrl.length > MAX_FIRESTORE_ATTACHMENT_DATAURL_LEN) {
        skippedOversizedFiles.push(rel);
        continue;
      }
      attachments.push({
        id: sanitizeAdminAttachmentId(rel),
        relativePath: rel,
        documentType: rel.startsWith('branding/') ? 'branding' : 'upload',
        filename: path.basename(rel),
        mimeType,
        dataUrl,
      });
    } catch {
      // Skip unreadable file
    }
  }

  return { attachments, skippedOversizedFiles };
}

export function restoreUploadAttachmentsFromCloud(
  uploadsDir: string,
  attachments: AdminCloudAttachment[]
): { restoredCount: number; skippedCount: number } {
  let restoredCount = 0;
  let skippedCount = 0;
  if (!Array.isArray(attachments) || attachments.length === 0) {
    return { restoredCount, skippedCount };
  }

  const rootResolved = path.resolve(uploadsDir);
  fs.mkdirSync(rootResolved, { recursive: true });

  for (const att of attachments) {
    if (!att || !isSafeRelativeUploadPath(att.relativePath) || typeof att.dataUrl !== 'string') {
      skippedCount++;
      continue;
    }
    const targetPath = path.resolve(rootResolved, att.relativePath);
    if (!targetPath.startsWith(rootResolved + path.sep)) {
      skippedCount++;
      continue;
    }
    const match = att.dataUrl.match(/^data:([^;]+);base64,(.+)$/);
    if (!match || !match[2]) {
      skippedCount++;
      continue;
    }
    try {
      fs.mkdirSync(path.dirname(targetPath), { recursive: true });
      const buf = Buffer.from(match[2], 'base64');
      fs.writeFileSync(targetPath, buf);
      restoredCount++;
    } catch {
      skippedCount++;
    }
  }

  return { restoredCount, skippedCount };
}

export function applyCloudHydrationToServerState(params: {
  currentDb: FamilyFinanceDB;
  currentActivityStore: UserActivityStore;
  uploadsDir: string;
  needsCloudHydration: boolean;
  isAdminAuthenticated: boolean;
  forceRestore?: boolean;
  incomingDb: unknown;
  incomingCredentials?: AdminCloudCredentials | null;
  incomingActivityStore?: UserActivityStore | null;
  incomingAttachments?: AdminCloudAttachment[];
}):
  | {
      ok: true;
      hydratedDb: FamilyFinanceDB;
      mergedActivityStore: UserActivityStore;
      restoredAttachments: number;
    }
  | {
      ok: false;
      status: number;
      error: string;
      code: string;
    } {
  const {
    currentDb,
    currentActivityStore,
    uploadsDir,
    needsCloudHydration,
    isAdminAuthenticated,
    forceRestore,
    incomingDb,
    incomingCredentials,
    incomingActivityStore,
    incomingAttachments,
  } = params;

  if (!isValidAdminCloudDbShape(incomingDb)) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_CLOUD_PAYLOAD',
      error: 'Invalid Workspace Admin cloud snapshot payload.',
    };
  }

  const currentRev = Number(currentDb.syncRevision || 1);
  const incomingRev = Number(incomingDb.syncRevision || 1);

  if (!needsCloudHydration) {
    if (!isAdminAuthenticated) {
      return {
        ok: false,
        status: 409,
        code: 'SERVER_ALREADY_INITIALIZED',
        error:
          'Server already has existing local Workspace Admin records. Sign in as Workspace Admin to restore or merge cloud state.',
      };
    }
    if (!forceRestore && incomingRev <= currentRev) {
      return {
        ok: false,
        status: 409,
        code: 'CLOUD_NOT_NEWER',
        error: `Cloud snapshot (rev ${incomingRev}) is not newer than server state (rev ${currentRev}).`,
      };
    }
  }

  const nextCredentials: Partial<AdminSettings> = {};
  const sourceSalt = incomingCredentials?.salt || incomingDb.settings?.salt;
  const sourceHash = incomingCredentials?.passwordHash || incomingDb.settings?.passwordHash;
  if (sourceSalt && sourceHash) {
    nextCredentials.salt = String(sourceSalt);
    nextCredentials.passwordHash = String(sourceHash);
  } else if (currentDb.settings?.salt && currentDb.settings?.passwordHash) {
    nextCredentials.salt = currentDb.settings.salt;
    nextCredentials.passwordHash = currentDb.settings.passwordHash;
  }

  const sourceQuestion =
    incomingCredentials?.securityQuestion ||
    incomingDb.settings?.securityQuestion ||
    currentDb.settings?.securityQuestion;
  const sourceAnswerHash =
    incomingCredentials?.securityAnswerHash ||
    incomingDb.settings?.securityAnswerHash ||
    currentDb.settings?.securityAnswerHash;

  if (sourceQuestion) nextCredentials.securityQuestion = String(sourceQuestion);
  if (sourceAnswerHash) nextCredentials.securityAnswerHash = String(sourceAnswerHash);

  const mergedSettings: AdminSettings = {
    ...currentDb.settings,
    ...(incomingDb.settings || {}),
    ...nextCredentials,
    branding: mergeBrandingWithDefaults(
      incomingDb.settings?.branding || currentDb.settings?.branding,
      incomingDb.settings?.appTitle || currentDb.settings?.appTitle
    ),
  };
  mergedSettings.appTitle = mergedSettings.branding?.appName || mergedSettings.appTitle;

  const hydratedDb = ensureDbMigrations({
    ...incomingDb,
    settings: mergedSettings,
    syncRevision: Math.max(incomingRev, currentRev),
    lastUpdatedAt: incomingDb.lastUpdatedAt || getISTTimestamp(),
  });

  const mergedActivityStore = mergeUserActivityStores(currentActivityStore, incomingActivityStore);
  const { restoredCount } = restoreUploadAttachmentsFromCloud(
    uploadsDir,
    Array.isArray(incomingAttachments) ? incomingAttachments : []
  );

  return {
    ok: true,
    hydratedDb,
    mergedActivityStore,
    restoredAttachments: restoredCount,
  };
}
