import { DriveBackupFileItem, RestoreVerificationReport } from '../types/finance';

export const USER_DRIVE_FOLDER_NAME = 'Kutumba Finance Backups';
export const USER_DRIVE_MAX_RETENTION = 30;

export class DriveAuthExpiredError extends Error {
  readonly code = 'DRIVE_AUTH_EXPIRED';
  constructor(message = 'Google Drive authorization expired or was revoked. Please click Reconnect Google Drive.') {
    super(message);
    this.name = 'DriveAuthExpiredError';
  }
}

export type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_BASE = 'https://www.googleapis.com/upload/drive/v3';

function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 429 || status >= 500;
}

async function fetchWithRetry(
  url: string,
  init: RequestInit,
  fetchImpl: FetchLike = fetch,
  maxAttempts: number = 3
): Promise<Response> {
  let lastError: unknown = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await fetchImpl(url, init);
      if (res.status === 401) {
        throw new DriveAuthExpiredError();
      }
      if (res.status === 403) {
        const text = await res.clone().text().catch(() => '');
        if (/insufficient|permission|token|unauthorized|invalid_token|auth/i.test(text)) {
          throw new DriveAuthExpiredError(
            'Google Drive permission was revoked or insufficient. Please reconnect your Google Drive account.'
          );
        }
      }
      if (!isRetryableStatus(res.status) || attempt === maxAttempts) {
        return res;
      }
    } catch (err) {
      if (err instanceof DriveAuthExpiredError) throw err;
      lastError = err;
      if (attempt === maxAttempts) throw err;
    }
    const backoffMs = Math.min(2000, 180 * Math.pow(2, attempt - 1));
    await new Promise((r) => setTimeout(r, backoffMs));
  }
  throw lastError instanceof Error ? lastError : new Error('Google Drive network request failed');
}

function escapeDriveQueryValue(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

export async function verifyCustomerDriveSession(
  accessToken: string,
  fetchImpl: FetchLike = fetch
): Promise<{ email: string | null; displayName: string | null }> {
  const res = await fetchWithRetry(
    `${DRIVE_API_BASE}/about?fields=user(emailAddress,displayName)`,
    {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
    fetchImpl
  );
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Unable to verify Google Drive session (HTTP ${res.status}): ${errText.slice(0, 180)}`);
  }
  const data = (await res.json()) as {
    user?: { emailAddress?: string; displayName?: string };
  };
  return {
    email: data?.user?.emailAddress || null,
    displayName: data?.user?.displayName || null,
  };
}

export async function findOrCreateCustomerDriveFolder(
  accessToken: string,
  fetchImpl: FetchLike = fetch,
  folderName: string = USER_DRIVE_FOLDER_NAME
): Promise<{ folderId: string; folderName: string }> {
  const query = encodeURIComponent(
    `name = '${escapeDriveQueryValue(folderName)}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`
  );
  const searchRes = await fetchWithRetry(
    `${DRIVE_API_BASE}/files?q=${query}&spaces=drive&fields=files(id,name)&pageSize=10`,
    {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
    fetchImpl
  );

  if (!searchRes.ok) {
    const errText = await searchRes.text().catch(() => '');
    throw new Error(`Failed to locate Google Drive backup folder (HTTP ${searchRes.status}): ${errText.slice(0, 180)}`);
  }

  const found = (await searchRes.json()) as { files?: Array<{ id?: string; name?: string }> };
  const existing = (found.files || []).find((f) => Boolean(f.id));
  if (existing?.id) {
    return { folderId: existing.id, folderName: existing.name || folderName };
  }

  const createRes = await fetchWithRetry(
    `${DRIVE_API_BASE}/files?fields=id,name`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        name: folderName,
        mimeType: 'application/vnd.google-apps.folder',
      }),
    },
    fetchImpl
  );

  if (!createRes.ok) {
    const errText = await createRes.text().catch(() => '');
    throw new Error(`Failed to create Google Drive backup folder (HTTP ${createRes.status}): ${errText.slice(0, 180)}`);
  }

  const created = (await createRes.json()) as { id?: string; name?: string };
  if (!created?.id) {
    throw new Error('Google Drive folder creation did not return a folder ID.');
  }
  return { folderId: created.id, folderName: created.name || folderName };
}

export function isDriveFileOwnedByCustomer(
  file: { name?: string; appProperties?: Record<string, string> },
  uid: string
): boolean {
  const props = file.appProperties || {};
  if (props.kutumbaScope === 'family_admin') return false;
  const taggedUid = props.kutumbaUserId || props.kutumbaUid;
  if (taggedUid) {
    return taggedUid === uid;
  }
  // Legacy fallback only when no customer UID was tagged: accept customer filenames for matching uid prefix
  const name = (file.name || '').toLowerCase();
  if (name.includes('admin')) return false;
  return name.includes(`_${uid.slice(0, 6).toLowerCase()}`) || props.kutumbaScope === 'personal_cloud';
}

export async function listCustomerDriveBackups(params: {
  accessToken: string;
  uid: string;
  folderId?: string | null;
  fetchImpl?: FetchLike;
}): Promise<{ folderId: string; folderName: string; files: DriveBackupFileItem[] }> {
  const fetchImpl = params.fetchImpl || fetch;
  let folderId = params.folderId || null;
  let folderName = USER_DRIVE_FOLDER_NAME;

  if (!folderId) {
    const folder = await findOrCreateCustomerDriveFolder(params.accessToken, fetchImpl);
    folderId = folder.folderId;
    folderName = folder.folderName;
  }

  const q = encodeURIComponent(`'${escapeDriveQueryValue(folderId)}' in parents and trashed = false`);
  const listRes = await fetchWithRetry(
    `${DRIVE_API_BASE}/files?q=${q}&orderBy=createdTime%20desc&pageSize=80&fields=files(id,name,size,createdTime,modifiedTime,appProperties,mimeType)`,
    {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${params.accessToken}`,
      },
    },
    fetchImpl
  );

  if (!listRes.ok) {
    const errText = await listRes.text().catch(() => '');
    throw new Error(`Failed to list Google Drive backups (HTTP ${listRes.status}): ${errText.slice(0, 180)}`);
  }

  const payload = (await listRes.json()) as {
    files?: Array<{
      id: string;
      name: string;
      size?: string | number;
      createdTime?: string;
      modifiedTime?: string;
      mimeType?: string;
      appProperties?: Record<string, string>;
    }>;
  };

  const files: DriveBackupFileItem[] = (payload.files || [])
    .filter(
      (f) =>
        f.mimeType !== 'application/vnd.google-apps.folder' &&
        (/\.(zip|json)$/i.test(f.name || '') || f.appProperties?.kutumbaApp === 'KutumbaFinance') &&
        isDriveFileOwnedByCustomer(f, params.uid)
    )
    .map((f) => ({
      id: f.id,
      name: f.name,
      sizeBytes: Number(f.size || 0),
      createdTime: f.createdTime || f.modifiedTime || new Date().toISOString(),
      modifiedTime: f.modifiedTime,
      appProperties: f.appProperties,
    }));

  return { folderId, folderName, files };
}

async function buildMultipartDriveBody(
  metadata: Record<string, any>,
  zipBytes: Uint8Array,
  boundary: string
): Promise<Uint8Array> {
  const encoder = new TextEncoder();
  const part1 = encoder.encode(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n` +
      `--${boundary}\r\nContent-Type: application/zip\r\n\r\n`
  );
  const closing = encoder.encode(`\r\n--${boundary}--`);
  const total = new Uint8Array(part1.length + zipBytes.length + closing.length);
  total.set(part1, 0);
  total.set(zipBytes, part1.length);
  total.set(closing, part1.length + zipBytes.length);
  return total;
}

export async function uploadCustomerBackupToDrive(params: {
  accessToken: string;
  uid: string;
  userEmail?: string | null;
  folderId?: string | null;
  fileName: string;
  zipBlob: Blob;
  sha256: string;
  source: 'auto' | 'manual' | 'pre_restore';
  uploadFileCount: number;
  encrypted?: boolean;
  recordCounts?: RestoreVerificationReport['recordCounts'];
  fetchImpl?: FetchLike;
  isRestoreRunning?: () => boolean;
}): Promise<{
  driveFile: DriveBackupFileItem;
  folderId: string;
  folderName: string;
  verified: boolean;
  deduplicated: boolean;
}> {
  const fetchImpl = params.fetchImpl || fetch;
  const folder = params.folderId
    ? { folderId: params.folderId, folderName: USER_DRIVE_FOLDER_NAME }
    : await findOrCreateCustomerDriveFolder(params.accessToken, fetchImpl);

  const zipBuffer = await params.zipBlob.arrayBuffer();
  const zipBytes = new Uint8Array(zipBuffer);

  // Deduplicate identical payload (same user + same sha256) in the same folder when not pre_restore
  if (params.source !== 'pre_restore') {
    const existingList = await listCustomerDriveBackups({
      accessToken: params.accessToken,
      uid: params.uid,
      folderId: folder.folderId,
      fetchImpl,
    }).catch(() => null);
    const duplicate = existingList?.files.find(
      (f) =>
        f.appProperties?.sha256 === params.sha256 &&
        f.appProperties?.kutumbaUserId === params.uid &&
        Number(f.sizeBytes) === zipBytes.byteLength
    );
    if (duplicate) {
      return {
        driveFile: duplicate,
        folderId: folder.folderId,
        folderName: folder.folderName,
        verified: true,
        deduplicated: true,
      };
    }
  }

  const boundary = `kutumba_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const appProperties: Record<string, string> = {
    kutumbaApp: 'KutumbaFinance',
    kutumbaScope: 'personal_cloud',
    kutumbaUserId: params.uid.slice(0, 120),
    sha256: params.sha256.slice(0, 120),
    source: params.source,
    uploadFileCount: String(params.uploadFileCount || 0),
    encrypted: params.encrypted ? 'true' : 'false',
    vehicleCount: String(params.recordCounts?.vehicles ?? 0),
  };
  if (params.userEmail) {
    appProperties.kutumbaUserEmail = params.userEmail.slice(0, 100);
  }

  const metadata = {
    name: params.fileName,
    parents: [folder.folderId],
    mimeType: 'application/zip',
    appProperties,
  };

  const multipartBytes = await buildMultipartDriveBody(metadata, zipBytes, boundary);

  const uploadRes = await fetchWithRetry(
    `${DRIVE_UPLOAD_BASE}/files?uploadType=multipart&fields=id,name,size,createdTime,modifiedTime,appProperties`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${params.accessToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body: multipartBytes.buffer.slice(
        multipartBytes.byteOffset,
        multipartBytes.byteOffset + multipartBytes.byteLength
      ) as ArrayBuffer,
    },
    fetchImpl
  );

  if (!uploadRes.ok) {
    const errText = await uploadRes.text().catch(() => '');
    throw new Error(`Google Drive upload failed (HTTP ${uploadRes.status}): ${errText.slice(0, 200)}`);
  }

  const created = (await uploadRes.json()) as {
    id?: string;
    name?: string;
    size?: string | number;
    createdTime?: string;
    modifiedTime?: string;
    appProperties?: Record<string, string>;
  };

  if (!created?.id) {
    throw new Error('Google Drive upload did not return a valid file ID.');
  }

  const remoteSize = Number(created.size ?? zipBytes.byteLength);
  if (remoteSize !== zipBytes.byteLength || created.appProperties?.sha256 !== params.sha256) {
    throw new Error(
      `Uploaded Drive file verification mismatch (expected ${zipBytes.byteLength} bytes / ${params.sha256.slice(0, 10)}, got ${remoteSize} bytes).`
    );
  }

  // Enforce retention cleanly (keep latest 30 customer backups, never deleting pre_restore snapshots or while a restore is running)
  try {
    const canPrune = !params.isRestoreRunning || !params.isRestoreRunning();
    if (canPrune) {
      const current = await listCustomerDriveBackups({
        accessToken: params.accessToken,
        uid: params.uid,
        folderId: folder.folderId,
        fetchImpl,
      });
      const prunable = current.files.filter(
        (f) => f.id !== created.id && f.appProperties?.source !== 'pre_restore'
      );
      if (prunable.length > USER_DRIVE_MAX_RETENTION) {
        const toDelete = prunable.slice(USER_DRIVE_MAX_RETENTION);
        await Promise.all(
          toDelete.map((oldFile) =>
            fetchImpl(`${DRIVE_API_BASE}/files/${encodeURIComponent(oldFile.id)}`, {
              method: 'DELETE',
              headers: { Authorization: `Bearer ${params.accessToken}` },
            }).catch(() => undefined)
          )
        );
      }
    }
  } catch {
    // Non-fatal retention pruning
  }

  return {
    driveFile: {
      id: created.id,
      name: created.name || params.fileName,
      sizeBytes: remoteSize,
      createdTime: created.createdTime || new Date().toISOString(),
      modifiedTime: created.modifiedTime,
      appProperties: created.appProperties || appProperties,
    },
    folderId: folder.folderId,
    folderName: folder.folderName,
    verified: true,
    deduplicated: false,
  };
}

export async function downloadCustomerDriveBackup(params: {
  accessToken: string;
  fileId: string;
  uid?: string;
  fetchImpl?: FetchLike;
}): Promise<{ arrayBuffer: ArrayBuffer; bytes: Uint8Array }> {
  const fetchImpl = params.fetchImpl || fetch;

  // When customer uid is supplied, verify Google Drive file ownership metadata BEFORE downloading payload
  if (params.uid) {
    const metaRes = await fetchWithRetry(
      `${DRIVE_API_BASE}/files/${encodeURIComponent(params.fileId)}?fields=id,name,appProperties`,
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${params.accessToken}`,
        },
      },
      fetchImpl
    );
    if (!metaRes.ok) {
      const errText = await metaRes.text().catch(() => '');
      throw new Error(`Failed to verify Google Drive backup metadata (HTTP ${metaRes.status}): ${errText.slice(0, 180)}`);
    }
    const meta = (await metaRes.json()) as {
      id?: string;
      name?: string;
      appProperties?: Record<string, string>;
    };
    if (!isDriveFileOwnedByCustomer(meta, params.uid)) {
      throw new Error(
        'Security blocked: Unauthorized Google Drive backup file does not belong to your customer account.'
      );
    }
  }

  const res = await fetchWithRetry(
    `${DRIVE_API_BASE}/files/${encodeURIComponent(params.fileId)}?alt=media`,
    {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${params.accessToken}`,
      },
    },
    fetchImpl
  );
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Failed to download backup from Google Drive (HTTP ${res.status}): ${errText.slice(0, 180)}`);
  }
  const arrayBuffer = await res.arrayBuffer();
  return {
    arrayBuffer,
    bytes: new Uint8Array(arrayBuffer),
  };
}
