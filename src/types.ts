export type ThemeMode = 'dark' | 'light' | 'system';
export type UserRoleType = 'user' | 'moderator' | 'editor' | 'admin';
export type AccountStatus = 'active' | 'suspended' | 'deleted';
export type OperatingMode = 'automatic' | 'online' | 'offline';
export type DownloadNetworkPreference = 'wifi_only' | 'mobile_only' | 'any';
export type SyncStatusLabel =
  | 'ONLINE'
  | 'OFFLINE'
  | 'AUTOMATIC MODE'
  | 'SYNCHRONIZING'
  | 'WAITING FOR INTERNET'
  | 'SYNC FAILED'
  | 'UPLOAD COMPLETE';

export interface UserAccount {
  uid: string;
  email: string;
  displayName: string;
  photoUrl?: string;
  role: UserRoleType;
  status: AccountStatus;
  country?: string;
  language?: string;
  authProvider: 'google' | 'email';
  createdAt: string;
  updatedAt: string;
}

export interface UserProfile {
  userId: string;
  displayName: string;
  email: string;
  avatarUrl?: string;
  bio?: string;
  country: string;
  timezone: string;
  createdAt: string;
  updatedAt: string;
}

export interface UserSettings {
  userId: string;
  theme: ThemeMode;
  audioQuality: 'low' | 'standard' | 'high' | 'lossless';
  videoQuality: '480p' | '720p' | '1080p' | 'auto';
  downloadQuality: 'standard' | 'high';
  wifiOnlyDownloads: boolean;
  downloadNetworkMode?: DownloadNetworkPreference;
  operatingMode?: OperatingMode;
  autoplay: boolean;
  backgroundPlayback: boolean;
  playbackSpeed: number;
  subtitlesEnabled: boolean;
  textScale: 'sm' | 'md' | 'lg';
  language: string;
  notificationsEnabled: boolean;
  audioOutput: 'speaker' | 'wired' | 'bluetooth';
  twoFactorEnabled: boolean;
  updatedAt: string;
}

export interface UserRole {
  roleId: string;
  name: string;
  description?: string;
  permissionKeys: string[];
  updatedAt: string;
}

export interface PermissionItem {
  key: string;
  label: string;
  scope: string;
  updatedAt: string;
}

export interface Artist {
  id: string;
  name: string;
  genre: string;
  country: string;
  bio: string;
  artworkUrl: string;
  monthlyListeners: number;
  status: 'published' | 'draft' | 'archived';
  createdAt: string;
  updatedAt: string;
}

export interface MusicCategory {
  id: string;
  name: string;
  description?: string;
  sortOrder: number;
  enabled: boolean;
  status: 'published' | 'draft';
  createdAt: string;
  updatedAt: string;
}

export interface Album {
  id: string;
  title: string;
  artistId: string;
  artistName: string;
  genre: string;
  releaseYear: number;
  artworkUrl: string;
  description?: string;
  ownerUserId?: string;
  isPublic?: boolean;
  trackIds?: string[];
  status: 'published' | 'draft' | 'archived';
  createdAt: string;
  updatedAt: string;
}

export interface Song {
  id: string;
  title: string;
  artistId: string;
  artistName: string;
  albumId?: string;
  albumTitle?: string;
  categoryId?: string;
  genre: string;
  durationSec: number;
  streamUrl: string;
  artworkUrl: string;
  downloadAllowed: boolean;
  featured: boolean;
  playCount: number;
  rightsId?: string;
  storageProvider?: 'cloudinary' | 'local' | 'r2';
  storageKey?: string;
  cloudinaryPublicId?: string;
  cloudinaryResourceType?: 'image' | 'video' | 'raw';
  cloudinaryDeliveryType?: 'upload' | 'authenticated' | 'private';
  cloudinaryVersion?: string | number;
  cloudinaryFolder?: string;
  fileFormat?: string;
  fileSizeBytes?: number;
  status: 'published' | 'draft' | 'pending' | 'unpublished' | 'scheduled' | 'archived';
  scheduledAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Playlist {
  id: string;
  userId: string;
  title: string;
  description?: string;
  coverUrl?: string;
  isPublic: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PlaylistItem {
  id: string;
  playlistId: string;
  userId: string;
  songId: string;
  title?: string;
  subtitle?: string;
  streamUrl?: string;
  artworkUrl?: string;
  durationSec?: number;
  isDeviceTrack?: boolean;
  position: number;
  createdAt: string;
}

export interface MovieCategory {
  id: string;
  name: string;
  sortOrder: number;
  status: 'published' | 'draft';
  updatedAt: string;
}

export interface Movie {
  id: string;
  title: string;
  description: string;
  categoryId: string;
  genre: string;
  releaseYear: number;
  releaseDate?: string;
  cast?: string[];
  directors?: string[];
  ageRating?: string;
  durationSec: number;
  posterUrl: string;
  streamUrl: string;
  trailerUrl?: string;
  captionsUrl?: string;
  downloadAllowed: boolean;
  featured: boolean;
  viewCount: number;
  rightsId?: string;
  storageProvider?: 'cloudinary' | 'local' | 'r2';
  storageKey?: string;
  cloudinaryPublicId?: string;
  cloudinaryResourceType?: 'image' | 'video' | 'raw';
  cloudinaryDeliveryType?: 'upload' | 'authenticated' | 'private';
  cloudinaryVersion?: string | number;
  cloudinaryFolder?: string;
  fileFormat?: string;
  fileSizeBytes?: number;
  status: 'published' | 'draft' | 'pending' | 'unpublished' | 'scheduled' | 'archived';
  scheduledAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface LyricLine {
  timeSec: number;
  text: string;
}

export type LyricsSyncLine = LyricLine;

export interface LyricItem {
  id: string;
  songId?: string;
  title: string;
  artistName: string;
  albumTitle?: string;
  language?: string;
  lyricsText: string;
  syncedLines?: LyricLine[];
  copyAllowed: boolean;
  rightsId?: string;
  status: 'published' | 'draft' | 'archived';
  createdAt: string;
  updatedAt: string;
}

export type VideoCategory = 'music_video' | 'short' | 'entertainment' | 'educational' | 'other';

export interface VideoItem {
  id: string;
  title: string;
  description: string;
  category: VideoCategory;
  artistOrCreator: string;
  releaseDate?: string;
  durationSec: number;
  thumbnailUrl: string;
  streamUrl: string;
  captionsUrl?: string;
  downloadAllowed: boolean;
  rightsId?: string;
  storageProvider?: 'cloudinary' | 'local' | 'r2';
  storageKey?: string;
  cloudinaryPublicId?: string;
  cloudinaryResourceType?: 'image' | 'video' | 'raw';
  cloudinaryDeliveryType?: 'upload' | 'authenticated' | 'private';
  cloudinaryVersion?: string | number;
  cloudinaryFolder?: string;
  fileFormat?: string;
  fileSizeBytes?: number;
  viewCount: number;
  status: 'published' | 'draft' | 'pending' | 'unpublished' | 'scheduled' | 'archived';
  scheduledAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface UploadJob {
  id: string;
  filename: string;
  mimeType: string;
  totalBytes: number;
  uploadedBytes: number;
  storagePath?: string;
  storageProvider?: 'cloudinary' | 'local' | 'r2';
  storageKey?: string;
  cloudinaryPublicId?: string;
  cloudinaryResourceType?: 'image' | 'video' | 'raw';
  cloudinaryDeliveryType?: 'upload' | 'authenticated' | 'private';
  cloudinaryVersion?: string | number;
  cloudinaryFolder?: string;
  fileFormat?: string;
  bucketName?: string;
  targetAssetId?: string;
  status: 'uploading' | 'paused' | 'completed' | 'failed' | 'cancelled';
  uploadedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface Series {
  id: string;
  title: string;
  description: string;
  genre: string;
  posterUrl: string;
  status: 'published' | 'draft' | 'archived';
  createdAt: string;
  updatedAt: string;
}

export interface Season {
  id: string;
  seriesId: string;
  seasonNumber: number;
  title: string;
  status: 'published' | 'draft';
  updatedAt: string;
}

export interface Episode {
  id: string;
  seriesId: string;
  seasonId: string;
  episodeNumber: number;
  title: string;
  description: string;
  durationSec: number;
  artworkUrl: string;
  streamUrl: string;
  captionsUrl?: string;
  downloadAllowed: boolean;
  storageProvider?: 'cloudinary' | 'local' | 'r2';
  storageKey?: string;
  cloudinaryPublicId?: string;
  cloudinaryResourceType?: 'image' | 'video' | 'raw';
  cloudinaryDeliveryType?: 'upload' | 'authenticated' | 'private';
  cloudinaryVersion?: string | number;
  cloudinaryFolder?: string;
  fileFormat?: string;
  fileSizeBytes?: number;
  status: 'published' | 'draft' | 'pending' | 'unpublished' | 'archived';
  updatedAt: string;
}

export interface Book {
  id: string;
  title: string;
  author: string;
  category: string;
  format: 'ebook' | 'pdf' | 'epub';
  description: string;
  coverUrl: string;
  contentUrl: string;
  pagesCount: number;
  chapters: { title: string; content: string }[];
  downloadAllowed: boolean;
  storageProvider?: 'cloudinary' | 'local' | 'r2';
  storageKey?: string;
  cloudinaryPublicId?: string;
  cloudinaryResourceType?: 'image' | 'video' | 'raw';
  cloudinaryDeliveryType?: 'upload' | 'authenticated' | 'private';
  cloudinaryVersion?: string | number;
  cloudinaryFolder?: string;
  fileFormat?: string;
  fileSizeBytes?: number;
  status: 'published' | 'draft' | 'pending' | 'unpublished' | 'archived';
  createdAt: string;
  updatedAt: string;
}

export interface Audiobook {
  id: string;
  title: string;
  author: string;
  narrator: string;
  category: string;
  durationSec: number;
  coverUrl: string;
  streamUrl: string;
  downloadAllowed: boolean;
  storageProvider?: 'cloudinary' | 'local' | 'r2';
  storageKey?: string;
  cloudinaryPublicId?: string;
  cloudinaryResourceType?: 'image' | 'video' | 'raw';
  cloudinaryDeliveryType?: 'upload' | 'authenticated' | 'private';
  cloudinaryVersion?: string | number;
  cloudinaryFolder?: string;
  fileFormat?: string;
  fileSizeBytes?: number;
  status: 'published' | 'draft' | 'pending' | 'unpublished' | 'archived';
  createdAt: string;
  updatedAt: string;
}

export interface Podcast {
  id: string;
  title: string;
  host: string;
  category: string;
  description: string;
  coverUrl: string;
  status: 'published' | 'draft' | 'pending' | 'unpublished' | 'archived';
  createdAt: string;
  updatedAt: string;
}

export interface PodcastEpisode {
  id: string;
  podcastId: string;
  title: string;
  description: string;
  durationSec: number;
  streamUrl: string;
  downloadAllowed: boolean;
  storageProvider?: 'cloudinary' | 'local' | 'r2';
  storageKey?: string;
  cloudinaryPublicId?: string;
  cloudinaryResourceType?: 'image' | 'video' | 'raw';
  cloudinaryDeliveryType?: 'upload' | 'authenticated' | 'private';
  cloudinaryVersion?: string | number;
  cloudinaryFolder?: string;
  fileFormat?: string;
  fileSizeBytes?: number;
  status: 'published' | 'draft' | 'pending' | 'unpublished' | 'archived';
  updatedAt: string;
}

export interface DownloadItem {
  id: string;
  userId: string;
  mediaId: string;
  mediaType: 'song' | 'movie' | 'video' | 'episode' | 'audiobook' | 'podcast_episode' | 'book';
  title: string;
  subtitle?: string;
  artworkUrl?: string;
  quality: string;
  sizeBytes: number;
  serverVerifiedBytes?: number;
  failureReason?: string;
  progressPct: number;
  status: 'queued' | 'waiting_for_internet' | 'downloading' | 'paused' | 'completed' | 'cancelled' | 'failed';
  fileUrl: string;
  expiresAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface FavoriteItem {
  id: string;
  userId: string;
  mediaId: string;
  mediaType: 'song' | 'album' | 'movie' | 'video' | 'lyric' | 'series' | 'book' | 'audiobook' | 'podcast';
  createdAt: string;
}

export interface WatchHistoryItem {
  id: string;
  userId: string;
  mediaId: string;
  mediaType: 'movie' | 'video' | 'episode';
  positionSec: number;
  durationSec: number;
  updatedAt: string;
}

export interface ListeningHistoryItem {
  id: string;
  userId: string;
  mediaId: string;
  mediaType: 'song' | 'audiobook' | 'podcast_episode';
  positionSec: number;
  durationSec: number;
  updatedAt: string;
}

export interface ReadingProgressItem {
  id: string;
  userId: string;
  bookId: string;
  currentPage: number;
  totalPages: number;
  bookmarks: number[];
  updatedAt: string;
}

export interface MediaAsset {
  id: string;
  filename: string;
  storagePath: string;
  storageProvider?: 'cloudinary' | 'local' | 'r2';
  storageKey?: string;
  cloudinaryPublicId?: string;
  cloudinaryResourceType?: 'image' | 'video' | 'raw';
  cloudinaryDeliveryType?: 'upload' | 'authenticated' | 'private';
  cloudinaryVersion?: string | number;
  cloudinaryFolder?: string;
  fileFormat?: string;
  bucketName?: string;
  mimeType: string;
  sizeBytes: number;
  uploadedBy: string;
  status: 'active' | 'archived';
  createdAt: string;
}

export interface BannerItem {
  id: string;
  title: string;
  subtitle: string;
  imageUrl: string;
  targetRoute: string;
  sortOrder: number;
  status: 'published' | 'draft';
  updatedAt: string;
}

export interface AppPage {
  id: string;
  slug: string;
  title: string;
  icon: string;
  visible: boolean;
  sortOrder: number;
  sections?: string[];
  customBody?: string;
  status: 'published' | 'draft';
  updatedAt: string;
}

export interface HomepageSectionItem {
  id?: string;
  key: string;
  title: string;
  description: string;
  visible: boolean;
  sortOrder: number;
  featuredItemIds?: string[];
  maxItems?: number;
}

export interface UiConfiguration {
  id: string;
  appName: string;
  tagline: string;
  logoUrl: string;
  iconUrl?: string;
  accentColor: string;
  themePreset?: 'obsidian_gold' | 'midnight_sapphire' | 'crimson_cinema' | 'custom';
  primaryBgColor?: string;
  surfaceColor?: string;
  fontDisplay?: string;
  fontBody?: string;
  navLayout?: 'bottom_and_sidebar' | 'compact_sidebar' | 'minimal';
  sectionsOrder: string[];
  hiddenSections: string[];
  homepageCatalogue?: HomepageSectionItem[];
  version: number;
  status: 'published' | 'draft' | 'archived';
  updatedAt: string;
}

export interface AppSettings {
  id: string;
  guestBrowsingEnabled: boolean;
  downloadsEnabled: boolean;
  maintenanceMode: boolean;
  maxDownloadLimitPerUser: number;
  downloadExpirationDays: number;
  allowedDownloadQualities: string[];
  supportedCountries: string[];
  supportedLanguages: string[];
  googleSignInEnabled: boolean;
  emailAuthEnabled: boolean;
  status: 'published' | 'draft';
  updatedAt: string;
}

export interface AdvertisementItem {
  id: string;
  format: 'banner' | 'native' | 'interstitial' | 'rewarded';
  placement: string;
  adUnitId: string;
  title: string;
  body: string;
  ctaLabel: string;
  frequencyCap: number;
  impressions: number;
  clicks: number;
  providerRevenueUsd?: number | null;
  revenueSource?: string;
  enabled: boolean;
  status: 'published' | 'draft';
  updatedAt: string;
}

export interface AdSettings {
  id: string;
  provider: 'google_admob' | 'custom_direct' | 'disabled';
  mode: 'test' | 'production';
  androidAppId: string;
  windowsAdTag: string;
  personalizedAdsConsentRequired: boolean;
  gdprApplies: boolean;
  ccpaOptOutEnabled: boolean;
  childDirectedTreatment: boolean;
  consentBannerText: string;
  updatedAt: string;
}

export type AnalyticsEventType =
  | 'user_register'
  | 'user_login'
  | 'song_play'
  | 'movie_view'
  | 'video_view'
  | 'download_started'
  | 'download_completed'
  | 'download_failed'
  | 'search'
  | 'playlist_create'
  | 'favorite_toggle'
  | 'reading_activity'
  | 'ad_impression'
  | 'ad_click';

export interface AnalyticsEventRecord {
  id: string;
  type: AnalyticsEventType;
  actorUid?: string;
  sessionKey: string;
  mediaId?: string;
  mediaType?: string;
  adId?: string;
  query?: string;
  valueNumber?: number;
  environment: 'production' | 'development';
  createdAt: string;
}

export interface NotificationItem {
  id: string;
  userId: string;
  title: string;
  message: string;
  category: 'release' | 'download' | 'promotion' | 'account';
  read: boolean;
  createdAt: string;
}

export interface ReportItem {
  id: string;
  userId: string;
  mediaId?: string;
  reason: string;
  details: string;
  resolutionNote?: string;
  status: 'open' | 'reviewing' | 'resolved' | 'dismissed';
  createdAt: string;
  updatedAt: string;
}

export interface AuditLogItem {
  id: string;
  actorUid: string;
  actorEmail?: string;
  action: string;
  targetCollection?: string;
  targetId?: string;
  details?: string;
  createdAt: string;
}

export interface ContentRight {
  id: string;
  rightsHolder: string;
  licenseType: 'licensed' | 'public_domain' | 'authorized_upload';
  territories: string[];
  streamingAllowed: boolean;
  downloadAllowed: boolean;
  expiresAt: string;
  status: 'published' | 'revoked';
  updatedAt: string;
}

export interface AdminUserRecord {
  uid: string;
  email: string;
  role: 'admin' | 'super_admin';
  status: 'active' | 'suspended';
  createdAt: string;
}

export interface DeviceMediaItem {
  id: string;
  title: string;
  artist?: string;
  album?: string;
  folder: string;
  kind: 'audio' | 'video';
  durationSec: number;
  sizeBytes: number;
  objectUrl: string;
  mimeType: string;
}

export interface VoiceRecording {
  id: string;
  title: string;
  durationSec: number;
  blobUrl: string;
  createdAt: string;
}

export interface ActiveAudioTrack {
  id: string;
  mediaType: 'song' | 'audiobook' | 'podcast_episode' | 'device_audio' | 'voice_note';
  title: string;
  subtitle: string;
  artworkUrl: string;
  streamUrl: string;
  durationSec: number;
  downloadAllowed?: boolean;
}

export interface NetworkUsageStats {
  dailyDate: string;
  monthlyKey: string;
  dailyDownloadedBytes: number;
  dailyUploadedBytes: number;
  monthlyDownloadedBytes: number;
  monthlyUploadedBytes: number;
  totalDownloadedBytes: number;
  totalUploadedBytes: number;
  updatedAt: string;
}

export interface SyncOperationRecord {
  operationId: string;
  userId: string;
  entityType:
    | 'favorite'
    | 'playlist'
    | 'playlist_item'
    | 'user_album'
    | 'profile'
    | 'settings'
    | 'history'
    | 'admin_content'
    | 'admin_upload';
  entityId: string;
  action: 'upsert' | 'delete' | 'toggle';
  payload: Record<string, unknown>;
  localUpdatedAt: string;
  baseUpdatedAt?: string;
  status: 'pending' | 'syncing' | 'completed' | 'failed' | 'conflict';
  retries: number;
  error?: string;
  serverRecord?: Record<string, unknown>;
  createdAt: string;
}

export interface OfflineSavedLyric {
  id?: string;
  lyricId: string;
  songId?: string;
  title: string;
  artistName: string;
  albumTitle?: string;
  language?: string;
  lyricsText: string;
  syncedLines?: LyricLine[];
  copyAllowed: boolean;
  savedAt: string;
  sizeBytes: number;
}

export interface OfflineAdminDraft {
  id: string;
  collection:
    | 'songs'
    | 'albums'
    | 'artists'
    | 'lyrics'
    | 'videos'
    | 'movies'
    | 'music_categories'
    | 'books'
    | 'audiobooks'
    | 'podcasts'
    | 'series';
  action?: 'create' | 'update' | 'delete';
  title: string;
  payload: Record<string, unknown>;
  statusLabel: 'WAITING FOR INTERNET' | 'SYNCHRONIZING' | 'SYNC FAILED' | 'UPLOAD COMPLETE';
  error?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface OfflineAdminUploadItem {
  id: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  targetCollection?: string;
  targetField?: 'media' | 'artwork';
  draftId?: string;
  status: 'waiting_for_internet' | 'uploading' | 'completed' | 'failed';
  error?: string;
  createdAt: string;
}
