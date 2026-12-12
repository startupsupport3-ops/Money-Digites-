/**
 * Persistent IndexedDB Offline-First Database, Sync Queue & Media Queue Store
 * Database: amily_finance_offline_db (v1)
 * Object stores:
 *   - crypto_keys: device-local non-extractable AES-GCM CryptoKey
 *   - db_state: encrypted FamilyFinanceDB snapshot & sync metadata
 *   - sync_queue: durable ordered FIFO mutation queue awaiting cloud confirmation
 *   - media_queue: local bills/receipts/photos stored as DataURLs for offline access + upload sync
 *   - auth_cache: encrypted session & sync token metadata (never plaintext passwords)
 */

import { FamilyFinanceDB, OfflineMediaItem, SyncErrorEntry, SyncMutation } from '../types/finance';
import {
  decryptPayload,
  encryptPayload,
  generateDeviceAesKey,
} from './localCrypto';

const BASE_IDB_NAME = 'amily_finance_offline_db';
const IDB_VERSION = 1;

const STORE_CRYPTO_KEYS = 'crypto_keys';
const STORE_DB_STATE = 'db_state';
const STORE_SYNC_QUEUE = 'sync_queue';
const STORE_MEDIA_QUEUE = 'media_queue';
const STORE_AUTH_CACHE = 'auth_cache';

const DB_STATE_PRIMARY_KEY = 'primary_snapshot';
const DEVICE_AES_KEY_ID = 'device_aes_key';
const AUTH_SESSION_KEY_ID = 'active_auth_session';

export interface StoredDbEnvelope {
  id: string;
  payload: any; // EncryptedEnvelope or FamilyFinanceDB
  lastSyncedAt: string | null;
  serverRevision: number;
  updatedAt: string;
}

export interface OfflineAuthCache {
  syncToken?: string;
  adminToken?: string;
  adminExpiresAt?: number;
  offlineVerifierSalt?: string;
  offlineVerifierHash?: string;
  lastAuthenticatedAt?: string;
  syncErrorHistory?: SyncErrorEntry[];
  firebaseUid?: string;
  firebaseEmail?: string | null;
  firebaseDisplayName?: string | null;
}

let activeNamespace = 'admin';
let activeDbInstance: IDBDatabase | null = null;
let dbPromise: Promise<IDBDatabase> | null = null;
const memoryMediaCache = new Map<string, string>();

function sanitizeNamespace(ns: string): string {
  const cleaned = ns.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 96);
  return cleaned || 'admin';
}

function getCurrentIdbName(): string {
  return activeNamespace === 'admin'
    ? BASE_IDB_NAME
    : `${BASE_IDB_NAME}_${activeNamespace}`;
}

export function setActiveOfflineNamespace(namespace: string): void {
  const normalized = sanitizeNamespace(namespace);
  if (normalized === activeNamespace) return;
  activeNamespace = normalized;
  if (activeDbInstance) {
    try {
      activeDbInstance.close();
    } catch {
      // Ignore close error
    }
    activeDbInstance = null;
  }
  dbPromise = null;
  memoryMediaCache.clear();
}

export function getActiveOfflineNamespace(): string {
  return activeNamespace;
}

function openIndexedDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('IndexedDB is not supported in this environment'));
  }
  if (dbPromise) return dbPromise;

  const targetName = getCurrentIdbName();
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(targetName, IDB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_CRYPTO_KEYS)) {
        db.createObjectStore(STORE_CRYPTO_KEYS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_DB_STATE)) {
        db.createObjectStore(STORE_DB_STATE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_SYNC_QUEUE)) {
        db.createObjectStore(STORE_SYNC_QUEUE, { keyPath: 'mutationId' });
      }
      if (!db.objectStoreNames.contains(STORE_MEDIA_QUEUE)) {
        db.createObjectStore(STORE_MEDIA_QUEUE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_AUTH_CACHE)) {
        db.createObjectStore(STORE_AUTH_CACHE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => {
      activeDbInstance = req.result;
      resolve(req.result);
    };
    req.onerror = () => {
      dbPromise = null;
      reject(req.error || new Error('Failed to open IndexedDB'));
    };
  });

  return dbPromise;
}

function idbRequest<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function stripServerSecrets(db: FamilyFinanceDB): FamilyFinanceDB {
  const cloned = JSON.parse(JSON.stringify(db)) as FamilyFinanceDB;
  if (cloned.settings) {
    delete cloned.settings.passwordHash;
    delete cloned.settings.salt;
    delete cloned.settings.securityAnswerHash;
  }
  return cloned;
}

async function getOrCreateDeviceKey(): Promise<CryptoKey | null> {
  try {
    const idb = await openIndexedDb();
    const tx = idb.transaction(STORE_CRYPTO_KEYS, 'readonly');
    const existing = await idbRequest<{ id: string; key: CryptoKey } | undefined>(
      tx.objectStore(STORE_CRYPTO_KEYS).get(DEVICE_AES_KEY_ID)
    );
    if (existing?.key) return existing.key;

    const generated = await generateDeviceAesKey();
    if (!generated) return null;

    const writeTx = idb.transaction(STORE_CRYPTO_KEYS, 'readwrite');
    await idbRequest(
      writeTx.objectStore(STORE_CRYPTO_KEYS).put({ id: DEVICE_AES_KEY_ID, key: generated })
    );
    return generated;
  } catch {
    return null;
  }
}

export async function saveOfflineDbSnapshot(
  db: FamilyFinanceDB,
  meta?: { lastSyncedAt?: string | null; serverRevision?: number }
): Promise<void> {
  const safeDb = stripServerSecrets(db);
  const idb = await openIndexedDb();
  const key = await getOrCreateDeviceKey();

  const readTx = idb.transaction(STORE_DB_STATE, 'readonly');
  const existing = await idbRequest<StoredDbEnvelope | undefined>(
    readTx.objectStore(STORE_DB_STATE).get(DB_STATE_PRIMARY_KEY)
  );

  const encryptedPayload = await encryptPayload(safeDb, key);
  const record: StoredDbEnvelope = {
    id: DB_STATE_PRIMARY_KEY,
    payload: encryptedPayload,
    lastSyncedAt:
      meta?.lastSyncedAt !== undefined ? meta.lastSyncedAt : existing?.lastSyncedAt ?? null,
    serverRevision:
      meta?.serverRevision !== undefined
        ? meta.serverRevision
        : db.syncRevision ?? existing?.serverRevision ?? 0,
    updatedAt: new Date().toISOString(),
  };

  const writeTx = idb.transaction(STORE_DB_STATE, 'readwrite');
  await idbRequest(writeTx.objectStore(STORE_DB_STATE).put(record));
}

export async function loadOfflineDbSnapshot(): Promise<{
  db: FamilyFinanceDB | null;
  lastSyncedAt: string | null;
  serverRevision: number;
}> {
  try {
    const idb = await openIndexedDb();
    const key = await getOrCreateDeviceKey();
    const tx = idb.transaction(STORE_DB_STATE, 'readonly');
    const record = await idbRequest<StoredDbEnvelope | undefined>(
      tx.objectStore(STORE_DB_STATE).get(DB_STATE_PRIMARY_KEY)
    );
    if (!record?.payload) {
      return { db: null, lastSyncedAt: null, serverRevision: 0 };
    }
    const decrypted = await decryptPayload<FamilyFinanceDB>(record.payload, key);
    if (decrypted && Array.isArray(decrypted.rentalHouses)) {
      return {
        db: decrypted,
        lastSyncedAt: record.lastSyncedAt || null,
        serverRevision: record.serverRevision || 0,
      };
    }
  } catch (err) {
    console.warn('Unable to read IndexedDB snapshot:', err);
  }
  return { db: null, lastSyncedAt: null, serverRevision: 0 };
}

// --- SYNC QUEUE OPERATIONS ---

export async function enqueueSyncMutation(mutation: SyncMutation): Promise<void> {
  const idb = await openIndexedDb();
  const tx = idb.transaction(STORE_SYNC_QUEUE, 'readwrite');
  await idbRequest(tx.objectStore(STORE_SYNC_QUEUE).put(mutation));
}

export async function getPendingSyncMutations(): Promise<SyncMutation[]> {
  try {
    const idb = await openIndexedDb();
    const tx = idb.transaction(STORE_SYNC_QUEUE, 'readonly');
    const items = await idbRequest<SyncMutation[]>(tx.objectStore(STORE_SYNC_QUEUE).getAll());
    // Maintain chronological FIFO order by clientTimestamp
    return (items || []).sort((a, b) =>
      a.clientTimestamp > b.clientTimestamp ? 1 : a.clientTimestamp < b.clientTimestamp ? -1 : 0
    );
  } catch {
    return [];
  }
}

export async function updateSyncMutation(mutation: SyncMutation): Promise<void> {
  const idb = await openIndexedDb();
  const tx = idb.transaction(STORE_SYNC_QUEUE, 'readwrite');
  await idbRequest(tx.objectStore(STORE_SYNC_QUEUE).put(mutation));
}

export async function removeSyncMutations(mutationIds: string[]): Promise<void> {
  if (!mutationIds.length) return;
  const idb = await openIndexedDb();
  const tx = idb.transaction(STORE_SYNC_QUEUE, 'readwrite');
  const store = tx.objectStore(STORE_SYNC_QUEUE);
  await Promise.all(mutationIds.map((id) => idbRequest(store.delete(id))));
}

export async function replaceAllSyncMutations(mutations: SyncMutation[]): Promise<void> {
  const idb = await openIndexedDb();
  const tx = idb.transaction(STORE_SYNC_QUEUE, 'readwrite');
  const store = tx.objectStore(STORE_SYNC_QUEUE);
  await idbRequest(store.clear());
  await Promise.all(mutations.map((m) => idbRequest(store.put(m))));
}

// --- OFFLINE MEDIA / RECEIPT PHOTO QUEUE ---

export async function saveOfflineMediaItem(item: OfflineMediaItem): Promise<void> {
  memoryMediaCache.set(item.id, item.dataUrl);
  const idb = await openIndexedDb();
  const tx = idb.transaction(STORE_MEDIA_QUEUE, 'readwrite');
  await idbRequest(tx.objectStore(STORE_MEDIA_QUEUE).put(item));
}

export async function getOfflineMediaItem(id: string): Promise<OfflineMediaItem | null> {
  try {
    const idb = await openIndexedDb();
    const tx = idb.transaction(STORE_MEDIA_QUEUE, 'readonly');
    const item = await idbRequest<OfflineMediaItem | undefined>(
      tx.objectStore(STORE_MEDIA_QUEUE).get(id)
    );
    if (item?.dataUrl) {
      memoryMediaCache.set(item.id, item.dataUrl);
    }
    return item || null;
  } catch {
    return null;
  }
}

export async function getPendingMediaUploads(): Promise<OfflineMediaItem[]> {
  try {
    const idb = await openIndexedDb();
    const tx = idb.transaction(STORE_MEDIA_QUEUE, 'readonly');
    const all = await idbRequest<OfflineMediaItem[]>(tx.objectStore(STORE_MEDIA_QUEUE).getAll());
    return (all || []).filter((item) => item.status === 'pending');
  } catch {
    return [];
  }
}

export async function markOfflineMediaUploaded(id: string, uploadedUrl: string): Promise<void> {
  const existing = await getOfflineMediaItem(id);
  if (!existing) return;
  await saveOfflineMediaItem({
    ...existing,
    status: 'uploaded',
    uploadedUrl,
  });
}

export function getMemoryCachedMediaDataUrl(mediaId: string): string | null {
  return memoryMediaCache.get(mediaId) || null;
}

// --- AUTH CACHE (ENCRYPTED SESSION & OFFLINE VERIFIER) ---

export async function saveOfflineAuthCache(
  patch: Partial<OfflineAuthCache>
): Promise<OfflineAuthCache> {
  const existing = await loadOfflineAuthCache();
  const next: OfflineAuthCache = { ...existing, ...patch };
  try {
    const idb = await openIndexedDb();
    const key = await getOrCreateDeviceKey();
    const payload = await encryptPayload(next, key);
    const tx = idb.transaction(STORE_AUTH_CACHE, 'readwrite');
    await idbRequest(tx.objectStore(STORE_AUTH_CACHE).put({ id: AUTH_SESSION_KEY_ID, payload }));
  } catch {
    // Ignore IDB failure
  }
  return next;
}

export async function loadOfflineAuthCache(): Promise<OfflineAuthCache> {
  try {
    const idb = await openIndexedDb();
    const key = await getOrCreateDeviceKey();
    const tx = idb.transaction(STORE_AUTH_CACHE, 'readonly');
    const rec = await idbRequest<{ id: string; payload: any } | undefined>(
      tx.objectStore(STORE_AUTH_CACHE).get(AUTH_SESSION_KEY_ID)
    );
    if (!rec?.payload) return {};
    const decrypted = await decryptPayload<OfflineAuthCache>(rec.payload, key);
    return decrypted || {};
  } catch {
    return {};
  }
}

export async function clearOfflineAdminSession(): Promise<void> {
  await saveOfflineAuthCache({
    adminToken: undefined,
    adminExpiresAt: undefined,
  });
}

export async function clearOfflineFirebaseSession(): Promise<void> {
  await saveOfflineAuthCache({
    firebaseUid: undefined,
    firebaseEmail: undefined,
    firebaseDisplayName: undefined,
  });
}

export async function loadSyncErrorHistory(): Promise<SyncErrorEntry[]> {
  const cache = await loadOfflineAuthCache();
  return Array.isArray(cache.syncErrorHistory) ? cache.syncErrorHistory : [];
}

export async function appendSyncErrorHistory(
  entry: SyncErrorEntry
): Promise<SyncErrorEntry[]> {
  const existing = await loadSyncErrorHistory();
  const next = [entry, ...existing].slice(0, 25);
  await saveOfflineAuthCache({ syncErrorHistory: next });
  return next;
}

export async function clearSyncErrorHistoryStore(): Promise<void> {
  await saveOfflineAuthCache({ syncErrorHistory: [] });
}
