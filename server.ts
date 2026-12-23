import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { Readable } from 'node:stream';
import { promisify } from 'node:util';
import dotenv from 'dotenv';
import express from 'express';
import { isSupabaseSnapshotConfigured, loadSupabaseSnapshot, saveSupabaseSnapshot } from './server/supabaseSnapshotStore.ts';
import {
  BRAND_IMAGES,
  INITIAL_ADVERTISEMENTS,
  INITIAL_AD_SETTINGS,
  INITIAL_ALBUMS,
  INITIAL_APP_PAGES,
  INITIAL_APP_SETTINGS,
  INITIAL_ARTISTS,
  INITIAL_AUDIOBOOKS,
  INITIAL_AUDIT_LOGS,
  INITIAL_BANNERS,
  INITIAL_BOOKS,
  INITIAL_CONTENT_RIGHTS,
  INITIAL_EPISODES,
  INITIAL_HOMEPAGE_SECTIONS,
  INITIAL_LYRICS,
  INITIAL_MOVIE_CATEGORIES,
  INITIAL_MOVIES,
  INITIAL_MUSIC_CATEGORIES,
  INITIAL_PERMISSIONS,
  INITIAL_PODCAST_EPISODES,
  INITIAL_PODCASTS,
  INITIAL_ROLES,
  INITIAL_SEASONS,
  INITIAL_SERIES,
  INITIAL_SONGS,
  INITIAL_UI_CONFIGS,
  INITIAL_VIDEOS,
} from './src/data/initialStore.ts';
import type {
  AdminUserRecord,
  AdSettings,
  AdvertisementItem,
  Album,
  AnalyticsEventRecord,
  AnalyticsEventType,
  AppPage,
  AppSettings,
  Artist,
  Audiobook,
  AuditLogItem,
  BannerItem,
  Book,
  ContentRight,
  DownloadItem,
  Episode,
  FavoriteItem,
  ListeningHistoryItem,
  LyricItem,
  MediaAsset,
  Movie,
  MovieCategory,
  MusicCategory,
  NotificationItem,
  PermissionItem,
  Playlist,
  PlaylistItem,
  Podcast,
  PodcastEpisode,
  ReadingProgressItem,
  ReportItem,
  Season,
  Series,
  Song,
  SyncOperationRecord,
  UiConfiguration,
  UploadJob,
  UserAccount,
  UserProfile,
  UserRole,
  UserRoleType,
  UserSettings,
  VideoItem,
  WatchHistoryItem,
} from './src/types.ts';
import {
  deleteCloudinaryAsset,
  downloadDatabaseSnapshotFromCloudinary,
  generateSignedCloudinaryUploadParams,
  getCloudinaryStatusSummary,
  getSignedCloudinaryDeliveryUrl,
  inferFileFormat,
  isCloudinaryConfigured,
  resolveCloudinaryResourceType,
  uploadBufferToCloudinary,
  uploadDatabaseSnapshotToCloudinary,
  validateCloudinaryFreePlanSize,
  type CloudinaryDeliveryType,
  type CloudinaryResourceType,
} from './server/cloudinaryStorage.ts';

dotenv.config();

const execFileAsync = promisify(execFile);
const ROOT_DIR = process.cwd();
const DATA_DIR = path.resolve(ROOT_DIR, 'data');
const DB_PATH = process.env.PAMZ_DB_PATH
  ? path.resolve(process.env.PAMZ_DB_PATH)
  : path.resolve(DATA_DIR, 'pamz_db.json');
const CACHE_DIR = path.resolve(ROOT_DIR, 'media_cache');
const UPLOADS_DIR = process.env.PAMZ_UPLOADS_DIR
  ? path.resolve(process.env.PAMZ_UPLOADS_DIR)
  : path.resolve(ROOT_DIR, 'uploads');
const FIREBASE_CONFIG_PATH = path.resolve(ROOT_DIR, 'firebase-applet-config.json');

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
fs.mkdirSync(CACHE_DIR, { recursive: true });
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const RAW_BOOTSTRAP_EMAIL = String(process.env.ADMIN_BOOTSTRAP_EMAIL ?? '').trim().toLowerCase();
const ADMIN_BOOTSTRAP_EMAIL =
  RAW_BOOTSTRAP_EMAIL === 'none' || RAW_BOOTSTRAP_EMAIL === 'disabled'
    ? ''
    : RAW_BOOTSTRAP_EMAIL || 'pamzpromax@gmail.com';
const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

function isDevLoopbackOrigin(origin: string): boolean {
  if (process.env.NODE_ENV === 'production') return false;
  try {
    const parsed = new URL(origin);
    return (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1' || parsed.hostname === '[::1]')
    );
  } catch {
    return false;
  }
}

function isNativeAppOrigin(origin: string): boolean {
  try {
    const parsed = new URL(origin);
    return (
      (parsed.protocol === 'capacitor:' ||
        parsed.protocol === 'ionic:' ||
        parsed.protocol === 'app:' ||
        parsed.protocol === 'tauri:') &&
      parsed.hostname === 'localhost'
    );
  } catch {
    return false;
  }
}

function getAllowedCorsOrigins(): Set<string> {
  const origins = new Set<string>();
  const rawList = String(process.env.CORS_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  for (const item of rawList) {
    try {
      origins.add(new URL(item).origin);
    } catch {
      // ignore invalid origin string
    }
  }
  for (const candidate of [process.env.APP_URL, process.env.RENDER_EXTERNAL_URL]) {
    const val = String(candidate || '').trim();
    if (val && val !== 'MY_APP_URL') {
      try {
        origins.add(new URL(val).origin);
      } catch {
        // ignore invalid/placeholder URL
      }
    }
  }
  return origins;
}

let firebaseApiKey = '';
let firebaseProjectId = '';
try {
  if (fs.existsSync(FIREBASE_CONFIG_PATH)) {
    const rawCfg = JSON.parse(fs.readFileSync(FIREBASE_CONFIG_PATH, 'utf8'));
    firebaseApiKey = typeof rawCfg.apiKey === 'string' ? rawCfg.apiKey : '';
    firebaseProjectId = typeof rawCfg.projectId === 'string' ? rawCfg.projectId : '';
  }
} catch {
  firebaseApiKey = '';
  firebaseProjectId = '';
}

interface StoredUser extends UserAccount {
  passwordHash?: string;
  passwordSalt?: string;
}

interface SessionRecord {
  id: string;
  uid: string;
  deviceLabel: string;
  createdAt: string;
  expiresAt: string;
}

interface PasswordResetRecord {
  email: string;
  token: string;
  expiresAt: string;
  attempts?: number;
}

interface TwoFactorChallengeRecord {
  id: string;
  uid: string;
  code: string;
  expiresAt: string;
  attempts?: number;
}

interface DatabaseSchema {
  users: StoredUser[];
  user_profiles: UserProfile[];
  user_settings: UserSettings[];
  user_roles: UserRole[];
  permissions: PermissionItem[];
  artists: Artist[];
  music_categories: MusicCategory[];
  albums: Album[];
  songs: Song[];
  lyrics: LyricItem[];
  playlists: Playlist[];
  playlist_items: PlaylistItem[];
  movies: Movie[];
  movie_categories: MovieCategory[];
  videos: VideoItem[];
  series: Series[];
  seasons: Season[];
  episodes: Episode[];
  books: Book[];
  audiobooks: Audiobook[];
  podcasts: Podcast[];
  podcast_episodes: PodcastEpisode[];
  downloads: DownloadItem[];
  favorites: FavoriteItem[];
  watch_history: WatchHistoryItem[];
  listening_history: ListeningHistoryItem[];
  reading_progress: ReadingProgressItem[];
  media_assets: MediaAsset[];
  upload_jobs: UploadJob[];
  sync_operations: SyncOperationRecord[];
  banners: BannerItem[];
  app_pages: AppPage[];
  ui_configuration: UiConfiguration[];
  app_settings: AppSettings[];
  advertisements: AdvertisementItem[];
  ad_settings: AdSettings[];
  analytics_events: AnalyticsEventRecord[];
  notifications: NotificationItem[];
  reports: ReportItem[];
  audit_logs: AuditLogItem[];
  content_rights: ContentRight[];
  admin_users: AdminUserRecord[];
  sessions: SessionRecord[];
  password_resets: PasswordResetRecord[];
  two_factor_challenges: TwoFactorChallengeRecord[];
  syncRevision?: string;
}

function createInitialDatabase(): DatabaseSchema {
  return {
    users: [],
    user_profiles: [],
    user_settings: [],
    user_roles: INITIAL_ROLES,
    permissions: INITIAL_PERMISSIONS,
    artists: INITIAL_ARTISTS,
    music_categories: INITIAL_MUSIC_CATEGORIES,
    albums: INITIAL_ALBUMS,
    songs: INITIAL_SONGS,
    lyrics: INITIAL_LYRICS,
    playlists: [],
    playlist_items: [],
    movies: INITIAL_MOVIES,
    movie_categories: INITIAL_MOVIE_CATEGORIES,
    videos: INITIAL_VIDEOS,
    series: INITIAL_SERIES,
    seasons: INITIAL_SEASONS,
    episodes: INITIAL_EPISODES,
    books: INITIAL_BOOKS,
    audiobooks: INITIAL_AUDIOBOOKS,
    podcasts: INITIAL_PODCASTS,
    podcast_episodes: INITIAL_PODCAST_EPISODES,
    downloads: [],
    favorites: [],
    watch_history: [],
    listening_history: [],
    reading_progress: [],
    media_assets: [],
    upload_jobs: [],
    sync_operations: [],
    banners: INITIAL_BANNERS,
    app_pages: INITIAL_APP_PAGES,
    ui_configuration: INITIAL_UI_CONFIGS,
    app_settings: [INITIAL_APP_SETTINGS],
    advertisements: INITIAL_ADVERTISEMENTS,
    ad_settings: [INITIAL_AD_SETTINGS],
    analytics_events: [],
    notifications: [],
    reports: [],
    audit_logs: INITIAL_AUDIT_LOGS,
    content_rights: INITIAL_CONTENT_RIGHTS,
    admin_users: [],
    sessions: [],
    password_resets: [],
    two_factor_challenges: [],
    syncRevision: new Date().toISOString(),
  };
}

function reconcileCountersFromVerifiedEvents(schema: DatabaseSchema) {
  const prodEvents = schema.analytics_events.filter((e) => e.environment === 'production');
  const songCounts = new Map<string, number>();
  const movieCounts = new Map<string, number>();
  const videoCounts = new Map<string, number>();
  const adImps = new Map<string, number>();
  const adClicks = new Map<string, number>();
  const artistListeners = new Map<string, Set<string>>();

  for (const ev of prodEvents) {
    if (ev.type === 'song_play' && ev.mediaId) {
      songCounts.set(ev.mediaId, (songCounts.get(ev.mediaId) || 0) + 1);
      const song = schema.songs.find((s) => s.id === ev.mediaId);
      if (song) {
        const set = artistListeners.get(song.artistId) || new Set<string>();
        set.add(ev.actorUid || ev.sessionKey);
        artistListeners.set(song.artistId, set);
      }
    } else if (ev.type === 'movie_view' && ev.mediaId) {
      movieCounts.set(ev.mediaId, (movieCounts.get(ev.mediaId) || 0) + 1);
    } else if (ev.type === 'video_view' && ev.mediaId) {
      videoCounts.set(ev.mediaId, (videoCounts.get(ev.mediaId) || 0) + 1);
    } else if (ev.type === 'ad_impression' && ev.adId) {
      adImps.set(ev.adId, (adImps.get(ev.adId) || 0) + 1);
    } else if (ev.type === 'ad_click' && ev.adId) {
      adClicks.set(ev.adId, (adClicks.get(ev.adId) || 0) + 1);
    }
  }

  for (const s of schema.songs) s.playCount = songCounts.get(s.id) || 0;
  for (const m of schema.movies) m.viewCount = movieCounts.get(m.id) || 0;
  for (const v of schema.videos) v.viewCount = videoCounts.get(v.id) || 0;
  for (const a of schema.artists) a.monthlyListeners = artistListeners.get(a.id)?.size || 0;
  for (const ad of schema.advertisements) {
    ad.impressions = adImps.get(ad.id) || 0;
    ad.clicks = adClicks.get(ad.id) || 0;
  }
}

function loadDatabase(): DatabaseSchema {
  try {
    if (fs.existsSync(DB_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(DB_PATH, 'utf8')) as Partial<DatabaseSchema>;
      const merged: DatabaseSchema = { ...createInitialDatabase(), ...parsed };
      let migrated = false;

      if (!Array.isArray(parsed.analytics_events)) {
        merged.analytics_events = [];
        reconcileCountersFromVerifiedEvents(merged);
        migrated = true;
      }
      if (!Array.isArray(parsed.music_categories) || parsed.music_categories.length === 0) {
        merged.music_categories = INITIAL_MUSIC_CATEGORIES;
        migrated = true;
      }
      if (!Array.isArray(parsed.lyrics) || parsed.lyrics.length === 0) {
        merged.lyrics = INITIAL_LYRICS;
        migrated = true;
      }
      if (!Array.isArray(parsed.videos) || parsed.videos.length === 0) {
        merged.videos = INITIAL_VIDEOS;
        migrated = true;
      }
      if (!Array.isArray(parsed.upload_jobs)) {
        merged.upload_jobs = [];
        migrated = true;
      }
      if (!Array.isArray(parsed.sync_operations)) {
        merged.sync_operations = [];
        migrated = true;
      }
      // Non-destructively upgrade legacy emblems & missing homepageCatalogue
      const legacyEmblems = new Set([
        '/src/assets/images/pamz_brand_emblem_1796380503447.jpg',
        '/assets/aistudio/PAMZ_Music___Library_Icon__1__208daccb.png',
      ]);
      for (const cfg of merged.ui_configuration) {
        if (!cfg.logoUrl || legacyEmblems.has(cfg.logoUrl) || cfg.logoUrl.startsWith('/assets/aistudio/')) {
          cfg.logoUrl = BRAND_IMAGES.emblem;
          migrated = true;
        }
        if (!cfg.iconUrl || legacyEmblems.has(cfg.iconUrl) || cfg.iconUrl.startsWith('/assets/aistudio/')) {
          cfg.iconUrl = BRAND_IMAGES.emblem;
          migrated = true;
        }
        if (!Array.isArray(cfg.homepageCatalogue) || cfg.homepageCatalogue.length === 0) {
          cfg.homepageCatalogue = INITIAL_HOMEPAGE_SECTIONS;
          migrated = true;
        }
      }
      if (merged.app_settings[0] && (!Array.isArray(merged.app_settings[0].supportedCountries) || merged.app_settings[0].supportedCountries.length < 50)) {
        merged.app_settings[0].supportedCountries = INITIAL_APP_SETTINGS.supportedCountries;
        migrated = true;
      }

      if (migrated) {
        try {
          const backupsDir = path.join(path.dirname(DB_PATH), 'backups');
          fs.mkdirSync(backupsDir, { recursive: true });
          fs.copyFileSync(DB_PATH, path.join(backupsDir, `pamz_db_migration_${Date.now()}.json`));
        } catch {
          // Non-fatal backup attempt
        }
        fs.writeFileSync(DB_PATH, JSON.stringify(merged, null, 2), 'utf8');
      }
      return merged;
    }
  } catch (err) {
    console.error('Failed to read DB file, resetting to defaults:', err);
  }
  const fresh = createInitialDatabase();
  fs.writeFileSync(DB_PATH, JSON.stringify(fresh, null, 2), 'utf8');
  return fresh;
}

const hadExistingDbFileAtBoot = fs.existsSync(DB_PATH);
const db: DatabaseSchema = loadDatabase();

function isCloudinaryRequiredForMedia(): boolean {
  return process.env.REQUIRE_CLOUDINARY_MEDIA === 'true';
}

function isRemoteDbSyncEnabled(): boolean {
  return process.env.PAMZ_CLOUDINARY_DB_SYNC === 'true' && isCloudinaryConfigured();
}

let remoteSyncTimer: ReturnType<typeof setTimeout> | null = null;
let remoteSyncInFlight: Promise<void> | null = null;
let remoteSyncDirty = false;
let lastRemoteSyncAt: string | null = null;
let lastRemoteSyncError: string | null = null;

let supabaseSyncTimer: ReturnType<typeof setTimeout> | null = null;
let supabaseSyncInFlight: Promise<void> | null = null;
let supabaseSyncDirty = false;
let lastSupabaseSyncAt: string | null = null;
let lastSupabaseSyncError: string | null = null;

async function flushSupabaseDatabaseSync(): Promise<boolean> {
  if (!isSupabaseSnapshotConfigured()) return false;
  if (supabaseSyncTimer) {
    clearTimeout(supabaseSyncTimer);
    supabaseSyncTimer = null;
  }
  supabaseSyncDirty = true;
  if (supabaseSyncInFlight) {
    await supabaseSyncInFlight;
    if (!supabaseSyncDirty) return lastSupabaseSyncError === null;
  }
  const runUpload = async () => {
    while (supabaseSyncDirty) {
      supabaseSyncDirty = false;
      try {
        await saveSupabaseSnapshot(db);
        lastSupabaseSyncAt = new Date().toISOString();
        lastSupabaseSyncError = null;
      } catch (err) {
        lastSupabaseSyncError = err instanceof Error ? err.message : String(err);
        console.error('[PAMZ Supabase DB Sync] Upload failed:', lastSupabaseSyncError);
      }
    }
  };
  supabaseSyncInFlight = runUpload().finally(() => { supabaseSyncInFlight = null; });
  await supabaseSyncInFlight;
  return lastSupabaseSyncError === null;
}

function scheduleSupabaseDatabaseSync() {
  if (!isSupabaseSnapshotConfigured()) return;
  supabaseSyncDirty = true;
  if (supabaseSyncTimer) return;
  supabaseSyncTimer = setTimeout(() => {
    supabaseSyncTimer = null;
    void flushSupabaseDatabaseSync();
  }, 2000);
}

async function flushRemoteDatabaseSync(): Promise<boolean> {
  if (!isRemoteDbSyncEnabled()) return false;
  if (remoteSyncTimer) {
    clearTimeout(remoteSyncTimer);
    remoteSyncTimer = null;
  }
  remoteSyncDirty = true;
  if (remoteSyncInFlight) {
    await remoteSyncInFlight;
    if (!remoteSyncDirty) return true;
  }

  const runUpload = async () => {
    while (remoteSyncDirty) {
      remoteSyncDirty = false;
      try {
        const snapshotBuf = Buffer.from(JSON.stringify(db), 'utf8');
        await uploadDatabaseSnapshotToCloudinary(snapshotBuf);
        lastRemoteSyncAt = new Date().toISOString();
        lastRemoteSyncError = null;
      } catch (err) {
        lastRemoteSyncError = err instanceof Error ? err.message : String(err);
        console.error('[PAMZ Remote DB Sync] Upload failed:', lastRemoteSyncError);
      }
    }
  };

  remoteSyncInFlight = runUpload().finally(() => {
    remoteSyncInFlight = null;
  });
  await remoteSyncInFlight;
  return lastRemoteSyncError === null;
}

function scheduleRemoteDatabaseSync() {
  if (!isRemoteDbSyncEnabled()) return;
  remoteSyncDirty = true;
  if (remoteSyncTimer) return;
  remoteSyncTimer = setTimeout(() => {
    remoteSyncTimer = null;
    void flushRemoteDatabaseSync();
  }, 2500);
}

async function restoreDatabaseFromRemoteStores(): Promise<void> {
  if (hadExistingDbFileAtBoot) return;

  if (isSupabaseSnapshotConfigured()) {
    try {
      const remote = await loadSupabaseSnapshot();
      if (remote && Array.isArray(remote.users) && Array.isArray(remote.songs)) {
        Object.assign(db, { ...createInitialDatabase(), ...(remote as Partial<DatabaseSchema>) });
        const tmpPath = `${DB_PATH}.tmp`;
        fs.writeFileSync(tmpPath, JSON.stringify(db, null, 2), 'utf8');
        fs.renameSync(tmpPath, DB_PATH);
        lastSupabaseSyncAt = new Date().toISOString();
        lastSupabaseSyncError = null;
        console.log(`[PAMZ Supabase DB Sync] Restored persistent state (${db.users.length} users, ${db.songs.length} songs, ${db.movies.length} movies).`);
        return;
      }
    } catch (err) {
      lastSupabaseSyncError = err instanceof Error ? err.message : String(err);
      console.error('[PAMZ Supabase DB Sync] Restore failed:', lastSupabaseSyncError);
    }
  }

  if (!isRemoteDbSyncEnabled()) return;
  try {
    const remote = await downloadDatabaseSnapshotFromCloudinary();
    if (remote && Array.isArray(remote.users) && Array.isArray(remote.songs)) {
      Object.assign(db, { ...createInitialDatabase(), ...(remote as Partial<DatabaseSchema>) });
      const tmpPath = `${DB_PATH}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(db, null, 2), 'utf8');
      fs.renameSync(tmpPath, DB_PATH);
      lastRemoteSyncAt = new Date().toISOString();
      lastRemoteSyncError = null;
      console.log(`[PAMZ Remote DB Sync] Restored persistent state from Cloudinary (${db.users.length} users, ${db.songs.length} songs, ${db.movies.length} movies).`);
      if (isSupabaseSnapshotConfigured()) {
        await flushSupabaseDatabaseSync();
      }
    }
  } catch (err) {
    lastRemoteSyncError = err instanceof Error ? err.message : String(err);
    console.error('[PAMZ Remote DB Sync] Restore failed:', lastRemoteSyncError);
  }
}

function saveDatabase(bumpSyncRevision = false, immediateRemoteSync = false) {
  if (bumpSyncRevision) {
    db.syncRevision = new Date().toISOString();
  }
  const tmpPath = `${DB_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmpPath, DB_PATH);
  if (immediateRemoteSync) {
    void Promise.all([flushRemoteDatabaseSync(), flushSupabaseDatabaseSync()]);
  } else {
    scheduleRemoteDatabaseSync();
    scheduleSupabaseDatabaseSync();
  }
}

function sanitizeUser(u: StoredUser): UserAccount {
  const { passwordHash: _ph, passwordSalt: _ps, ...safe } = u;
  return safe;
}

function hashPassword(password: string, salt?: string) {
  const s = salt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, s, 64).toString('hex');
  return { hash: derived, salt: s };
}

function verifyPassword(password: string, hash: string, salt: string): boolean {
  const derived = crypto.scryptSync(password, salt, 64);
  const stored = Buffer.from(hash, 'hex');
  if (derived.length !== stored.length) return false;
  return crypto.timingSafeEqual(derived, stored);
}

function signSessionToken(sessionId: string, uid: string): string {
  const payload = Buffer.from(JSON.stringify({ sid: sessionId, uid, iat: Date.now() })).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifySessionToken(token: string): { sid: string; uid: string } | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (typeof parsed.sid !== 'string' || typeof parsed.uid !== 'string') return null;
    const session = db.sessions.find((s) => s.id === parsed.sid && s.uid === parsed.uid);
    if (!session || new Date(session.expiresAt).getTime() < Date.now()) return null;
    return { sid: parsed.sid, uid: parsed.uid };
  } catch {
    return null;
  }
}

function signDownloadToken(uid: string, mediaType: string, mediaId: string, ttlMs = 1000 * 60 * 60 * 24): string {
  const payload = Buffer.from(
    JSON.stringify({ uid, mediaType, mediaId, exp: Date.now() + ttlMs })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(`dl:${payload}`).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyDownloadToken(
  token: string,
  mediaType: string,
  mediaId: string
): { ok: true; user: StoredUser } | { ok: false; reason: 'expired' | 'invalid' } {
  const parts = token.split('.');
  if (parts.length !== 2) return { ok: false, reason: 'invalid' };
  const [payload, sig] = parts;
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(`dl:${payload}`).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return { ok: false, reason: 'invalid' };
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      uid?: string;
      mediaType?: string;
      mediaId?: string;
      exp?: number;
    };
    if (!parsed.uid || parsed.mediaType !== mediaType || parsed.mediaId !== mediaId) {
      return { ok: false, reason: 'invalid' };
    }
    if (typeof parsed.exp !== 'number' || parsed.exp < Date.now()) {
      return { ok: false, reason: 'expired' };
    }
    const user = db.users.find((u) => u.uid === parsed.uid && u.status === 'active');
    if (!user) return { ok: false, reason: 'invalid' };
    return { ok: true, user };
  } catch {
    return { ok: false, reason: 'invalid' };
  }
}

function checkMediaRights(rightsId: string | undefined, country: string, mode: 'stream' | 'download'): boolean {
  if (!rightsId) return true;
  const right = db.content_rights.find((r) => r.id === rightsId);
  if (!right || right.status === 'revoked') return false;
  if (right.expiresAt && new Date(right.expiresAt).getTime() < Date.now()) return false;
  if (mode === 'stream' && !right.streamingAllowed) return false;
  if (mode === 'download' && !right.downloadAllowed) return false;
  if (country !== 'GLOBAL' && !right.territories.includes('GLOBAL') && !right.territories.includes(country)) {
    return false;
  }
  return true;
}

const rateLimitStore = new Map<string, number[]>();
function createRateLimiter(maxRequests: number, windowMs: number, scope: string): express.RequestHandler {
  return (req, res, next) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${scope}:${ip}`;
    const now = Date.now();
    const history = (rateLimitStore.get(key) || []).filter((ts) => now - ts < windowMs);
    if (history.length >= maxRequests) {
      res.setHeader('Retry-After', String(Math.ceil(windowMs / 1000)));
      res.status(429).json({ error: 'Too many requests. Please slow down and try again shortly.' });
      return;
    }
    history.push(now);
    rateLimitStore.set(key, history);
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, maxRequests - history.length)));
    next();
  };
}

let cachedFirebaseCerts: { certs: Record<string, string>; expiresAt: number } | null = null;

async function getFirebasePublicCerts(): Promise<Record<string, string> | null> {
  if (cachedFirebaseCerts && Date.now() < cachedFirebaseCerts.expiresAt) {
    return cachedFirebaseCerts.certs;
  }
  try {
    const resp = await fetch(
      'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com',
      { signal: AbortSignal.timeout(8000) }
    );
    if (!resp.ok) return cachedFirebaseCerts?.certs || null;
    const certs = (await resp.json()) as Record<string, string>;
    const cc = resp.headers.get('cache-control') || '';
    const maxAgeMatch = cc.match(/max-age=(\d+)/i);
    const maxAgeSec = maxAgeMatch ? Math.max(60, Math.min(86400, Number(maxAgeMatch[1]))) : 3600;
    cachedFirebaseCerts = { certs, expiresAt: Date.now() + maxAgeSec * 1000 };
    return certs;
  } catch {
    return cachedFirebaseCerts?.certs || null;
  }
}

async function verifyFirebaseJwtLocally(
  idToken: string
): Promise<{ uid: string; email: string; displayName: string; photoUrl?: string; emailVerified: boolean } | null> {
  if (!firebaseProjectId) return null;
  const parts = idToken.split('.');
  if (parts.length !== 3) return null;
  try {
    const [headerB64, payloadB64, sigB64] = parts;
    const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8')) as {
      alg?: string;
      kid?: string;
    };
    if (header.alg !== 'RS256' || !header.kid) return null;

    const certs = await getFirebasePublicCerts();
    const pem = certs?.[header.kid];
    if (!pem) return null;

    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${headerB64}.${payloadB64}`);
    verifier.end();
    if (!verifier.verify(pem, Buffer.from(sigB64, 'base64url'))) return null;

    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      aud?: string;
      iss?: string;
      sub?: string;
      exp?: number;
      iat?: number;
      auth_time?: number;
      email?: string;
      email_verified?: boolean;
      name?: string;
      picture?: string;
    };
    const nowSec = Math.floor(Date.now() / 1000);
    if (payload.aud !== firebaseProjectId) return null;
    if (payload.iss !== `https://securetoken.google.com/${firebaseProjectId}`) return null;
    if (!payload.sub || typeof payload.sub !== 'string' || payload.sub.length > 128) return null;
    if (typeof payload.exp !== 'number' || payload.exp <= nowSec) return null;
    if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) return null;
    if (typeof payload.auth_time === 'number' && payload.auth_time > nowSec + 300) return null;
    if (!payload.email || typeof payload.email !== 'string') return null;

    return {
      uid: payload.sub,
      email: payload.email.toLowerCase(),
      displayName: payload.name || payload.email.split('@')[0],
      photoUrl: typeof payload.picture === 'string' ? payload.picture : undefined,
      emailVerified: Boolean(payload.email_verified),
    };
  } catch {
    return null;
  }
}

async function verifyFirebaseIdToken(
  idToken: string
): Promise<{ uid: string; email: string; displayName: string; photoUrl?: string; emailVerified: boolean } | null> {
  const localVerified = await verifyFirebaseJwtLocally(idToken);
  if (localVerified) return localVerified;

  if (!firebaseApiKey) return null;
  try {
    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseApiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
        signal: AbortSignal.timeout(8000),
      }
    );
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      users?: Array<{
        localId: string;
        email?: string;
        emailVerified?: boolean;
        displayName?: string;
        photoUrl?: string;
      }>;
    };
    const fbUser = data.users?.[0];
    if (!fbUser || !fbUser.localId || !fbUser.email) return null;
    return {
      uid: fbUser.localId,
      email: fbUser.email.toLowerCase(),
      displayName: fbUser.displayName || fbUser.email.split('@')[0],
      photoUrl: fbUser.photoUrl,
      emailVerified: Boolean(fbUser.emailVerified),
    };
  } catch {
    return null;
  }
}

function ensureUserRecords(params: {
  uid: string;
  email: string;
  displayName: string;
  photoUrl?: string;
  authProvider: 'google' | 'email';
  emailVerified?: boolean;
}): StoredUser {
  const now = new Date().toISOString();
  let user = db.users.find((u) => u.uid === params.uid || u.email.toLowerCase() === params.email.toLowerCase());
  const isBootstrapAdmin =
    Boolean(ADMIN_BOOTSTRAP_EMAIL) &&
    params.email.toLowerCase() === ADMIN_BOOTSTRAP_EMAIL &&
    Boolean(params.emailVerified);

  if (!user) {
    user = {
      uid: params.uid,
      email: params.email.toLowerCase(),
      displayName: params.displayName,
      photoUrl: params.photoUrl,
      role: isBootstrapAdmin ? 'admin' : 'user',
      status: 'active',
      country: 'GLOBAL',
      language: 'en',
      authProvider: params.authProvider,
      createdAt: now,
      updatedAt: now,
    };
    db.users.push(user);
    recordAnalyticsEvent({
      type: 'user_register',
      actorUid: user.uid,
      sessionKey: `auth:${user.uid}`,
      environment: 'production',
    });
  } else {
    if (isBootstrapAdmin && user.role !== 'admin') {
      user.role = 'admin';
    }
    if (params.photoUrl && !user.photoUrl) user.photoUrl = params.photoUrl;
    user.updatedAt = now;
  }

  if (user.role === 'admin' && !db.admin_users.find((a) => a.uid === user!.uid)) {
    db.admin_users.push({
      uid: user.uid,
      email: user.email,
      role: 'super_admin',
      status: 'active',
      createdAt: now,
    });
  }

  if (!db.user_profiles.find((p) => p.userId === user!.uid)) {
    db.user_profiles.push({
      userId: user.uid,
      displayName: user.displayName,
      email: user.email,
      avatarUrl: user.photoUrl || '',
      bio: 'Music, Cinema & Digital Library Enthusiast',
      country: user.country || 'GLOBAL',
      timezone: 'UTC',
      createdAt: now,
      updatedAt: now,
    });
  }

  if (!db.user_settings.find((s) => s.userId === user!.uid)) {
    db.user_settings.push({
      userId: user.uid,
      theme: 'dark',
      audioQuality: 'high',
      videoQuality: '720p',
      downloadQuality: 'high',
      wifiOnlyDownloads: true,
      autoplay: true,
      backgroundPlayback: true,
      playbackSpeed: 1,
      subtitlesEnabled: true,
      textScale: 'md',
      language: 'en',
      notificationsEnabled: true,
      audioOutput: 'speaker',
      twoFactorEnabled: false,
      updatedAt: now,
    });
  }

  if (!db.notifications.find((n) => n.userId === user!.uid)) {
    db.notifications.push({
      id: `notif_${crypto.randomUUID().slice(0, 8)}`,
      userId: user.uid,
      title: 'Welcome to PAMZ MUSIC & LIBRARY',
      message: 'Stream global music, watch cinema with captions, read books, and save authorized media offline.',
      category: 'account',
      read: false,
      createdAt: now,
    });
  }

  saveDatabase(false, true);
  return user;
}

async function resolveAuthUser(req: express.Request): Promise<{ user: StoredUser; sessionId?: string } | null> {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  if (!token) return null;

  const customSession = verifySessionToken(token);
  if (customSession) {
    const user = db.users.find((u) => u.uid === customSession.uid);
    if (!user || user.status !== 'active') return null;
    return { user, sessionId: customSession.sid };
  }

  const fbUser = await verifyFirebaseIdToken(token);
  if (fbUser) {
    const user = ensureUserRecords({
      uid: fbUser.uid,
      email: fbUser.email,
      displayName: fbUser.displayName,
      photoUrl: fbUser.photoUrl,
      authProvider: 'google',
      emailVerified: fbUser.emailVerified,
    });
    if (user.status !== 'active') return null;
    return { user };
  }

  return null;
}

function recordAudit(
  actorUid: string,
  actorEmail: string,
  action: string,
  targetCollection?: string,
  targetId?: string,
  details?: string
) {
  db.audit_logs.unshift({
    id: `audit_${crypto.randomUUID().slice(0, 10)}`,
    actorUid,
    actorEmail,
    action,
    targetCollection,
    targetId,
    details,
    createdAt: new Date().toISOString(),
  });
  if (db.audit_logs.length > 500) {
    db.audit_logs.length = 500;
  }
}

const analyticsDedupeMap = new Map<string, number>();

function recordAnalyticsEvent(params: {
  type: AnalyticsEventType;
  actorUid?: string;
  sessionKey: string;
  mediaId?: string;
  mediaType?: string;
  adId?: string;
  query?: string;
  valueNumber?: number;
  environment?: 'production' | 'development';
  dedupeKey?: string;
  cooldownMs?: number;
}): { recorded: boolean; reason?: string } {
  const nowMs = Date.now();
  if (params.dedupeKey && params.cooldownMs) {
    const prev = analyticsDedupeMap.get(params.dedupeKey);
    if (prev && nowMs - prev < params.cooldownMs) {
      return { recorded: false, reason: 'deduplicated' };
    }
    analyticsDedupeMap.set(params.dedupeKey, nowMs);
  }
  const ev: AnalyticsEventRecord = {
    id: `evt_${crypto.randomUUID().slice(0, 12)}`,
    type: params.type,
    actorUid: params.actorUid,
    sessionKey: params.sessionKey.slice(0, 128),
    mediaId: params.mediaId,
    mediaType: params.mediaType,
    adId: params.adId,
    query: params.query?.slice(0, 120),
    valueNumber: params.valueNumber,
    environment: params.environment || 'production',
    createdAt: new Date(nowMs).toISOString(),
  };
  db.analytics_events.unshift(ev);
  if (db.analytics_events.length > 50000) {
    db.analytics_events.length = 50000;
  }
  return { recorded: true };
}

function getStorageMetrics() {
  const dbBytes = fs.existsSync(DB_PATH) ? fs.statSync(DB_PATH).size : 0;
  let cacheBytes = 0;
  let uploadsBytes = 0;
  if (fs.existsSync(CACHE_DIR)) {
    for (const f of fs.readdirSync(CACHE_DIR)) {
      const full = path.join(CACHE_DIR, f);
      if (fs.statSync(full).isFile()) cacheBytes += fs.statSync(full).size;
    }
  }
  if (fs.existsSync(UPLOADS_DIR)) {
    for (const f of fs.readdirSync(UPLOADS_DIR)) {
      const full = path.join(UPLOADS_DIR, f);
      if (fs.statSync(full).isFile()) uploadsBytes += fs.statSync(full).size;
    }
  }
  const cloudAssetBytes = db.media_assets
    .filter((a) => a.storageProvider === 'cloudinary' || a.storageProvider === 'r2')
    .reduce((sum, a) => sum + Math.max(0, Number(a.sizeBytes) || 0), 0);
  return {
    dbBytes,
    cacheBytes,
    uploadsBytes,
    cloudAssetBytes,
    totalBytes: dbBytes + cacheBytes + uploadsBytes + cloudAssetBytes,
  };
}

function inferMimeType(filename: string): string {
  const ext = path.extname(filename).toLowerCase();
  const map: Record<string, string> = {
    '.mp3': 'audio/mpeg',
    '.wav': 'audio/wav',
    '.m4a': 'audio/mp4',
    '.ogg': 'audio/ogg',
    '.flac': 'audio/flac',
    '.aac': 'audio/aac',
    '.mp4': 'video/mp4',
    '.webm': 'video/webm',
    '.mov': 'video/quicktime',
    '.vtt': 'text/vtt; charset=utf-8',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
    '.avif': 'image/avif',
    '.pdf': 'application/pdf',
    '.epub': 'application/epub+zip',
    '.txt': 'text/plain; charset=utf-8',
  };
  return map[ext] || 'application/octet-stream';
}

const BLOCKED_UPLOAD_EXTENSIONS = new Set([
  '.html',
  '.htm',
  '.svg',
  '.js',
  '.mjs',
  '.cjs',
  '.xhtml',
  '.xml',
  '.php',
  '.sh',
  '.bat',
  '.cmd',
  '.ps1',
  '.exe',
  '.dll',
  '.msi',
  '.com',
]);

const ALLOWED_UPLOAD_EXTENSIONS = new Set([
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.gif',
  '.avif',
  '.mp3',
  '.wav',
  '.m4a',
  '.ogg',
  '.flac',
  '.aac',
  '.mp4',
  '.webm',
  '.mov',
  '.pdf',
  '.epub',
  '.txt',
  '.vtt',
]);

const BLOCKED_UPLOAD_MIMES = new Set([
  'text/html',
  'image/svg+xml',
  'application/javascript',
  'text/javascript',
  'application/xhtml+xml',
  'application/x-msdownload',
  'application/x-sh',
  'application/xml',
  'text/xml',
]);

function validateUploadFile(filename: string, mimeType?: string): { ok: true; cleanBase: string; resolvedMime: string } | { ok: false; error: string } {
  const cleanBase = path.basename(String(filename || '')).replace(/[^a-zA-Z0-9._-]/g, '_');
  if (!cleanBase || cleanBase === '.' || cleanBase === '..' || cleanBase.startsWith('.part_')) {
    return { ok: false, error: 'Invalid upload filename.' };
  }
  const ext = path.extname(cleanBase).toLowerCase();
  if (BLOCKED_UPLOAD_EXTENSIONS.has(ext) || !ALLOWED_UPLOAD_EXTENSIONS.has(ext)) {
    return {
      ok: false,
      error: `Unsupported or disallowed file extension (${ext || 'none'}). Allowed: images, audio, video, PDF, EPUB, TXT, VTT.`,
    };
  }
  const cleanMime = String(mimeType || '').toLowerCase().split(';')[0].trim();
  if (cleanMime && BLOCKED_UPLOAD_MIMES.has(cleanMime)) {
    return { ok: false, error: `Disallowed MIME type: ${cleanMime}.` };
  }
  const resolvedMime = cleanMime && cleanMime !== 'application/octet-stream' ? cleanMime.slice(0, 100) : inferMimeType(cleanBase);
  return { ok: true, cleanBase, resolvedMime };
}

function isSafeMediaUrl(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 2048) return false;
  // Reject control characters
  for (let i = 0; i < trimmed.length; i++) {
    if (trimmed.charCodeAt(i) < 32) return false;
  }
  const lower = trimmed.toLowerCase();
  if (lower.startsWith('javascript:') || lower.startsWith('vbscript:') || lower.startsWith('file:')) {
    return false;
  }
  if (lower.startsWith('data:')) {
    return /^data:image\/(png|jpeg|jpg|webp|gif|avif);base64,[a-z0-9+/=]+$/i.test(trimmed);
  }
  if (trimmed.startsWith('/')) {
    if (trimmed.startsWith('//') || trimmed.includes('..')) return false;
    return (
      trimmed.startsWith('/uploads/') ||
      trimmed.startsWith('/api/') ||
      trimmed.startsWith('/src/') ||
      /^\/[a-zA-Z0-9._-]+\.(png|svg|jpg|jpeg|webp|ico)$/i.test(trimmed)
    );
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

const URL_FIELDS_TO_CHECK = [
  'streamUrl',
  'artworkUrl',
  'posterUrl',
  'thumbnailUrl',
  'coverUrl',
  'trailerUrl',
  'captionsUrl',
  'contentUrl',
  'avatarUrl',
  'logoUrl',
  'iconUrl',
  'imageUrl',
] as const;

function findUnsafeUrlField(obj: Record<string, unknown>): string | null {
  for (const field of URL_FIELDS_TO_CHECK) {
    const val = obj[field];
    if (typeof val === 'string' && val.trim() !== '' && !isSafeMediaUrl(val)) {
      return field;
    }
  }
  return null;
}

function resolveMediaAssetByUrl(mediaUrl?: string): MediaAsset | undefined {
  if (!mediaUrl || typeof mediaUrl !== 'string') return undefined;
  const trimmed = mediaUrl.trim();
  if (trimmed.startsWith('/api/media/object/')) {
    const assetId = trimmed.slice('/api/media/object/'.length).split('?')[0];
    return db.media_assets.find((a) => a.id === assetId);
  }
  return db.media_assets.find((a) => a.storagePath === trimmed);
}

async function streamCloudinaryAssetToResponse(
  req: express.Request,
  res: express.Response,
  asset: MediaAsset,
  downloadName?: string
) {
  const publicId = asset.cloudinaryPublicId || asset.storageKey || '';
  if (!publicId) {
    res.status(404).json({ error: 'Cloudinary public_id missing for asset.' });
    return;
  }
  const resourceType: CloudinaryResourceType =
    asset.cloudinaryResourceType || resolveCloudinaryResourceType(asset.mimeType, asset.filename);
  const deliveryType: CloudinaryDeliveryType = asset.cloudinaryDeliveryType || 'authenticated';
  const format = asset.fileFormat || inferFileFormat(asset.filename, asset.mimeType);

  const forwardHeaders: Record<string, string> = {};
  if (typeof req.headers.range === 'string' && req.headers.range.trim()) {
    forwardHeaders.Range = req.headers.range;
  }

  let targetUrl = getSignedCloudinaryDeliveryUrl({
    publicId,
    resourceType,
    deliveryType,
    version: asset.cloudinaryVersion,
    format,
    expiresInSec: 300,
    attachment: false,
  });

  let upstream = await fetch(targetUrl, { headers: forwardHeaders });
  if (!upstream.ok && upstream.status !== 206) {
    // Fallback to signed private_download_url when delivery endpoint denies direct fetch
    targetUrl = getSignedCloudinaryDeliveryUrl({
      publicId,
      resourceType,
      deliveryType,
      version: asset.cloudinaryVersion,
      format,
      expiresInSec: 300,
      attachment: true,
    });
    upstream = await fetch(targetUrl, { headers: forwardHeaders });
  }

  if ((!upstream.ok && upstream.status !== 206) || !upstream.body) {
    res.status(upstream.status === 404 ? 404 : 502).json({
      error: `Unable to retrieve Cloudinary media asset (${upstream.status}).`,
    });
    return;
  }

  const contentType = asset.mimeType || upstream.headers.get('content-type') || 'application/octet-stream';
  res.setHeader('Accept-Ranges', upstream.headers.get('accept-ranges') || 'bytes');
  res.setHeader('Content-Type', contentType);
  if (downloadName) {
    const cleanDl = path.basename(downloadName).replace(/[^a-zA-Z0-9._ -]+/g, '_');
    res.setHeader('Content-Disposition', `attachment; filename="${cleanDl}"`);
  }
  const contentRange = upstream.headers.get('content-range');
  if (upstream.status === 206 || contentRange) {
    res.status(206);
    if (contentRange) res.setHeader('Content-Range', contentRange);
  }
  const contentLength = upstream.headers.get('content-length');
  if (contentLength) {
    res.setHeader('Content-Length', contentLength);
  }
  const nodeStream = Readable.fromWeb(upstream.body as unknown as import('stream/web').ReadableStream);
  nodeStream.on('error', (err) => {
    console.error('Cloudinary proxy stream error:', err);
    if (!res.headersSent) res.status(502).end();
  });
  nodeStream.pipe(res);
}

function isValidId(val: unknown): val is string {
  return typeof val === 'string' && SAFE_ID_REGEX.test(val);
}

function getTrackSeed(id: string): number {
  let hash = 2166136261;
  for (let i = 0; i < id.length; i++) {
    hash ^= id.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash);
}

function buildSynthesizedWav(id: string, durationSec = 26): Buffer {
  const sampleRate = 22050;
  const numSamples = sampleRate * durationSec;
  const dataBytes = numSamples * 2;
  const buffer = Buffer.alloc(44 + dataBytes);

  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataBytes, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataBytes, 40);

  const seed = getTrackSeed(id);
  const scales = [
    [220.0, 261.63, 293.66, 329.63, 392.0, 440.0],
    [196.0, 246.94, 293.66, 329.63, 392.0, 493.88],
    [174.61, 220.0, 261.63, 311.13, 349.23, 440.0],
    [246.94, 293.66, 369.99, 440.0, 493.88, 587.33],
  ];
  const scale = scales[seed % scales.length];
  const tempoBpm = 88 + (seed % 34);
  const beatSec = 60 / tempoBpm;

  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const beatIndex = Math.floor(t / beatSec);
    const beatPhase = (t % beatSec) / beatSec;
    const barIndex = Math.floor(beatIndex / 4);

    const rootFreq = scale[barIndex % scale.length] * 0.5;
    const melodyFreq = scale[(beatIndex + (seed % 5)) % scale.length];
    const fifthFreq = melodyFreq * 1.498;

    const env = Math.exp(-beatPhase * 4.2) * Math.min(1, beatPhase * 28);
    const bassEnv = Math.exp(-((t % (beatSec * 2)) / (beatSec * 2)) * 3.5);

    const fadeIn = Math.min(1, t / 0.5);
    const fadeOut = Math.min(1, (durationSec - t) / 0.8);

    const sampleFloat =
      (Math.sin(2 * Math.PI * rootFreq * t) * 0.35 * bassEnv +
        Math.sin(2 * Math.PI * melodyFreq * t) * 0.32 * env +
        Math.sin(2 * Math.PI * fifthFreq * t) * 0.14 * env +
        Math.sin(2 * Math.PI * melodyFreq * 2 * t) * 0.06 * env) *
      fadeIn *
      fadeOut;

    const clamped = Math.max(-0.95, Math.min(0.95, sampleFloat));
    buffer.writeInt16LE(Math.floor(clamped * 32767), 44 + i * 2);
  }
  return buffer;
}

function streamFileWithRange(req: express.Request, res: express.Response, filePath: string, mimeType: string, downloadName?: string) {
  const stat = fs.statSync(filePath);
  const total = stat.size;
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Type', mimeType);
  if (downloadName) {
    res.setHeader('Content-Disposition', `attachment; filename="${downloadName}"`);
  }

  const range = req.headers.range;
  if (range) {
    const match = /bytes=(\d+)-(\d*)/.exec(range);
    if (match) {
      const start = Math.min(Number(match[1]), total - 1);
      const end = match[2] ? Math.min(Number(match[2]), total - 1) : total - 1;
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
      res.setHeader('Content-Length', String(end - start + 1));
      fs.createReadStream(filePath, { start, end }).pipe(res);
      return;
    }
  }
  res.setHeader('Content-Length', String(total));
  fs.createReadStream(filePath).pipe(res);
}

async function ensureAudioFile(id: string, durationSec = 26): Promise<string> {
  const safeName = `${id}.wav`;
  const target = path.resolve(CACHE_DIR, safeName);
  if (!target.startsWith(CACHE_DIR + path.sep)) {
    throw new Error('Invalid cache path');
  }
  if (!fs.existsSync(target)) {
    const buf = buildSynthesizedWav(id, Math.min(35, Math.max(12, durationSec)));
    fs.writeFileSync(target, buf);
  }
  return target;
}

const RESOLUTION_PRESETS: Record<string, string> = {
  '480p': '854x480',
  '720p': '1280x720',
  '1080p': '1280x720',
};

async function ensureVideoFile(id: string, quality: string): Promise<string> {
  const presetKey = RESOLUTION_PRESETS[quality] ? quality : '720p';
  const sizeStr = RESOLUTION_PRESETS[presetKey];
  const target = path.resolve(CACHE_DIR, `${id}_${presetKey}.mp4`);
  if (!target.startsWith(CACHE_DIR + path.sep)) {
    throw new Error('Invalid cache path');
  }
  if (fs.existsSync(target)) return target;

  const audioPath = await ensureAudioFile(id, 16);
  const seed = getTrackSeed(id);
  const hueOffset = seed % 40;
  const r = 18 + (hueOffset % 24);
  const g = 14 + ((hueOffset * 2) % 20);
  const b = 10 + ((hueOffset * 3) % 18);

  const ffmpegBin =
    String(process.env.FFMPEG_PATH || '').trim() ||
    (fs.existsSync('/usr/bin/ffmpeg') ? '/usr/bin/ffmpeg' : 'ffmpeg');

  await execFileAsync(ffmpegBin, [
    '-y',
    '-f',
    'lavfi',
    '-i',
    `color=c=#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}:s=${sizeStr}:d=16:r=24`,
    '-i',
    audioPath,
    '-filter_complex',
    `[1:a]showwaves=s=${sizeStr}:mode=cline:rate=24:colors=#D4AF37|#F6E29B[waves];[0:v][waves]overlay=(W-w)/2:(H-h)/2:format=auto[v]`,
    '-map',
    '[v]',
    '-map',
    '1:a',
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-b:a',
    '128k',
    '-movflags',
    '+faststart',
    '-shortest',
    target,
  ]);
  return target;
}

async function startServer() {
  if (process.env.NODE_ENV === 'production') {
    if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.trim().length < 16) {
      console.warn(
        '[PAMZ WARN] SESSION_SECRET is missing or shorter than 16 characters in production. Set a strong secret so sessions and download links remain valid and secure across restarts.'
      );
    }
    if (!isCloudinaryConfigured()) {
      console.warn(
        '[PAMZ WARN] Cloudinary credentials are not set. Admin uploads will use local disk storage (ephemeral on free PaaS containers).'
      );
    }
  }

  const app = express();
  app.set('trust proxy', true);
  const allowedCorsOrigins = getAllowedCorsOrigins();

  let startupRestorePromise: Promise<void> | null = null;
  const waitForStartupRestore = async () => {
    if (!startupRestorePromise) return;
    await Promise.race([
      startupRestorePromise,
      new Promise<void>((resolve) => setTimeout(resolve, 4000)),
    ]);
  };

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    if (
      req.path === '/api/health' ||
      req.path.startsWith('/api/bootstrap') ||
      req.path.startsWith('/api/auth/') ||
      req.path === '/api/sync/status'
    ) {
      res.setHeader('Cache-Control', 'no-store');
    }

    const reqOrigin = req.headers.origin;
    if (reqOrigin) {
      let parsedOrigin: URL | null = null;
      let normalizedOrigin = '';
      try {
        parsedOrigin = new URL(reqOrigin);
        normalizedOrigin =
          parsedOrigin.origin && parsedOrigin.origin !== 'null'
            ? parsedOrigin.origin
            : `${parsedOrigin.protocol}//${parsedOrigin.host}`;
      } catch {
        normalizedOrigin = '';
      }
      const rawHost = String(req.get('x-forwarded-host') || req.get('host') || '')
        .split(',')[0]
        .trim()
        .toLowerCase();
      const isSameHostOrigin =
        Boolean(parsedOrigin && rawHost) &&
        (parsedOrigin!.protocol === 'http:' || parsedOrigin!.protocol === 'https:') &&
        parsedOrigin!.host.toLowerCase() === rawHost;
      const isAllowed =
        Boolean(normalizedOrigin) &&
        (isSameHostOrigin ||
          allowedCorsOrigins.has(normalizedOrigin) ||
          isNativeAppOrigin(reqOrigin) ||
          isDevLoopbackOrigin(normalizedOrigin));

      if (isAllowed) {
        res.setHeader('Access-Control-Allow-Origin', normalizedOrigin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Range');
        res.setHeader('Access-Control-Expose-Headers', 'Content-Range, Content-Length, Accept-Ranges');
        res.setHeader('Access-Control-Max-Age', '86400');
      }
      if (req.method === 'OPTIONS') {
        if (isAllowed) {
          return res.status(204).end();
        }
        return res.status(403).json({ error: 'Origin not allowed by CORS policy.' });
      }
    }
    next();
  });
  app.use(express.json({ limit: '50mb' }));

  const authLimiter = createRateLimiter(60, 60_000, 'auth');
  const adminLimiter = createRateLimiter(120, 60_000, 'admin');
  const userLimiter = createRateLimiter(120, 60_000, 'user');
  app.use('/api/auth', authLimiter);
  app.use('/api/admin', adminLimiter);
  app.use('/api/user', userLimiter);

  // Health probe
  app.get('/api/health', (_req, res) => {
    const cloudinaryMedia = isCloudinaryConfigured();
    const remoteDbSync = isRemoteDbSyncEnabled();
    const supabaseDbSync = isSupabaseSnapshotConfigured();
    res.setHeader('Cache-Control', 'no-store');
    res.type('application/json').json({
      ok: true,
      service: 'pamz-music-library-backend',
      mode: process.env.NODE_ENV || 'development',
      uptimeSec: Math.round(process.uptime()),
      storageBytes: fs.existsSync(DB_PATH) ? fs.statSync(DB_PATH).size : 0,
      persistence: {
        cloudinaryMedia,
        remoteDbSync,
        supabaseDbSync,
        requireCloudinaryMedia: isCloudinaryRequiredForMedia(),
        ephemeralDiskRisk: Boolean(
          (process.env.RENDER === 'true' || process.env.NODE_ENV === 'production') &&
          (!cloudinaryMedia ||
            !((remoteDbSync && lastRemoteSyncAt) || (supabaseDbSync && lastSupabaseSyncAt)))
        ),
        lastRemoteSyncAt,
        lastSupabaseSyncAt,
      },
    });
  });

  // --- MEDIA STREAMING ROUTES ---
  app.get('/api/media/audio/:filename', async (req, res) => {
    try {
      const raw = req.params.filename;
      if (!raw.endsWith('.wav')) return res.status(400).json({ error: 'Invalid audio format' });
      const id = raw.slice(0, -4);
      if (!isValidId(id)) return res.status(400).json({ error: 'Invalid media ID' });
      const song = db.songs.find((s) => s.id === id);
      const ab = db.audiobooks.find((a) => a.id === id);
      const pe = db.podcast_episodes.find((p) => p.id === id);
      const mediaItem = song || ab || pe;
      if (mediaItem) {
        if (mediaItem.status !== 'published') {
          const authCtx = await resolveAuthUser(req);
          if (!authCtx || !['admin', 'editor'].includes(authCtx.user.role)) {
            return res.status(403).json({ error: 'This audio item is not published.' });
          }
        }
        const rightsId = song?.rightsId;
        const country = typeof req.query.country === 'string' ? req.query.country.toUpperCase() : 'GLOBAL';
        if (rightsId && !checkMediaRights(rightsId, country, 'stream')) {
          return res.status(403).json({ error: 'Streaming restricted by content rights.' });
        }
      }
      const duration = mediaItem?.durationSec || 26;
      const filePath = await ensureAudioFile(id, duration);
      streamFileWithRange(req, res, filePath, 'audio/wav');
    } catch (err) {
      console.error('Audio stream error:', err);
      res.status(500).json({ error: 'Unable to stream audio' });
    }
  });

  app.get('/api/media/video/:filename', async (req, res) => {
    try {
      const raw = req.params.filename;
      if (!raw.endsWith('.mp4')) return res.status(400).json({ error: 'Invalid video format' });
      const id = raw.slice(0, -4);
      if (!isValidId(id)) return res.status(400).json({ error: 'Invalid media ID' });
      const movie = db.movies.find((m) => m.id === id);
      const video = db.videos.find((v) => v.id === id);
      const episode = db.episodes.find((e) => e.id === id);
      const mediaItem = movie || video || episode;
      if (mediaItem) {
        if (mediaItem.status !== 'published') {
          const authCtx = await resolveAuthUser(req);
          if (!authCtx || !['admin', 'editor'].includes(authCtx.user.role)) {
            return res.status(403).json({ error: 'This video item is not published.' });
          }
        }
        const rightsId = movie?.rightsId || video?.rightsId;
        const country = typeof req.query.country === 'string' ? req.query.country.toUpperCase() : 'GLOBAL';
        if (rightsId && !checkMediaRights(rightsId, country, 'stream')) {
          return res.status(403).json({ error: 'Streaming restricted by content rights.' });
        }
      }
      const quality = typeof req.query.quality === 'string' ? req.query.quality : '720p';
      const filePath = await ensureVideoFile(id, quality);
      streamFileWithRange(req, res, filePath, 'video/mp4');
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code;
      if (code === 'ENOENT') {
        return res.status(503).json({
          error: 'Video synthesis binary unavailable on host. Upload video streams directly to Cloudinary.',
        });
      }
      console.error('Video stream error:', err);
      res.status(500).json({ error: 'Unable to stream video' });
    }
  });

  app.get('/api/media/captions/:filename', async (req, res) => {
    const raw = req.params.filename;
    if (!raw.endsWith('.vtt')) return res.status(400).send('Invalid');
    const id = raw.slice(0, -4);
    if (!isValidId(id)) return res.status(400).send('Invalid');
    const movie = db.movies.find((m) => m.id === id);
    const video = db.videos.find((v) => v.id === id);
    const episode = db.episodes.find((e) => e.id === id);
    const mediaItem = movie || video || episode;
    if (mediaItem && mediaItem.status !== 'published') {
      const authCtx = await resolveAuthUser(req);
      if (!authCtx || !['admin', 'editor'].includes(authCtx.user.role)) {
        return res.status(403).json({ error: 'Captions are restricted until this media item is published.' });
      }
    }
    const title = movie?.title || video?.title || episode?.title || 'PAMZ Cinema Stream';
    const desc = movie?.description || video?.description || episode?.description || 'Streaming worldwide on PAMZ MUSIC & LIBRARY.';
    const vtt = [
      'WEBVTT',
      '',
      '00:00:00.500 --> 00:00:04.500',
      `[PAMZ Cinema] ${title}`,
      '',
      '00:00:04.800 --> 00:00:10.500',
      desc.slice(0, 120),
      '',
      '00:00:10.800 --> 00:00:15.500',
      'Your Music. Your Movies. Your Library.',
      '',
    ].join('\n');
    res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
    res.send(vtt);
  });

  function isMediaUrlPubliclyPublished(targetUrl: string): boolean {
    const inUi = db.ui_configuration.some(
      (c) => c.status === 'published' && (c.logoUrl === targetUrl || c.iconUrl === targetUrl)
    );
    if (inUi) return true;
    if (db.banners.some((b) => b.status === 'published' && b.imageUrl === targetUrl)) return true;
    if (db.users.some((u) => u.photoUrl === targetUrl) || db.user_profiles.some((p) => p.avatarUrl === targetUrl)) return true;
    if (db.playlists.some((pl) => pl.isPublic && pl.coverUrl === targetUrl)) return true;

    const pubSongs = db.songs.some((s) => s.status === 'published' && (s.streamUrl === targetUrl || s.artworkUrl === targetUrl));
    if (pubSongs) return true;
    if (db.albums.some((a) => a.status === 'published' && (!a.ownerUserId || a.isPublic) && a.artworkUrl === targetUrl)) return true;
    if (db.artists.some((a) => a.status === 'published' && a.artworkUrl === targetUrl)) return true;
    if (
      db.movies.some(
        (m) =>
          m.status === 'published' &&
          (m.posterUrl === targetUrl || m.streamUrl === targetUrl || m.trailerUrl === targetUrl || m.captionsUrl === targetUrl)
      )
    ) {
      return true;
    }
    if (
      db.videos.some(
        (v) =>
          v.status === 'published' &&
          (v.thumbnailUrl === targetUrl || v.streamUrl === targetUrl || v.captionsUrl === targetUrl)
      )
    ) {
      return true;
    }
    if (db.series.some((s) => s.status === 'published' && s.posterUrl === targetUrl)) return true;
    if (db.episodes.some((e) => e.status === 'published' && (e.artworkUrl === targetUrl || e.streamUrl === targetUrl || e.captionsUrl === targetUrl))) return true;
    if (db.books.some((b) => b.status === 'published' && (b.coverUrl === targetUrl || b.contentUrl === targetUrl))) return true;
    if (db.audiobooks.some((a) => a.status === 'published' && (a.coverUrl === targetUrl || a.streamUrl === targetUrl))) return true;
    if (db.podcasts.some((p) => p.status === 'published' && p.coverUrl === targetUrl)) return true;
    if (db.podcast_episodes.some((pe) => pe.status === 'published' && pe.streamUrl === targetUrl)) return true;
    return false;
  }

  app.get('/api/media/object/:assetId', async (req, res) => {
    try {
      const assetId = req.params.assetId;
      if (!isValidId(assetId)) return res.status(400).json({ error: 'Invalid asset ID' });
      const asset = db.media_assets.find((a) => a.id === assetId);
      if (!asset) return res.status(404).json({ error: 'Asset not found' });

      const objUrl = `/api/media/object/${asset.id}`;
      const isPublic = isMediaUrlPubliclyPublished(objUrl) || isMediaUrlPubliclyPublished(asset.storagePath);
      if (!isPublic) {
        const authCtx = await resolveAuthUser(req);
        if (!authCtx) {
          return res.status(401).json({ error: 'Authentication required for unpublished media asset.' });
        }
        const isPrivateOwner =
          db.albums.some((a) => a.ownerUserId === authCtx.user.uid && (a.artworkUrl === objUrl || a.artworkUrl === asset.storagePath)) ||
          db.playlists.some((p) => p.userId === authCtx.user.uid && (p.coverUrl === objUrl || p.coverUrl === asset.storagePath));
        const isStaff = ['admin', 'editor'].includes(authCtx.user.role);
        if (!isStaff && !isPrivateOwner && asset.uploadedBy !== authCtx.user.uid) {
          return res.status(403).json({ error: 'Access denied to unpublished media asset.' });
        }
      }

      if (asset.storageProvider === 'cloudinary' && (asset.cloudinaryPublicId || asset.storageKey) && isCloudinaryConfigured()) {
        return await streamCloudinaryAssetToResponse(req, res, asset);
      }

      const fallbackName = path.basename(asset.storagePath || asset.storageKey || '');
      const localTarget = path.resolve(UPLOADS_DIR, fallbackName);
      if (localTarget.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(localTarget)) {
        const mime = asset.mimeType || inferMimeType(fallbackName);
        if (mime.startsWith('audio/') || mime.startsWith('video/')) {
          return streamFileWithRange(req, res, localTarget, mime);
        }
        res.setHeader('Content-Type', mime);
        return res.sendFile(localTarget);
      }
      return res.status(404).json({ error: 'Stored object could not be located.' });
    } catch (err) {
      console.error('Media object stream error:', err);
      return res.status(500).json({ error: 'Unable to retrieve media object.' });
    }
  });

  app.get('/uploads/:filename', async (req, res) => {
    const safeName = path.basename(req.params.filename);
    if (safeName.startsWith('.part_')) {
      return res.status(404).json({ error: 'Asset not found' });
    }
    const targetUrl = `/uploads/${safeName}`;
    const target = path.resolve(UPLOADS_DIR, safeName);
    const localExists = target.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(target);
    const cloudFallbackAsset = !localExists
      ? db.media_assets.find((a) => a.storagePath === targetUrl && a.storageProvider === 'cloudinary' && (a.cloudinaryPublicId || a.storageKey))
      : undefined;

    if (!localExists && !cloudFallbackAsset) {
      return res.status(404).json({ error: 'Asset not found' });
    }
    if (!isMediaUrlPubliclyPublished(targetUrl)) {
      const authCtx = await resolveAuthUser(req);
      if (!authCtx) {
        return res.status(401).json({ error: 'Authentication required for unpublished media asset.' });
      }
      const isPrivateUserOwner =
        db.albums.some((a) => a.ownerUserId === authCtx.user.uid && a.artworkUrl === targetUrl) ||
        db.playlists.some((p) => p.userId === authCtx.user.uid && p.coverUrl === targetUrl);
      const isStaff = ['admin', 'editor'].includes(authCtx.user.role);
      if (!isStaff && !isPrivateUserOwner) {
        return res.status(403).json({ error: 'Access denied to unpublished media asset.' });
      }
    }
    if (cloudFallbackAsset && (cloudFallbackAsset.cloudinaryPublicId || cloudFallbackAsset.storageKey) && isCloudinaryConfigured()) {
      return streamCloudinaryAssetToResponse(req, res, cloudFallbackAsset);
    }
    const mime = inferMimeType(safeName);
    if (mime.startsWith('audio/') || mime.startsWith('video/')) {
      return streamFileWithRange(req, res, target, mime);
    }
    res.setHeader('Content-Type', mime);
    res.sendFile(target);
  });

  // --- REAL DOWNLOAD STREAM ENDPOINT (Signed Token or Bearer Auth + Rights Check) ---
  app.get('/api/downloads/file/:mediaType/:id', async (req, res) => {
    try {
      const { mediaType, id } = req.params;
      if (!isValidId(id)) return res.status(400).json({ error: 'Invalid media ID' });

      const dlToken = typeof req.query.dlToken === 'string' ? req.query.dlToken : '';
      let authorizedUser: StoredUser | null = null;
      let tokenFailureReason: 'expired' | 'invalid' | null = null;
      if (dlToken) {
        const dlCheck = verifyDownloadToken(dlToken, mediaType, id);
        if (dlCheck.ok) {
          authorizedUser = dlCheck.user;
        } else {
          tokenFailureReason = dlCheck.reason;
        }
      }
      if (!authorizedUser) {
        const authCtx = await resolveAuthUser(req);
        authorizedUser = authCtx?.user || null;
      }
      if (!authorizedUser) {
        if (tokenFailureReason === 'expired') {
          return res.status(401).json({ error: 'Download link expired.', code: 'DOWNLOAD_LINK_EXPIRED' });
        }
        return res.status(401).json({ error: 'Valid authentication or signed download token required.' });
      }

      const settings = db.app_settings[0] || INITIAL_APP_SETTINGS;
      if (!settings.downloadsEnabled) {
        return res.status(403).json({ error: 'Downloads are currently disabled by administrator' });
      }
      const country = authorizedUser.country || 'GLOBAL';

      const recordVerifiedDelivery = (bytesDelivered: number) => {
        const dl = db.downloads.find(
          (d) => d.userId === authorizedUser!.uid && d.mediaType === mediaType && d.mediaId === id && d.status !== 'cancelled'
        );
        if (dl && bytesDelivered > 0) {
          dl.serverVerifiedBytes = Math.max(dl.serverVerifiedBytes || 0, bytesDelivered);
          dl.updatedAt = new Date().toISOString();
          saveDatabase();
        }
      };

      const tryServeItemAsset = async (mediaUrl: string | undefined, downloadBaseId: string): Promise<boolean> => {
        if (!mediaUrl) return false;
        const matchedAsset = resolveMediaAssetByUrl(mediaUrl);
        if (matchedAsset && matchedAsset.storageProvider === 'cloudinary' && (matchedAsset.cloudinaryPublicId || matchedAsset.storageKey) && isCloudinaryConfigured()) {
          recordVerifiedDelivery(matchedAsset.sizeBytes || 1);
          const ext = matchedAsset.fileFormat || inferFileFormat(matchedAsset.filename, matchedAsset.mimeType);
          await streamCloudinaryAssetToResponse(req, res, matchedAsset, `${downloadBaseId}.${ext}`);
          return true;
        }
        if (mediaUrl.startsWith('/uploads/')) {
          const uploadFile = path.resolve(UPLOADS_DIR, path.basename(mediaUrl));
          if (uploadFile.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(uploadFile)) {
            const st = fs.statSync(uploadFile);
            recordVerifiedDelivery(st.size);
            streamFileWithRange(req, res, uploadFile, inferMimeType(uploadFile), `${downloadBaseId}${path.extname(uploadFile)}`);
            return true;
          }
        }
        if (matchedAsset && matchedAsset.storagePath.startsWith('/uploads/')) {
          const uploadFile = path.resolve(UPLOADS_DIR, path.basename(matchedAsset.storagePath));
          if (uploadFile.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(uploadFile)) {
            const st = fs.statSync(uploadFile);
            recordVerifiedDelivery(st.size);
            streamFileWithRange(req, res, uploadFile, inferMimeType(uploadFile), `${downloadBaseId}${path.extname(uploadFile)}`);
            return true;
          }
        }
        return false;
      };

      if (mediaType === 'book') {
        const book = db.books.find((b) => b.id === id && b.status === 'published');
        if (!book || !book.downloadAllowed) return res.status(403).json({ error: 'Book download not authorized' });
        if (await tryServeItemAsset(book.contentUrl, book.id)) return;
        const text = [
          `PAMZ MUSIC & LIBRARY — DIGITAL EDITION`,
          `${book.title}`,
          `Author: ${book.author}`,
          `Format: ${book.format.toUpperCase()}`,
          '',
          book.description,
          '',
          ...book.chapters.map((ch) => `\n=== ${ch.title} ===\n\n${ch.content}\n`),
        ].join('\n');
        recordVerifiedDelivery(Buffer.byteLength(text, 'utf8'));
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${book.id}.txt"`);
        return res.send(text);
      }

      if (mediaType === 'song' || mediaType === 'audiobook' || mediaType === 'podcast_episode') {
        const song = mediaType === 'song' ? db.songs.find((s) => s.id === id && s.status === 'published') : undefined;
        const item =
          mediaType === 'song'
            ? song
            : mediaType === 'audiobook'
              ? db.audiobooks.find((a) => a.id === id && a.status === 'published')
              : db.podcast_episodes.find((p) => p.id === id && p.status === 'published');
        if (!item || !item.downloadAllowed) return res.status(403).json({ error: 'Audio download not authorized' });
        if (song?.rightsId && !checkMediaRights(song.rightsId, country, 'download')) {
          return res.status(403).json({ error: 'Download restricted by content rights.' });
        }
        if (await tryServeItemAsset(item.streamUrl, id)) return;
        const filePath = await ensureAudioFile(id, item.durationSec);
        recordVerifiedDelivery(fs.statSync(filePath).size);
        return streamFileWithRange(req, res, filePath, 'audio/wav', `${id}.wav`);
      }

      if (mediaType === 'movie' || mediaType === 'video' || mediaType === 'episode') {
        const movie = mediaType === 'movie' ? db.movies.find((m) => m.id === id && m.status === 'published') : undefined;
        const video = mediaType === 'video' ? db.videos.find((v) => v.id === id && v.status === 'published') : undefined;
        const item =
          mediaType === 'movie'
            ? movie
            : mediaType === 'video'
              ? video
              : db.episodes.find((e) => e.id === id && e.status === 'published');
        if (!item || !item.downloadAllowed) return res.status(403).json({ error: 'Video download not authorized' });
        const itemRightsId = movie?.rightsId || video?.rightsId;
        if (itemRightsId && !checkMediaRights(itemRightsId, country, 'download')) {
          return res.status(403).json({ error: 'Download restricted by content rights.' });
        }
        if (await tryServeItemAsset(item.streamUrl, id)) return;
        const quality = typeof req.query.quality === 'string' ? req.query.quality : '720p';
        const filePath = await ensureVideoFile(id, quality);
        recordVerifiedDelivery(fs.statSync(filePath).size);
        return streamFileWithRange(req, res, filePath, 'video/mp4', `${id}.mp4`);
      }

      res.status(400).json({ error: 'Unsupported download type' });
    } catch (err) {
      console.error('Download error:', err);
      res.status(500).json({ error: 'Download failed' });
    }
  });

  // --- AUTHENTICATION ROUTES ---
  app.post('/api/auth/register', (req, res) => {
    const { email, password, displayName, country } = req.body || {};
    if (typeof email !== 'string' || !email.includes('@') || email.length > 254) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
      return res.status(400).json({ error: 'Password must be between 8 and 128 characters.' });
    }
    if (typeof displayName !== 'string' || displayName.trim().length < 2 || displayName.length > 100) {
      return res.status(400).json({ error: 'Display name must be at least 2 characters.' });
    }
    const normEmail = email.trim().toLowerCase();
    if (db.users.some((u) => u.email.toLowerCase() === normEmail)) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }

    const uid = `usr_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const { hash, salt } = hashPassword(password);
    const now = new Date().toISOString();
    const user: StoredUser = {
      uid,
      email: normEmail,
      displayName: displayName.trim(),
      role: 'user',
      status: 'active',
      country: typeof country === 'string' ? country.slice(0, 8) : 'GLOBAL',
      language: 'en',
      authProvider: 'email',
      passwordHash: hash,
      passwordSalt: salt,
      createdAt: now,
      updatedAt: now,
    };
    db.users.push(user);
    ensureUserRecords({
      uid,
      email: normEmail,
      displayName: user.displayName,
      authProvider: 'email',
      emailVerified: false,
    });

    const sid = `ses_${crypto.randomUUID().slice(0, 12)}`;
    const expiresAt = new Date(Date.now() + 1000 * 60 * 60 * 24 * 7).toISOString();
    db.sessions.push({
      id: sid,
      uid,
      deviceLabel: req.headers['user-agent']?.slice(0, 80) || 'Web Device',
      createdAt: now,
      expiresAt,
    });
    recordAnalyticsEvent({
      type: 'user_register',
      actorUid: uid,
      sessionKey: sid,
      environment: 'production',
    });
    saveDatabase(false, true);

    res.status(201).json({
      token: signSessionToken(sid, uid),
      user: sanitizeUser(user),
    });
  });

  const sendAuthEmail = async (toEmail: string, subject: string, text: string): Promise<boolean> => {
    const resendKey = String(process.env.RESEND_API_KEY || '').trim();
    if (!resendKey) return false;
    try {
      const resp = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: 'PAMZ MUSIC & LIBRARY <noreply@pamzmusic.app>',
          to: [toEmail],
          subject,
          text,
        }),
      });
      return resp.ok;
    } catch {
      return false;
    }
  };

  app.post('/api/auth/login', async (req, res) => {
    const { email, password } = req.body || {};
    if (typeof email !== 'string' || typeof password !== 'string') {
      return res.status(400).json({ error: 'Email and password are required.' });
    }
    const normEmail = email.trim().toLowerCase();
    const user = db.users.find((u) => u.email.toLowerCase() === normEmail);
    if (!user || !user.passwordHash || !user.passwordSalt) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }
    if (user.status !== 'active') {
      return res.status(403).json({ error: 'Your account is suspended or inactive.' });
    }
    if (!verifyPassword(password, user.passwordHash, user.passwordSalt)) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const userSettings = db.user_settings.find((s) => s.userId === user.uid);
    if (userSettings?.twoFactorEnabled) {
      const challengeToken = `2fa_${crypto.randomUUID().replace(/-/g, '')}`;
      const code = crypto.randomInt(100000, 999999).toString();
      const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
      db.two_factor_challenges = db.two_factor_challenges.filter(
        (c) => c.uid !== user.uid && new Date(c.expiresAt).getTime() > Date.now()
      );
      db.two_factor_challenges.push({ id: challengeToken, uid: user.uid, code, expiresAt });
      saveDatabase();
      const hasEmailDelivery = Boolean(String(process.env.RESEND_API_KEY || '').trim());
      if (hasEmailDelivery) {
        await sendAuthEmail(
          user.email,
          'Your PAMZ Two-Factor Verification Code',
          `Your 6-digit PAMZ MUSIC & LIBRARY verification code is: ${code}\n\nThis code expires in 10 minutes.`
        );
      }
      const allowPreviewCode = process.env.NODE_ENV !== 'production' && !hasEmailDelivery;
      return res.json({
        requires2fa: true,
        challengeToken,
        expiresAt,
        deliveryChannel: hasEmailDelivery ? 'email' : 'local_preview',
        ...(allowPreviewCode ? { preview2faCode: code } : {}),
      });
    }

    const sid = `ses_${crypto.randomUUID().slice(0, 12)}`;
    const now = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 1000 * 60 * 60 * 24 * 7).toISOString();
    db.sessions.push({
      id: sid,
      uid: user.uid,
      deviceLabel: req.headers['user-agent']?.slice(0, 80) || 'Web Device',
      createdAt: now,
      expiresAt,
    });
    recordAnalyticsEvent({
      type: 'user_login',
      actorUid: user.uid,
      sessionKey: sid,
      environment: 'production',
      dedupeKey: `login:${user.uid}`,
      cooldownMs: 30_000,
    });
    saveDatabase(false, true);

    res.json({
      token: signSessionToken(sid, user.uid),
      user: sanitizeUser(user),
    });
  });

  app.post('/api/auth/verify-2fa', (req, res) => {
    const { challengeToken, code } = req.body || {};
    if (typeof challengeToken !== 'string' || typeof code !== 'string') {
      return res.status(400).json({ error: 'Verification challenge token and 6-digit code are required.' });
    }
    const record = db.two_factor_challenges.find((c) => c.id === challengeToken);
    if (!record || new Date(record.expiresAt).getTime() < Date.now()) {
      return res.status(401).json({ error: 'Invalid or expired two-factor verification code.' });
    }
    if (record.code !== code.trim()) {
      record.attempts = (record.attempts || 0) + 1;
      if (record.attempts >= 5) {
        db.two_factor_challenges = db.two_factor_challenges.filter((c) => c.id !== record.id);
        saveDatabase();
        return res.status(429).json({ error: 'Too many failed verification attempts. Request a new code.' });
      }
      saveDatabase();
      return res.status(401).json({ error: 'Invalid or expired two-factor verification code.' });
    }
    const user = db.users.find((u) => u.uid === record.uid && u.status === 'active');
    if (!user) return res.status(403).json({ error: 'Account is unavailable or suspended.' });

    db.two_factor_challenges = db.two_factor_challenges.filter((c) => c.id !== record.id);
    const sid = `ses_${crypto.randomUUID().slice(0, 12)}`;
    const now = new Date().toISOString();
    const expiresAt = new Date(Date.now() + 1000 * 60 * 60 * 24 * 7).toISOString();
    db.sessions.push({
      id: sid,
      uid: user.uid,
      deviceLabel: req.headers['user-agent']?.slice(0, 80) || 'Web Device',
      createdAt: now,
      expiresAt,
    });
    recordAnalyticsEvent({
      type: 'user_login',
      actorUid: user.uid,
      sessionKey: sid,
      environment: 'production',
      dedupeKey: `login:${user.uid}`,
      cooldownMs: 30_000,
    });
    saveDatabase(false, true);

    res.json({
      token: signSessionToken(sid, user.uid),
      user: sanitizeUser(user),
    });
  });

  app.post('/api/auth/firebase-sync', async (req, res) => {
    try {
      await waitForStartupRestore();
      const authCtx = await resolveAuthUser(req);
      if (!authCtx) {
        return res.status(401).json({ error: 'Invalid or expired Google sign-in token. Please sign in again.' });
      }
      recordAnalyticsEvent({
        type: 'user_login',
        actorUid: authCtx.user.uid,
        sessionKey: `google:${authCtx.user.uid}`,
        environment: 'production',
        dedupeKey: `login:${authCtx.user.uid}`,
        cooldownMs: 60_000,
      });
      saveDatabase(false, true);
      res.json({ user: sanitizeUser(authCtx.user) });
    } catch (err) {
      console.error('Firebase sync error:', err);
      res.status(500).json({ error: 'Unable to complete Google sign-in sync.' });
    }
  });

  app.post('/api/auth/recover', async (req, res) => {
    const { email } = req.body || {};
    if (typeof email !== 'string' || !email.includes('@')) {
      return res.status(400).json({ error: 'Valid email is required.' });
    }
    const normEmail = email.trim().toLowerCase();
    const genericMsg = 'If an email-registered account exists, password recovery instructions have been sent.';
    const user = db.users.find((u) => u.email.toLowerCase() === normEmail && u.authProvider === 'email');
    if (!user) {
      return res.json({
        ok: true,
        message: genericMsg,
      });
    }
    const token = crypto.randomInt(100000, 999999).toString();
    db.password_resets = db.password_resets.filter((r) => r.email !== normEmail);
    db.password_resets.push({
      email: normEmail,
      token,
      expiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
      attempts: 0,
    });
    saveDatabase();

    await sendAuthEmail(
      normEmail,
      'Your PAMZ Password Recovery Code',
      `Your 6-digit PAMZ MUSIC & LIBRARY password recovery code is: ${token}\n\nThis code expires in 15 minutes.`
    );

    res.json({
      ok: true,
      message: genericMsg,
    });
  });

  app.post('/api/auth/reset', (req, res) => {
    const { email, code, newPassword } = req.body || {};
    if (typeof email !== 'string' || typeof code !== 'string' || typeof newPassword !== 'string' || newPassword.length < 8) {
      return res.status(400).json({ error: 'Email, recovery code, and new password (8+ chars) are required.' });
    }
    const normEmail = email.trim().toLowerCase();
    const record = db.password_resets.find((r) => r.email === normEmail);
    if (!record || new Date(record.expiresAt).getTime() < Date.now()) {
      return res.status(400).json({ error: 'Invalid or expired recovery code.' });
    }
    if (record.token !== code.trim()) {
      record.attempts = (record.attempts || 0) + 1;
      if (record.attempts >= 5) {
        db.password_resets = db.password_resets.filter((r) => r.email !== normEmail);
        saveDatabase();
        return res.status(429).json({ error: 'Too many failed recovery attempts. Please request a new recovery code.' });
      }
      saveDatabase();
      return res.status(400).json({ error: 'Invalid or expired recovery code.' });
    }
    const user = db.users.find((u) => u.email.toLowerCase() === normEmail);
    if (!user) return res.status(404).json({ error: 'Account not found.' });
    const { hash, salt } = hashPassword(newPassword);
    user.passwordHash = hash;
    user.passwordSalt = salt;
    user.updatedAt = new Date().toISOString();
    db.password_resets = db.password_resets.filter((r) => r.email !== normEmail);
    saveDatabase(false, true);
    res.json({ ok: true, message: 'Password updated successfully. You can now sign in.' });
  });

  app.post('/api/auth/change-password', async (req, res) => {
    const authCtx = await resolveAuthUser(req);
    if (!authCtx) return res.status(401).json({ error: 'Authentication required' });
    if (authCtx.user.authProvider === 'google') {
      return res.status(400).json({ error: 'Google accounts manage passwords directly through Google Security.' });
    }
    const { currentPassword, newPassword } = req.body || {};
    if (typeof currentPassword !== 'string' || typeof newPassword !== 'string' || newPassword.length < 8) {
      return res.status(400).json({ error: 'Valid current password and 8+ character new password are required.' });
    }
    if (!authCtx.user.passwordHash || !authCtx.user.passwordSalt || !verifyPassword(currentPassword, authCtx.user.passwordHash, authCtx.user.passwordSalt)) {
      return res.status(401).json({ error: 'Current password is incorrect.' });
    }
    const { hash, salt } = hashPassword(newPassword);
    authCtx.user.passwordHash = hash;
    authCtx.user.passwordSalt = salt;
    authCtx.user.updatedAt = new Date().toISOString();
    saveDatabase(false, true);
    res.json({ ok: true });
  });

  app.get('/api/auth/sessions', async (req, res) => {
    const authCtx = await resolveAuthUser(req);
    if (!authCtx) return res.status(401).json({ error: 'Authentication required' });
    const list = db.sessions.filter((s) => s.uid === authCtx.user.uid);
    res.json({ sessions: list, currentSessionId: authCtx.sessionId || null });
  });

  app.post('/api/auth/logout', async (req, res) => {
    const authCtx = await resolveAuthUser(req);
    if (authCtx?.sessionId) {
      db.sessions = db.sessions.filter((s) => s.id !== authCtx.sessionId);
      saveDatabase();
    }
    res.json({ ok: true });
  });

  app.delete('/api/auth/sessions/:sessionId', async (req, res) => {
    const authCtx = await resolveAuthUser(req);
    if (!authCtx) return res.status(401).json({ error: 'Authentication required' });
    db.sessions = db.sessions.filter((s) => !(s.uid === authCtx.user.uid && s.id === req.params.sessionId));
    saveDatabase();
    res.json({ ok: true });
  });

  app.delete('/api/auth/account', async (req, res) => {
    const authCtx = await resolveAuthUser(req);
    if (!authCtx) return res.status(401).json({ error: 'Authentication required' });
    const uid = authCtx.user.uid;
    const safeUid = uid.replace(/[^a-zA-Z0-9_-]/g, '');

    // Clean up avatar media asset & uploaded file owned by user
    if (authCtx.user.photoUrl?.startsWith('/api/media/object/')) {
      const avatarAssetId = authCtx.user.photoUrl.slice('/api/media/object/'.length);
      const assetIdx = db.media_assets.findIndex((a) => a.id === avatarAssetId && a.uploadedBy === uid);
      if (assetIdx >= 0) {
        const [removedAsset] = db.media_assets.splice(assetIdx, 1);
        if (removedAsset.storageProvider === 'cloudinary' && (removedAsset.cloudinaryPublicId || removedAsset.storageKey)) {
          await deleteCloudinaryAsset(
            removedAsset.cloudinaryPublicId || removedAsset.storageKey || '',
            removedAsset.cloudinaryResourceType || 'image',
            removedAsset.cloudinaryDeliveryType || 'authenticated'
          ).catch(() => {});
        }
      }
    } else if (authCtx.user.photoUrl && authCtx.user.photoUrl.startsWith(`/uploads/avatar_${safeUid}_`)) {
      const avatarPath = path.resolve(UPLOADS_DIR, path.basename(authCtx.user.photoUrl));
      if (avatarPath.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(avatarPath)) {
        try {
          fs.unlinkSync(avatarPath);
        } catch {
          // ignore file unlink failure
        }
      }
    }

    db.users = db.users.filter((u) => u.uid !== uid);
    db.admin_users = db.admin_users.filter((a) => a.uid !== uid);
    db.user_profiles = db.user_profiles.filter((p) => p.userId !== uid);
    db.user_settings = db.user_settings.filter((s) => s.userId !== uid);
    db.sessions = db.sessions.filter((s) => s.uid !== uid);
    db.two_factor_challenges = db.two_factor_challenges.filter((c) => c.uid !== uid);
    db.favorites = db.favorites.filter((f) => f.userId !== uid);
    db.downloads = db.downloads.filter((d) => d.userId !== uid);
    db.playlists = db.playlists.filter((p) => p.userId !== uid);
    db.playlist_items = db.playlist_items.filter((pi) => pi.userId !== uid);
    db.albums = db.albums.filter((al) => al.ownerUserId !== uid);
    db.watch_history = db.watch_history.filter((wh) => wh.userId !== uid);
    db.listening_history = db.listening_history.filter((lh) => lh.userId !== uid);
    db.reading_progress = db.reading_progress.filter((rp) => rp.userId !== uid);
    db.notifications = db.notifications.filter((n) => n.userId !== uid);
    db.sync_operations = db.sync_operations.filter((op) => op.userId !== uid);
    saveDatabase(true, true);
    res.json({ ok: true });
  });

  // --- BOOTSTRAP & SEARCH ---
  app.get('/api/bootstrap', async (req, res) => {
    try {
      await waitForStartupRestore();
      const authCtx = await resolveAuthUser(req);
      const appSettings = db.app_settings[0] || INITIAL_APP_SETTINGS;
      const country = typeof req.query.country === 'string' ? req.query.country.toUpperCase() : 'GLOBAL';

    if (!authCtx && !appSettings.guestBrowsingEnabled) {
      return res.json({
        requiresAuth: true,
        appSettings,
        uiConfig: db.ui_configuration.find((c) => c.status === 'published') || INITIAL_UI_CONFIGS[0],
      });
    }

    const publishedUi = db.ui_configuration.find((c) => c.status === 'published') || INITIAL_UI_CONFIGS[0];
    const uid = authCtx?.user.uid;

    const signedDownloads = uid
      ? db.downloads
          .filter((d) => d.userId === uid)
          .map((d) => ({
            ...d,
            fileUrl: `/api/downloads/file/${d.mediaType}/${d.mediaId}?dlToken=${encodeURIComponent(
              signDownloadToken(uid, d.mediaType, d.mediaId)
            )}`,
          }))
      : [];

    const adSettings = db.ad_settings[0] || INITIAL_AD_SETTINGS;
    const adsVisible =
      adSettings.provider !== 'disabled'
        ? db.advertisements.filter((a) => a.status === 'published' && a.enabled)
        : [];

    const visibleAlbums = db.albums.filter(
      (a) => a.status === 'published' && (!a.ownerUserId || a.isPublic || (uid && a.ownerUserId === uid))
    );
    const visiblePlaylists = uid
      ? db.playlists.filter((p) => p.userId === uid || p.isPublic)
      : db.playlists.filter((p) => p.isPublic);
    const visiblePlaylistIds = new Set(visiblePlaylists.map((p) => p.id));

    res.json({
      requiresAuth: false,
      syncRevision: db.syncRevision || new Date().toISOString(),
      user: authCtx ? sanitizeUser(authCtx.user) : null,
      profile: uid ? db.user_profiles.find((p) => p.userId === uid) || null : null,
      userSettings: uid ? db.user_settings.find((s) => s.userId === uid) || null : null,
      appSettings,
      uiConfig: publishedUi,
      adSettings,
      banners: db.banners.filter((b) => b.status === 'published').sort((a, b) => a.sortOrder - b.sortOrder),
      pages: db.app_pages.filter((p) => p.status === 'published').sort((a, b) => a.sortOrder - b.sortOrder),
      ads: adsVisible,
      artists: db.artists.filter((a) => a.status === 'published'),
      musicCategories: db.music_categories.filter((c) => c.enabled && c.status === 'published').sort((a, b) => a.sortOrder - b.sortOrder),
      albums: visibleAlbums,
      songs: db.songs.filter((s) => s.status === 'published' && checkMediaRights(s.rightsId, country, 'stream')),
      lyrics: db.lyrics.filter((l) => l.status === 'published' && checkMediaRights(l.rightsId, country, 'stream')),
      movieCategories: db.movie_categories.filter((c) => c.status === 'published').sort((a, b) => a.sortOrder - b.sortOrder),
      movies: db.movies.filter((m) => m.status === 'published' && checkMediaRights(m.rightsId, country, 'stream')),
      videos: db.videos.filter((v) => v.status === 'published' && checkMediaRights(v.rightsId, country, 'stream')),
      series: db.series.filter((s) => s.status === 'published'),
      seasons: db.seasons.filter((s) => s.status === 'published'),
      episodes: db.episodes.filter((e) => e.status === 'published'),
      books: db.books.filter((b) => b.status === 'published'),
      audiobooks: db.audiobooks.filter((a) => a.status === 'published'),
      podcasts: db.podcasts.filter((p) => p.status === 'published'),
      podcastEpisodes: db.podcast_episodes.filter((p) => p.status === 'published'),
      contentRights: db.content_rights.filter((r) => r.status === 'published'),
      playlists: visiblePlaylists,
      playlistItems: db.playlist_items.filter((pi) => visiblePlaylistIds.has(pi.playlistId)),
      favorites: uid ? db.favorites.filter((f) => f.userId === uid) : [],
      downloads: signedDownloads,
      watchHistory: uid ? db.watch_history.filter((w) => w.userId === uid) : [],
      listeningHistory: uid ? db.listening_history.filter((l) => l.userId === uid) : [],
      readingProgress: uid ? db.reading_progress.filter((r) => r.userId === uid) : [],
      notifications: uid ? db.notifications.filter((n) => n.userId === uid) : [],
    });
    } catch (err) {
      console.error('Bootstrap error:', err);
      res.status(500).json({ error: 'Unable to load catalog configuration.' });
    }
  });

  app.get('/api/sync/status', (_req, res) => {
    const publishedUi = db.ui_configuration.find((c) => c.status === 'published') || INITIAL_UI_CONFIGS[0];
    res.json({
      syncRevision: db.syncRevision || publishedUi.updatedAt,
      uiVersion: publishedUi.version,
      uiUpdatedAt: publishedUi.updatedAt,
    });
  });

  app.get('/api/catalog/:collection', (req, res) => {
    const col = req.params.collection;
    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(50, Math.max(1, Number(req.query.limit || 20)));
    const allowed: Record<string, unknown[]> = {
      songs: db.songs.filter((x) => x.status === 'published'),
      lyrics: db.lyrics.filter((x) => x.status === 'published'),
      videos: db.videos.filter((x) => x.status === 'published'),
      music_categories: db.music_categories.filter((x) => x.enabled && x.status === 'published'),
      movies: db.movies.filter((x) => x.status === 'published'),
      books: db.books.filter((x) => x.status === 'published'),
      series: db.series.filter((x) => x.status === 'published'),
      audiobooks: db.audiobooks.filter((x) => x.status === 'published'),
      podcasts: db.podcasts.filter((x) => x.status === 'published'),
    };
    const items = allowed[col];
    if (!items) return res.status(404).json({ error: 'Unknown catalog collection' });
    const start = (page - 1) * limit;
    res.json({
      items: items.slice(start, start + limit),
      total: items.length,
      page,
      limit,
    });
  });

  app.get('/api/search', async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
    if (!q) {
      return res.json({ songs: [], artists: [], albums: [], lyrics: [], videos: [], movies: [], series: [], books: [], audiobooks: [], podcasts: [] });
    }
    const authCtx = await resolveAuthUser(req);
    const uid = authCtx?.user.uid;
    const isAdminPreview = req.headers['x-pamz-admin-preview'] === '1';
    if (!isAdminPreview && q.length >= 2) {
      const actorKey = uid || req.ip || 'anon';
      const { recorded } = recordAnalyticsEvent({
        type: 'search',
        actorUid: uid,
        sessionKey: String(actorKey),
        query: q,
        environment: req.headers['x-pamz-env'] === 'development' ? 'development' : 'production',
        dedupeKey: `${actorKey}:search:${q}`,
        cooldownMs: 15_000,
      });
      if (recorded) saveDatabase();
    }
    res.json({
      songs: db.songs.filter((s) => s.status === 'published' && (s.title.toLowerCase().includes(q) || s.artistName.toLowerCase().includes(q) || s.genre.toLowerCase().includes(q))),
      artists: db.artists.filter((a) => a.status === 'published' && (a.name.toLowerCase().includes(q) || a.genre.toLowerCase().includes(q))),
      albums: db.albums.filter(
        (a) =>
          a.status === 'published' &&
          (!a.ownerUserId || a.isPublic || (uid && a.ownerUserId === uid)) &&
          (a.title.toLowerCase().includes(q) || a.artistName.toLowerCase().includes(q))
      ),
      lyrics: db.lyrics.filter(
        (l) =>
          l.status === 'published' &&
          (l.title.toLowerCase().includes(q) || l.artistName.toLowerCase().includes(q) || l.lyricsText.toLowerCase().includes(q))
      ),
      videos: db.videos.filter(
        (v) =>
          v.status === 'published' &&
          (v.title.toLowerCase().includes(q) || v.artistOrCreator.toLowerCase().includes(q) || v.description.toLowerCase().includes(q))
      ),
      movies: db.movies.filter((m) => m.status === 'published' && (m.title.toLowerCase().includes(q) || m.genre.toLowerCase().includes(q) || m.description.toLowerCase().includes(q))),
      series: db.series.filter((s) => s.status === 'published' && (s.title.toLowerCase().includes(q) || s.genre.toLowerCase().includes(q))),
      books: db.books.filter((b) => b.status === 'published' && (b.title.toLowerCase().includes(q) || b.author.toLowerCase().includes(q) || b.category.toLowerCase().includes(q))),
      audiobooks: db.audiobooks.filter((a) => a.status === 'published' && (a.title.toLowerCase().includes(q) || a.author.toLowerCase().includes(q))),
      podcasts: db.podcasts.filter((p) => p.status === 'published' && (p.title.toLowerCase().includes(q) || p.host.toLowerCase().includes(q))),
    });
  });

  app.post('/api/analytics/event', async (req, res) => {
    const authCtx = await resolveAuthUser(req);
    const {
      type,
      mediaId,
      adId,
      positionSec,
      durationSec,
      sessionKey,
      playbackId,
      isAdminPreview,
    } = req.body || {};

    // Never count admin CMS previews as public user activity
    if (isAdminPreview === true || req.headers['x-pamz-admin-preview'] === '1') {
      return res.json({ ok: true, skipped: 'admin_preview' });
    }

    const env: 'production' | 'development' =
      req.headers['x-pamz-env'] === 'development' ? 'development' : 'production';
    const actorKey =
      authCtx?.user.uid ||
      (typeof sessionKey === 'string' && sessionKey.trim() ? sessionKey.trim() : req.ip || 'anon');

    if (type === 'song_play' && isValidId(mediaId)) {
      const song = db.songs.find((s) => s.id === mediaId && s.status === 'published');
      if (!song) return res.status(404).json({ error: 'Published song not found' });
      const effectiveDur = Math.max(4, Number(durationSec) || song.durationSec || 20);
      const thresholdSec = Math.min(5, Math.max(2, Math.floor(effectiveDur * 0.2)));
      const pos = Number(positionSec);
      if (!Number.isFinite(pos) || pos < thresholdSec) {
        return res.json({ ok: true, skipped: 'below_playback_threshold', thresholdSec });
      }
      const dedupeId = typeof playbackId === 'string' && playbackId ? playbackId : 'default';
      const { recorded, reason } = recordAnalyticsEvent({
        type: 'song_play',
        actorUid: authCtx?.user.uid,
        sessionKey: String(actorKey),
        mediaId,
        mediaType: 'song',
        valueNumber: Math.round(pos),
        environment: env,
        dedupeKey: `${actorKey}:song_play:${mediaId}:${dedupeId}`,
        cooldownMs: 30_000,
      });
      if (recorded && env === 'production') {
        song.playCount = (song.playCount || 0) + 1;
        const artist = db.artists.find((a) => a.id === song.artistId);
        if (artist) {
          const uniqueListeners = new Set(
            db.analytics_events
              .filter((e) => e.environment === 'production' && e.type === 'song_play' && db.songs.some((s) => s.id === e.mediaId && s.artistId === artist.id))
              .map((e) => e.actorUid || e.sessionKey)
          );
          artist.monthlyListeners = uniqueListeners.size;
        }
        saveDatabase();
      }
      return res.json({ ok: true, recorded, reason });
    }

    if (type === 'movie_view' && isValidId(mediaId)) {
      const movie = db.movies.find((m) => m.id === mediaId && m.status === 'published');
      if (!movie) return res.status(404).json({ error: 'Published movie not found' });
      const effectiveDur = Math.max(4, Number(durationSec) || movie.durationSec || 16);
      const thresholdSec = Math.min(5, Math.max(2, Math.floor(effectiveDur * 0.2)));
      const pos = Number(positionSec);
      if (!Number.isFinite(pos) || pos < thresholdSec) {
        return res.json({ ok: true, skipped: 'below_playback_threshold', thresholdSec });
      }
      const dedupeId = typeof playbackId === 'string' && playbackId ? playbackId : 'default';
      const { recorded, reason } = recordAnalyticsEvent({
        type: 'movie_view',
        actorUid: authCtx?.user.uid,
        sessionKey: String(actorKey),
        mediaId,
        mediaType: 'movie',
        valueNumber: Math.round(pos),
        environment: env,
        dedupeKey: `${actorKey}:movie_view:${mediaId}:${dedupeId}`,
        cooldownMs: 30_000,
      });
      if (recorded && env === 'production') {
        movie.viewCount = (movie.viewCount || 0) + 1;
        saveDatabase();
      }
      return res.json({ ok: true, recorded, reason });
    }

    if (type === 'video_view' && isValidId(mediaId)) {
      const video = db.videos.find((v) => v.id === mediaId && v.status === 'published');
      if (!video) return res.status(404).json({ error: 'Published video not found' });
      const effectiveDur = Math.max(4, Number(durationSec) || video.durationSec || 15);
      const thresholdSec = Math.min(5, Math.max(2, Math.floor(effectiveDur * 0.2)));
      const pos = Number(positionSec);
      if (!Number.isFinite(pos) || pos < thresholdSec) {
        return res.json({ ok: true, skipped: 'below_playback_threshold', thresholdSec });
      }
      const dedupeId = typeof playbackId === 'string' && playbackId ? playbackId : 'default';
      const { recorded, reason } = recordAnalyticsEvent({
        type: 'video_view',
        actorUid: authCtx?.user.uid,
        sessionKey: String(actorKey),
        mediaId,
        mediaType: 'video',
        valueNumber: Math.round(pos),
        environment: env,
        dedupeKey: `${actorKey}:video_view:${mediaId}:${dedupeId}`,
        cooldownMs: 30_000,
      });
      if (recorded && env === 'production') {
        video.viewCount = (video.viewCount || 0) + 1;
        saveDatabase();
      }
      return res.json({ ok: true, recorded, reason });
    }

    if (type === 'ad_impression' && isValidId(adId)) {
      const ad = db.advertisements.find((a) => a.id === adId && a.enabled && a.status === 'published');
      if (!ad) return res.json({ ok: true, skipped: 'ad_inactive' });
      const { recorded, reason } = recordAnalyticsEvent({
        type: 'ad_impression',
        actorUid: authCtx?.user.uid,
        sessionKey: String(actorKey),
        adId,
        environment: env,
        dedupeKey: `${actorKey}:ad_imp:${adId}`,
        cooldownMs: 60_000,
      });
      if (recorded && env === 'production') {
        ad.impressions = (ad.impressions || 0) + 1;
        saveDatabase();
      }
      return res.json({ ok: true, recorded, reason });
    }

    if (type === 'ad_click' && isValidId(adId)) {
      const ad = db.advertisements.find((a) => a.id === adId && a.enabled && a.status === 'published');
      if (!ad) return res.json({ ok: true, skipped: 'ad_inactive' });
      const { recorded, reason } = recordAnalyticsEvent({
        type: 'ad_click',
        actorUid: authCtx?.user.uid,
        sessionKey: String(actorKey),
        adId,
        environment: env,
        dedupeKey: `${actorKey}:ad_click:${adId}`,
        cooldownMs: 30_000,
      });
      if (recorded && env === 'production') {
        ad.clicks = (ad.clicks || 0) + 1;
        saveDatabase();
      }
      return res.json({ ok: true, recorded, reason });
    }

    res.status(400).json({ error: 'Unsupported or malformed analytics event' });
  });

  // --- USER STATE MUTATION & STRICT ISOLATION ROUTES ---
  app.get('/api/user/profile/:uid', async (req, res) => {
    const authCtx = await resolveAuthUser(req);
    if (!authCtx) return res.status(401).json({ error: 'Authentication required.' });
    const targetUid = req.params.uid;
    if (targetUid !== authCtx.user.uid && authCtx.user.role !== 'admin') {
      return res.status(403).json({ error: 'Access denied: cannot view another user profile.' });
    }
    const targetUser = db.users.find((u) => u.uid === targetUid);
    if (!targetUser) return res.status(404).json({ error: 'User profile not found.' });
    const profile = db.user_profiles.find((p) => p.userId === targetUid) || null;
    const userSettings = db.user_settings.find((s) => s.userId === targetUid) || null;
    res.json({ user: sanitizeUser(targetUser), profile, userSettings });
  });

  app.get('/api/user/downloads', async (req, res) => {
    const authCtx = await resolveAuthUser(req);
    if (!authCtx) return res.status(401).json({ error: 'Authentication required.' });
    const downloads = db.downloads
      .filter((d) => d.userId === authCtx.user.uid)
      .map((d) => ({
        ...d,
        fileUrl: `/api/downloads/file/${d.mediaType}/${d.mediaId}?dlToken=${encodeURIComponent(
          signDownloadToken(authCtx.user.uid, d.mediaType, d.mediaId)
        )}`,
      }));
    res.json({ downloads });
  });

  app.post('/api/user/favorites/toggle', async (req, res) => {
    const authCtx = await resolveAuthUser(req);
    if (!authCtx) return res.status(401).json({ error: 'Sign in required to save favorites.' });
    const { mediaId, mediaType } = req.body || {};
    if (!isValidId(mediaId) || typeof mediaType !== 'string') {
      return res.status(400).json({ error: 'Invalid favorite payload.' });
    }
    const idx = db.favorites.findIndex((f) => f.userId === authCtx.user.uid && f.mediaId === mediaId && f.mediaType === mediaType);
    if (idx >= 0) {
      db.favorites.splice(idx, 1);
      saveDatabase();
      return res.json({ active: false, favorites: db.favorites.filter((f) => f.userId === authCtx.user.uid) });
    }
    db.favorites.push({
      id: `fav_${crypto.randomUUID().slice(0, 10)}`,
      userId: authCtx.user.uid,
      mediaId,
      mediaType: mediaType as FavoriteItem['mediaType'],
      createdAt: new Date().toISOString(),
    });
    recordAnalyticsEvent({
      type: 'favorite_toggle',
      actorUid: authCtx.user.uid,
      sessionKey: authCtx.sessionId || authCtx.user.uid,
      mediaId,
      mediaType,
      environment: 'production',
    });
    saveDatabase();
    res.json({ active: true, favorites: db.favorites.filter((f) => f.userId === authCtx.user.uid) });
  });

  app.post('/api/user/playlists', async (req, res) => {
    const authCtx = await resolveAuthUser(req);
    if (!authCtx) return res.status(401).json({ error: 'Sign in required.' });
    const { title, description, coverUrl, isPublic } = req.body || {};
    if (typeof title !== 'string' || !title.trim()) return res.status(400).json({ error: 'Playlist title required.' });
    if (typeof coverUrl === 'string' && coverUrl.trim() && !isSafeMediaUrl(coverUrl)) {
      return res.status(400).json({ error: 'Unsafe coverUrl scheme rejected.' });
    }
    const now = new Date().toISOString();
    const playlist: Playlist = {
      id: `pl_${crypto.randomUUID().slice(0, 10)}`,
      userId: authCtx.user.uid,
      title: title.trim().slice(0, 150),
      description: typeof description === 'string' ? description.slice(0, 500) : '',
      coverUrl: typeof coverUrl === 'string' ? coverUrl.slice(0, 1000) : undefined,
      isPublic: Boolean(isPublic),
      createdAt: now,
      updatedAt: now,
    };
    db.playlists.push(playlist);
    recordAnalyticsEvent({
      type: 'playlist_create',
      actorUid: authCtx.user.uid,
      sessionKey: authCtx.sessionId || authCtx.user.uid,
      mediaId: playlist.id,
      mediaType: 'playlist',
      environment: 'production',
    });
    saveDatabase(true);
    res.status(201).json({ playlist });
  });

  app.patch('/api/user/playlists/:playlistId', async (req, res) => {
    const authCtx = await resolveAuthUser(req);
    if (!authCtx) return res.status(401).json({ error: 'Sign in required.' });
    const pl = db.playlists.find((p) => p.id === req.params.playlistId && p.userId === authCtx.user.uid);
    if (!pl) return res.status(404).json({ error: 'Playlist not found or access denied.' });
    const { title, description, coverUrl, isPublic, orderedItemIds } = req.body || {};
    if (typeof coverUrl === 'string' && coverUrl.trim() && !isSafeMediaUrl(coverUrl)) {
      return res.status(400).json({ error: 'Unsafe coverUrl scheme rejected.' });
    }
    if (typeof title === 'string' && title.trim()) pl.title = title.trim().slice(0, 150);
    if (typeof description === 'string') pl.description = description.slice(0, 500);
    if (typeof coverUrl === 'string') pl.coverUrl = coverUrl.slice(0, 1000);
    if (typeof isPublic === 'boolean') pl.isPublic = isPublic;
    if (Array.isArray(orderedItemIds)) {
      orderedItemIds.forEach((itemId, idx) => {
        const pi = db.playlist_items.find((x) => x.id === itemId && x.playlistId === pl.id);
        if (pi) pi.position = idx + 1;
      });
    }
    pl.updatedAt = new Date().toISOString();
    saveDatabase(true);
    res.json({
      playlist: pl,
      items: db.playlist_items.filter((pi) => pi.playlistId === pl.id).sort((a, b) => a.position - b.position),
    });
  });

  app.post('/api/user/playlists/:playlistId/items', async (req, res) => {
    const authCtx = await resolveAuthUser(req);
    if (!authCtx) return res.status(401).json({ error: 'Sign in required.' });
    const pl = db.playlists.find((p) => p.id === req.params.playlistId && p.userId === authCtx.user.uid);
    if (!pl) return res.status(404).json({ error: 'Playlist not found or access denied.' });
    const { songId, title, subtitle, artworkUrl, durationSec, isDeviceTrack } = req.body || {};
    if (!isValidId(songId)) return res.status(400).json({ error: 'Invalid songId.' });
    if (typeof artworkUrl === 'string' && artworkUrl.trim() && !isSafeMediaUrl(artworkUrl)) {
      return res.status(400).json({ error: 'Unsafe artworkUrl scheme rejected.' });
    }
    const existing = db.playlist_items.find((pi) => pi.playlistId === pl.id && pi.songId === songId);
    if (existing) return res.json({ item: existing });
    const item: PlaylistItem = {
      id: `pli_${crypto.randomUUID().slice(0, 10)}`,
      playlistId: pl.id,
      userId: authCtx.user.uid,
      songId,
      title: typeof title === 'string' ? title.slice(0, 200) : undefined,
      subtitle: typeof subtitle === 'string' ? subtitle.slice(0, 200) : undefined,
      artworkUrl: typeof artworkUrl === 'string' ? artworkUrl.slice(0, 1000) : undefined,
      durationSec: typeof durationSec === 'number' ? Math.max(0, Math.round(durationSec)) : undefined,
      isDeviceTrack: Boolean(isDeviceTrack),
      position: db.playlist_items.filter((pi) => pi.playlistId === pl.id).length + 1,
      createdAt: new Date().toISOString(),
    };
    db.playlist_items.push(item);
    pl.updatedAt = new Date().toISOString();
    saveDatabase(true);
    res.status(201).json({ item });
  });

  app.delete('/api/user/playlists/:playlistId/items/:itemId', async (req, res) => {
    const authCtx = await resolveAuthUser(req);
    if (!authCtx) return res.status(401).json({ error: 'Sign in required.' });
    const pl = db.playlists.find((p) => p.id === req.params.playlistId && p.userId === authCtx.user.uid);
    if (!pl) return res.status(404).json({ error: 'Playlist not found or access denied.' });
    db.playlist_items = db.playlist_items.filter(
      (pi) => !(pi.playlistId === pl.id && (pi.id === req.params.itemId || pi.songId === req.params.itemId))
    );
    pl.updatedAt = new Date().toISOString();
    saveDatabase(true);
    res.json({ ok: true });
  });

  app.delete('/api/user/playlists/:playlistId', async (req, res) => {
    const authCtx = await resolveAuthUser(req);
    if (!authCtx) return res.status(401).json({ error: 'Sign in required.' });
    const pl = db.playlists.find((p) => p.id === req.params.playlistId && p.userId === authCtx.user.uid);
    if (!pl) return res.status(404).json({ error: 'Playlist not found.' });
    db.playlists = db.playlists.filter((p) => p.id !== pl.id);
    db.playlist_items = db.playlist_items.filter((pi) => pi.playlistId !== pl.id);
    saveDatabase(true);
    res.json({ ok: true });
  });

  // User-created Albums CRUD (isolated to owner unless published as public)
  app.post('/api/user/albums', async (req, res) => {
    const authCtx = await resolveAuthUser(req);
    if (!authCtx) return res.status(401).json({ error: 'Sign in required.' });
    const { title, artistName, genre, releaseYear, description, artworkUrl, isPublic, trackIds } = req.body || {};
    if (typeof title !== 'string' || !title.trim()) {
      return res.status(400).json({ error: 'Album title is required.' });
    }
    if (typeof artworkUrl === 'string' && artworkUrl.trim() && !isSafeMediaUrl(artworkUrl)) {
      return res.status(400).json({ error: 'Unsafe artworkUrl scheme rejected.' });
    }
    const now = new Date().toISOString();
    const album: Album = {
      id: `ualb_${crypto.randomUUID().slice(0, 10)}`,
      title: title.trim().slice(0, 150),
      artistId: `uartist_${authCtx.user.uid.slice(0, 12)}`,
      artistName: typeof artistName === 'string' && artistName.trim() ? artistName.trim().slice(0, 120) : authCtx.user.displayName,
      genre: typeof genre === 'string' && genre.trim() ? genre.trim().slice(0, 80) : 'Custom Collection',
      releaseYear: typeof releaseYear === 'number' && releaseYear >= 1900 && releaseYear <= 2100 ? Math.round(releaseYear) : new Date().getUTCFullYear(),
      artworkUrl: typeof artworkUrl === 'string' && artworkUrl ? artworkUrl.slice(0, 1000) : BRAND_IMAGES.albumHorizon,
      description: typeof description === 'string' ? description.slice(0, 500) : '',
      ownerUserId: authCtx.user.uid,
      isPublic: Boolean(isPublic),
      trackIds: Array.isArray(trackIds) ? trackIds.filter((x): x is string => isValidId(x)).slice(0, 200) : [],
      status: 'published',
      createdAt: now,
      updatedAt: now,
    };
    db.albums.unshift(album);
    saveDatabase(true);
    res.status(201).json({ album });
  });

  app.patch('/api/user/albums/:albumId', async (req, res) => {
    const authCtx = await resolveAuthUser(req);
    if (!authCtx) return res.status(401).json({ error: 'Sign in required.' });
    const album = db.albums.find((a) => a.id === req.params.albumId && a.ownerUserId === authCtx.user.uid);
    if (!album) return res.status(404).json({ error: 'User album not found or access denied.' });
    const { title, artistName, genre, releaseYear, description, artworkUrl, isPublic, trackIds, addTrackId, removeTrackId } = req.body || {};
    if (typeof artworkUrl === 'string' && artworkUrl.trim() && !isSafeMediaUrl(artworkUrl)) {
      return res.status(400).json({ error: 'Unsafe artworkUrl scheme rejected.' });
    }
    if (typeof title === 'string' && title.trim()) album.title = title.trim().slice(0, 150);
    if (typeof artistName === 'string' && artistName.trim()) album.artistName = artistName.trim().slice(0, 120);
    if (typeof genre === 'string' && genre.trim()) album.genre = genre.trim().slice(0, 80);
    if (typeof releaseYear === 'number' && releaseYear >= 1900 && releaseYear <= 2100) album.releaseYear = Math.round(releaseYear);
    if (typeof description === 'string') album.description = description.slice(0, 500);
    if (typeof artworkUrl === 'string' && artworkUrl) album.artworkUrl = artworkUrl.slice(0, 1000);
    if (typeof isPublic === 'boolean') album.isPublic = isPublic;
    if (Array.isArray(trackIds)) album.trackIds = trackIds.filter((x): x is string => isValidId(x)).slice(0, 200);
    if (isValidId(addTrackId)) {
      const current = new Set(album.trackIds || []);
      current.add(addTrackId);
      album.trackIds = Array.from(current);
    }
    if (isValidId(removeTrackId)) {
      album.trackIds = (album.trackIds || []).filter((id) => id !== removeTrackId);
    }
    album.updatedAt = new Date().toISOString();
    saveDatabase(true);
    res.json({ album });
  });

  app.delete('/api/user/albums/:albumId', async (req, res) => {
    const authCtx = await resolveAuthUser(req);
    if (!authCtx) return res.status(401).json({ error: 'Sign in required.' });
    const idx = db.albums.findIndex((a) => a.id === req.params.albumId && a.ownerUserId === authCtx.user.uid);
    if (idx < 0) return res.status(404).json({ error: 'User album not found or access denied.' });
    db.albums.splice(idx, 1);
    saveDatabase(true);
    res.json({ ok: true });
  });

  app.post('/api/user/history/watch', async (req, res) => {
    const authCtx = await resolveAuthUser(req);
    if (!authCtx) return res.status(401).json({ error: 'Sign in required.' });
    const { mediaId, mediaType, positionSec, durationSec } = req.body || {};
    if (!isValidId(mediaId) || (mediaType !== 'movie' && mediaType !== 'video' && mediaType !== 'episode')) {
      return res.status(400).json({ error: 'Invalid watch history item.' });
    }
    const now = new Date().toISOString();
    const existing = db.watch_history.find((w) => w.userId === authCtx.user.uid && w.mediaId === mediaId);
    if (existing) {
      existing.positionSec = Math.max(0, Math.round(Number(positionSec) || 0));
      existing.durationSec = Math.max(1, Math.round(Number(durationSec) || existing.durationSec));
      existing.updatedAt = now;
    } else {
      db.watch_history.unshift({
        id: `wh_${crypto.randomUUID().slice(0, 10)}`,
        userId: authCtx.user.uid,
        mediaId,
        mediaType,
        positionSec: Math.max(0, Math.round(Number(positionSec) || 0)),
        durationSec: Math.max(1, Math.round(Number(durationSec) || 1)),
        updatedAt: now,
      });
    }
    saveDatabase();
    res.json({ ok: true });
  });

  app.post('/api/user/history/listen', async (req, res) => {
    const authCtx = await resolveAuthUser(req);
    if (!authCtx) return res.status(401).json({ error: 'Sign in required.' });
    const { mediaId, mediaType, positionSec, durationSec } = req.body || {};
    if (!isValidId(mediaId)) return res.status(400).json({ error: 'Invalid mediaId.' });
    const now = new Date().toISOString();
    const existing = db.listening_history.find((l) => l.userId === authCtx.user.uid && l.mediaId === mediaId);
    if (existing) {
      existing.positionSec = Math.max(0, Math.round(Number(positionSec) || 0));
      existing.durationSec = Math.max(1, Math.round(Number(durationSec) || existing.durationSec));
      existing.updatedAt = now;
    } else {
      db.listening_history.unshift({
        id: `lh_${crypto.randomUUID().slice(0, 10)}`,
        userId: authCtx.user.uid,
        mediaId,
        mediaType: mediaType || 'song',
        positionSec: Math.max(0, Math.round(Number(positionSec) || 0)),
        durationSec: Math.max(1, Math.round(Number(durationSec) || 1)),
        updatedAt: now,
      });
    }
    saveDatabase();
    res.json({ ok: true });
  });

  app.post('/api/user/reading', async (req, res) => {
    const authCtx = await resolveAuthUser(req);
    if (!authCtx) return res.status(401).json({ error: 'Sign in required.' });
    const { bookId, currentPage, totalPages, bookmarks } = req.body || {};
    if (!isValidId(bookId)) return res.status(400).json({ error: 'Invalid bookId.' });
    const now = new Date().toISOString();
    const safePage = Math.max(1, Math.round(Number(currentPage) || 1));
    const safeTotal = Math.max(1, Math.round(Number(totalPages) || 1));
    const existing = db.reading_progress.find((r) => r.userId === authCtx.user.uid && r.bookId === bookId);
    if (existing) {
      existing.currentPage = safePage;
      existing.totalPages = Math.max(1, Math.round(Number(totalPages) || existing.totalPages));
      if (Array.isArray(bookmarks)) existing.bookmarks = bookmarks.slice(0, 100);
      existing.updatedAt = now;
    } else {
      db.reading_progress.push({
        id: `rp_${crypto.randomUUID().slice(0, 10)}`,
        userId: authCtx.user.uid,
        bookId,
        currentPage: safePage,
        totalPages: safeTotal,
        bookmarks: Array.isArray(bookmarks) ? bookmarks.slice(0, 100) : [],
        updatedAt: now,
      });
    }
    recordAnalyticsEvent({
      type: 'reading_activity',
      actorUid: authCtx.user.uid,
      sessionKey: authCtx.sessionId || authCtx.user.uid,
      mediaId: bookId,
      mediaType: 'book',
      valueNumber: safePage,
      environment: 'production',
      dedupeKey: `${authCtx.user.uid}:read:${bookId}:${safePage}`,
      cooldownMs: 30_000,
    });
    saveDatabase();
    res.json({ ok: true });
  });

  app.post('/api/user/downloads', async (req, res) => {
    const authCtx = await resolveAuthUser(req);
    if (!authCtx) return res.status(401).json({ error: 'Sign in required to save offline downloads.' });
    const settings = db.app_settings[0] || INITIAL_APP_SETTINGS;
    if (!settings.downloadsEnabled) {
      return res.status(403).json({ error: 'Downloads are disabled globally by administrator.' });
    }
    const { mediaId, mediaType, title, subtitle, artworkUrl, quality, sizeBytes, status, progressPct } = req.body || {};
    if (!isValidId(mediaId) || typeof mediaType !== 'string' || typeof title !== 'string') {
      return res.status(400).json({ error: 'Invalid download payload.' });
    }

    // Validate published status, downloadAllowed flag, and content rights
    const country = authCtx.user.country || 'GLOBAL';
    let catalogItem: { status: string; downloadAllowed: boolean; rightsId?: string } | undefined;
    if (mediaType === 'song') catalogItem = db.songs.find((s) => s.id === mediaId);
    else if (mediaType === 'movie') catalogItem = db.movies.find((m) => m.id === mediaId);
    else if (mediaType === 'video') catalogItem = db.videos.find((v) => v.id === mediaId);
    else if (mediaType === 'episode') catalogItem = db.episodes.find((e) => e.id === mediaId);
    else if (mediaType === 'book') catalogItem = db.books.find((b) => b.id === mediaId);
    else if (mediaType === 'audiobook') catalogItem = db.audiobooks.find((a) => a.id === mediaId);
    else if (mediaType === 'podcast_episode') catalogItem = db.podcast_episodes.find((p) => p.id === mediaId);
    else return res.status(400).json({ error: 'Unsupported mediaType for download.' });

    if (!catalogItem || catalogItem.status !== 'published') {
      return res.status(403).json({ error: 'Requested media is not available for download.' });
    }
    if (!catalogItem.downloadAllowed) {
      return res.status(403).json({ error: 'Offline download is not permitted for this title.' });
    }
    if (catalogItem.rightsId && !checkMediaRights(catalogItem.rightsId, country, 'download')) {
      return res.status(403).json({ error: 'Download restricted by licensing rights in your territory.' });
    }

    const signedUrl = `/api/downloads/file/${mediaType}/${mediaId}?dlToken=${encodeURIComponent(
      signDownloadToken(authCtx.user.uid, mediaType, mediaId)
    )}`;

    const userDownloads = db.downloads.filter((d) => d.userId === authCtx.user.uid && d.status !== 'cancelled');
    const existing = userDownloads.find((d) => d.mediaId === mediaId && d.mediaType === mediaType);
    if (existing) {
      return res.json({ download: { ...existing, fileUrl: signedUrl }, duplicate: true });
    }
    if (userDownloads.length >= settings.maxDownloadLimitPerUser) {
      return res.status(403).json({ error: `Download limit (${settings.maxDownloadLimitPerUser}) reached.` });
    }

    const now = new Date().toISOString();
    const expiresAt = new Date(Date.now() + settings.downloadExpirationDays * 86400000).toISOString();
    // Server only marks queued/downloading initially; completed requires server-verified byte delivery
    const initialStatus: DownloadItem['status'] =
      status === 'paused' || status === 'cancelled' || status === 'failed' ? status : 'downloading';
    const item: DownloadItem = {
      id: `dl_${crypto.randomUUID().slice(0, 10)}`,
      userId: authCtx.user.uid,
      mediaId,
      mediaType: mediaType as DownloadItem['mediaType'],
      title: title.slice(0, 200),
      subtitle: typeof subtitle === 'string' ? subtitle.slice(0, 200) : '',
      artworkUrl: typeof artworkUrl === 'string' ? artworkUrl : '',
      quality: typeof quality === 'string' ? quality : 'high',
      sizeBytes: Math.max(0, Number(sizeBytes) || 0),
      serverVerifiedBytes: 0,
      progressPct: Math.min(99, Math.max(0, Number(progressPct) || 5)),
      status: initialStatus,
      fileUrl: signedUrl,
      expiresAt,
      createdAt: now,
      updatedAt: now,
    };
    db.downloads.unshift(item);
    recordAnalyticsEvent({
      type: 'download_started',
      actorUid: authCtx.user.uid,
      sessionKey: authCtx.sessionId || authCtx.user.uid,
      mediaId,
      mediaType,
      environment: 'production',
    });
    saveDatabase();
    res.status(201).json({ download: item });
  });

  app.patch('/api/user/downloads/:id', async (req, res) => {
    const authCtx = await resolveAuthUser(req);
    if (!authCtx) return res.status(401).json({ error: 'Authentication required' });
    const item = db.downloads.find((d) => d.id === req.params.id && d.userId === authCtx.user.uid);
    if (!item) return res.status(404).json({ error: 'Download not found' });
    const { status, progressPct, sizeBytes, failureReason } = req.body || {};

    if (status === 'completed') {
      if ((item.serverVerifiedBytes || 0) <= 0) {
        return res.status(400).json({ error: 'Backend cannot confirm download completion before media bytes are delivered.' });
      }
      item.status = 'completed';
      item.progressPct = 100;
      item.sizeBytes = Math.max(item.serverVerifiedBytes || 0, Number(sizeBytes) || 0);
      const now = new Date().toISOString();
      item.updatedAt = now;
      db.notifications.unshift({
        id: `notif_${crypto.randomUUID().slice(0, 8)}`,
        userId: authCtx.user.uid,
        title: 'Offline Download Ready',
        message: `${item.title} is verified and saved to your Download Center.`,
        category: 'download',
        read: false,
        createdAt: now,
      });
      recordAnalyticsEvent({
        type: 'download_completed',
        actorUid: authCtx.user.uid,
        sessionKey: authCtx.sessionId || authCtx.user.uid,
        mediaId: item.mediaId,
        mediaType: item.mediaType,
        valueNumber: item.sizeBytes,
        environment: 'production',
        dedupeKey: `dl_done:${item.id}`,
        cooldownMs: 3600_000,
      });
      saveDatabase();
      return res.json({ download: item });
    }

    if (status && ['queued', 'downloading', 'paused', 'cancelled', 'failed'].includes(status)) {
      item.status = status;
      if (status === 'failed') {
        item.failureReason = typeof failureReason === 'string' ? failureReason.slice(0, 200) : 'Transfer interrupted';
        recordAnalyticsEvent({
          type: 'download_failed',
          actorUid: authCtx.user.uid,
          sessionKey: authCtx.sessionId || authCtx.user.uid,
          mediaId: item.mediaId,
          mediaType: item.mediaType,
          environment: 'production',
          dedupeKey: `dl_fail:${item.id}:${Date.now()}`,
          cooldownMs: 1000,
        });
      }
    }
    if (typeof progressPct === 'number') item.progressPct = Math.min(99, Math.max(0, progressPct));
    if (typeof sizeBytes === 'number') item.sizeBytes = Math.max(0, sizeBytes);
    item.updatedAt = new Date().toISOString();
    saveDatabase();
    res.json({ download: item });
  });

  app.post('/api/user/downloads/:id/refresh', async (req, res) => {
    const authCtx = await resolveAuthUser(req);
    if (!authCtx) return res.status(401).json({ error: 'Authentication required' });
    const item = db.downloads.find((d) => d.id === req.params.id && d.userId === authCtx.user.uid);
    if (!item) return res.status(404).json({ error: 'Download record not found' });

    const settings = db.app_settings[0] || INITIAL_APP_SETTINGS;
    if (!settings.downloadsEnabled) {
      return res.status(403).json({ error: 'Downloads are disabled globally by administrator.' });
    }

    const country = authCtx.user.country || 'GLOBAL';
    let catalogItem: { status: string; downloadAllowed: boolean; rightsId?: string; streamUrl?: string; contentUrl?: string } | undefined;
    if (item.mediaType === 'song') catalogItem = db.songs.find((s) => s.id === item.mediaId);
    else if (item.mediaType === 'movie') catalogItem = db.movies.find((m) => m.id === item.mediaId);
    else if (item.mediaType === 'video') catalogItem = db.videos.find((v) => v.id === item.mediaId);
    else if (item.mediaType === 'episode') catalogItem = db.episodes.find((e) => e.id === item.mediaId);
    else if (item.mediaType === 'book') catalogItem = db.books.find((b) => b.id === item.mediaId);
    else if (item.mediaType === 'audiobook') catalogItem = db.audiobooks.find((a) => a.id === item.mediaId);
    else if (item.mediaType === 'podcast_episode') catalogItem = db.podcast_episodes.find((p) => p.id === item.mediaId);

    if (!catalogItem || catalogItem.status !== 'published' || !catalogItem.downloadAllowed) {
      return res.status(403).json({ error: 'Download is no longer published or authorized.' });
    }
    if (catalogItem.rightsId && !checkMediaRights(catalogItem.rightsId, country, 'download')) {
      return res.status(403).json({ error: 'Download restricted by licensing rights in your territory.' });
    }

    const freshToken = signDownloadToken(authCtx.user.uid, item.mediaType, item.mediaId);
    const freshFileUrl = `/api/downloads/file/${item.mediaType}/${item.mediaId}?dlToken=${encodeURIComponent(freshToken)}`;
    item.fileUrl = freshFileUrl;
    item.expiresAt = new Date(Date.now() + settings.downloadExpirationDays * 86400000).toISOString();
    item.updatedAt = new Date().toISOString();
    saveDatabase();

    let cloudinarySignedUrl: string | undefined;
    const mediaUrl = catalogItem.streamUrl || catalogItem.contentUrl;
    const matchedAsset = resolveMediaAssetByUrl(mediaUrl);
    if (matchedAsset?.storageProvider === 'cloudinary' && (matchedAsset.cloudinaryPublicId || matchedAsset.storageKey) && isCloudinaryConfigured()) {
      try {
        const publicId = matchedAsset.cloudinaryPublicId || matchedAsset.storageKey || '';
        const resourceType = matchedAsset.cloudinaryResourceType || resolveCloudinaryResourceType(matchedAsset.mimeType, matchedAsset.filename);
        const deliveryType = matchedAsset.cloudinaryDeliveryType || 'authenticated';
        const format = matchedAsset.fileFormat || inferFileFormat(matchedAsset.filename, matchedAsset.mimeType);
        cloudinarySignedUrl = getSignedCloudinaryDeliveryUrl({
          publicId,
          resourceType,
          deliveryType,
          version: matchedAsset.cloudinaryVersion,
          format,
          expiresInSec: 300,
          attachment: true,
        });
      } catch {
        cloudinarySignedUrl = undefined;
      }
    }

    res.json({ download: item, ...(cloudinarySignedUrl ? { cloudinarySignedUrl } : {}) });
  });

  app.delete('/api/user/downloads/:id', async (req, res) => {
    const authCtx = await resolveAuthUser(req);
    if (!authCtx) return res.status(401).json({ error: 'Authentication required' });
    db.downloads = db.downloads.filter((d) => !(d.id === req.params.id && d.userId === authCtx.user.uid));
    saveDatabase();
    res.json({ ok: true });
  });

  app.patch('/api/user/settings', async (req, res) => {
    const authCtx = await resolveAuthUser(req);
    if (!authCtx) return res.status(401).json({ error: 'Authentication required' });
    let settings = db.user_settings.find((s) => s.userId === authCtx.user.uid);
    if (!settings) {
      ensureUserRecords({
        uid: authCtx.user.uid,
        email: authCtx.user.email,
        displayName: authCtx.user.displayName,
        authProvider: authCtx.user.authProvider,
      });
      settings = db.user_settings.find((s) => s.userId === authCtx.user.uid)!;
    }
    const allowedFields = [
      'theme',
      'audioQuality',
      'videoQuality',
      'downloadQuality',
      'wifiOnlyDownloads',
      'downloadNetworkMode',
      'operatingMode',
      'autoplay',
      'backgroundPlayback',
      'playbackSpeed',
      'subtitlesEnabled',
      'textScale',
      'language',
      'notificationsEnabled',
      'audioOutput',
      'twoFactorEnabled',
    ] as const;
    for (const key of allowedFields) {
      if (key in (req.body || {})) {
        (settings as unknown as Record<string, unknown>)[key] = req.body[key];
      }
    }
    settings.updatedAt = new Date().toISOString();
    saveDatabase(true);
    res.json({ userSettings: settings });
  });

  app.patch('/api/user/profile', async (req, res) => {
    const authCtx = await resolveAuthUser(req);
    if (!authCtx) return res.status(401).json({ error: 'Authentication required' });
    const profile = db.user_profiles.find((p) => p.userId === authCtx.user.uid);
    const { displayName, bio, country, timezone, avatarUrl } = req.body || {};
    if (typeof avatarUrl === 'string' && avatarUrl.trim() && !isSafeMediaUrl(avatarUrl)) {
      return res.status(400).json({ error: 'Unsafe avatarUrl scheme rejected.' });
    }
    const now = new Date().toISOString();
    if (typeof displayName === 'string' && displayName.trim().length >= 2) {
      authCtx.user.displayName = displayName.trim().slice(0, 100);
      if (profile) profile.displayName = authCtx.user.displayName;
    }
    if (profile) {
      if (typeof bio === 'string') profile.bio = bio.slice(0, 500);
      if (typeof country === 'string') {
        profile.country = country.slice(0, 8);
        authCtx.user.country = profile.country;
      }
      if (typeof timezone === 'string') profile.timezone = timezone.slice(0, 64);
      if (typeof avatarUrl === 'string') {
        profile.avatarUrl = avatarUrl.slice(0, 1000);
        authCtx.user.photoUrl = profile.avatarUrl;
      }
      profile.updatedAt = now;
    }
    authCtx.user.updatedAt = now;
    saveDatabase(true);
    res.json({ user: sanitizeUser(authCtx.user), profile });
  });

  // Safe user avatar image upload (PNG/JPEG/WebP <= 4MB) — Cloudinary when configured, local fallback otherwise
  app.post('/api/user/avatar', async (req, res) => {
    const authCtx = await resolveAuthUser(req);
    if (!authCtx) return res.status(401).json({ error: 'Authentication required' });
    const { mimeType, base64Data } = req.body || {};
    if (typeof base64Data !== 'string' || !base64Data.trim()) {
      return res.status(400).json({ error: 'Image payload required.' });
    }
    const extMap: Record<string, string> = {
      'image/png': 'png',
      'image/jpeg': 'jpg',
      'image/jpg': 'jpg',
      'image/webp': 'webp',
    };
    const safeMime = typeof mimeType === 'string' ? mimeType.toLowerCase().trim() : 'image/png';
    const ext = extMap[safeMime];
    if (!ext) {
      return res.status(400).json({ error: 'Unsupported image format. Use PNG, JPEG, or WebP.' });
    }
    const rawB64 = base64Data.includes(',') ? base64Data.split(',')[1] : base64Data;
    const buffer = Buffer.from(rawB64, 'base64');
    if (buffer.length === 0 || buffer.length > 4 * 1024 * 1024) {
      return res.status(400).json({ error: 'Avatar image must be between 1 byte and 4 MB.' });
    }

    const safeUid = authCtx.user.uid.replace(/[^a-zA-Z0-9_-]/g, '');
    const uniqueName = `avatar_${safeUid}_${Date.now()}.${ext}`;
    const now = new Date().toISOString();

    // Cleanup previous uploaded avatar owned by this user
    if (authCtx.user.photoUrl?.startsWith('/api/media/object/')) {
      const oldAssetId = authCtx.user.photoUrl.slice('/api/media/object/'.length);
      const oldIdx = db.media_assets.findIndex((a) => a.id === oldAssetId && a.uploadedBy === authCtx.user.uid);
      if (oldIdx >= 0) {
        const [oldAsset] = db.media_assets.splice(oldIdx, 1);
        if (oldAsset.storageProvider === 'cloudinary' && (oldAsset.cloudinaryPublicId || oldAsset.storageKey)) {
          await deleteCloudinaryAsset(
            oldAsset.cloudinaryPublicId || oldAsset.storageKey || '',
            oldAsset.cloudinaryResourceType || 'image',
            oldAsset.cloudinaryDeliveryType || 'authenticated'
          ).catch(() => {});
        }
      }
    } else if (authCtx.user.photoUrl && authCtx.user.photoUrl.startsWith(`/uploads/avatar_${safeUid}_`)) {
      const oldTarget = path.resolve(UPLOADS_DIR, path.basename(authCtx.user.photoUrl));
      if (oldTarget.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(oldTarget)) {
        try {
          fs.unlinkSync(oldTarget);
        } catch {
          // ignore cleanup failure
        }
      }
    }

    let avatarUrl = `/uploads/${uniqueName}`;
    if (isCloudinaryConfigured()) {
      const cldRes = await uploadBufferToCloudinary({
        body: buffer,
        filename: uniqueName,
        mimeType: safeMime,
        folderHint: 'avatar',
        deliveryType: 'authenticated',
        context: { uploadedBy: authCtx.user.uid },
      });
      const avatarAssetId = `ast_${crypto.randomUUID().slice(0, 10)}`;
      avatarUrl = `/api/media/object/${avatarAssetId}`;
      db.media_assets.unshift({
        id: avatarAssetId,
        filename: uniqueName,
        storagePath: avatarUrl,
        storageProvider: 'cloudinary',
        storageKey: cldRes.publicId,
        cloudinaryPublicId: cldRes.publicId,
        cloudinaryResourceType: cldRes.resourceType,
        cloudinaryDeliveryType: cldRes.deliveryType,
        cloudinaryVersion: cldRes.version,
        cloudinaryFolder: cldRes.folder,
        fileFormat: cldRes.format || ext,
        mimeType: safeMime,
        sizeBytes: buffer.length,
        uploadedBy: authCtx.user.uid,
        status: 'active',
        createdAt: now,
      });
    } else {
      if (isCloudinaryRequiredForMedia()) {
        return res.status(503).json({
          error:
            'Persistent Cloudinary storage is required in this deployment. Configure CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET.',
        });
      }
      const target = path.resolve(UPLOADS_DIR, uniqueName);
      if (!target.startsWith(UPLOADS_DIR + path.sep)) {
        return res.status(400).json({ error: 'Invalid avatar path.' });
      }
      fs.writeFileSync(target, buffer);
    }

    authCtx.user.photoUrl = avatarUrl;
    authCtx.user.updatedAt = now;
    const profile = db.user_profiles.find((p) => p.userId === authCtx.user.uid);
    if (profile) {
      profile.avatarUrl = avatarUrl;
      profile.updatedAt = now;
    }
    saveDatabase(true);
    res.json({ avatarUrl, user: sanitizeUser(authCtx.user), profile });
  });

  // Hybrid Permanent Storage Batch Synchronization (Idempotent operationId + 409 Conflict Detection)
  app.post('/api/sync/batch', async (req, res) => {
    const authCtx = await resolveAuthUser(req);
    if (!authCtx) return res.status(401).json({ error: 'Authentication required for cloud sync.' });
    const ops = Array.isArray(req.body?.operations) ? (req.body.operations as SyncOperationRecord[]).slice(0, 50) : [];
    const results: Array<{
      operationId: string;
      status: 'completed' | 'duplicate' | 'conflict' | 'failed';
      error?: string;
      serverRecord?: Record<string, unknown>;
    }> = [];

    for (const op of ops) {
      if (!op || typeof op.operationId !== 'string' || !isValidId(op.operationId)) {
        continue;
      }
      if (db.sync_operations.some((existing) => existing.operationId === op.operationId && existing.userId === authCtx.user.uid)) {
        results.push({ operationId: op.operationId, status: 'duplicate' });
        continue;
      }

      const now = new Date().toISOString();
      try {
        if (op.entityType === 'favorite' && isValidId(op.entityId)) {
          const mediaType = String(op.payload?.mediaType || 'song') as FavoriteItem['mediaType'];
          const exists = db.favorites.findIndex(
            (f) => f.userId === authCtx.user.uid && f.mediaId === op.entityId && f.mediaType === mediaType
          );
          if (op.action === 'delete' && exists >= 0) {
            db.favorites.splice(exists, 1);
          } else if (op.action === 'upsert' && exists < 0) {
            db.favorites.push({
              id: `fav_${crypto.randomUUID().slice(0, 10)}`,
              userId: authCtx.user.uid,
              mediaId: op.entityId,
              mediaType,
              createdAt: now,
            });
          } else if (op.action === 'toggle') {
            if (exists >= 0) db.favorites.splice(exists, 1);
            else {
              db.favorites.push({
                id: `fav_${crypto.randomUUID().slice(0, 10)}`,
                userId: authCtx.user.uid,
                mediaId: op.entityId,
                mediaType,
                createdAt: now,
              });
            }
          }
          db.sync_operations.unshift({ ...op, userId: authCtx.user.uid, status: 'completed' });
          results.push({ operationId: op.operationId, status: 'completed' });
          continue;
        }

        if (op.entityType === 'playlist' && isValidId(op.entityId)) {
          const pl = db.playlists.find((p) => p.id === op.entityId && p.userId === authCtx.user.uid);
          if (op.action === 'delete') {
            if (pl) {
              db.playlists = db.playlists.filter((p) => p.id !== pl.id);
              db.playlist_items = db.playlist_items.filter((pi) => pi.playlistId !== pl.id);
            }
          } else if (pl) {
            if (op.baseUpdatedAt && Date.parse(pl.updatedAt) > Date.parse(op.baseUpdatedAt)) {
              results.push({
                operationId: op.operationId,
                status: 'conflict',
                error: 'Server playlist has a newer revision than offline copy.',
                serverRecord: pl as unknown as Record<string, unknown>,
              });
              continue;
            }
            if (typeof op.payload?.title === 'string') pl.title = op.payload.title.slice(0, 150);
            if (typeof op.payload?.description === 'string') pl.description = op.payload.description.slice(0, 500);
            if (typeof op.payload?.coverUrl === 'string') pl.coverUrl = op.payload.coverUrl.slice(0, 1000);
            pl.updatedAt = now;
          } else {
            db.playlists.push({
              id: op.entityId,
              userId: authCtx.user.uid,
              title: String(op.payload?.title || 'Offline Playlist').slice(0, 150),
              description: typeof op.payload?.description === 'string' ? op.payload.description.slice(0, 500) : '',
              coverUrl: typeof op.payload?.coverUrl === 'string' ? op.payload.coverUrl.slice(0, 1000) : undefined,
              isPublic: Boolean(op.payload?.isPublic),
              createdAt: now,
              updatedAt: now,
            });
          }
          db.sync_operations.unshift({ ...op, userId: authCtx.user.uid, status: 'completed' });
          results.push({ operationId: op.operationId, status: 'completed' });
          continue;
        }

        if (op.entityType === 'settings') {
          const settings = db.user_settings.find((s) => s.userId === authCtx.user.uid);
          if (settings && op.baseUpdatedAt && Date.parse(settings.updatedAt) > Date.parse(op.baseUpdatedAt)) {
            results.push({
              operationId: op.operationId,
              status: 'conflict',
              error: 'Server settings modified more recently on another device.',
              serverRecord: settings as unknown as Record<string, unknown>,
            });
            continue;
          }
          if (settings && op.payload) {
            const safeKeys = ['theme', 'audioQuality', 'videoQuality', 'downloadQuality', 'wifiOnlyDownloads', 'downloadNetworkMode', 'operatingMode', 'autoplay', 'backgroundPlayback', 'playbackSpeed', 'subtitlesEnabled', 'textScale', 'language', 'notificationsEnabled', 'audioOutput'];
            for (const k of safeKeys) {
              if (k in op.payload) (settings as unknown as Record<string, unknown>)[k] = op.payload[k];
            }
            settings.updatedAt = now;
          }
          db.sync_operations.unshift({ ...op, userId: authCtx.user.uid, status: 'completed' });
          results.push({ operationId: op.operationId, status: 'completed' });
          continue;
        }

        if (op.entityType === 'history' && isValidId(op.entityId)) {
          const kind = String(op.payload?.historyType || 'listen');
          const pos = Math.max(0, Math.round(Number(op.payload?.positionSec) || 0));
          const dur = Math.max(1, Math.round(Number(op.payload?.durationSec) || 1));
          if (kind === 'watch') {
            const existing = db.watch_history.find((w) => w.userId === authCtx.user.uid && w.mediaId === op.entityId);
            if (existing) {
              existing.positionSec = pos;
              existing.durationSec = dur;
              existing.updatedAt = now;
            } else {
              db.watch_history.unshift({
                id: `wh_${crypto.randomUUID().slice(0, 10)}`,
                userId: authCtx.user.uid,
                mediaId: op.entityId,
                mediaType: (op.payload?.mediaType as 'movie' | 'video' | 'episode') || 'movie',
                positionSec: pos,
                durationSec: dur,
                updatedAt: now,
              });
            }
          } else {
            const existing = db.listening_history.find((l) => l.userId === authCtx.user.uid && l.mediaId === op.entityId);
            if (existing) {
              existing.positionSec = pos;
              existing.durationSec = dur;
              existing.updatedAt = now;
            } else {
              db.listening_history.unshift({
                id: `lh_${crypto.randomUUID().slice(0, 10)}`,
                userId: authCtx.user.uid,
                mediaId: op.entityId,
                mediaType: (op.payload?.mediaType as 'song' | 'audiobook' | 'podcast_episode') || 'song',
                positionSec: pos,
                durationSec: dur,
                updatedAt: now,
              });
            }
          }
          db.sync_operations.unshift({ ...op, userId: authCtx.user.uid, status: 'completed' });
          results.push({ operationId: op.operationId, status: 'completed' });
          continue;
        }

        results.push({ operationId: op.operationId, status: 'failed', error: 'Unsupported sync operation type' });
      } catch (err) {
        results.push({
          operationId: op.operationId,
          status: 'failed',
          error: err instanceof Error ? err.message : 'Sync processing error',
        });
      }
    }

    if (db.sync_operations.length > 2000) {
      db.sync_operations.length = 2000;
    }
    saveDatabase(true);
    res.json({ results, syncRevision: db.syncRevision });
  });

  app.post('/api/user/reports', async (req, res) => {
    const authCtx = await resolveAuthUser(req);
    if (!authCtx) return res.status(401).json({ error: 'Authentication required' });
    const { mediaId, reason, details } = req.body || {};
    if (typeof reason !== 'string' || !reason.trim()) {
      return res.status(400).json({ error: 'Report reason is required.' });
    }
    const now = new Date().toISOString();
    const report: ReportItem = {
      id: `rep_${crypto.randomUUID().slice(0, 10)}`,
      userId: authCtx.user.uid,
      mediaId: isValidId(mediaId) ? mediaId : undefined,
      reason: reason.trim().slice(0, 120),
      details: typeof details === 'string' ? details.slice(0, 1500) : '',
      status: 'open',
      createdAt: now,
      updatedAt: now,
    };
    db.reports.unshift(report);
    saveDatabase();
    res.status(201).json({ report });
  });

  app.patch('/api/user/notifications/:id/read', async (req, res) => {
    const authCtx = await resolveAuthUser(req);
    if (!authCtx) return res.status(401).json({ error: 'Authentication required' });
    const notif = db.notifications.find((n) => n.id === req.params.id && n.userId === authCtx.user.uid);
    if (notif) {
      notif.read = true;
      saveDatabase();
    }
    res.json({ ok: true });
  });

  // --- ADMIN CMS ROUTES (Strict 4-Role Server-Side RBAC) ---
  async function requireRoles(
    req: express.Request,
    res: express.Response,
    allowedRoles: UserRoleType[]
  ): Promise<StoredUser | null> {
    const authCtx = await resolveAuthUser(req);
    if (!authCtx) {
      res.status(401).json({ error: 'Authentication required.' });
      return null;
    }
    if (!allowedRoles.includes(authCtx.user.role)) {
      res.status(403).json({
        error: `Insufficient permissions. Required role: ${allowedRoles.join(' or ')}.`,
      });
      return null;
    }
    return authCtx.user;
  }

  app.get('/api/admin/overview', async (req, res) => {
    const staff = await requireRoles(req, res, ['admin', 'editor', 'moderator']);
    if (!staff) return;

    const range = typeof req.query.range === 'string' ? req.query.range : '30d';
    const customStart = typeof req.query.startDate === 'string' ? req.query.startDate : '';
    const customEnd = typeof req.query.endDate === 'string' ? req.query.endDate : '';

    const now = new Date();
    let startMs = 0;
    let endMs = Date.now() + 86_400_000;
    if (range === 'today') {
      const d = new Date(now);
      d.setUTCHours(0, 0, 0, 0);
      startMs = d.getTime();
    } else if (range === '7d') {
      startMs = Date.now() - 7 * 86_400_000;
    } else if (range === '30d') {
      startMs = Date.now() - 30 * 86_400_000;
    } else if (range === '90d') {
      startMs = Date.now() - 90 * 86_400_000;
    } else if (range === 'custom' && customStart) {
      const parsedStart = Date.parse(`${customStart}T00:00:00.000Z`);
      if (Number.isFinite(parsedStart)) startMs = parsedStart;
      if (customEnd) {
        const parsedEnd = Date.parse(`${customEnd}T23:59:59.999Z`);
        if (Number.isFinite(parsedEnd)) endMs = parsedEnd;
      }
    }

    const inRange = (iso?: string) => {
      if (!iso) return false;
      const ms = Date.parse(iso);
      if (!Number.isFinite(ms)) return false;
      return ms >= startMs && ms <= endMs;
    };

    const prodEvents = db.analytics_events.filter((e) => e.environment === 'production' && inRange(e.createdAt));
    const totalMusicPlays = prodEvents.filter((e) => e.type === 'song_play').length;
    const totalMovieViews = prodEvents.filter((e) => e.type === 'movie_view').length;
    const totalVideoViews = prodEvents.filter((e) => e.type === 'video_view').length;
    const totalAdImpressions = prodEvents.filter((e) => e.type === 'ad_impression').length;
    const totalAdClicks = prodEvents.filter((e) => e.type === 'ad_click').length;
    const searchCount = prodEvents.filter((e) => e.type === 'search').length;
    const readingSessions = prodEvents.filter((e) => e.type === 'reading_activity').length;

    const activeUserUids = new Set(
      prodEvents.filter((e) => e.actorUid).map((e) => e.actorUid as string)
    );
    const newUsersCount = db.users.filter((u) => inRange(u.createdAt)).length;
    const rangeDownloads = db.downloads.filter((d) => inRange(d.createdAt));
    const completedDownloads = rangeDownloads.filter((d) => d.status === 'completed').length;
    const failedDownloads = rangeDownloads.filter((d) => d.status === 'failed').length;
    const totalDownloadedBytes = rangeDownloads
      .filter((d) => d.status === 'completed')
      .reduce((acc, d) => acc + (d.sizeBytes || d.serverVerifiedBytes || 0), 0);

    const storageBreakdown = getStorageMetrics();

    const publishedContentCount =
      db.songs.filter((x) => x.status === 'published').length +
      db.lyrics.filter((x) => x.status === 'published').length +
      db.albums.filter((x) => x.status === 'published').length +
      db.artists.filter((x) => x.status === 'published').length +
      db.movies.filter((x) => x.status === 'published').length +
      db.videos.filter((x) => x.status === 'published').length +
      db.series.filter((x) => x.status === 'published').length +
      db.episodes.filter((x) => x.status === 'published').length +
      db.books.filter((x) => x.status === 'published').length +
      db.audiobooks.filter((x) => x.status === 'published').length +
      db.podcasts.filter((x) => x.status === 'published').length +
      db.podcast_episodes.filter((x) => x.status === 'published').length +
      db.banners.filter((x) => x.status === 'published').length +
      db.app_pages.filter((x) => x.status === 'published').length;

    const draftContentCount =
      db.songs.filter((x) => x.status !== 'published').length +
      db.lyrics.filter((x) => x.status !== 'published').length +
      db.albums.filter((x) => x.status !== 'published').length +
      db.artists.filter((x) => x.status !== 'published').length +
      db.movies.filter((x) => x.status !== 'published').length +
      db.videos.filter((x) => x.status !== 'published').length +
      db.books.filter((x) => x.status !== 'published').length;

    const bucketMap = new Map<
      string,
      { date: string; plays: number; views: number; videoViews: number; downloads: number; adImpressions: number; adClicks: number; newUsers: number; searches: number }
    >();
    const ensureBucket = (iso: string) => {
      const day = iso.slice(0, 10);
      let row = bucketMap.get(day);
      if (!row) {
        row = { date: day, plays: 0, views: 0, videoViews: 0, downloads: 0, adImpressions: 0, adClicks: 0, newUsers: 0, searches: 0 };
        bucketMap.set(day, row);
      }
      return row;
    };
    for (const ev of prodEvents) {
      const b = ensureBucket(ev.createdAt);
      if (ev.type === 'song_play') b.plays += 1;
      else if (ev.type === 'movie_view') b.views += 1;
      else if (ev.type === 'video_view') b.videoViews += 1;
      else if (ev.type === 'ad_impression') b.adImpressions += 1;
      else if (ev.type === 'ad_click') b.adClicks += 1;
      else if (ev.type === 'search') b.searches += 1;
    }
    for (const u of db.users) {
      if (inRange(u.createdAt)) ensureBucket(u.createdAt).newUsers += 1;
    }
    for (const dl of rangeDownloads) {
      ensureBucket(dl.createdAt).downloads += 1;
    }
    const timeSeries = Array.from(bucketMap.values()).sort((a, b) => a.date.localeCompare(b.date));

    const isSuperAdmin = staff.role === 'admin';
    const userById = new Map(db.users.map((u) => [u.uid, u]));
    const checkItemDownloadAllowed = (dl: DownloadItem): boolean => {
      if (dl.mediaType === 'song') return Boolean(db.songs.find((x) => x.id === dl.mediaId)?.downloadAllowed);
      if (dl.mediaType === 'movie') return Boolean(db.movies.find((x) => x.id === dl.mediaId)?.downloadAllowed);
      if (dl.mediaType === 'video') return Boolean(db.videos.find((x) => x.id === dl.mediaId)?.downloadAllowed);
      if (dl.mediaType === 'episode') return Boolean(db.episodes.find((x) => x.id === dl.mediaId)?.downloadAllowed);
      if (dl.mediaType === 'book') return Boolean(db.books.find((x) => x.id === dl.mediaId)?.downloadAllowed);
      if (dl.mediaType === 'audiobook') return Boolean(db.audiobooks.find((x) => x.id === dl.mediaId)?.downloadAllowed);
      if (dl.mediaType === 'podcast_episode') return Boolean(db.podcast_episodes.find((x) => x.id === dl.mediaId)?.downloadAllowed);
      return false;
    };

    const downloadsList = isSuperAdmin
      ? db.downloads.map((d) => {
          const owner = userById.get(d.userId);
          return {
            id: d.id,
            userId: d.userId,
            userEmail: owner?.email || 'Unknown user',
            userDisplayName: owner?.displayName || 'Unknown',
            mediaId: d.mediaId,
            mediaType: d.mediaType,
            title: d.title,
            quality: d.quality,
            sizeBytes: d.sizeBytes || d.serverVerifiedBytes || 0,
            status: d.status,
            failureReason: d.failureReason || null,
            progressPct: d.progressPct,
            downloadAllowed: checkItemDownloadAllowed(d),
            createdAt: d.createdAt,
            updatedAt: d.updatedAt,
          };
        })
      : [];

    const storageStatus = getCloudinaryStatusSummary({
      cloudinaryObjectsCount: db.media_assets.filter((a) => a.storageProvider === 'cloudinary').length,
      localUploadsCount: db.media_assets.filter((a) => a.storageProvider !== 'cloudinary').length,
      totalAssetBytes: db.media_assets.reduce((acc, a) => acc + Math.max(0, Number(a.sizeBytes) || 0), 0),
    });

    res.json({
      roleScope: staff.role,
      syncRevision: db.syncRevision || new Date().toISOString(),
      filter: { range, startDate: customStart, endDate: customEnd },
      stats: {
        totalUsers: db.users.length,
        activeUsers: activeUserUids.size,
        activeAccountsCount: db.users.filter((u) => u.status === 'active').length,
        newUsers: newUsersCount,
        musicPlays: totalMusicPlays,
        movieViews: totalMovieViews,
        videoViews: totalVideoViews,
        totalDownloads: rangeDownloads.length,
        completedDownloads,
        failedDownloads,
        totalDownloadedBytes,
        storageBytes: storageBreakdown.totalBytes,
        storageBreakdown,
        adImpressions: totalAdImpressions,
        adClicks: totalAdClicks,
        contentPublished: publishedContentCount,
        draftContent: draftContentCount,
        totalSongs: db.songs.length,
        totalLyrics: db.lyrics.length,
        totalVideos: db.videos.length,
        totalMovies: db.movies.length,
        totalBooks: db.books.length,
        totalPlaylists: db.playlists.length,
        totalUploadJobs: db.upload_jobs.length,
        completedUploadJobs: db.upload_jobs.filter((j) => j.status === 'completed').length,
        syncActivityCount: db.sync_operations.length,
        searches: searchCount,
        readingSessions,
      },
      storageStatus,
      timeSeries,
      recentEvents: prodEvents.slice(0, 50),
      downloadsList,
      uploadJobs: db.upload_jobs.slice(0, 60),
      users: isSuperAdmin ? db.users.map(sanitizeUser) : [],
      roles: isSuperAdmin ? db.user_roles : [],
      permissions: isSuperAdmin ? db.permissions : [],
      reports: staff.role === 'admin' || staff.role === 'moderator' ? db.reports : [],
      auditLogs: isSuperAdmin ? db.audit_logs.slice(0, 120) : [],
      mediaAssets: db.media_assets,
      uiVersions: isSuperAdmin ? db.ui_configuration : [],
      appSettings: db.app_settings[0] || INITIAL_APP_SETTINGS,
      adSettings: isSuperAdmin ? db.ad_settings[0] || INITIAL_AD_SETTINGS : undefined,
      allCatalog: {
        songs: db.songs,
        artists: db.artists,
        musicCategories: db.music_categories,
        albums: db.albums,
        lyrics: db.lyrics,
        movies: db.movies,
        videos: db.videos,
        movieCategories: db.movie_categories,
        series: db.series,
        seasons: db.seasons,
        episodes: db.episodes,
        books: db.books,
        audiobooks: db.audiobooks,
        podcasts: db.podcasts,
        podcastEpisodes: db.podcast_episodes,
        banners: db.banners,
        pages: isSuperAdmin ? db.app_pages : [],
        ads: isSuperAdmin ? db.advertisements : [],
        contentRights: isSuperAdmin ? db.content_rights : [],
      },
    });
  });

  app.get('/api/admin/users/:uid/activity', async (req, res) => {
    const admin = await requireRoles(req, res, ['admin']);
    if (!admin) return;
    const target = db.users.find((u) => u.uid === req.params.uid);
    if (!target) return res.status(404).json({ error: 'User not found' });

    const uid = target.uid;
    const userEvents = db.analytics_events.filter((e) => e.actorUid === uid && e.environment === 'production');
    const userDownloads = db.downloads.filter((d) => d.userId === uid);
    const userPlaylists = db.playlists.filter((p) => p.userId === uid);
    const userFavorites = db.favorites.filter((f) => f.userId === uid);
    const userReports = db.reports.filter((r) => r.userId === uid);

    res.json({
      user: sanitizeUser(target),
      summary: {
        musicPlays: userEvents.filter((e) => e.type === 'song_play').length,
        movieViews: userEvents.filter((e) => e.type === 'movie_view').length,
        searches: userEvents.filter((e) => e.type === 'search').length,
        downloadsCompleted: userDownloads.filter((d) => d.status === 'completed').length,
        downloadsFailed: userDownloads.filter((d) => d.status === 'failed').length,
        playlistsCount: userPlaylists.length,
        favoritesCount: userFavorites.length,
        reportsCount: userReports.length,
        lastActivityAt: userEvents[0]?.createdAt || target.updatedAt,
      },
      recentActivity: userEvents.slice(0, 30),
    });
  });

  app.post('/api/admin/content/:collection', async (req, res) => {
    const col = req.params.collection;
    const superAdminOnlyCollections = new Set(['advertisements', 'app_pages', 'content_rights']);
    const staff = await requireRoles(
      req,
      res,
      superAdminOnlyCollections.has(col) ? ['admin'] : ['admin', 'editor']
    );
    if (!staff) return;

    const collectionMap: Record<string, unknown[]> = {
      songs: db.songs,
      artists: db.artists,
      music_categories: db.music_categories,
      albums: db.albums,
      lyrics: db.lyrics,
      movies: db.movies,
      videos: db.videos,
      movie_categories: db.movie_categories,
      series: db.series,
      seasons: db.seasons,
      episodes: db.episodes,
      books: db.books,
      audiobooks: db.audiobooks,
      podcasts: db.podcasts,
      podcast_episodes: db.podcast_episodes,
      banners: db.banners,
      app_pages: db.app_pages,
      advertisements: db.advertisements,
      content_rights: db.content_rights,
    };
    const arr = collectionMap[col];
    if (!arr) return res.status(404).json({ error: 'Unknown CMS collection' });

    const now = new Date().toISOString();
    const payload = { ...(req.body || {}) } as Record<string, unknown>;
    const badUrlField = findUnsafeUrlField(payload);
    if (badUrlField) {
      return res.status(400).json({ error: `Unsafe or invalid URL in field '${badUrlField}'.` });
    }
    if (!payload.id || !isValidId(payload.id)) {
      payload.id = `${col.slice(0, 4)}_${crypto.randomUUID().slice(0, 10)}`;
    }
    payload.createdAt = payload.createdAt || now;
    payload.updatedAt = now;
    const validStatuses = new Set(['published', 'draft', 'pending', 'unpublished', 'scheduled', 'archived']);
    if (!payload.status || typeof payload.status !== 'string' || !validStatuses.has(payload.status)) {
      payload.status = 'published';
    }

    const linkedMediaUrl =
      (typeof payload.streamUrl === 'string' && payload.streamUrl) ||
      (typeof payload.contentUrl === 'string' && payload.contentUrl) ||
      (typeof payload.artworkUrl === 'string' && payload.artworkUrl) ||
      (typeof payload.posterUrl === 'string' && payload.posterUrl) ||
      (typeof payload.coverUrl === 'string' && payload.coverUrl) ||
      (typeof payload.thumbnailUrl === 'string' && payload.thumbnailUrl) ||
      '';
    const matchedAsset = resolveMediaAssetByUrl(linkedMediaUrl);
    if (matchedAsset) {
      payload.storageProvider = matchedAsset.storageProvider || (isCloudinaryConfigured() ? 'cloudinary' : 'local');
      payload.storageKey = matchedAsset.storageKey || path.basename(matchedAsset.storagePath);
      if (matchedAsset.cloudinaryPublicId) payload.cloudinaryPublicId = matchedAsset.cloudinaryPublicId;
      if (matchedAsset.cloudinaryResourceType) payload.cloudinaryResourceType = matchedAsset.cloudinaryResourceType;
      if (matchedAsset.cloudinaryDeliveryType) payload.cloudinaryDeliveryType = matchedAsset.cloudinaryDeliveryType;
      if (matchedAsset.cloudinaryVersion !== undefined) payload.cloudinaryVersion = matchedAsset.cloudinaryVersion;
      if (matchedAsset.cloudinaryFolder) payload.cloudinaryFolder = matchedAsset.cloudinaryFolder;
      payload.fileFormat = matchedAsset.fileFormat || inferFileFormat(matchedAsset.filename, matchedAsset.mimeType);
      payload.fileSizeBytes = matchedAsset.sizeBytes;
      if (matchedAsset.bucketName) payload.bucketName = matchedAsset.bucketName;
    }

    const existingIdx = arr.findIndex((item) => (item as { id: string }).id === payload.id);
    if (existingIdx >= 0) {
      const existingItem = arr[existingIdx] as Record<string, unknown>;
      // Preserve server-verified analytics metrics & creation timestamp across CMS metadata edits
      const immutableFields: Record<string, unknown> = {
        createdAt: existingItem.createdAt || payload.createdAt,
      };
      if (col === 'songs' && typeof existingItem.playCount === 'number') {
        immutableFields.playCount = existingItem.playCount;
      }
      if ((col === 'movies' || col === 'videos') && typeof existingItem.viewCount === 'number') {
        immutableFields.viewCount = existingItem.viewCount;
      }
      if (col === 'artists' && typeof existingItem.monthlyListeners === 'number') {
        immutableFields.monthlyListeners = existingItem.monthlyListeners;
      }
      if (col === 'advertisements') {
        if (typeof existingItem.impressions === 'number') immutableFields.impressions = existingItem.impressions;
        if (typeof existingItem.clicks === 'number') immutableFields.clicks = existingItem.clicks;
      }
      arr[existingIdx] = { ...existingItem, ...payload, ...immutableFields };
      recordAudit(staff.uid, staff.email, `Updated ${col} item`, col, String(payload.id), String(payload.title || payload.name || payload.rightsHolder || ''));
    } else {
      if (col === 'songs') payload.playCount = 0;
      if (col === 'movies' || col === 'videos') payload.viewCount = 0;
      if (col === 'artists') payload.monthlyListeners = 0;
      if (col === 'advertisements') {
        payload.impressions = 0;
        payload.clicks = 0;
      }
      arr.unshift(payload);
      recordAudit(staff.uid, staff.email, `Created ${col} item`, col, String(payload.id), String(payload.title || payload.name || payload.rightsHolder || ''));
    }
    saveDatabase(true);
    res.json({ item: arr[existingIdx >= 0 ? existingIdx : 0] });
  });

  app.delete('/api/admin/content/:collection/:id', async (req, res) => {
    const admin = await requireRoles(req, res, ['admin']);
    if (!admin) return;
    const col = req.params.collection;
    const id = req.params.id;
    const collectionMap: Record<string, unknown[]> = {
      songs: db.songs,
      artists: db.artists,
      music_categories: db.music_categories,
      albums: db.albums,
      lyrics: db.lyrics,
      movies: db.movies,
      videos: db.videos,
      movie_categories: db.movie_categories,
      series: db.series,
      seasons: db.seasons,
      episodes: db.episodes,
      books: db.books,
      audiobooks: db.audiobooks,
      podcasts: db.podcasts,
      podcast_episodes: db.podcast_episodes,
      banners: db.banners,
      app_pages: db.app_pages,
      advertisements: db.advertisements,
      content_rights: db.content_rights,
    };
    const arr = collectionMap[col];
    if (!arr) return res.status(404).json({ error: 'Unknown CMS collection' });
    const idx = arr.findIndex((item) => (item as { id: string }).id === id);
    if (idx < 0) return res.status(404).json({ error: 'Item not found' });
    arr.splice(idx, 1);
    recordAudit(admin.uid, admin.email, `Deleted ${col} item`, col, id);
    saveDatabase(true);
    res.json({ ok: true });
  });

  app.post('/api/admin/ui-config', async (req, res) => {
    const admin = await requireRoles(req, res, ['admin']);
    if (!admin) return;
    const { action, config, restoreId } = req.body || {};
    const now = new Date().toISOString();

    if (action === 'restore' && isValidId(restoreId)) {
      const target = db.ui_configuration.find((c) => c.id === restoreId);
      if (!target) return res.status(404).json({ error: 'Version not found' });
      for (const c of db.ui_configuration) {
        if (c.status === 'published') c.status = 'archived';
      }
      target.status = 'published';
      target.updatedAt = now;
      recordAudit(admin.uid, admin.email, `Restored UI Designer v${target.version}`, 'ui_configuration', target.id);
      saveDatabase(true);
      return res.json({ uiConfig: target, versions: db.ui_configuration });
    }

    if (config && typeof config === 'object') {
      const badUiUrl = findUnsafeUrlField(config as Record<string, unknown>);
      if (badUiUrl) {
        return res.status(400).json({ error: `Unsafe or invalid URL in UI Designer field '${badUiUrl}'.` });
      }
    }

    const nextVersion = db.ui_configuration.reduce((m, c) => Math.max(m, c.version), 0) + 1;
    const newStatus = action === 'publish' ? 'published' : 'draft';
    if (newStatus === 'published') {
      for (const c of db.ui_configuration) {
        if (c.status === 'published') c.status = 'archived';
      }
    }
    const created: UiConfiguration = {
      id: `ui_v${nextVersion}_${crypto.randomUUID().slice(0, 6)}`,
      appName: String(config?.appName || 'PAMZ MUSIC & LIBRARY').slice(0, 100),
      tagline: String(config?.tagline || 'Your Music. Your Movies. Your Library.').slice(0, 200),
      logoUrl: String(config?.logoUrl || BRAND_IMAGES.emblem).slice(0, 1000),
      iconUrl: String(config?.iconUrl || config?.logoUrl || BRAND_IMAGES.emblem).slice(0, 1000),
      accentColor: String(config?.accentColor || '#D4AF37').slice(0, 32),
      themePreset: ['obsidian_gold', 'midnight_sapphire', 'crimson_cinema', 'custom'].includes(config?.themePreset)
        ? config.themePreset
        : 'obsidian_gold',
      primaryBgColor: String(config?.primaryBgColor || '#0B0B0F').slice(0, 32),
      surfaceColor: String(config?.surfaceColor || '#14141B').slice(0, 32),
      fontDisplay: String(config?.fontDisplay || 'Playfair Display').slice(0, 80),
      fontBody: String(config?.fontBody || 'Plus Jakarta Sans').slice(0, 80),
      navLayout: ['bottom_and_sidebar', 'compact_sidebar', 'minimal'].includes(config?.navLayout)
        ? config.navLayout
        : 'bottom_and_sidebar',
      sectionsOrder: Array.isArray(config?.sectionsOrder) ? config.sectionsOrder.slice(0, 30) : [],
      hiddenSections: Array.isArray(config?.hiddenSections) ? config.hiddenSections.slice(0, 30) : [],
      homepageCatalogue: Array.isArray(config?.homepageCatalogue)
        ? config.homepageCatalogue.slice(0, 30)
        : INITIAL_HOMEPAGE_SECTIONS,
      version: nextVersion,
      status: newStatus,
      updatedAt: now,
    };
    db.ui_configuration.unshift(created);
    recordAudit(admin.uid, admin.email, `${newStatus === 'published' ? 'Published' : 'Saved draft'} UI Designer v${nextVersion}`, 'ui_configuration', created.id);
    saveDatabase(newStatus === 'published');
    res.json({ uiConfig: created, versions: db.ui_configuration });
  });

  app.put('/api/admin/app-settings', async (req, res) => {
    const admin = await requireRoles(req, res, ['admin']);
    if (!admin) return;
    const current = db.app_settings[0] || { ...INITIAL_APP_SETTINGS };
    const updated: AppSettings = {
      ...current,
      ...(req.body || {}),
      id: 'global',
      status: 'published',
      updatedAt: new Date().toISOString(),
    };
    db.app_settings[0] = updated;
    recordAudit(admin.uid, admin.email, 'Updated global system & download settings', 'app_settings', 'global');
    saveDatabase(true);
    res.json({ appSettings: updated });
  });

  app.put('/api/admin/ad-settings', async (req, res) => {
    const admin = await requireRoles(req, res, ['admin']);
    if (!admin) return;
    const current = db.ad_settings[0] || { ...INITIAL_AD_SETTINGS };
    const body = req.body || {};
    const nextMode = body.mode === 'production' ? 'production' : 'test';
    const nextAndroidAppId = String(body.androidAppId ?? current.androidAppId).slice(0, 120);
    if (
      nextMode === 'production' &&
      (!nextAndroidAppId || nextAndroidAppId.includes('3940256099942544'))
    ) {
      return res.status(400).json({
        error: 'Production mode requires a real configured AdMob App ID (cannot use Google sample test ID 3940256099942544).',
      });
    }
    const updated: AdSettings = {
      ...current,
      ...body,
      id: 'ad_global',
      mode: nextMode,
      androidAppId: nextAndroidAppId,
      windowsAdTag: String(body.windowsAdTag ?? current.windowsAdTag).slice(0, 120),
      consentBannerText: String(body.consentBannerText ?? current.consentBannerText).slice(0, 500),
      updatedAt: new Date().toISOString(),
    };
    db.ad_settings[0] = updated;
    recordAudit(admin.uid, admin.email, `Updated advertising provider & consent settings (${updated.provider} · ${updated.mode})`, 'ad_settings', 'ad_global');
    saveDatabase(true);
    res.json({ adSettings: updated });
  });

  app.patch('/api/admin/users/:uid', async (req, res) => {
    const admin = await requireRoles(req, res, ['admin']);
    if (!admin) return;
    const target = db.users.find((u) => u.uid === req.params.uid);
    if (!target) return res.status(404).json({ error: 'User not found' });
    if (Boolean(ADMIN_BOOTSTRAP_EMAIL) && target.email.toLowerCase() === ADMIN_BOOTSTRAP_EMAIL) {
      return res.status(403).json({ error: 'Primary Super Admin account cannot be modified or suspended.' });
    }
    const { role, status } = req.body || {};
    if (target.uid === admin.uid && ((role && role !== 'admin') || status === 'suspended')) {
      return res.status(400).json({ error: 'Administrators cannot demote or suspend their own active session.' });
    }
    if (role && ['user', 'moderator', 'editor', 'admin'].includes(role)) {
      target.role = role as UserRoleType;
      const existingAdminRec = db.admin_users.find((a) => a.uid === target.uid);
      if (target.role === 'admin') {
        if (existingAdminRec) {
          existingAdminRec.status = 'active';
          existingAdminRec.role = 'super_admin';
        } else {
          db.admin_users.push({
            uid: target.uid,
            email: target.email,
            role: 'super_admin',
            status: 'active',
            createdAt: new Date().toISOString(),
          });
        }
      } else {
        db.admin_users = db.admin_users.filter((a) => a.uid !== target.uid);
      }
    }
    if (status && ['active', 'suspended'].includes(status)) {
      target.status = status;
    }
    target.updatedAt = new Date().toISOString();
    recordAudit(admin.uid, admin.email, `Updated user ${target.email} (${target.role}, ${target.status})`, 'users', target.uid);
    saveDatabase();
    res.json({ user: sanitizeUser(target) });
  });

  app.put('/api/admin/roles/:roleId', async (req, res) => {
    const admin = await requireRoles(req, res, ['admin']);
    if (!admin) return;
    const roleRec = db.user_roles.find((r) => r.roleId === req.params.roleId);
    if (!roleRec) return res.status(404).json({ error: 'Role not found' });
    const { description, permissionKeys } = req.body || {};
    if (typeof description === 'string') {
      roleRec.description = description.slice(0, 300);
    }
    if (Array.isArray(permissionKeys)) {
      roleRec.permissionKeys = permissionKeys.filter((k): k is string => typeof k === 'string').slice(0, 50);
    }
    roleRec.updatedAt = new Date().toISOString();
    recordAudit(admin.uid, admin.email, `Updated RBAC permissions for role ${roleRec.name}`, 'user_roles', roleRec.roleId);
    saveDatabase();
    res.json({ role: roleRec, roles: db.user_roles });
  });

  app.patch('/api/admin/reports/:id', async (req, res) => {
    const staff = await requireRoles(req, res, ['admin', 'moderator']);
    if (!staff) return;
    const report = db.reports.find((r) => r.id === req.params.id);
    if (!report) return res.status(404).json({ error: 'Report not found' });
    const { status, resolutionNote } = req.body || {};
    if (!['open', 'reviewing', 'resolved', 'dismissed'].includes(status)) {
      return res.status(400).json({ error: 'Invalid status' });
    }
    report.status = status;
    if (typeof resolutionNote === 'string') {
      report.resolutionNote = resolutionNote.slice(0, 500);
    }
    report.updatedAt = new Date().toISOString();
    recordAudit(staff.uid, staff.email, `Moderated report ${report.id} -> ${status}`, 'reports', report.id, report.resolutionNote);
    saveDatabase();
    res.json({ report });
  });

  app.get('/api/admin/storage/status', async (req, res) => {
    const staff = await requireRoles(req, res, ['admin', 'editor', 'moderator']);
    if (!staff) return;
    const status = getCloudinaryStatusSummary({
      cloudinaryObjectsCount: db.media_assets.filter((a) => a.storageProvider === 'cloudinary').length,
      localUploadsCount: db.media_assets.filter((a) => a.storageProvider !== 'cloudinary').length,
      totalAssetBytes: db.media_assets.reduce((acc, a) => acc + Math.max(0, Number(a.sizeBytes) || 0), 0),
    });
    res.json({
      ...status,
      remoteDbSyncEnabled: isRemoteDbSyncEnabled(),
      requireCloudinaryMedia: isCloudinaryRequiredForMedia(),
      lastRemoteSyncAt,
      lastRemoteSyncError,
    });
  });

  app.post('/api/admin/cloud-db/sync', async (req, res) => {
    const admin = await requireRoles(req, res, ['admin']);
    if (!admin) return;
    if (!isCloudinaryConfigured()) {
      return res.status(503).json({ error: 'Cloudinary credentials are not configured.' });
    }
    const snapshotBuf = Buffer.from(JSON.stringify(db), 'utf8');
    const result = await uploadDatabaseSnapshotToCloudinary(snapshotBuf);
    lastRemoteSyncAt = new Date().toISOString();
    lastRemoteSyncError = null;
    recordAudit(admin.uid, admin.email, `Synchronized persistent database snapshot to Cloudinary (${result.bytes} bytes)`, 'system', 'cloud_db_sync');
    saveDatabase();
    res.json({ ok: true, ...result, syncedAt: lastRemoteSyncAt });
  });

  const handleSignUploadRequest = async (req: express.Request, res: express.Response) => {
    const staff = await requireRoles(req, res, ['admin', 'editor']);
    if (!staff) return;
    const { filename, mimeType, folderHint, sizeBytes } = req.body || {};
    if (typeof filename !== 'string' || !filename.trim()) {
      return res.status(400).json({ error: 'Filename is required.' });
    }
    const validation = validateUploadFile(filename, typeof mimeType === 'string' ? mimeType : undefined);
    if (!validation.ok) {
      return res.status(400).json({ error: validation.error });
    }
    const resourceType = resolveCloudinaryResourceType(validation.resolvedMime, validation.cleanBase);
    if (typeof sizeBytes === 'number' && Number.isFinite(sizeBytes)) {
      const sizeCheck = validateCloudinaryFreePlanSize(sizeBytes, resourceType);
      if (!sizeCheck.ok) {
        return res.status(413).json({ error: sizeCheck.error, maxBytes: sizeCheck.maxBytes });
      }
    }
    if (!isCloudinaryConfigured()) {
      return res.status(503).json({
        error: 'Cloudinary is not configured in server environment variables. Falling back to backend local upload routes.',
        cloudinaryConfigured: false,
      });
    }
    const signed = generateSignedCloudinaryUploadParams({
      filename: validation.cleanBase,
      mimeType: validation.resolvedMime,
      folderHint: typeof folderHint === 'string' ? folderHint : undefined,
      deliveryType: 'authenticated',
    });
    res.json({
      ...signed,
      contentType: validation.resolvedMime,
      expiresInSec: 3600,
    });
  };

  app.post('/api/admin/storage/sign-upload', handleSignUploadRequest);
  app.post('/api/admin/storage/presign', handleSignUploadRequest);

  app.post('/api/admin/upload', async (req, res) => {
    const staff = await requireRoles(req, res, ['admin', 'editor']);
    if (!staff) return;
    const { filename, mimeType, base64Data, folderHint } = req.body || {};
    if (typeof filename !== 'string' || typeof base64Data !== 'string') {
      return res.status(400).json({ error: 'Filename and base64Data are required.' });
    }
    const validation = validateUploadFile(filename, typeof mimeType === 'string' ? mimeType : undefined);
    if (!validation.ok) {
      return res.status(400).json({ error: validation.error });
    }
    const cleanBase = validation.cleanBase;
    const uniqueName = `${Date.now()}_${cleanBase}`;
    const rawB64 = base64Data.includes(',') ? base64Data.split(',')[1] : base64Data;
    const buffer = Buffer.from(rawB64, 'base64');
    if (buffer.length === 0) {
      return res.status(400).json({ error: 'Empty upload payload.' });
    }

    const assetId = `ast_${crypto.randomUUID().slice(0, 10)}`;
    const fileFormat = inferFileFormat(cleanBase, validation.resolvedMime);
    let asset: MediaAsset;

    if (isCloudinaryConfigured()) {
      const resourceType = resolveCloudinaryResourceType(validation.resolvedMime, cleanBase);
      const sizeCheck = validateCloudinaryFreePlanSize(buffer.length, resourceType);
      if (!sizeCheck.ok) {
        return res.status(413).json({ error: sizeCheck.error, maxBytes: sizeCheck.maxBytes });
      }
      const cldRes = await uploadBufferToCloudinary({
        body: buffer,
        filename: uniqueName,
        mimeType: validation.resolvedMime,
        folderHint: typeof folderHint === 'string' ? folderHint : undefined,
        deliveryType: 'authenticated',
        context: { uploadedBy: staff.uid },
      });
      asset = {
        id: assetId,
        filename: cleanBase,
        storagePath: `/api/media/object/${assetId}`,
        storageProvider: 'cloudinary',
        storageKey: cldRes.publicId,
        cloudinaryPublicId: cldRes.publicId,
        cloudinaryResourceType: cldRes.resourceType,
        cloudinaryDeliveryType: cldRes.deliveryType,
        cloudinaryVersion: cldRes.version,
        cloudinaryFolder: cldRes.folder,
        fileFormat: cldRes.format || fileFormat,
        mimeType: validation.resolvedMime,
        sizeBytes: buffer.length,
        uploadedBy: staff.uid,
        status: 'active',
        createdAt: new Date().toISOString(),
      };
    } else {
      if (isCloudinaryRequiredForMedia()) {
        return res.status(503).json({
          error:
            'Persistent Cloudinary storage is required in this deployment. Configure CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET.',
        });
      }
      const target = path.resolve(UPLOADS_DIR, uniqueName);
      if (!target.startsWith(UPLOADS_DIR + path.sep)) {
        return res.status(400).json({ error: 'Invalid upload filename.' });
      }
      fs.writeFileSync(target, buffer);
      asset = {
        id: assetId,
        filename: cleanBase,
        storagePath: `/uploads/${uniqueName}`,
        storageProvider: 'local',
        storageKey: uniqueName,
        fileFormat,
        mimeType: validation.resolvedMime,
        sizeBytes: buffer.length,
        uploadedBy: staff.uid,
        status: 'active',
        createdAt: new Date().toISOString(),
      };
    }

    db.media_assets.unshift(asset);
    recordAudit(staff.uid, staff.email, `Uploaded media asset ${cleanBase} (${asset.storageProvider})`, 'media_assets', asset.id);
    saveDatabase();
    res.status(201).json({ asset });
  });

  app.post(
    '/api/admin/upload-binary',
    express.raw({ type: '*/*', limit: '105mb' }),
    async (req, res) => {
      const staff = await requireRoles(req, res, ['admin', 'editor']);
      if (!staff) return;
      const rawFilename = typeof req.query.filename === 'string' ? req.query.filename : 'upload.bin';
      const mimeType = typeof req.query.mimeType === 'string' ? req.query.mimeType : '';
      const folderHint = typeof req.query.folderHint === 'string' ? req.query.folderHint : undefined;
      const validation = validateUploadFile(rawFilename, mimeType || undefined);
      if (!validation.ok) {
        return res.status(400).json({ error: validation.error });
      }
      const cleanBase = validation.cleanBase;
      const uniqueName = `${Date.now()}_${cleanBase}`;
      const buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.from([]);
      if (buffer.length === 0) {
        return res.status(400).json({ error: 'Empty upload payload.' });
      }

      const assetId = `ast_${crypto.randomUUID().slice(0, 10)}`;
      const fileFormat = inferFileFormat(cleanBase, validation.resolvedMime);
      let asset: MediaAsset;

      if (isCloudinaryConfigured()) {
        const resourceType = resolveCloudinaryResourceType(validation.resolvedMime, cleanBase);
        const sizeCheck = validateCloudinaryFreePlanSize(buffer.length, resourceType);
        if (!sizeCheck.ok) {
          return res.status(413).json({ error: sizeCheck.error, maxBytes: sizeCheck.maxBytes });
        }
        const cldRes = await uploadBufferToCloudinary({
          body: buffer,
          filename: uniqueName,
          mimeType: validation.resolvedMime,
          folderHint,
          deliveryType: 'authenticated',
          context: { uploadedBy: staff.uid },
        });
        asset = {
          id: assetId,
          filename: cleanBase,
          storagePath: `/api/media/object/${assetId}`,
          storageProvider: 'cloudinary',
          storageKey: cldRes.publicId,
          cloudinaryPublicId: cldRes.publicId,
          cloudinaryResourceType: cldRes.resourceType,
          cloudinaryDeliveryType: cldRes.deliveryType,
          cloudinaryVersion: cldRes.version,
          cloudinaryFolder: cldRes.folder,
          fileFormat: cldRes.format || fileFormat,
          mimeType: validation.resolvedMime,
          sizeBytes: buffer.length,
          uploadedBy: staff.uid,
          status: 'active',
          createdAt: new Date().toISOString(),
        };
      } else {
        if (isCloudinaryRequiredForMedia()) {
          return res.status(503).json({
            error:
              'Persistent Cloudinary storage is required in this deployment. Configure CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET.',
          });
        }
        const target = path.resolve(UPLOADS_DIR, uniqueName);
        if (!target.startsWith(UPLOADS_DIR + path.sep)) {
          return res.status(400).json({ error: 'Invalid upload filename.' });
        }
        fs.writeFileSync(target, buffer);
        asset = {
          id: assetId,
          filename: cleanBase,
          storagePath: `/uploads/${uniqueName}`,
          storageProvider: 'local',
          storageKey: uniqueName,
          fileFormat,
          mimeType: validation.resolvedMime,
          sizeBytes: buffer.length,
          uploadedBy: staff.uid,
          status: 'active',
          createdAt: new Date().toISOString(),
        };
      }

      db.media_assets.unshift(asset);
      recordAudit(
        staff.uid,
        staff.email,
        `Uploaded binary asset ${cleanBase} (${buffer.length} bytes, ${asset.storageProvider})`,
        'media_assets',
        asset.id
      );
      saveDatabase();
      res.status(201).json({ asset });
    }
  );

  // Resumable Chunked Upload Queue (Admin & Editor)
  app.post('/api/admin/upload-jobs', async (req, res) => {
    const staff = await requireRoles(req, res, ['admin', 'editor']);
    if (!staff) return;
    if (isCloudinaryRequiredForMedia() && !isCloudinaryConfigured()) {
      return res.status(503).json({
        error:
          'Persistent Cloudinary storage is required in this deployment. Configure CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET.',
      });
    }
    const { filename, mimeType, totalBytes } = req.body || {};
    if (typeof filename !== 'string' || !filename.trim()) {
      return res.status(400).json({ error: 'Filename is required.' });
    }
    const validation = validateUploadFile(filename, typeof mimeType === 'string' ? mimeType : undefined);
    if (!validation.ok) {
      return res.status(400).json({ error: validation.error });
    }
    if (isCloudinaryConfigured() && typeof totalBytes === 'number' && totalBytes > 0) {
      const resourceType = resolveCloudinaryResourceType(validation.resolvedMime, validation.cleanBase);
      const sizeCheck = validateCloudinaryFreePlanSize(totalBytes, resourceType);
      if (!sizeCheck.ok) {
        return res.status(413).json({ error: sizeCheck.error, maxBytes: sizeCheck.maxBytes });
      }
    }
    const cleanBase = validation.cleanBase;
    const jobId = `job_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
    const partPath = path.resolve(UPLOADS_DIR, `.part_${jobId}`);
    if (!partPath.startsWith(UPLOADS_DIR + path.sep)) {
      return res.status(400).json({ error: 'Invalid upload path.' });
    }
    fs.writeFileSync(partPath, Buffer.alloc(0));
    const now = new Date().toISOString();
    const job: UploadJob = {
      id: jobId,
      filename: cleanBase,
      mimeType: validation.resolvedMime,
      totalBytes: Math.max(0, Number(totalBytes) || 0),
      uploadedBytes: 0,
      status: 'uploading',
      uploadedBy: staff.uid,
      storageProvider: isCloudinaryConfigured() ? 'cloudinary' : 'local',
      createdAt: now,
      updatedAt: now,
    };
    db.upload_jobs.unshift(job);
    saveDatabase();
    res.status(201).json({ job });
  });

  app.put(
    '/api/admin/upload-jobs/:id/chunk',
    express.raw({ type: '*/*', limit: '15mb' }),
    async (req, res) => {
      const staff = await requireRoles(req, res, ['admin', 'editor']);
      if (!staff) return;
      const job = db.upload_jobs.find((j) => j.id === req.params.id);
      if (!job || job.status === 'cancelled' || job.status === 'completed') {
        return res.status(404).json({ error: 'Active upload job not found.' });
      }
      if (!isValidId(job.id)) return res.status(400).json({ error: 'Invalid job ID' });
      const partPath = path.resolve(UPLOADS_DIR, `.part_${job.id}`);
      if (!partPath.startsWith(UPLOADS_DIR + path.sep)) {
        return res.status(400).json({ error: 'Invalid upload part path.' });
      }
      const chunk = Buffer.isBuffer(req.body) ? req.body : Buffer.from([]);
      if (chunk.length === 0) return res.status(400).json({ error: 'Empty chunk payload.' });
      fs.appendFileSync(partPath, chunk);
      job.uploadedBytes = fs.statSync(partPath).size;
      job.status = 'uploading';
      job.updatedAt = new Date().toISOString();
      saveDatabase();
      res.json({ job });
    }
  );

  app.post('/api/admin/upload-jobs/:id/finalize', async (req, res) => {
    const staff = await requireRoles(req, res, ['admin', 'editor']);
    if (!staff) return;
    const job = db.upload_jobs.find((j) => j.id === req.params.id);
    if (!job) return res.status(404).json({ error: 'Upload job not found.' });
    const partPath = path.resolve(UPLOADS_DIR, `.part_${job.id}`);
    if (!partPath.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(partPath)) {
      return res.status(400).json({ error: 'Upload buffer missing.' });
    }
    const validation = validateUploadFile(job.filename, job.mimeType);
    if (!validation.ok) {
      return res.status(400).json({ error: validation.error });
    }
    const cleanBase = validation.cleanBase;
    const uniqueName = `${Date.now()}_${cleanBase}`;
    const assetId = `ast_${crypto.randomUUID().slice(0, 10)}`;
    const fileFormat = inferFileFormat(cleanBase, validation.resolvedMime);
    let asset: MediaAsset;

    if (isCloudinaryConfigured()) {
      const buf = fs.readFileSync(partPath);
      const resourceType = resolveCloudinaryResourceType(validation.resolvedMime, cleanBase);
      const sizeCheck = validateCloudinaryFreePlanSize(buf.length, resourceType);
      if (!sizeCheck.ok) {
        return res.status(413).json({ error: sizeCheck.error, maxBytes: sizeCheck.maxBytes });
      }
      const cldRes = await uploadBufferToCloudinary({
        body: buf,
        filename: uniqueName,
        mimeType: validation.resolvedMime,
        deliveryType: 'authenticated',
        context: { uploadedBy: staff.uid, jobId: job.id },
      });
      try {
        fs.unlinkSync(partPath);
      } catch {
        // ignore temp cleanup failure
      }
      asset = {
        id: assetId,
        filename: cleanBase,
        storagePath: `/api/media/object/${assetId}`,
        storageProvider: 'cloudinary',
        storageKey: cldRes.publicId,
        cloudinaryPublicId: cldRes.publicId,
        cloudinaryResourceType: cldRes.resourceType,
        cloudinaryDeliveryType: cldRes.deliveryType,
        cloudinaryVersion: cldRes.version,
        cloudinaryFolder: cldRes.folder,
        fileFormat: cldRes.format || fileFormat,
        mimeType: validation.resolvedMime,
        sizeBytes: buf.length,
        uploadedBy: staff.uid,
        status: 'active',
        createdAt: new Date().toISOString(),
      };
    } else {
      const finalPath = path.resolve(UPLOADS_DIR, uniqueName);
      if (!finalPath.startsWith(UPLOADS_DIR + path.sep)) {
        return res.status(400).json({ error: 'Invalid final upload path.' });
      }
      fs.renameSync(partPath, finalPath);
      const sizeBytes = fs.statSync(finalPath).size;
      asset = {
        id: assetId,
        filename: cleanBase,
        storagePath: `/uploads/${uniqueName}`,
        storageProvider: 'local',
        storageKey: uniqueName,
        fileFormat,
        mimeType: validation.resolvedMime,
        sizeBytes,
        uploadedBy: staff.uid,
        status: 'active',
        createdAt: new Date().toISOString(),
      };
    }

    db.media_assets.unshift(asset);
    job.uploadedBytes = asset.sizeBytes;
    job.totalBytes = Math.max(job.totalBytes, asset.sizeBytes);
    job.storagePath = asset.storagePath;
    job.storageProvider = asset.storageProvider;
    job.storageKey = asset.storageKey;
    if (asset.cloudinaryPublicId) job.cloudinaryPublicId = asset.cloudinaryPublicId;
    if (asset.cloudinaryResourceType) job.cloudinaryResourceType = asset.cloudinaryResourceType;
    if (asset.cloudinaryDeliveryType) job.cloudinaryDeliveryType = asset.cloudinaryDeliveryType;
    if (asset.cloudinaryVersion !== undefined) job.cloudinaryVersion = asset.cloudinaryVersion;
    if (asset.cloudinaryFolder) job.cloudinaryFolder = asset.cloudinaryFolder;
    job.targetAssetId = asset.id;
    job.status = 'completed';
    job.updatedAt = new Date().toISOString();
    recordAudit(
      staff.uid,
      staff.email,
      `Finalized chunked upload ${cleanBase} (${asset.sizeBytes} bytes, ${asset.storageProvider})`,
      'media_assets',
      asset.id
    );
    saveDatabase(true);
    res.json({ job, asset });
  });

  app.patch('/api/admin/upload-jobs/:id', async (req, res) => {
    const staff = await requireRoles(req, res, ['admin', 'editor']);
    if (!staff) return;
    const job = db.upload_jobs.find((j) => j.id === req.params.id);
    if (!job) return res.status(404).json({ error: 'Upload job not found.' });
    const { status } = req.body || {};
    if (status && ['uploading', 'paused', 'cancelled', 'failed'].includes(status)) {
      job.status = status;
      if (status === 'cancelled') {
        const partPath = path.resolve(UPLOADS_DIR, `.part_${job.id}`);
        if (partPath.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(partPath)) {
          fs.unlinkSync(partPath);
        }
      }
      job.updatedAt = new Date().toISOString();
      saveDatabase();
    }
    res.json({ job });
  });

  app.delete('/api/admin/media-assets/:id', async (req, res) => {
    const admin = await requireRoles(req, res, ['admin']);
    if (!admin) return;
    const idx = db.media_assets.findIndex((a) => a.id === req.params.id);
    if (idx < 0) return res.status(404).json({ error: 'Asset not found' });
    const [removed] = db.media_assets.splice(idx, 1);
    if (removed.storageProvider === 'cloudinary' && (removed.cloudinaryPublicId || removed.storageKey)) {
      await deleteCloudinaryAsset(
        removed.cloudinaryPublicId || removed.storageKey || '',
        removed.cloudinaryResourceType || resolveCloudinaryResourceType(removed.mimeType, removed.filename),
        removed.cloudinaryDeliveryType || 'authenticated'
      ).catch((err) => console.error('Cloudinary asset delete error:', err));
    } else {
      const fileTarget = path.resolve(UPLOADS_DIR, path.basename(removed.storagePath));
      if (fileTarget.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(fileTarget)) {
        fs.unlinkSync(fileTarget);
      }
    }
    recordAudit(admin.uid, admin.email, `Deleted media asset ${removed.filename}`, 'media_assets', removed.id);
    saveDatabase();
    res.json({ ok: true });
  });

  app.get('/api/admin/backup', async (req, res) => {
    const admin = await requireRoles(req, res, ['admin']);
    if (!admin) return;
    recordAudit(admin.uid, admin.email, 'Exported full system backup JSON', 'system', 'backup');
    saveDatabase();
    const safeUsers = db.users.map(sanitizeUser);
    res.json({ exportedAt: new Date().toISOString(), database: { ...db, users: safeUsers, sessions: [], password_resets: [], two_factor_challenges: [] } });
  });

  app.post('/api/admin/restore', async (req, res) => {
    const admin = await requireRoles(req, res, ['admin']);
    if (!admin) return;
    const payload = req.body?.database;
    if (!payload || typeof payload !== 'object') {
      return res.status(400).json({ error: 'Invalid backup archive payload.' });
    }
    const restorableKeys: Array<keyof DatabaseSchema> = [
      'artists',
      'music_categories',
      'albums',
      'songs',
      'lyrics',
      'movies',
      'videos',
      'movie_categories',
      'series',
      'seasons',
      'episodes',
      'books',
      'audiobooks',
      'podcasts',
      'podcast_episodes',
      'banners',
      'app_pages',
      'ui_configuration',
      'app_settings',
      'advertisements',
      'content_rights',
      'user_roles',
      'permissions',
    ];
    let restoredCollections = 0;
    for (const key of restorableKeys) {
      if (Array.isArray(payload[key])) {
        (db as unknown as Record<string, unknown>)[key] = payload[key];
        restoredCollections += 1;
      }
    }
    recordAudit(admin.uid, admin.email, `Restored backup (${restoredCollections} collections)`, 'system', 'restore');
    saveDatabase();
    res.json({ ok: true, restoredCollections });
  });

  // --- API 404 GUARD & JSON ERROR MIDDLEWARE ---
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found' });
  });

  app.use((err: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (!err) return next();
    const typedErr = err as { type?: string; status?: number };
    if (err instanceof SyntaxError && (typedErr.type === 'entity.parse.failed' || typedErr.status === 400)) {
      return res.status(400).json({ error: 'Invalid JSON request body.' });
    }
    if (typedErr.type === 'entity.too.large') {
      return res.status(413).json({ error: 'Request payload exceeds size limit.' });
    }
    console.error('Unhandled server error:', err);
    if (res.headersSent) return next(err);
    return res.status(500).json({ error: 'Internal server error' });
  });

  const httpServer = http.createServer(app);

  // --- VITE / STATIC SERVING ---
  if (process.env.PAMZ_API_ONLY !== 'true') {
    if (process.env.NODE_ENV !== 'production') {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: {
          middlewareMode: true,
          ws: { server: httpServer },
          allowedHosts: true,
          watch: null,
        },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    } else {
      const distDir = path.resolve(ROOT_DIR, 'dist');
      const indexHtmlPath = path.resolve(distDir, 'index.html');
      app.use(
        express.static(distDir, {
          setHeaders: (res, filePath) => {
            const base = path.basename(filePath);
            if (base === 'sw.js' || base === 'registerSW.js' || base === 'index.html') {
              res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
            }
          },
        })
      );
      app.get('*', (req, res) => {
        if (req.path === '/api' || req.path.startsWith('/api/') || req.path === '/uploads' || req.path.startsWith('/uploads/')) {
          return res.status(404).json({ error: 'API endpoint not found' });
        }
        if (!fs.existsSync(indexHtmlPath)) {
          return res.status(503).send('Production build missing. Run npm run build first.');
        }
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
        res.sendFile(indexHtmlPath);
      });
    }
  }

  startupRestorePromise = Promise.race([
    restoreDatabaseFromRemoteStores(),
    new Promise<void>((resolve) => setTimeout(resolve, 8000)),
  ]);

  const port = Number(process.env.PORT || 3000);
  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`PAMZ MUSIC & LIBRARY server running on http://localhost:${port}`);
  });

  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    try {
      await Promise.race([
        Promise.all([flushRemoteDatabaseSync(), flushSupabaseDatabaseSync()]),
        new Promise((resolve) => setTimeout(resolve, 6000)),
      ]);
    } catch {
      // non-fatal shutdown sync guard
    }
    httpServer.close(() => process.exit(0));
  };
  process.on('SIGTERM', () => void shutdown());
  process.on('SIGINT', () => void shutdown());
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
