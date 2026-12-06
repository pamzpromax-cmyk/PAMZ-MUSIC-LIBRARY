import type {
  NetworkUsageStats,
  OfflineAdminDraft,
  OfflineAdminUploadItem,
  OfflineSavedLyric,
  SyncOperationRecord,
} from '../types.ts';

const DB_NAME = 'pamz_hybrid_vault';
const DB_VERSION = 1;

const STORES = {
  BLOBS: 'downloaded_blobs',
  LYRICS: 'saved_lyrics',
  SNAPSHOT: 'user_snapshot',
  SYNC_QUEUE: 'sync_queue',
  NETWORK_USAGE: 'network_usage',
  ADMIN_VAULT: 'admin_vault',
  ADMIN_UPLOAD_BLOBS: 'admin_upload_blobs',
} as const;

export interface DownloadedMediaBlobRecord {
  id: string; // `${mediaType}:${mediaId}`
  mediaId: string;
  mediaType: 'song' | 'movie' | 'video' | 'episode' | 'audiobook' | 'podcast_episode' | 'book';
  title: string;
  subtitle?: string;
  artworkUrl?: string;
  mimeType: string;
  sizeBytes: number;
  blob: Blob;
  updatedAt: string;
}

export interface StorageBreakdown {
  musicBytes: number;
  moviesBytes: number;
  videosBytes: number;
  lyricsBytes: number;
  otherBytes: number;
  totalBytes: number;
  counts: {
    music: number;
    movies: number;
    videos: number;
    lyrics: number;
    other: number;
  };
}

export interface EncryptedAdminVaultPayload {
  userUid: string;
  userEmail: string;
  role: string;
  expiresAt: string;
  overview: unknown;
  drafts: OfflineAdminDraft[];
  uploads: OfflineAdminUploadItem[];
  savedAt: string;
}

interface EncryptedVaultWrapper {
  key: string;
  userUid: string;
  userEmail: string;
  role: string;
  expiresAt: string;
  ivBase64: string;
  cipherBase64: string;
  saltBase64: string;
  updatedAt: string;
}

function openVaultDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORES.BLOBS)) {
        db.createObjectStore(STORES.BLOBS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.LYRICS)) {
        db.createObjectStore(STORES.LYRICS, { keyPath: 'lyricId' });
      }
      if (!db.objectStoreNames.contains(STORES.SNAPSHOT)) {
        db.createObjectStore(STORES.SNAPSHOT, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(STORES.SYNC_QUEUE)) {
        db.createObjectStore(STORES.SYNC_QUEUE, { keyPath: 'operationId' });
      }
      if (!db.objectStoreNames.contains(STORES.NETWORK_USAGE)) {
        db.createObjectStore(STORES.NETWORK_USAGE, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(STORES.ADMIN_VAULT)) {
        db.createObjectStore(STORES.ADMIN_VAULT, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(STORES.ADMIN_UPLOAD_BLOBS)) {
        db.createObjectStore(STORES.ADMIN_UPLOAD_BLOBS, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed opening IndexedDB'));
  });
}

async function idbGet<T>(storeName: string, key: string): Promise<T | null> {
  try {
    const db = await openVaultDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).get(key);
      req.onsuccess = () => resolve((req.result as T) ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

async function idbGetAll<T>(storeName: string): Promise<T[]> {
  try {
    const db = await openVaultDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => resolve((req.result as T[]) || []);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

async function idbPut<T>(storeName: string, value: T): Promise<void> {
  const db = await openVaultDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error(`IndexedDB write failed for ${storeName}`));
      tx.onabort = () => reject(tx.error || new Error(`IndexedDB write was aborted for ${storeName}`));
      const req = tx.objectStore(storeName).put(value);
      req.onerror = () => reject(req.error || new Error(`IndexedDB put failed for ${storeName}`));
    });
  } catch (error) {
    console.error(`PAMZ offline storage could not save data in "${storeName}".`, error);
    throw error;
  } finally {
    db.close();
  }
}

async function idbDelete(storeName: string, key: string): Promise<void> {
  const db = await openVaultDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error(`IndexedDB delete failed for ${storeName}`));
      tx.onabort = () => reject(tx.error || new Error(`IndexedDB delete was aborted for ${storeName}`));
      const req = tx.objectStore(storeName).delete(key);
      req.onerror = () => reject(req.error || new Error(`IndexedDB delete request failed for ${storeName}`));
    });
  } catch (error) {
    console.error(`PAMZ offline storage could not delete data in "${storeName}".`, error);
    throw error;
  } finally {
    db.close();
  }
}

/* ---------------- Media Blobs (Music, Movies, Videos, etc.) ---------------- */

export function makeMediaBlobKey(mediaType: string, mediaId: string): string {
  return `${mediaType}:${mediaId}`;
}

export async function saveDownloadedMediaBlob(record: DownloadedMediaBlobRecord): Promise<void> {
  await idbPut(STORES.BLOBS, record);
}

export async function getDownloadedMediaBlob(
  mediaType: string,
  mediaId: string
): Promise<DownloadedMediaBlobRecord | null> {
  return idbGet<DownloadedMediaBlobRecord>(STORES.BLOBS, makeMediaBlobKey(mediaType, mediaId));
}

export async function listDownloadedMediaBlobs(): Promise<DownloadedMediaBlobRecord[]> {
  return idbGetAll<DownloadedMediaBlobRecord>(STORES.BLOBS);
}

export async function deleteDownloadedMediaBlob(id: string): Promise<void> {
  await idbDelete(STORES.BLOBS, id);
}

/* ---------------- Offline Saved Lyrics ---------------- */

export async function saveOfflineLyric(lyric: OfflineSavedLyric): Promise<void> {
  await idbPut(STORES.LYRICS, lyric);
}

export async function listOfflineLyrics(): Promise<OfflineSavedLyric[]> {
  return idbGetAll<OfflineSavedLyric>(STORES.LYRICS);
}

export async function deleteOfflineLyric(lyricId: string): Promise<void> {
  await idbDelete(STORES.LYRICS, lyricId);
}

/* ---------------- User Hybrid Snapshot ---------------- */

export interface UserOfflineSnapshot {
  key: string; // userId or 'guest'
  catalog: Record<string, unknown>;
  userProfile?: unknown;
  userSettings?: unknown;
  favorites?: unknown[];
  playlists?: unknown[];
  playlistItems?: unknown[];
  downloads?: unknown[];
  watchHistory?: unknown[];
  listeningHistory?: unknown[];
  readingProgress?: unknown[];
  notifications?: unknown[];
  updatedAt: string;
}

export async function saveUserSnapshot(snapshot: UserOfflineSnapshot): Promise<void> {
  await idbPut(STORES.SNAPSHOT, snapshot);
}

export async function loadUserSnapshot(userKey: string): Promise<UserOfflineSnapshot | null> {
  return idbGet<UserOfflineSnapshot>(STORES.SNAPSHOT, userKey);
}

/* ---------------- Hybrid Sync Operation Queue ---------------- */

export async function enqueueSyncOp(op: SyncOperationRecord): Promise<void> {
  const existing = await idbGetAll<SyncOperationRecord>(STORES.SYNC_QUEUE);
  // Deduplicate pending identical entity operations so offline edits collapse cleanly
  const dup = existing.find(
    (item) =>
      item.userId === op.userId &&
      item.entityType === op.entityType &&
      item.entityId === op.entityId &&
      item.action === op.action &&
      (item.status === 'pending' || item.status === 'failed')
  );
  if (dup) {
    await idbDelete(STORES.SYNC_QUEUE, dup.operationId);
  }
  await idbPut(STORES.SYNC_QUEUE, op);
}

export async function listSyncOps(userId?: string): Promise<SyncOperationRecord[]> {
  const all = await idbGetAll<SyncOperationRecord>(STORES.SYNC_QUEUE);
  const filtered = userId ? all.filter((o) => o.userId === userId) : all;
  return filtered.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

export async function updateSyncOp(op: SyncOperationRecord): Promise<void> {
  await idbPut(STORES.SYNC_QUEUE, op);
}

export async function deleteSyncOp(operationId: string): Promise<void> {
  await idbDelete(STORES.SYNC_QUEUE, operationId);
}

export async function clearCompletedSyncOps(userId: string): Promise<void> {
  const all = await listSyncOps(userId);
  await Promise.all(
    all.filter((o) => o.status === 'completed').map((o) => idbDelete(STORES.SYNC_QUEUE, o.operationId))
  );
}

/* ---------------- Storage Manager Breakdown & Cache Clearing ---------------- */

export async function computeStorageBreakdown(): Promise<StorageBreakdown> {
  const blobs = await listDownloadedMediaBlobs();
  const lyrics = await listOfflineLyrics();

  let musicBytes = 0;
  let moviesBytes = 0;
  let videosBytes = 0;
  let otherBytes = 0;
  let music = 0;
  let movies = 0;
  let videos = 0;
  let other = 0;

  for (const b of blobs) {
    const size = Math.max(0, b.sizeBytes || b.blob?.size || 0);
    if (b.mediaType === 'song' || b.mediaType === 'audiobook' || b.mediaType === 'podcast_episode') {
      musicBytes += size;
      music += 1;
    } else if (b.mediaType === 'movie' || b.mediaType === 'episode') {
      moviesBytes += size;
      movies += 1;
    } else if (b.mediaType === 'video') {
      videosBytes += size;
      videos += 1;
    } else {
      otherBytes += size;
      other += 1;
    }
  }

  let lyricsBytes = 0;
  for (const l of lyrics) {
    lyricsBytes += Math.max(0, l.sizeBytes || new TextEncoder().encode(l.lyricsText || '').length);
  }

  return {
    musicBytes,
    moviesBytes,
    videosBytes,
    lyricsBytes,
    otherBytes,
    totalBytes: musicBytes + moviesBytes + videosBytes + lyricsBytes + otherBytes,
    counts: {
      music,
      movies,
      videos,
      lyrics: lyrics.length,
      other,
    },
  };
}

export async function clearOfflineCategory(
  category: 'music' | 'movies' | 'videos' | 'lyrics' | 'all'
): Promise<number> {
  let removed = 0;
  if (category === 'lyrics' || category === 'all') {
    const lyrics = await listOfflineLyrics();
    await Promise.all(lyrics.map((l) => idbDelete(STORES.LYRICS, l.lyricId)));
    removed += lyrics.length;
  }

  if (category !== 'lyrics') {
    const blobs = await listDownloadedMediaBlobs();
    const targetBlobs = blobs.filter((b) => {
      if (category === 'all') return true;
      if (category === 'music') {
        return b.mediaType === 'song' || b.mediaType === 'audiobook' || b.mediaType === 'podcast_episode';
      }
      if (category === 'movies') {
        return b.mediaType === 'movie' || b.mediaType === 'episode';
      }
      if (category === 'videos') {
        return b.mediaType === 'video';
      }
      return false;
    });
    await Promise.all(targetBlobs.map((b) => idbDelete(STORES.BLOBS, b.id)));
    removed += targetBlobs.length;
  }

  if (category === 'all' && typeof caches !== 'undefined') {
    const keys = await caches.keys();
    await Promise.all(keys.map((k) => caches.delete(k)));
  }

  return removed;
}

/* ---------------- Network Usage Persistence ---------------- */

export async function loadNetworkUsageStats(): Promise<NetworkUsageStats | null> {
  const rec = await idbGet<{ key: string; stats: NetworkUsageStats }>(STORES.NETWORK_USAGE, 'global');
  return rec?.stats ?? null;
}

export async function saveNetworkUsageStats(stats: NetworkUsageStats): Promise<void> {
  await idbPut(STORES.NETWORK_USAGE, { key: 'global', stats });
}

/* ---------------- AES-GCM Encrypted Offline Admin Vault ---------------- */

const DEVICE_SALT_STORAGE_KEY = 'pamz_device_vault_seed_v1';

function getDeviceVaultSeed(): string {
  try {
    let seed = localStorage.getItem(DEVICE_SALT_STORAGE_KEY);
    if (!seed) {
      const rnd = new Uint8Array(24);
      crypto.getRandomValues(rnd);
      seed = Array.from(rnd)
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
      localStorage.setItem(DEVICE_SALT_STORAGE_KEY, seed);
    }
    return seed;
  } catch {
    return 'pamz-ephemeral-device-seed';
  }
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function deriveVaultAesKey(userUid: string, salt: Uint8Array): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const baseMaterial = `${getDeviceVaultSeed()}::${userUid}::pamz_admin_vault`;
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    enc.encode(baseMaterial),
    { name: 'PBKDF2' },
    false,
    ['deriveKey']
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as unknown as BufferSource,
      iterations: 60000,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function saveEncryptedAdminVault(payload: EncryptedAdminVaultPayload): Promise<void> {
  if (!crypto?.subtle) return;
  const iv = new Uint8Array(12);
  const salt = new Uint8Array(16);
  crypto.getRandomValues(iv);
  crypto.getRandomValues(salt);
  const aesKey = await deriveVaultAesKey(payload.userUid, salt);
  const plaintext = new TextEncoder().encode(JSON.stringify(payload));
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as unknown as BufferSource },
    aesKey,
    plaintext
  );
  const wrapper: EncryptedVaultWrapper = {
    key: `vault:${payload.userUid}`,
    userUid: payload.userUid,
    userEmail: payload.userEmail,
    role: payload.role,
    expiresAt: payload.expiresAt,
    ivBase64: bytesToBase64(iv),
    cipherBase64: bytesToBase64(new Uint8Array(encrypted)),
    saltBase64: bytesToBase64(salt),
    updatedAt: new Date().toISOString(),
  };
  await idbPut(STORES.ADMIN_VAULT, wrapper);
}

export async function unlockEncryptedAdminVault(
  userUid: string
): Promise<EncryptedAdminVaultPayload | null> {
  if (!crypto?.subtle) return null;
  const wrapper = await idbGet<EncryptedVaultWrapper>(STORES.ADMIN_VAULT, `vault:${userUid}`);
  if (!wrapper || wrapper.userUid !== userUid) return null;
  if (new Date(wrapper.expiresAt).getTime() <= Date.now()) {
    await idbDelete(STORES.ADMIN_VAULT, `vault:${userUid}`);
    return null;
  }
  try {
    const salt = base64ToBytes(wrapper.saltBase64);
    const iv = base64ToBytes(wrapper.ivBase64);
    const cipher = base64ToBytes(wrapper.cipherBase64);
    const aesKey = await deriveVaultAesKey(userUid, salt);
    const decrypted = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as unknown as BufferSource },
      aesKey,
      cipher as unknown as BufferSource
    );
    const parsed = JSON.parse(new TextDecoder().decode(decrypted)) as EncryptedAdminVaultPayload;
    if (parsed.userUid !== userUid) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function clearEncryptedAdminVault(userUid: string): Promise<void> {
  await idbDelete(STORES.ADMIN_VAULT, `vault:${userUid}`);
}

export async function saveOfflineAdminUploadBlob(id: string, file: Blob): Promise<void> {
  await idbPut(STORES.ADMIN_UPLOAD_BLOBS, { id, blob: file });
}

export async function getOfflineAdminUploadBlob(id: string): Promise<Blob | null> {
  const row = await idbGet<{ id: string; blob: Blob }>(STORES.ADMIN_UPLOAD_BLOBS, id);
  return row?.blob ?? null;
}

export async function deleteOfflineAdminUploadBlob(id: string): Promise<void> {
  await idbDelete(STORES.ADMIN_UPLOAD_BLOBS, id);
}

export async function clearUserLocalData(userUid?: string): Promise<void> {
  if (userUid) {
    await idbDelete(STORES.SNAPSHOT, userUid);
    await clearEncryptedAdminVault(userUid);
    const ops = await listSyncOps(userUid);
    await Promise.all(ops.map((o) => idbDelete(STORES.SYNC_QUEUE, o.operationId)));
  }
  await clearOfflineCategory('all');
}
