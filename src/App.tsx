import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, onIdTokenChanged, signOut } from 'firebase/auth';
import {
  Bell,
  BookOpen,
  Cloud,
  CloudOff,
  Download,
  Film,
  HardDrive,
  Home,
  Keyboard,
  Library,
  Mic,
  Music,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  Search,
  Shield,
  User as UserIcon,
  WifiOff,
  Wrench,
  X,
} from 'lucide-react';
import { AdminDashboardView } from './components/AdminDashboardView.tsx';
import { DownloadsView } from './components/DownloadsView.tsx';
import { HomeView } from './components/HomeView.tsx';
import { LibraryView } from './components/LibraryView.tsx';
import {
  BookReaderModal,
  PersistentAudioEngine,
  VideoPlayerModal,
} from './components/MediaPlayers.tsx';
import { MoviesView } from './components/MoviesView.tsx';
import { MusicView } from './components/MusicView.tsx';
import { OfflineAndSyncView } from './components/OfflineAndSyncView.tsx';
import { ProfileAndSettingsView } from './components/ProfileAndSettingsView.tsx';
import { OfflineIndicator, PWAInstallButton } from './components/PWAControls.tsx';
import { ReadingArchiveView } from './components/ReadingArchiveView.tsx';
import { SafeImage } from './components/SafeImage.tsx';
import { AuthView, SplashScreen } from './components/SplashAndAuth.tsx';
import { VoiceSearchModal } from './components/VoiceSearchModal.tsx';
import {
  BRAND_IMAGES,
  INITIAL_AD_SETTINGS,
  INITIAL_APP_PAGES,
  INITIAL_APP_SETTINGS,
  INITIAL_UI_CONFIGS,
} from './data/initialStore.ts';
import { auth, testConnection } from './firebase.ts';
import { useOnlineStatus } from './hooks/usePWAInstall.ts';
import { syncFirebaseUserProfileToFirestore } from './services/firestoreSync.ts';
import { evaluateDownloadNetwork, recordNetworkBytes } from './services/networkMonitor.ts';
import {
  clearEncryptedAdminVault,
  clearUserLocalData,
  deleteDownloadedMediaBlob,
  deleteOfflineLyric,
  enqueueSyncOp,
  getDownloadedMediaBlob,
  listDownloadedMediaBlobs,
  listOfflineLyrics,
  listSyncOps,
  loadUserSnapshot,
  makeMediaBlobKey,
  saveDownloadedMediaBlob,
  saveEncryptedAdminVault,
  saveOfflineLyric,
  saveUserSnapshot,
  unlockEncryptedAdminVault,
} from './services/offlineStorage.ts';
import {
  resolveSyncConflict,
  runHybridSyncBatch,
  syncOfflineAdminVaultQueue,
} from './services/syncEngine.ts';
import { fetchWithRetry, parseJsonSafe } from './utils/api.ts';
import type {
  ActiveAudioTrack,
  AdSettings,
  AdvertisementItem,
  Album,
  AppPage,
  AppSettings,
  Artist,
  Audiobook,
  BannerItem,
  Book,
  DeviceMediaItem,
  DownloadItem,
  DownloadNetworkPreference,
  Episode,
  FavoriteItem,
  ListeningHistoryItem,
  LyricItem,
  Movie,
  MovieCategory,
  MusicCategory,
  NotificationItem,
  OfflineAdminDraft,
  OfflineSavedLyric,
  OperatingMode,
  Playlist,
  PlaylistItem,
  Podcast,
  PodcastEpisode,
  ReadingProgressItem,
  Season,
  Series,
  Song,
  SyncOperationRecord,
  SyncStatusLabel,
  UiConfiguration,
  UserAccount,
  UserProfile,
  UserSettings,
  VideoItem,
  VoiceRecording,
  WatchHistoryItem,
} from './types.ts';

interface SearchResultPayload {
  songs: Song[];
  artists: Artist[];
  albums: Album[];
  lyrics?: LyricItem[];
  videos?: VideoItem[];
  movies: Movie[];
  series: Series[];
  books: Book[];
  audiobooks: Audiobook[];
  podcasts: Podcast[];
}

interface PendingDownloadRequest {
  mediaId: string;
  mediaType: DownloadItem['mediaType'];
  title: string;
  subtitle: string;
  artworkUrl: string;
  quality?: string;
  estimatedBytes?: number;
}

const LAST_UID_KEY = 'pamz_last_user_uid';

const DEFAULT_USER_SETTINGS: UserSettings = {
  userId: 'guest',
  theme: 'dark',
  audioQuality: 'high',
  videoQuality: '720p',
  downloadQuality: 'high',
  wifiOnlyDownloads: true,
  downloadNetworkMode: 'wifi_only',
  operatingMode: 'automatic',
  autoplay: true,
  backgroundPlayback: true,
  playbackSpeed: 1,
  subtitlesEnabled: true,
  textScale: 'md',
  language: 'en',
  notificationsEnabled: true,
  audioOutput: 'speaker',
  twoFactorEnabled: false,
  updatedAt: new Date().toISOString(),
};

export default function App() {
  const isNavigatorOnline = useOnlineStatus();

  // Launch & Auth state (tokens held in memory only)
  const [booting, setBooting] = useState(true);
  const [bootError, setBootError] = useState<string | null>(null);
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [isGuest, setIsGuest] = useState(false);
  const [requiresAuth, setRequiresAuth] = useState(false);
  const [showAuthScreen, setShowAuthScreen] = useState(false);

  // Core catalog & CMS state
  const [user, setUser] = useState<UserAccount | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [userSettings, setUserSettings] = useState<UserSettings>(DEFAULT_USER_SETTINGS);
  const [appSettings, setAppSettings] = useState<AppSettings>(INITIAL_APP_SETTINGS);
  const [adSettings, setAdSettings] = useState<AdSettings>(INITIAL_AD_SETTINGS);
  const [adConsentAck, setAdConsentAck] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('pamz_ad_consent') === '1';
    } catch {
      return false;
    }
  });
  const [personalizedAdsOptOut, setPersonalizedAdsOptOut] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('pamz_ads_opt_out') === '1';
    } catch {
      return false;
    }
  });
  const [uiConfig, setUiConfig] = useState<UiConfiguration>(INITIAL_UI_CONFIGS[0]);
  const syncRevisionRef = useRef<string>('');
  const analyticsSessionKeyRef = useRef<string>(
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `sess_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
  );

  const [banners, setBanners] = useState<BannerItem[]>([]);
  const [pages, setPages] = useState<AppPage[]>(INITIAL_APP_PAGES);
  const [ads, setAds] = useState<AdvertisementItem[]>([]);
  const [artists, setArtists] = useState<Artist[]>([]);
  const [musicCategories, setMusicCategories] = useState<MusicCategory[]>([]);
  const [albums, setAlbums] = useState<Album[]>([]);
  const [songs, setSongs] = useState<Song[]>([]);
  const [lyrics, setLyrics] = useState<LyricItem[]>([]);
  const [videos, setVideos] = useState<VideoItem[]>([]);
  const [movieCategories, setMovieCategories] = useState<MovieCategory[]>([]);
  const [movies, setMovies] = useState<Movie[]>([]);
  const [series, setSeries] = useState<Series[]>([]);
  const [seasons, setSeasons] = useState<Season[]>([]);
  const [episodes, setEpisodes] = useState<Episode[]>([]);
  const [books, setBooks] = useState<Book[]>([]);
  const [audiobooks, setAudiobooks] = useState<Audiobook[]>([]);
  const [podcasts, setPodcasts] = useState<Podcast[]>([]);
  const [podcastEpisodes, setPodcastEpisodes] = useState<PodcastEpisode[]>([]);

  // User state
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [playlistItems, setPlaylistItems] = useState<PlaylistItem[]>([]);
  const [favorites, setFavorites] = useState<FavoriteItem[]>([]);
  const [downloads, setDownloads] = useState<DownloadItem[]>([]);
  const [watchHistory, setWatchHistory] = useState<WatchHistoryItem[]>([]);
  const [listeningHistory, setListeningHistory] = useState<ListeningHistoryItem[]>([]);
  const [readingProgress, setReadingProgress] = useState<ReadingProgressItem[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);

  // Hybrid Offline & Sync State
  const [offlineLyrics, setOfflineLyrics] = useState<OfflineSavedLyric[]>([]);
  const [offlineAdminDrafts, setOfflineAdminDrafts] = useState<OfflineAdminDraft[]>([]);
  const [offlineAdminUnlocked, setOfflineAdminUnlocked] = useState(false);
  const [syncStatusLabel, setSyncStatusLabel] = useState<SyncStatusLabel>('AUTOMATIC MODE');
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [cellularPrompt, setCellularPrompt] = useState<{
    req: PendingDownloadRequest;
  } | null>(null);

  // Navigation & Overlays
  const [activeTab, setActiveTab] = useState<string>('home');
  const [initialSelectedSeries, setInitialSelectedSeries] = useState<Series | null>(null);
  const [showAdminCms, setShowAdminCms] = useState(false);
  const [showSearchModal, setShowSearchModal] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SearchResultPayload | null>(null);
  const [searching, setSearching] = useState(false);
  const [showVoiceModal, setShowVoiceModal] = useState(false);
  const [voiceNotes, setVoiceNotes] = useState<VoiceRecording[]>([]);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [desktopSidebarCollapsed, setDesktopSidebarCollapsed] = useState(false);
  const [showShortcutsModal, setShowShortcutsModal] = useState(false);

  // Playback State
  const [activeTrack, setActiveTrack] = useState<ActiveAudioTrack | null>(null);
  const [audioQueue, setAudioQueue] = useState<ActiveAudioTrack[]>([]);
  const [isAudioPlaying, setIsAudioPlaying] = useState(false);
  const [activeAudioTimeSec, setActiveAudioTimeSec] = useState(0);
  const [shuffle, setShuffle] = useState(false);
  const [repeatMode, setRepeatMode] = useState<'off' | 'all' | 'one'>('off');

  const [activeVideo, setActiveVideo] = useState<{
    id: string;
    mediaType: 'movie' | 'video' | 'episode' | 'device_video';
    title: string;
    subtitle: string;
    streamUrl: string;
    captionsUrl?: string;
    downloadAllowed?: boolean;
    initialPositionSec?: number;
    seriesEpisodes?: Episode[];
  } | null>(null);

  const [activeBook, setActiveBook] = useState<Book | null>(null);

  // Device Media & Offline Binary Blob Cache
  const [deviceAudio, setDeviceAudio] = useState<DeviceMediaItem[]>([]);
  const [deviceVideos, setDeviceVideos] = useState<DeviceMediaItem[]>([]);
  const [devicePermissionNote, setDevicePermissionNote] = useState<string | null>(null);
  const [offlineBlobUrls, setOfflineBlobUrls] = useState<Record<string, string>>({});
  const downloadControllersRef = useRef<Record<string, AbortController>>({});
  const syncInFlightRef = useRef(false);

  const operatingMode: OperatingMode = userSettings.operatingMode || 'automatic';
  const effectiveOffline = operatingMode === 'offline' || !isNavigatorOnline;
  const downloadNetworkMode: DownloadNetworkPreference =
    userSettings.downloadNetworkMode || (userSettings.wifiOnlyDownloads ? 'wifi_only' : 'any');

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    window.setTimeout(() => setToastMessage(null), 3500);
  }, []);

  const refreshSavedLyrics = useCallback(async () => {
    const saved = await listOfflineLyrics();
    setOfflineLyrics(saved);
  }, []);

  const refreshVaultBlobs = useCallback(async (dlList?: DownloadItem[]) => {
    const blobs = await listDownloadedMediaBlobs();
    if (blobs.length === 0) return;
    setOfflineBlobUrls((prev) => {
      const next = { ...prev };
      blobs.forEach((rec) => {
        const key = makeMediaBlobKey(rec.mediaType, rec.mediaId);
        if (!next[key]) {
          next[key] = URL.createObjectURL(rec.blob);
        }
        const matchedDl = dlList?.find(
          (d) => d.mediaId === rec.mediaId && d.mediaType === rec.mediaType
        );
        if (matchedDl && !next[matchedDl.id]) {
          next[matchedDl.id] = next[key];
        }
      });
      return next;
    });
  }, []);

  const applyOfflineSnapshot = useCallback(
    async (preferredUid?: string | null): Promise<boolean> => {
      const uidHint =
        preferredUid ||
        (() => {
          try {
            return window.localStorage.getItem(LAST_UID_KEY);
          } catch {
            return null;
          }
        })();
      const snap = (uidHint ? await loadUserSnapshot(uidHint) : null) || (await loadUserSnapshot('guest'));
      if (!snap || !snap.catalog) return false;

      const cat = snap.catalog as Record<string, unknown>;
      if (cat.appSettings) setAppSettings(cat.appSettings as AppSettings);
      if (cat.adSettings) setAdSettings(cat.adSettings as AdSettings);
      if (cat.uiConfig) setUiConfig(cat.uiConfig as UiConfiguration);
      if (Array.isArray(cat.banners)) setBanners(cat.banners as BannerItem[]);
      if (Array.isArray(cat.pages)) setPages(cat.pages as AppPage[]);
      if (Array.isArray(cat.ads)) setAds(cat.ads as AdvertisementItem[]);
      if (Array.isArray(cat.artists)) setArtists(cat.artists as Artist[]);
      if (Array.isArray(cat.musicCategories)) setMusicCategories(cat.musicCategories as MusicCategory[]);
      if (Array.isArray(cat.albums)) setAlbums(cat.albums as Album[]);
      if (Array.isArray(cat.songs)) setSongs(cat.songs as Song[]);
      if (Array.isArray(cat.lyrics)) setLyrics(cat.lyrics as LyricItem[]);
      if (Array.isArray(cat.videos)) setVideos(cat.videos as VideoItem[]);
      if (Array.isArray(cat.movieCategories)) setMovieCategories(cat.movieCategories as MovieCategory[]);
      if (Array.isArray(cat.movies)) setMovies(cat.movies as Movie[]);
      if (Array.isArray(cat.series)) setSeries(cat.series as Series[]);
      if (Array.isArray(cat.seasons)) setSeasons(cat.seasons as Season[]);
      if (Array.isArray(cat.episodes)) setEpisodes(cat.episodes as Episode[]);
      if (Array.isArray(cat.books)) setBooks(cat.books as Book[]);
      if (Array.isArray(cat.audiobooks)) setAudiobooks(cat.audiobooks as Audiobook[]);
      if (Array.isArray(cat.podcasts)) setPodcasts(cat.podcasts as Podcast[]);
      if (Array.isArray(cat.podcastEpisodes)) setPodcastEpisodes(cat.podcastEpisodes as PodcastEpisode[]);

      if (cat.user) setUser(cat.user as UserAccount);
      else if (!user) setIsGuest(true);

      if (snap.userProfile) setProfile(snap.userProfile as UserProfile);
      if (snap.userSettings) setUserSettings(snap.userSettings as UserSettings);
      if (Array.isArray(snap.playlists)) setPlaylists(snap.playlists as Playlist[]);
      if (Array.isArray(snap.playlistItems)) setPlaylistItems(snap.playlistItems as PlaylistItem[]);
      if (Array.isArray(snap.favorites)) setFavorites(snap.favorites as FavoriteItem[]);
      if (Array.isArray(snap.downloads)) {
        const dlArr = snap.downloads as DownloadItem[];
        setDownloads(dlArr);
        await refreshVaultBlobs(dlArr);
      }
      if (Array.isArray(snap.watchHistory)) setWatchHistory(snap.watchHistory as WatchHistoryItem[]);
      if (Array.isArray(snap.listeningHistory)) setListeningHistory(snap.listeningHistory as ListeningHistoryItem[]);
      if (Array.isArray(snap.readingProgress)) setReadingProgress(snap.readingProgress as ReadingProgressItem[]);
      if (Array.isArray(snap.notifications)) setNotifications(snap.notifications as NotificationItem[]);

      const restoredUid = (cat.user as UserAccount | undefined)?.uid || uidHint;
      if (restoredUid) {
        const vault = await unlockEncryptedAdminVault(restoredUid);
        if (vault) {
          setOfflineAdminUnlocked(true);
          setOfflineAdminDrafts(vault.drafts || []);
        }
      }

      setRequiresAuth(false);
      await refreshSavedLyrics();
      setLastSyncedAt(snap.updatedAt);
      setSyncStatusLabel(navigator.onLine ? 'OFFLINE' : 'WAITING FOR INTERNET');
      return true;
    },
    [refreshSavedLyrics, refreshVaultBlobs, user]
  );

  const refreshEncryptedAdminVault = useCallback(
    async (token: string, authedUser: UserAccount) => {
      if (authedUser.role === 'user') return;
      try {
        const resp = await fetch('/api/admin/overview?range=30d', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!resp.ok) return;
        const overviewData = await resp.json();
        const existing = await unlockEncryptedAdminVault(authedUser.uid);
        await saveEncryptedAdminVault({
          userUid: authedUser.uid,
          userEmail: authedUser.email,
          role: authedUser.role,
          expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
          overview: overviewData,
          drafts: existing?.drafts || [],
          uploads: existing?.uploads || [],
          savedAt: new Date().toISOString(),
        });
        setOfflineAdminUnlocked(true);
        setOfflineAdminDrafts(existing?.drafts || []);
      } catch {
        // Non-fatal offline vault refresh error
      }
    },
    []
  );

  const fetchBootstrap = useCallback(
    async (tokenOverride?: string | null, countryOverride?: string) => {
      const token = tokenOverride !== undefined ? tokenOverride : authToken;
      const headers: Record<string, string> = {};
      if (token) headers.Authorization = `Bearer ${token}`;

      const country = countryOverride || profile?.country || 'GLOBAL';
      const resp = await fetchWithRetry(
        `/api/bootstrap?country=${encodeURIComponent(country)}`,
        { headers },
        { retries: 3, timeoutMs: 15000 }
      );
      const parsed = await parseJsonSafe<Record<string, any>>(resp);
      await recordNetworkBytes('download', new TextEncoder().encode(parsed.rawText).length);
      if (!resp.ok || !parsed.ok || !parsed.data) {
        const msg =
          (parsed.data && typeof parsed.data.error === 'string' && parsed.data.error) ||
          parsed.errorMessage ||
          `Server returned ${resp.status} while loading configuration.`;
        throw new Error(msg);
      }
      const data = parsed.data;

      if (data.syncRevision) syncRevisionRef.current = data.syncRevision;
      if (data.appSettings) setAppSettings(data.appSettings);
      if (data.adSettings) setAdSettings(data.adSettings);
      if (data.uiConfig) setUiConfig(data.uiConfig);
      setRequiresAuth(Boolean(data.requiresAuth));

      if (!data.requiresAuth) {
        setUser(data.user || null);
        setProfile(data.profile || null);
        if (data.userSettings) setUserSettings(data.userSettings);
        setBanners(data.banners || []);
        setPages(data.pages || INITIAL_APP_PAGES);
        setAds(data.ads || []);
        setArtists(data.artists || []);
        setMusicCategories(data.musicCategories || []);
        setAlbums(data.albums || []);
        setSongs(data.songs || []);
        setLyrics(data.lyrics || []);
        setVideos(data.videos || []);
        setMovieCategories(data.movieCategories || []);
        setMovies(data.movies || []);
        setSeries(data.series || []);
        setSeasons(data.seasons || []);
        setEpisodes(data.episodes || []);
        setBooks(data.books || []);
        setAudiobooks(data.audiobooks || []);
        setPodcasts(data.podcasts || []);
        setPodcastEpisodes(data.podcastEpisodes || []);
        setPlaylists(data.playlists || []);
        setPlaylistItems(data.playlistItems || []);
        setFavorites(data.favorites || []);
        const dls: DownloadItem[] = data.downloads || [];
        setDownloads(dls);
        setWatchHistory(data.watchHistory || []);
        setListeningHistory(data.listeningHistory || []);
        setReadingProgress(data.readingProgress || []);
        setNotifications(data.notifications || []);

        const snapKey = data.user?.uid || 'guest';
        if (data.user?.uid) {
          try {
            window.localStorage.setItem(LAST_UID_KEY, data.user.uid);
          } catch {
            // ignore storage errors
          }
        }
        await saveUserSnapshot({
          key: snapKey,
          catalog: {
            appSettings: data.appSettings,
            adSettings: data.adSettings,
            uiConfig: data.uiConfig,
            user: data.user,
            banners: data.banners || [],
            pages: data.pages || INITIAL_APP_PAGES,
            ads: data.ads || [],
            artists: data.artists || [],
            musicCategories: data.musicCategories || [],
            albums: data.albums || [],
            songs: data.songs || [],
            lyrics: data.lyrics || [],
            videos: data.videos || [],
            movieCategories: data.movieCategories || [],
            movies: data.movies || [],
            series: data.series || [],
            seasons: data.seasons || [],
            episodes: data.episodes || [],
            books: data.books || [],
            audiobooks: data.audiobooks || [],
            podcasts: data.podcasts || [],
            podcastEpisodes: data.podcastEpisodes || [],
          },
          userProfile: data.profile,
          userSettings: data.userSettings,
          favorites: data.favorites || [],
          playlists: data.playlists || [],
          playlistItems: data.playlistItems || [],
          downloads: dls,
          watchHistory: data.watchHistory || [],
          listeningHistory: data.listeningHistory || [],
          readingProgress: data.readingProgress || [],
          notifications: data.notifications || [],
          updatedAt: new Date().toISOString(),
        });

        await refreshVaultBlobs(dls);
        await refreshSavedLyrics();
        setLastSyncedAt(new Date().toISOString());

        if (data.user && data.user.role !== 'user' && token) {
          refreshEncryptedAdminVault(token, data.user);
        }
      }
      return data;
    },
    [authToken, profile?.country, refreshEncryptedAdminVault, refreshSavedLyrics, refreshVaultBlobs]
  );

  const runStartupSequence = useCallback(async () => {
    setBootError(null);
    setBooting(true);
    await refreshSavedLyrics();
    await refreshVaultBlobs();

    // Non-blocking Firestore connectivity check (never brick Express catalog if Firestore WebChannel lags)
    void testConnection().catch(() => false);

    try {
      await fetchBootstrap(null);
      window.setTimeout(() => setBooting(false), 350);
    } catch (err) {
      const hasOfflineSnap = await applyOfflineSnapshot();
      if (hasOfflineSnap) {
        window.setTimeout(() => {
          setBooting(false);
          showToast('Server temporarily unreachable — opened your cached Offline Vault.');
        }, 300);
        return;
      }
      setBootError(
        err instanceof Error
          ? err.message
          : 'Unable to reach PAMZ servers. Check your internet connection or wait a few seconds for server wake-up and retry.'
      );
    }
  }, [applyOfflineSnapshot, fetchBootstrap, refreshSavedLyrics, refreshVaultBlobs, showToast]);

  useEffect(() => {
    runStartupSequence();
  }, []);

  // Update visible sync status badge whenever online state or mode shifts
  useEffect(() => {
    if (syncInFlightRef.current) return;
    if (operatingMode === 'offline') {
      setSyncStatusLabel('OFFLINE');
    } else if (!isNavigatorOnline) {
      setSyncStatusLabel('WAITING FOR INTERNET');
    } else if (operatingMode === 'online') {
      setSyncStatusLabel('ONLINE');
    } else {
      setSyncStatusLabel('AUTOMATIC MODE');
    }
  }, [operatingMode, isNavigatorOnline]);

  // Restore & refresh Firebase Google Sign-In session automatically on launch and token renewal
  useEffect(() => {
    const syncFbSession = async (fbUser: import('firebase/auth').User | null, forceRefresh = false) => {
      if (!fbUser || !navigator.onLine) return;
      try {
        const idToken = await fbUser.getIdToken(forceRefresh);
        if (!forceRefresh && authToken === idToken) return;
        const resp = await fetchWithRetry(
          '/api/auth/firebase-sync',
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
          },
          { retries: 2, timeoutMs: 12000 }
        );
        const parsed = await parseJsonSafe<{ user?: UserAccount }>(resp);
        if (resp.ok && parsed.data?.user) {
          setAuthToken(idToken);
          setIsGuest(false);
          setShowAuthScreen(false);
          const bootstrapData = await fetchBootstrap(idToken);
          const syncedUser = bootstrapData?.user || parsed.data.user;
          if (syncedUser) {
            syncFirebaseUserProfileToFirestore(
              syncedUser,
              bootstrapData?.profile || null,
              bootstrapData?.userSettings || null
            ).catch(() => {});
          }
        }
      } catch {
        // ignore cleanly if offline or server waking up
      }
    };

    const unsubAuth = onAuthStateChanged(auth, (fbUser) => {
      if (fbUser && !authToken) {
        void syncFbSession(fbUser, false);
      }
    });
    const unsubToken = onIdTokenChanged(auth, (fbUser) => {
      if (fbUser && authToken) {
        void syncFbSession(fbUser, false);
      }
    });
    return () => {
      unsubAuth();
      unsubToken();
    };
  }, [authToken, fetchBootstrap]);

  // Trigger Hybrid Cloud <-> Device Sync when returning online (without interrupting playback)
  const triggerSyncNow = useCallback(async () => {
    if (syncInFlightRef.current) return;
    if (!isNavigatorOnline || operatingMode === 'offline') {
      setSyncStatusLabel(operatingMode === 'offline' ? 'OFFLINE' : 'WAITING FOR INTERNET');
      return;
    }
    if (!authToken || !user) {
      await fetchBootstrap(null).catch(() => {});
      return;
    }

    syncInFlightRef.current = true;
    setSyncStatusLabel('SYNCHRONIZING');
    try {
      const summary = await runHybridSyncBatch(user.uid, authToken);
      let adminFailed = 0;
      let adminSynced = 0;
      if (user.role === 'admin' || user.role === 'editor') {
        const adminRes = await syncOfflineAdminVaultQueue(user.uid, authToken);
        adminFailed = adminRes.failed;
        adminSynced = adminRes.syncedDrafts + adminRes.syncedUploads;
        const refreshedVault = await unlockEncryptedAdminVault(user.uid);
        if (refreshedVault) setOfflineAdminDrafts(refreshedVault.drafts || []);
      }

      await fetchBootstrap(authToken);
      setLastSyncedAt(new Date().toISOString());

      if (summary.failed > 0 || adminFailed > 0) {
        setSyncStatusLabel('SYNC FAILED');
        showToast('Some offline changes failed to sync. Review Sync Center.');
      } else {
        setSyncStatusLabel(operatingMode === 'online' ? 'ONLINE' : 'AUTOMATIC MODE');
        if (summary.applied > 0 || adminSynced > 0) {
          showToast(
            `Synchronized ${summary.applied + adminSynced} queued offline item(s) cleanly.`
          );
        } else if (summary.conflicts > 0) {
          showToast(`${summary.conflicts} sync conflict(s) need your decision in Offline Vault.`);
        }
      }
    } catch {
      setSyncStatusLabel('SYNC FAILED');
    } finally {
      syncInFlightRef.current = false;
    }
  }, [authToken, fetchBootstrap, isNavigatorOnline, operatingMode, showToast, user]);

  useEffect(() => {
    if (!booting && isNavigatorOnline && operatingMode !== 'offline' && authToken && user) {
      triggerSyncNow();
    }
  }, [booting, isNavigatorOnline, operatingMode, authToken, user?.uid]);

  // Apply light/dark/system theme + accent color + text scale
  useEffect(() => {
    const applyTheme = () => {
      const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
      const isDark =
        userSettings.theme === 'dark' || (userSettings.theme === 'system' && prefersDark);
      document.documentElement.classList.toggle('dark', isDark);
    };
    applyTheme();
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', applyTheme);
    return () => mq.removeEventListener('change', applyTheme);
  }, [userSettings.theme]);

  useEffect(() => {
    if (uiConfig?.accentColor) {
      document.documentElement.style.setProperty('--pamz-accent', uiConfig.accentColor);
    }
    if (uiConfig?.primaryBgColor) {
      document.documentElement.style.setProperty('--pamz-bg', uiConfig.primaryBgColor);
    }
    if (uiConfig?.surfaceColor) {
      document.documentElement.style.setProperty('--pamz-surface', uiConfig.surfaceColor);
    }
    if (uiConfig?.fontDisplay) {
      document.documentElement.style.setProperty('--pamz-font-display', `'${uiConfig.fontDisplay}', Georgia, serif`);
    }
    if (uiConfig?.fontBody) {
      document.documentElement.style.setProperty('--pamz-font-body', `'${uiConfig.fontBody}', system-ui, sans-serif`);
    }
    if (uiConfig?.iconUrl) {
      const iconEl = document.querySelector("link[rel='icon']") as HTMLLinkElement | null;
      if (iconEl) iconEl.href = uiConfig.iconUrl;
    }
    if (uiConfig?.navLayout === 'compact_sidebar') {
      setDesktopSidebarCollapsed(true);
    }
    if (uiConfig?.appName) {
      document.title = uiConfig.appName;
    }
  }, [uiConfig]);

  // Real-time CMS synchronization polling across clients (paused when effectiveOffline)
  useEffect(() => {
    if (booting || effectiveOffline) return;
    const interval = window.setInterval(async () => {
      try {
        const resp = await fetch('/api/sync/status');
        if (!resp.ok) return;
        const data = await resp.json();
        if (data.syncRevision && syncRevisionRef.current && data.syncRevision !== syncRevisionRef.current) {
          syncRevisionRef.current = data.syncRevision;
          await fetchBootstrap();
        }
      } catch {
        // silent background sync retry
      }
    }, 20000);
    return () => window.clearInterval(interval);
  }, [booting, effectiveOffline, fetchBootstrap]);

  // Universal Search effect (falls back cleanly to cached catalog offline!)
  useEffect(() => {
    if (!showSearchModal) return;
    const q = searchQuery.trim();
    if (!q) {
      setSearchResults(null);
      return;
    }
    if (effectiveOffline) {
      const ql = q.toLowerCase();
      setSearchResults({
        songs: songs.filter((s) => s.title.toLowerCase().includes(ql) || s.artistName.toLowerCase().includes(ql)),
        artists: artists.filter((a) => a.name.toLowerCase().includes(ql)),
        albums: albums.filter((a) => a.title.toLowerCase().includes(ql) || a.artistName.toLowerCase().includes(ql)),
        lyrics: lyrics.filter((l) => l.title.toLowerCase().includes(ql) || l.lyricsText.toLowerCase().includes(ql)),
        videos: videos.filter((v) => v.title.toLowerCase().includes(ql) || v.artistOrCreator.toLowerCase().includes(ql)),
        movies: movies.filter((m) => m.title.toLowerCase().includes(ql) || m.genre.toLowerCase().includes(ql)),
        series: series.filter((s) => s.title.toLowerCase().includes(ql)),
        books: books.filter((b) => b.title.toLowerCase().includes(ql) || b.author.toLowerCase().includes(ql)),
        audiobooks: audiobooks.filter((a) => a.title.toLowerCase().includes(ql) || a.author.toLowerCase().includes(ql)),
        podcasts: podcasts.filter((p) => p.title.toLowerCase().includes(ql) || p.host.toLowerCase().includes(ql)),
      });
      return;
    }

    const timer = window.setTimeout(async () => {
      setSearching(true);
      try {
        const headers: Record<string, string> = {};
        if (authToken) headers.Authorization = `Bearer ${authToken}`;
        const resp = await fetch(`/api/search?q=${encodeURIComponent(q)}`, { headers });
        if (resp.ok) {
          setSearchResults(await resp.json());
        }
      } finally {
        setSearching(false);
      }
    }, 220);
    return () => window.clearTimeout(timer);
  }, [
    albums,
    artists,
    audiobooks,
    authToken,
    books,
    effectiveOffline,
    lyrics,
    movies,
    podcasts,
    searchQuery,
    series,
    showSearchModal,
    songs,
    videos,
  ]);

  const trackEvent = useCallback(
    (
      type: 'song_play' | 'movie_view' | 'video_view' | 'ad_impression' | 'ad_click',
      id: string,
      extra?: { playbackId?: string; positionSec?: number; durationSec?: number }
    ) => {
      if (showAdminCms || effectiveOffline) return; // Never count admin previews or fake offline hits
      const body =
        type === 'ad_impression' || type === 'ad_click'
          ? { type, adId: id, sessionKey: analyticsSessionKeyRef.current }
          : {
              type,
              mediaId: id,
              sessionKey: analyticsSessionKeyRef.current,
              playbackId: extra?.playbackId,
              positionSec: extra?.positionSec,
              durationSec: extra?.durationSec,
            };
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (authToken) headers.Authorization = `Bearer ${authToken}`;
      fetch('/api/analytics/event', {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
      }).catch(() => {});
    },
    [authToken, effectiveOffline, showAdminCms]
  );

  // Audio playback controls (prefers cached offline Blob URL whenever available to save bandwidth)
  const resolveOfflineAudioTrack = useCallback(
    (track: ActiveAudioTrack): ActiveAudioTrack => {
      const key = makeMediaBlobKey(track.mediaType, track.id);
      const localUrl = offlineBlobUrls[key];
      if (localUrl) {
        return { ...track, streamUrl: localUrl };
      }
      return track;
    },
    [offlineBlobUrls]
  );

  const handlePlayAudioTrack = useCallback(
    (track: ActiveAudioTrack, queue?: ActiveAudioTrack[]) => {
      const resolvedTrack = resolveOfflineAudioTrack(track);
      const resolvedQueue = (queue && queue.length > 0 ? queue : [track]).map(resolveOfflineAudioTrack);
      setActiveTrack(resolvedTrack);
      setAudioQueue(resolvedQueue);
      setActiveAudioTimeSec(0);
      setIsAudioPlaying(true);

      if (
        (track.mediaType === 'song' ||
          track.mediaType === 'audiobook' ||
          track.mediaType === 'podcast_episode') &&
        user
      ) {
        if (effectiveOffline || !authToken) {
          enqueueSyncOp({
            operationId: `op_lh_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            userId: user.uid,
            entityType: 'history',
            entityId: track.id,
            action: 'upsert',
            payload: {
              historyType: 'listen',
              mediaType: track.mediaType,
              positionSec: 0,
              durationSec: track.durationSec,
            },
            localUpdatedAt: new Date().toISOString(),
            status: 'pending',
            retries: 0,
            createdAt: new Date().toISOString(),
          }).catch(() => {});
        } else {
          fetch('/api/user/history/listen', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${authToken}`,
            },
            body: JSON.stringify({
              mediaId: track.id,
              mediaType: track.mediaType,
              positionSec: 0,
              durationSec: track.durationSec,
            }),
          }).catch(() => {});
        }
      }
    },
    [authToken, effectiveOffline, resolveOfflineAudioTrack, user]
  );

  const handleNextTrack = useCallback(() => {
    if (!activeTrack || audioQueue.length === 0) return;
    if (shuffle && audioQueue.length > 1) {
      const pool = audioQueue.filter((t) => t.id !== activeTrack.id);
      const next = pool[Math.floor(Math.random() * pool.length)];
      if (next) handlePlayAudioTrack(next, audioQueue);
      return;
    }
    const idx = audioQueue.findIndex((t) => t.id === activeTrack.id);
    if (idx < audioQueue.length - 1) {
      handlePlayAudioTrack(audioQueue[idx + 1], audioQueue);
    } else if (repeatMode === 'all') {
      handlePlayAudioTrack(audioQueue[0], audioQueue);
    } else {
      setIsAudioPlaying(false);
    }
  }, [activeTrack, audioQueue, shuffle, repeatMode, handlePlayAudioTrack]);

  const handlePrevTrack = useCallback(() => {
    if (!activeTrack || audioQueue.length === 0) return;
    const idx = audioQueue.findIndex((t) => t.id === activeTrack.id);
    const prevIdx = idx > 0 ? idx - 1 : audioQueue.length - 1;
    handlePlayAudioTrack(audioQueue[prevIdx], audioQueue);
  }, [activeTrack, audioQueue, handlePlayAudioTrack]);

  // Video & Movie playback controls (prefer locally downloaded Blob when available to save bandwidth)
  const handlePlayMovie = useCallback(
    (movie: Movie, trailer = false) => {
      setIsAudioPlaying(false);
      const saved = watchHistory.find((w) => w.mediaId === movie.id);
      const offlineUrl = !trailer ? offlineBlobUrls[makeMediaBlobKey('movie', movie.id)] : undefined;
      setActiveVideo({
        id: movie.id,
        mediaType: 'movie',
        title: trailer ? `${movie.title} — Official Trailer` : movie.title,
        subtitle: `${movie.genre} · ${movie.releaseYear}`,
        streamUrl: offlineUrl || (trailer && movie.trailerUrl ? movie.trailerUrl : movie.streamUrl),
        captionsUrl: movie.captionsUrl,
        downloadAllowed: movie.downloadAllowed,
        initialPositionSec: trailer ? 0 : saved?.positionSec || 0,
      });
    },
    [offlineBlobUrls, watchHistory]
  );

  const handlePlayVideoItem = useCallback(
    (vid: VideoItem) => {
      setIsAudioPlaying(false);
      const saved = watchHistory.find((w) => w.mediaId === vid.id);
      const offlineUrl = offlineBlobUrls[makeMediaBlobKey('video', vid.id)];
      setActiveVideo({
        id: vid.id,
        mediaType: 'video',
        title: vid.title,
        subtitle: `${vid.artistOrCreator} · ${vid.category.replace('_', ' ')}`,
        streamUrl: offlineUrl || vid.streamUrl,
        captionsUrl: vid.captionsUrl,
        downloadAllowed: vid.downloadAllowed,
        initialPositionSec: saved?.positionSec || 0,
      });
    },
    [offlineBlobUrls, watchHistory]
  );

  const handlePlayEpisode = useCallback(
    (ep: Episode, allEps?: Episode[]) => {
      setIsAudioPlaying(false);
      const saved = watchHistory.find((w) => w.mediaId === ep.id);
      const offlineUrl = offlineBlobUrls[makeMediaBlobKey('episode', ep.id)];
      setActiveVideo({
        id: ep.id,
        mediaType: 'episode',
        title: `E${ep.episodeNumber}. ${ep.title}`,
        subtitle: ep.description,
        streamUrl: offlineUrl || ep.streamUrl,
        captionsUrl: ep.captionsUrl,
        downloadAllowed: ep.downloadAllowed,
        initialPositionSec: saved?.positionSec || 0,
        seriesEpisodes: allEps || episodes.filter((x) => x.seasonId === ep.seasonId),
      });
    },
    [episodes, offlineBlobUrls, watchHistory]
  );

  // Real binary stream download manager with IndexedDB persistence & Data Telemetry
  const startBinaryStream = useCallback(
    async (dlItem: DownloadItem) => {
      const controller = new AbortController();
      downloadControllersRef.current[dlItem.id] = controller;

      try {
        // Check if already cached inside IndexedDB vault
        const cached = await getDownloadedMediaBlob(dlItem.mediaType, dlItem.mediaId);
        if (cached) {
          const blobUrl = URL.createObjectURL(cached.blob);
          const key = makeMediaBlobKey(dlItem.mediaType, dlItem.mediaId);
          setOfflineBlobUrls((prev) => ({ ...prev, [dlItem.id]: blobUrl, [key]: blobUrl }));
          setDownloads((prev) =>
            prev.map((d) =>
              d.id === dlItem.id
                ? { ...d, status: 'completed', progressPct: 100, sizeBytes: cached.sizeBytes }
                : d
            )
          );
          return;
        }

        let resp = await fetch(dlItem.fileUrl, { signal: controller.signal });
        if (resp.status === 401 && !effectiveOffline && authToken) {
          const refreshResp = await fetch(`/api/user/downloads/${dlItem.id}/refresh`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${authToken}` },
            signal: controller.signal,
          });
          if (refreshResp.ok) {
            const { download: refreshedItem } = await refreshResp.json();
            if (refreshedItem?.fileUrl) {
              setDownloads((prev) => prev.map((d) => (d.id === dlItem.id ? refreshedItem : d)));
              resp = await fetch(refreshedItem.fileUrl, { signal: controller.signal });
            }
          }
        }
        if (!resp.ok) throw new Error('Download stream unavailable.');

        const total = Number(resp.headers.get('Content-Length') || 0);
        const reader = resp.body?.getReader();
        const chunks: BlobPart[] = [];
        let received = 0;

        if (reader) {
          let lastUiTick = 0;
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value) {
              chunks.push(value);
              received += value.length;
              const now = Date.now();
              if (now - lastUiTick > 150) {
                lastUiTick = now;
                const pct = total > 0 ? Math.min(99, Math.round((received / total) * 100)) : 50;
                setDownloads((prev) =>
                  prev.map((d) =>
                    d.id === dlItem.id
                      ? { ...d, progressPct: pct, sizeBytes: received, status: 'downloading' }
                      : d
                  )
                );
              }
            }
          }
        } else {
          const buf = await resp.arrayBuffer();
          chunks.push(buf);
          received = buf.byteLength;
        }

        const mime = resp.headers.get('Content-Type') || 'application/octet-stream';
        const blob = new Blob(chunks, { type: mime });
        const finalSize = received || blob.size;
        await recordNetworkBytes('download', finalSize);

        await saveDownloadedMediaBlob({
          id: makeMediaBlobKey(dlItem.mediaType, dlItem.mediaId),
          mediaId: dlItem.mediaId,
          mediaType: dlItem.mediaType,
          title: dlItem.title,
          subtitle: dlItem.subtitle,
          artworkUrl: dlItem.artworkUrl,
          mimeType: mime,
          sizeBytes: finalSize,
          blob,
          updatedAt: new Date().toISOString(),
        });

        const blobUrl = URL.createObjectURL(blob);
        const key = makeMediaBlobKey(dlItem.mediaType, dlItem.mediaId);
        setOfflineBlobUrls((prev) => ({ ...prev, [dlItem.id]: blobUrl, [key]: blobUrl }));

        if (authToken) {
          const patchResp = await fetch(`/api/user/downloads/${dlItem.id}`, {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${authToken}`,
            },
            body: JSON.stringify({
              status: 'completed',
              progressPct: 100,
              sizeBytes: finalSize,
            }),
          });
          if (patchResp.ok) {
            const { download } = await patchResp.json();
            setDownloads((prev) => prev.map((d) => (d.id === dlItem.id ? download : d)));
            showToast(`${dlItem.title} saved for offline playback.`);
            return;
          }
        }
        setDownloads((prev) =>
          prev.map((d) =>
            d.id === dlItem.id
              ? { ...d, status: 'completed', progressPct: 100, sizeBytes: finalSize }
              : d
          )
        );
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
        setDownloads((prev) =>
          prev.map((d) => (d.id === dlItem.id ? { ...d, status: 'failed' } : d))
        );
        if (authToken) {
          fetch(`/api/user/downloads/${dlItem.id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
            body: JSON.stringify({ status: 'failed' }),
          }).catch(() => {});
        }
      } finally {
        delete downloadControllersRef.current[dlItem.id];
      }
    },
    [authToken, showToast]
  );

  const handleDownloadMedia = useCallback(
    async (item: PendingDownloadRequest, bypassCellularConfirm = false) => {
      if (!authToken && !user) {
        showToast('Sign in to save authorized media for offline use.');
        setShowAuthScreen(true);
        return;
      }
      if (!appSettings.downloadsEnabled) {
        showToast('Downloads are currently paused by the administrator.');
        return;
      }

      if (effectiveOffline) {
        // Queue download in local state tagged waiting for internet
        const queued: DownloadItem = {
          id: `dl_wait_${Date.now()}`,
          userId: user?.uid || 'guest',
          mediaId: item.mediaId,
          mediaType: item.mediaType,
          title: item.title,
          subtitle: item.subtitle,
          artworkUrl: item.artworkUrl,
          quality: item.quality || userSettings.downloadQuality,
          sizeBytes: 0,
          progressPct: 0,
          status: 'waiting_for_internet',
          fileUrl: '',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        setDownloads((prev) => {
          if (prev.some((d) => d.mediaId === item.mediaId && d.mediaType === item.mediaType)) return prev;
          return [queued, ...prev];
        });
        showToast(`${item.title} queued — WAITING FOR INTERNET.`);
        return;
      }

      const estimated =
        item.estimatedBytes ??
        (item.mediaType === 'movie' || item.mediaType === 'video' || item.mediaType === 'episode'
          ? 25 * 1024 * 1024
          : 4 * 1024 * 1024);

      const netEval = evaluateDownloadNetwork(downloadNetworkMode, estimated);
      if (!netEval.allowed) {
        showToast(netEval.reason || 'Blocked by Download Network settings.');
        return;
      }
      if (!bypassCellularConfirm && netEval.requiresCellularWarning) {
        setCellularPrompt({ req: { ...item, estimatedBytes: estimated } });
        return;
      }

      if (!authToken) {
        showToast('Sign in online to authorize cloud download links.');
        setShowAuthScreen(true);
        return;
      }

      const resp = await fetch('/api/user/downloads', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          mediaId: item.mediaId,
          mediaType: item.mediaType,
          title: item.title,
          subtitle: item.subtitle,
          artworkUrl: item.artworkUrl,
          quality: item.quality || userSettings.downloadQuality,
          sizeBytes: 0,
          progressPct: 5,
          status: 'downloading',
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        showToast(data.error || 'Could not queue download.');
        return;
      }
      if (data.duplicate) {
        showToast(`${item.title} is already in your Download Center.`);
        setActiveTab('downloads');
        return;
      }

      const created: DownloadItem = data.download;
      setDownloads((prev) => [created, ...prev]);
      showToast(`Downloading ${created.title}…`);
      startBinaryStream(created);
    },
    [
      appSettings.downloadsEnabled,
      authToken,
      downloadNetworkMode,
      effectiveOffline,
      showToast,
      startBinaryStream,
      user,
      userSettings.downloadQuality,
    ]
  );

  const handlePauseDownload = useCallback(
    (id: string) => {
      downloadControllersRef.current[id]?.abort();
      setDownloads((prev) => prev.map((d) => (d.id === id ? { ...d, status: 'paused' } : d)));
      if (authToken && !effectiveOffline) {
        fetch(`/api/user/downloads/${id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
          body: JSON.stringify({ status: 'paused' }),
        }).catch(() => {});
      }
    },
    [authToken, effectiveOffline]
  );

  const handleResumeDownload = useCallback(
    (item: DownloadItem) => {
      if (effectiveOffline) {
        showToast('Reconnect to the internet to resume downloading.');
        return;
      }
      if (!item.fileUrl && authToken) {
        handleDownloadMedia({
          mediaId: item.mediaId,
          mediaType: item.mediaType,
          title: item.title,
          subtitle: item.subtitle || '',
          artworkUrl: item.artworkUrl || '',
          quality: item.quality,
        });
        return;
      }
      setDownloads((prev) => prev.map((d) => (d.id === item.id ? { ...d, status: 'downloading' } : d)));
      startBinaryStream(item);
    },
    [authToken, effectiveOffline, handleDownloadMedia, showToast, startBinaryStream]
  );

  const handleCancelDownload = useCallback(
    (id: string) => {
      downloadControllersRef.current[id]?.abort();
      setDownloads((prev) => prev.map((d) => (d.id === id ? { ...d, status: 'cancelled' } : d)));
      if (authToken && !effectiveOffline) {
        fetch(`/api/user/downloads/${id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
          body: JSON.stringify({ status: 'cancelled' }),
        }).catch(() => {});
      }
    },
    [authToken, effectiveOffline]
  );

  const handleDeleteDownload = useCallback(
    (id: string) => {
      downloadControllersRef.current[id]?.abort();
      const targetDl = downloads.find((d) => d.id === id);
      if (targetDl) {
        const key = makeMediaBlobKey(targetDl.mediaType, targetDl.mediaId);
        deleteDownloadedMediaBlob(key).catch(() => {});
        if (offlineBlobUrls[key]) {
          URL.revokeObjectURL(offlineBlobUrls[key]);
        }
      }
      if (offlineBlobUrls[id]) {
        URL.revokeObjectURL(offlineBlobUrls[id]);
      }
      setOfflineBlobUrls((prev) => {
        const copy = { ...prev };
        delete copy[id];
        if (targetDl) delete copy[makeMediaBlobKey(targetDl.mediaType, targetDl.mediaId)];
        return copy;
      });
      setDownloads((prev) => prev.filter((d) => d.id !== id));
      if (authToken && !effectiveOffline && !id.startsWith('dl_wait_')) {
        fetch(`/api/user/downloads/${id}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${authToken}` },
        }).catch(() => {});
      }
    },
    [authToken, downloads, effectiveOffline, offlineBlobUrls]
  );

  // Device Media Scanner (Private local files only)
  const handleScanDeviceFiles = useCallback(
    (files: FileList | null, kind: 'audio' | 'video') => {
      if (!files || files.length === 0) {
        setDevicePermissionNote('No files were selected. Choose local audio/video files to play them privately.');
        return;
      }
      setDevicePermissionNote(null);
      const parsed: DeviceMediaItem[] = [];
      Array.from(files).forEach((file, index) => {
        const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath || '';
        const folder = rel.includes('/') ? rel.split('/').slice(0, -1).join('/') : 'Device Storage';
        const cleanName = file.name.replace(/\.[^/.]+$/, '');
        const dashSplit = cleanName.split(' - ');
        const artist = dashSplit.length > 1 ? dashSplit[0].trim() : 'Local File';
        const title = dashSplit.length > 1 ? dashSplit.slice(1).join(' - ').trim() : cleanName;
        const objectUrl = URL.createObjectURL(file);

        const item: DeviceMediaItem = {
          id: `dev_${kind}_${Date.now()}_${index}`,
          title,
          artist,
          album: folder,
          folder,
          kind,
          durationSec: 0,
          sizeBytes: file.size,
          objectUrl,
          mimeType: file.type || (kind === 'audio' ? 'audio/mpeg' : 'video/mp4'),
        };
        parsed.push(item);

        // Probe real duration locally
        const probe = document.createElement(kind);
        probe.preload = 'metadata';
        probe.src = objectUrl;
        probe.onloadedmetadata = () => {
          const dur = Math.round(probe.duration || 0);
          if (kind === 'audio') {
            setDeviceAudio((prev) => prev.map((x) => (x.id === item.id ? { ...x, durationSec: dur } : x)));
          } else {
            setDeviceVideos((prev) => prev.map((x) => (x.id === item.id ? { ...x, durationSec: dur } : x)));
          }
        };
      });

      if (kind === 'audio') {
        setDeviceAudio((prev) => [...parsed, ...prev]);
        showToast(`Loaded ${parsed.length} local audio file(s).`);
      } else {
        setDeviceVideos((prev) => [...parsed, ...prev]);
        showToast(`Loaded ${parsed.length} local video file(s).`);
      }
    },
    [showToast]
  );

  // User Favorites (Online + Offline Sync Queue)
  const handleToggleFavorite = useCallback(
    async (mediaId: string, mediaType: FavoriteItem['mediaType']) => {
      if (!authToken && !user) {
        showToast('Sign in to save favorites & watchlists.');
        setShowAuthScreen(true);
        return;
      }

      if (effectiveOffline && user) {
        setFavorites((prev) => {
          const exists = prev.some((f) => f.mediaId === mediaId && f.mediaType === mediaType);
          if (exists) return prev.filter((f) => !(f.mediaId === mediaId && f.mediaType === mediaType));
          return [
            {
              id: `fav_off_${Date.now()}`,
              userId: user.uid,
              mediaId,
              mediaType,
              createdAt: new Date().toISOString(),
            },
            ...prev,
          ];
        });
        await enqueueSyncOp({
          operationId: `op_fav_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          userId: user.uid,
          entityType: 'favorite',
          entityId: mediaId,
          action: 'toggle',
          payload: { mediaType },
          localUpdatedAt: new Date().toISOString(),
          status: 'pending',
          retries: 0,
          createdAt: new Date().toISOString(),
        });
        showToast('Updated favorites offline — will sync automatically.');
        return;
      }

      if (!authToken) return;
      const resp = await fetch('/api/user/favorites/toggle', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ mediaId, mediaType }),
      });
      if (resp.ok) {
        const data = await resp.json();
        setFavorites(data.favorites || []);
      }
    },
    [authToken, effectiveOffline, showToast, user]
  );

  // Playlists CRUD + Artwork + Ordering + Item Removal
  const handleCreatePlaylist = useCallback(
    async (title: string, description: string, coverUrl?: string) => {
      if (!authToken && !user) {
        showToast('Sign in to create personal playlists.');
        setShowAuthScreen(true);
        return;
      }
      if (effectiveOffline && user) {
        const now = new Date().toISOString();
        const pl: Playlist = {
          id: `pl_off_${Date.now()}`,
          userId: user.uid,
          title,
          description,
          coverUrl,
          isPublic: false,
          createdAt: now,
          updatedAt: now,
        };
        setPlaylists((prev) => [pl, ...prev]);
        await enqueueSyncOp({
          operationId: `op_pl_create_${Date.now()}`,
          userId: user.uid,
          entityType: 'playlist',
          entityId: pl.id,
          action: 'upsert',
          payload: { title, description, coverUrl, isPublic: false },
          localUpdatedAt: now,
          status: 'pending',
          retries: 0,
          createdAt: now,
        });
        showToast(`Created "${title}" offline — queued for cloud sync.`);
        return;
      }
      if (!authToken) return;
      const resp = await fetch('/api/user/playlists', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ title, description, coverUrl, isPublic: false }),
      });
      if (resp.ok) {
        const { playlist } = await resp.json();
        setPlaylists((prev) => [playlist, ...prev]);
        showToast(`Playlist "${title}" created.`);
      }
    },
    [authToken, effectiveOffline, showToast, user]
  );

  const handleUpdatePlaylist = useCallback(
    async (
      playlistId: string,
      patch: { title?: string; description?: string; coverUrl?: string; isPublic?: boolean; orderedItemIds?: string[] }
    ) => {
      const existingPl = playlists.find((p) => p.id === playlistId);
      if (patch.orderedItemIds) {
        setPlaylistItems((prev) =>
          prev.map((item) => {
            if (item.playlistId !== playlistId) return item;
            const idx = patch.orderedItemIds!.indexOf(item.id);
            return idx >= 0 ? { ...item, position: idx + 1 } : item;
          })
        );
      }
      setPlaylists((prev) =>
        prev.map((p) =>
          p.id === playlistId
            ? {
                ...p,
                title: patch.title ?? p.title,
                description: patch.description ?? p.description,
                coverUrl: patch.coverUrl ?? p.coverUrl,
                isPublic: patch.isPublic ?? p.isPublic,
                updatedAt: new Date().toISOString(),
              }
            : p
        )
      );

      if (effectiveOffline && user) {
        await enqueueSyncOp({
          operationId: `op_pl_upd_${Date.now()}`,
          userId: user.uid,
          entityType: 'playlist',
          entityId: playlistId,
          action: 'upsert',
          payload: patch as Record<string, unknown>,
          localUpdatedAt: new Date().toISOString(),
          baseUpdatedAt: existingPl?.updatedAt,
          status: 'pending',
          retries: 0,
          createdAt: new Date().toISOString(),
        });
        showToast('Playlist changes queued for cloud sync.');
        return;
      }
      if (!authToken) return;
      const resp = await fetch(`/api/user/playlists/${playlistId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify(patch),
      });
      if (resp.ok) {
        const data = await resp.json();
        if (data.playlist) {
          setPlaylists((prev) => prev.map((p) => (p.id === playlistId ? data.playlist : p)));
        }
        if (Array.isArray(data.items)) {
          setPlaylistItems((prev) => [
            ...prev.filter((pi) => pi.playlistId !== playlistId),
            ...data.items,
          ]);
        }
        showToast('Playlist updated.');
      }
    },
    [authToken, effectiveOffline, playlists, showToast, user]
  );

  const handleDeletePlaylist = useCallback(
    async (playlistId: string) => {
      setPlaylists((prev) => prev.filter((p) => p.id !== playlistId));
      setPlaylistItems((prev) => prev.filter((pi) => pi.playlistId !== playlistId));
      if (effectiveOffline && user) {
        await enqueueSyncOp({
          operationId: `op_pl_del_${Date.now()}`,
          userId: user.uid,
          entityType: 'playlist',
          entityId: playlistId,
          action: 'delete',
          payload: {},
          localUpdatedAt: new Date().toISOString(),
          status: 'pending',
          retries: 0,
          createdAt: new Date().toISOString(),
        });
        showToast('Playlist deletion queued for cloud sync.');
        return;
      }
      if (!authToken) return;
      await fetch(`/api/user/playlists/${playlistId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${authToken}` },
      });
    },
    [authToken, effectiveOffline, showToast, user]
  );

  const handleAddToPlaylist = useCallback(
    async (playlistId: string, songId: string, deviceTrack?: DeviceMediaItem) => {
      if (!authToken && !user) {
        showToast('Sign in to add tracks to playlists.');
        setShowAuthScreen(true);
        return;
      }
      if (!authToken || effectiveOffline) {
        const localItem: PlaylistItem = {
          id: `pli_loc_${Date.now()}`,
          playlistId,
          userId: user?.uid || 'guest',
          songId,
          title: deviceTrack?.title,
          subtitle: deviceTrack?.artist,
          durationSec: deviceTrack?.durationSec,
          isDeviceTrack: Boolean(deviceTrack),
          position: playlistItems.filter((pi) => pi.playlistId === playlistId).length + 1,
          createdAt: new Date().toISOString(),
        };
        setPlaylistItems((prev) => [...prev, localItem]);
        showToast('Added track to local playlist copy.');
        return;
      }
      const resp = await fetch(`/api/user/playlists/${playlistId}/items`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify(
          deviceTrack
            ? {
                songId,
                title: deviceTrack.title,
                subtitle: deviceTrack.artist,
                durationSec: deviceTrack.durationSec,
                isDeviceTrack: true,
              }
            : { songId }
        ),
      });
      if (resp.ok) {
        const { item } = await resp.json();
        setPlaylistItems((prev) => (prev.some((x) => x.id === item.id) ? prev : [...prev, item]));
        showToast('Added track to playlist.');
      }
    },
    [authToken, effectiveOffline, playlistItems, showToast, user]
  );

  const handleRemovePlaylistItem = useCallback(
    async (playlistId: string, itemId: string) => {
      setPlaylistItems((prev) =>
        prev.filter((pi) => !(pi.playlistId === playlistId && (pi.id === itemId || pi.songId === itemId)))
      );
      if (!authToken || effectiveOffline) return;
      await fetch(`/api/user/playlists/${playlistId}/items/${itemId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${authToken}` },
      });
    },
    [authToken, effectiveOffline]
  );

  // User-Created Albums CRUD
  const handleCreateUserAlbum = useCallback(
    async (albumData: {
      title: string;
      artistName: string;
      genre: string;
      releaseYear: number;
      description: string;
      artworkUrl: string;
      trackIds: string[];
    }) => {
      if (!authToken) {
        showToast('Sign in online to publish a personal album.');
        setShowAuthScreen(true);
        return;
      }
      const resp = await fetch('/api/user/albums', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify(albumData),
      });
      if (resp.ok) {
        const { album } = await resp.json();
        setAlbums((prev) => [album, ...prev]);
        showToast(`Created album "${album.title}".`);
      } else {
        const err = await resp.json().catch(() => ({}));
        showToast(err.error || 'Could not create album.');
      }
    },
    [authToken, showToast]
  );

  const handleUpdateUserAlbum = useCallback(
    async (
      albumId: string,
      patch: Partial<
        Pick<Album, 'title' | 'artistName' | 'genre' | 'releaseYear' | 'description' | 'artworkUrl' | 'trackIds'>
      >
    ) => {
      if (!authToken) return;
      const resp = await fetch(`/api/user/albums/${albumId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
        body: JSON.stringify(patch),
      });
      if (resp.ok) {
        const { album } = await resp.json();
        setAlbums((prev) => prev.map((a) => (a.id === albumId ? album : a)));
        showToast(`Updated album "${album.title}".`);
      }
    },
    [authToken, showToast]
  );

  const handleDeleteUserAlbum = useCallback(
    async (albumId: string) => {
      if (!authToken) return;
      const resp = await fetch(`/api/user/albums/${albumId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (resp.ok) {
        setAlbums((prev) => prev.filter((a) => a.id !== albumId));
        showToast('Deleted personal album.');
      }
    },
    [authToken, showToast]
  );

  // Offline Saved Lyrics handlers
  const handleSaveOfflineLyric = useCallback(
    async (lyric: LyricItem) => {
      const text = lyric.lyricsText || '';
      await saveOfflineLyric({
        lyricId: lyric.id,
        title: lyric.title,
        artistName: lyric.artistName,
        lyricsText: text,
        syncedLines: lyric.syncedLines,
        language: lyric.language,
        songId: lyric.songId,
        copyAllowed: lyric.copyAllowed,
        sizeBytes: new TextEncoder().encode(text).length,
        savedAt: new Date().toISOString(),
      });
      await refreshSavedLyrics();
      showToast(`Saved "${lyric.title}" lyrics for offline reading.`);
    },
    [refreshSavedLyrics, showToast]
  );

  const handleRemoveOfflineLyric = useCallback(
    async (lyricId: string) => {
      await deleteOfflineLyric(lyricId);
      await refreshSavedLyrics();
      showToast('Removed offline lyrics.');
    },
    [refreshSavedLyrics, showToast]
  );

  const handleUpdateSettings = useCallback(
    async (patch: Partial<UserSettings>) => {
      const normalizedPatch: Partial<UserSettings> = { ...patch };
      if (patch.downloadNetworkMode) {
        normalizedPatch.wifiOnlyDownloads = patch.downloadNetworkMode === 'wifi_only';
      } else if (typeof patch.wifiOnlyDownloads === 'boolean') {
        normalizedPatch.downloadNetworkMode = patch.wifiOnlyDownloads ? 'wifi_only' : 'any';
      }

      const prevUpdatedAt = userSettings.updatedAt;
      const nextSettings: UserSettings = {
        ...userSettings,
        ...normalizedPatch,
        updatedAt: new Date().toISOString(),
      };
      setUserSettings(nextSettings);

      if (!authToken) return;
      if (effectiveOffline && patch.operatingMode !== 'online' && patch.operatingMode !== 'automatic') {
        if (user) {
          await enqueueSyncOp({
            operationId: `op_set_${Date.now()}`,
            userId: user.uid,
            entityType: 'settings',
            entityId: user.uid,
            action: 'upsert',
            payload: normalizedPatch as Record<string, unknown>,
            localUpdatedAt: nextSettings.updatedAt,
            baseUpdatedAt: prevUpdatedAt,
            status: 'pending',
            retries: 0,
            createdAt: nextSettings.updatedAt,
          });
        }
        return;
      }

      try {
        const resp = await fetch('/api/user/settings', {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authToken}`,
          },
          body: JSON.stringify(normalizedPatch),
        });
        if (resp.ok) {
          const data = await resp.json();
          if (data.userSettings) {
            setUserSettings(data.userSettings);
            if (user) {
              syncFirebaseUserProfileToFirestore(user, profile, data.userSettings).catch(() => {});
            }
          }
        }
      } catch {
        // graceful offline tolerance
      }
    },
    [authToken, effectiveOffline, profile, user, userSettings]
  );

  const handleUpdateProfile = useCallback(
    async (patch: Partial<UserProfile>) => {
      if (!authToken) return;
      const resp = await fetch('/api/user/profile', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify(patch),
      });
      if (resp.ok) {
        const data = await resp.json();
        if (data.user) setUser(data.user);
        if (data.profile) setProfile(data.profile);
        if (data.user && data.profile) {
          syncFirebaseUserProfileToFirestore(data.user, data.profile, userSettings).catch(() => {});
        }
        if (patch.country) {
          await fetchBootstrap(authToken, patch.country);
        }
      }
    },
    [authToken, fetchBootstrap, userSettings]
  );

  const handleUpdateAvatar = useCallback(
    async (avatarUrl: string) => {
      if (!authToken) {
        showToast('Sign in online to change your profile photo.');
        return;
      }
      if (avatarUrl.startsWith('data:image/')) {
        const mimeMatch = avatarUrl.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,/);
        const mimeType = mimeMatch ? mimeMatch[1] : 'image/png';
        const resp = await fetch('/api/user/avatar', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authToken}`,
          },
          body: JSON.stringify({ mimeType, base64Data: avatarUrl }),
        });
        if (resp.ok) {
          const data = await resp.json();
          if (data.user) setUser(data.user);
          if (data.profile) setProfile(data.profile);
          showToast('Profile photo updated cleanly.');
        } else {
          const err = await resp.json().catch(() => ({}));
          showToast(err.error || 'Unable to upload avatar.');
        }
      } else {
        await handleUpdateProfile({ avatarUrl });
        showToast(avatarUrl ? 'Profile photo updated.' : 'Profile photo removed.');
      }
    },
    [authToken, handleUpdateProfile, showToast]
  );

  const handleLogout = useCallback(async () => {
    const prevUid = user?.uid;
    if (authToken && !effectiveOffline) {
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${authToken}` },
      }).catch(() => {});
    }
    await signOut(auth).catch(() => {});
    if (prevUid) {
      await clearEncryptedAdminVault(prevUid).catch(() => {});
    }
    try {
      window.localStorage.removeItem(LAST_UID_KEY);
    } catch {
      // ignore
    }
    setAuthToken(null);
    setUser(null);
    setProfile(null);
    setOfflineAdminUnlocked(false);
    setOfflineAdminDrafts([]);
    setShowAdminCms(false);
    setIsGuest(false);
    setShowAuthScreen(true);
    await fetchBootstrap(null).catch(() => {});
  }, [authToken, effectiveOffline, fetchBootstrap, user?.uid]);

  const handleDeleteAccount = useCallback(async () => {
    if (!authToken) return;
    const prevUid = user?.uid;
    const resp = await fetch('/api/auth/account', {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${authToken}` },
    });
    if (resp.ok) {
      await signOut(auth).catch(() => {});
      await clearUserLocalData(prevUid).catch(() => {});
      setOfflineBlobUrls((prev) => {
        Object.values(prev).forEach((u) => {
          if (u.startsWith('blob:')) URL.revokeObjectURL(u);
        });
        return {};
      });
      try {
        window.localStorage.removeItem(LAST_UID_KEY);
        window.localStorage.removeItem('pamz_ad_consent');
        window.localStorage.removeItem('pamz_ads_opt_out');
      } catch {}
      setAuthToken(null);
      setUser(null);
      setProfile(null);
      setOfflineAdminUnlocked(false);
      setOfflineAdminDrafts([]);
      setDownloads([]);
      setFavorites([]);
      setPlaylists([]);
      setPlaylistItems([]);
      setShowAuthScreen(true);
      await fetchBootstrap(null).catch(() => {});
      showToast('Account, cloud records, and local vault data permanently deleted.');
    }
  }, [authToken, fetchBootstrap, showToast, user?.uid]);

  const handleOpenAdminWorkspace = useCallback(async () => {
    if (!user || user.role === 'user') return;
    if (effectiveOffline) {
      const vault = await unlockEncryptedAdminVault(user.uid);
      if (!vault) {
        showToast('Sign in online once on this device to unlock Offline Admin Workspace.');
        return;
      }
      setOfflineAdminUnlocked(true);
      setOfflineAdminDrafts(vault.drafts || []);
      setShowAdminCms(true);
      return;
    }
    if (!authToken) {
      showToast('Sign in with your administrator credentials to open CMS.');
      setShowAuthScreen(true);
      return;
    }
    setShowAdminCms(true);
  }, [authToken, effectiveOffline, showToast, user]);

  const visiblePages = useMemo(() => {
    return (pages.length > 0 ? pages : INITIAL_APP_PAGES)
      .filter((p) => p.visible)
      .sort((a, b) => a.sortOrder - b.sortOrder);
  }, [pages]);

  const userAlbums = useMemo(() => albums.filter((a) => Boolean(a.ownerUserId)), [albums]);
  const curatedAlbums = useMemo(() => albums.filter((a) => !a.ownerUserId), [albums]);

  const unreadNotifs = useMemo(() => notifications.filter((n) => !n.read).length, [notifications]);

  // Windows Desktop Keyboard Shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setShowSearchModal(true);
        return;
      }
      if (e.key === 'Escape') {
        setShowSearchModal(false);
        setShowVoiceModal(false);
        setShowShortcutsModal(false);
        return;
      }
      if (isTyping) return;

      if (e.key === '/') {
        e.preventDefault();
        setShowSearchModal(true);
      } else if (e.key === '?' || (e.shiftKey && e.key === '/')) {
        e.preventDefault();
        setShowShortcutsModal((v) => !v);
      } else if (e.code === 'Space' && activeTrack && !activeVideo) {
        e.preventDefault();
        setIsAudioPlaying((p) => !p);
      } else if (e.altKey && e.key === 'ArrowRight' && activeTrack) {
        e.preventDefault();
        handleNextTrack();
      } else if (e.altKey && e.key === 'ArrowLeft' && activeTrack) {
        e.preventDefault();
        handlePrevTrack();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeTrack, activeVideo, handleNextTrack, handlePrevTrack]);

  const textScaleClass =
    userSettings.textScale === 'sm'
      ? 'text-[14px]'
      : userSettings.textScale === 'lg'
        ? 'text-[17px]'
        : 'text-[15px]';

  // 1. Splash screen while verifying connection and session
  if (booting) {
    return (
      <SplashScreen
        uiConfig={uiConfig}
        error={bootError}
        onRetry={runStartupSequence}
        onContinueOffline={async () => {
          const ok = await applyOfflineSnapshot();
          if (!ok) {
            setIsGuest(true);
            setRequiresAuth(false);
            setSyncStatusLabel('OFFLINE');
            showToast('Opened local device & offline mode.');
          }
          setBootError(null);
          setBooting(false);
        }}
      />
    );
  }

  // 2. Maintenance Lock (Admins can sign in to bypass)
  if (appSettings.maintenanceMode && user?.role !== 'admin' && !showAuthScreen) {
    return (
      <div className="min-h-screen bg-[#0B0B0F] text-[#F5F2EB] flex items-center justify-center p-6 text-center">
        <div className="max-w-md w-full rounded-3xl bg-[#14141B] border border-[#D4AF37]/30 p-8 space-y-4">
          <Wrench className="w-10 h-10 text-[#D4AF37] mx-auto" />
          <h1 className="text-2xl font-display font-bold">{uiConfig.appName}</h1>
          <p className="text-sm text-slate-300 leading-relaxed">
            Scheduled maintenance is currently in progress to upgrade media streaming and library indexes. We will be back shortly.
          </p>
          <button
            type="button"
            onClick={() => setShowAuthScreen(true)}
            className="min-h-[44px] px-5 rounded-xl border border-[#D4AF37]/40 text-xs font-semibold text-[#D4AF37] hover:bg-[#D4AF37]/10"
          >
            Administrator Sign In
          </button>
        </div>
      </div>
    );
  }

  // 3. Authentication Screen (new visitor or guest-disabled or explicit Sign In)
  if (
    showAuthScreen ||
    ((requiresAuth || (!user && !isGuest)) && !appSettings.guestBrowsingEnabled) ||
    (!user && !isGuest && requiresAuth)
  ) {
    return (
      <AuthView
        uiConfig={uiConfig}
        appSettings={appSettings}
        onAuthenticated={async (token, authedUser) => {
          setAuthToken(token);
          setUser(authedUser);
          setIsGuest(false);
          setShowAuthScreen(false);
          setRequiresAuth(false);
          await fetchBootstrap(token);
        }}
        onGuestContinue={async () => {
          setIsGuest(true);
          setShowAuthScreen(false);
          if (!effectiveOffline) {
            await fetchBootstrap(null).catch(() => {});
          }
        }}
      />
    );
  }

  const getTabIcon = (slug: string) => {
    switch (slug) {
      case 'home':
        return Home;
      case 'music':
        return Music;
      case 'movies':
        return Film;
      case 'library':
        return Library;
      case 'downloads':
        return Download;
      case 'profile':
        return UserIcon;
      default:
        return BookOpen;
    }
  };

  const activeCustomPage = visiblePages.find(
    (p) =>
      p.slug === activeTab &&
      !['home', 'music', 'movies', 'library', 'downloads', 'profile', 'offline', 'reading'].includes(
        p.slug
      )
  );

  const activeVideoPlaybackHistory = activeVideo
    ? watchHistory.find((w) => w.mediaId === activeVideo.id)
    : undefined;

  const currentReadingProg = activeBook
    ? readingProgress.find((r) => r.bookId === activeBook.id)
    : undefined;

  return (
    <div
      className={`min-h-screen bg-[#F8F7F4] dark:bg-[#0B0B0F] text-slate-900 dark:text-[#F5F2EB] ${textScaleClass}`}
    >
      <OfflineIndicator
        operatingMode={operatingMode}
        statusLabel={syncStatusLabel}
        onOpenOfflineCenter={() => setActiveTab('offline')}
      />

      {/* Top Navigation Bar (Compact h-14, Single-Line Contract) */}
      <header className="sticky top-0 z-30 h-14 bg-white/95 dark:bg-[#0B0B0F]/95 backdrop-blur-md border-b border-slate-200 dark:border-white/10">
        <div className="max-w-[1600px] mx-auto h-full px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-2 min-w-0 shrink-0">
            <button
              type="button"
              onClick={() => setDesktopSidebarCollapsed((c) => !c)}
              aria-label="Toggle desktop sidebar"
              className="hidden lg:flex min-h-[38px] min-w-[38px] items-center justify-center rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5"
            >
              {desktopSidebarCollapsed ? (
                <PanelLeftOpen className="w-4 h-4" />
              ) : (
                <PanelLeftClose className="w-4 h-4" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('home')}
              className="flex items-center gap-2.5 min-w-0 shrink-0"
            >
              <SafeImage
                src={uiConfig.iconUrl || uiConfig.logoUrl || BRAND_IMAGES.emblem}
                alt={uiConfig.appName}
                className="w-8 h-8 rounded-lg object-cover border border-[#D4AF37]/40 shrink-0"
              />
              <span className="text-sm sm:text-base font-display font-bold tracking-tight truncate max-w-[140px] sm:max-w-none">
                {uiConfig.appName}
              </span>
            </button>
          </div>

          {/* Right Action Controls */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setShowSearchModal(true)}
              aria-label="Search catalog"
              className="min-h-[40px] px-2.5 sm:px-3 rounded-xl bg-slate-100 dark:bg-[#14141B] border border-slate-200 dark:border-white/10 text-xs font-medium text-slate-600 dark:text-slate-300 inline-flex items-center gap-2 hover:border-[#D4AF37]/50"
            >
              <Search className="w-4 h-4 text-[#D4AF37]" />
              <span className="hidden sm:inline">Search</span>
              <kbd className="hidden xl:inline text-[10px] px-1.5 py-0.5 rounded bg-white/60 dark:bg-white/5 text-slate-500 font-mono-tabular">
                Ctrl+K
              </kbd>
            </button>

            <button
              type="button"
              onClick={() => setShowVoiceModal(true)}
              aria-label="Voice search and notes"
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-slate-100 dark:bg-[#14141B] border border-slate-200 dark:border-white/10 text-[#B58F1F] dark:text-[#D4AF37] hover:border-[#D4AF37]/50"
            >
              <Mic className="w-4 h-4" />
            </button>

            {/* Quick Offline Mode & Sync Vault Switch */}
            <button
              type="button"
              onClick={() => setActiveTab('offline')}
              title="Offline Mode, Hybrid Sync & Storage Manager"
              className={`min-h-[40px] px-2.5 rounded-xl border text-[11px] font-semibold inline-flex items-center gap-1.5 transition-colors ${
                activeTab === 'offline'
                  ? 'bg-[#D4AF37] text-[#0B0B0F] border-[#D4AF37]'
                  : effectiveOffline
                    ? 'bg-amber-500/15 text-amber-400 border-amber-500/30'
                    : 'bg-slate-100 dark:bg-[#14141B] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-white/10 hover:border-[#D4AF37]/50'
              }`}
            >
              {syncStatusLabel === 'SYNCHRONIZING' ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : operatingMode === 'offline' ? (
                <CloudOff className="w-3.5 h-3.5" />
              ) : !isNavigatorOnline ? (
                <WifiOff className="w-3.5 h-3.5" />
              ) : (
                <Cloud className="w-3.5 h-3.5 text-[#D4AF37]" />
              )}
              <span className="hidden md:inline whitespace-nowrap">
                {operatingMode === 'offline'
                  ? 'Offline'
                  : operatingMode === 'online'
                    ? 'Online'
                    : 'Auto Sync'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setShowShortcutsModal(true)}
              aria-label="Keyboard shortcuts"
              title="Keyboard shortcuts (?)"
              className="hidden lg:flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl bg-slate-100 dark:bg-[#14141B] border border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300 hover:border-[#D4AF37]/50"
            >
              <Keyboard className="w-4 h-4" />
            </button>

            <div className="hidden md:flex">
              <PWAInstallButton compact />
            </div>

            {user && user.role !== 'user' && (
              <button
                type="button"
                onClick={handleOpenAdminWorkspace}
                className="min-h-[40px] px-3 rounded-xl bg-[#D4AF37] text-[#0B0B0F] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Shield className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">
                  {user.role === 'admin' ? 'CMS' : user.role === 'editor' ? 'Editor' : 'Moderate'}
                </span>
              </button>
            )}

            {user ? (
              <button
                type="button"
                onClick={() => setActiveTab('profile')}
                aria-label="Notifications and Profile"
                className="relative min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-slate-100 dark:bg-[#14141B] border border-slate-200 dark:border-white/10"
              >
                <Bell className="w-4 h-4 text-slate-600 dark:text-slate-300" />
                {unreadNotifs > 0 && (
                  <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-[#D4AF37] text-[#0B0B0F] text-[10px] font-bold flex items-center justify-center font-mono-tabular">
                    {unreadNotifs}
                  </span>
                )}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setShowAuthScreen(true)}
                className="min-h-[40px] px-3 rounded-xl bg-[#D4AF37] text-[#0B0B0F] text-xs font-semibold whitespace-nowrap"
              >
                Sign In
              </button>
            )}
          </div>
        </div>
      </header>

      <div className="max-w-[1600px] mx-auto flex">
        {/* Windows 10/11 & Desktop Persistent Collapsible Sidebar */}
        {uiConfig.navLayout !== 'minimal' && (
          <aside
            aria-label="Desktop navigation"
            className={`hidden lg:flex flex-col shrink-0 border-r border-slate-200 dark:border-white/10 bg-white/60 dark:bg-[#0E0E14] sticky top-14 h-[calc(100vh-3.5rem)] transition-all duration-200 ${
              desktopSidebarCollapsed ? 'w-[72px] p-2.5' : 'w-60 p-4'
            }`}
          >
            <nav className="space-y-1">
              {visiblePages.map((p) => {
                const Icon = getTabIcon(p.slug);
                const isActive = activeTab === p.slug;
                return (
                  <button
                    key={p.id}
                    type="button"
                    title={p.title}
                    onClick={() => {
                      if (p.slug !== 'movies') setInitialSelectedSeries(null);
                      setActiveTab(p.slug);
                    }}
                    className={`w-full min-h-[42px] px-3 py-2 rounded-xl text-xs font-semibold flex items-center gap-3 transition-colors ${
                      desktopSidebarCollapsed ? 'justify-center px-0' : ''
                    } ${
                      isActive
                        ? 'bg-[#D4AF37] text-[#0B0B0F]'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    {!desktopSidebarCollapsed && <span className="truncate">{p.title}</span>}
                  </button>
                );
              })}

              <button
                type="button"
                title="Offline & Sync Vault"
                onClick={() => setActiveTab('offline')}
                className={`w-full min-h-[42px] px-3 py-2 rounded-xl text-xs font-semibold flex items-center gap-3 transition-colors ${
                  desktopSidebarCollapsed ? 'justify-center px-0' : ''
                } ${
                  activeTab === 'offline'
                    ? 'bg-[#D4AF37] text-[#0B0B0F]'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5'
                }`}
              >
                <HardDrive className="w-4 h-4 shrink-0" />
                {!desktopSidebarCollapsed && <span className="truncate">Offline &amp; Sync</span>}
              </button>

              <button
                type="button"
                title="Books, Audiobooks & Podcasts"
                onClick={() => setActiveTab('reading')}
                className={`w-full min-h-[42px] px-3 py-2 rounded-xl text-xs font-semibold flex items-center gap-3 transition-colors ${
                  desktopSidebarCollapsed ? 'justify-center px-0' : ''
                } ${
                  activeTab === 'reading'
                    ? 'bg-[#D4AF37] text-[#0B0B0F]'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5'
                }`}
              >
                <BookOpen className="w-4 h-4 shrink-0" />
                {!desktopSidebarCollapsed && <span className="truncate">Reading &amp; Audio</span>}
              </button>
            </nav>

            {!desktopSidebarCollapsed && playlists.length > 0 && (
              <div className="mt-6 pt-4 border-t border-slate-200 dark:border-white/10 flex-1 overflow-y-auto space-y-2">
                <p className="px-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Playlists
                </p>
                {playlists.slice(0, 6).map((pl) => (
                  <button
                    key={pl.id}
                    type="button"
                    onClick={() => setActiveTab('music')}
                    className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/5 truncate"
                  >
                    {pl.title}
                  </button>
                ))}
              </div>
            )}

            {!desktopSidebarCollapsed && (
              <div className="pt-3 border-t border-slate-200 dark:border-white/10 text-[11px] text-slate-500 flex items-center justify-between px-1">
                <span>Output: {userSettings.audioOutput}</span>
                <button
                  type="button"
                  onClick={() => setShowShortcutsModal(true)}
                  className="text-[#B58F1F] dark:text-[#D4AF37] hover:underline"
                >
                  Keys (?)
                </button>
              </div>
            )}
          </aside>
        )}

        {/* Main Content Area (Generous padding bottom for Mini Player + Mobile Nav) */}
        <main className="flex-1 min-w-0 px-4 sm:px-6 lg:px-8 pt-6 pb-36 lg:pb-28">
          {activeTab === 'home' && (
            <HomeView
              uiConfig={uiConfig}
              banners={banners}
              songs={songs}
              albums={curatedAlbums}
              userAlbums={userAlbums}
              artists={artists}
              musicCategories={musicCategories}
              videos={videos}
              movies={movies}
              series={series}
              episodes={episodes}
              books={books}
              audiobooks={audiobooks}
              podcasts={podcasts}
              playlists={playlists}
              watchHistory={watchHistory}
              listeningHistory={listeningHistory}
              ads={ads}
              onNavigateTab={(tab) => setActiveTab(tab)}
              onPlayTrack={handlePlayAudioTrack}
              onPlayVideo={handlePlayVideoItem}
              onPlayMovie={(m) => handlePlayMovie(m, false)}
              onPlayEpisode={(ep) => handlePlayEpisode(ep)}
              onOpenBook={(b) => setActiveBook(b)}
              onOpenSeries={(sr) => {
                setInitialSelectedSeries(sr);
                setActiveTab('movies');
              }}
              onDownloadMedia={handleDownloadMedia}
              onTrackAd={trackEvent}
            />
          )}

          {activeTab === 'music' && (
            <MusicView
              songs={songs}
              artists={artists}
              albums={curatedAlbums}
              userAlbums={userAlbums}
              musicCategories={musicCategories}
              playlists={playlists}
              playlistItems={playlistItems}
              favorites={favorites}
              downloads={downloads}
              listeningHistory={listeningHistory}
              deviceAudio={deviceAudio}
              devicePermissionNote={devicePermissionNote}
              activeTrackId={activeTrack?.id}
              isAudioPlaying={isAudioPlaying}
              currentUserId={user?.uid}
              onScanDeviceAudio={(files) => handleScanDeviceFiles(files, 'audio')}
              onPlayTrack={handlePlayAudioTrack}
              onTogglePlayPause={() => setIsAudioPlaying((p) => !p)}
              onToggleFavorite={handleToggleFavorite}
              onCreatePlaylist={handleCreatePlaylist}
              onUpdatePlaylist={handleUpdatePlaylist}
              onDeletePlaylist={handleDeletePlaylist}
              onAddToPlaylist={handleAddToPlaylist}
              onRemovePlaylistItem={handleRemovePlaylistItem}
              onCreateUserAlbum={handleCreateUserAlbum}
              onUpdateUserAlbum={handleUpdateUserAlbum}
              onDeleteUserAlbum={handleDeleteUserAlbum}
              onDownloadSong={(song) =>
                handleDownloadMedia({
                  mediaId: song.id,
                  mediaType: 'song',
                  title: song.title,
                  subtitle: song.artistName,
                  artworkUrl: song.artworkUrl,
                })
              }
            />
          )}

          {activeTab === 'movies' && (
            <MoviesView
              movies={movies}
              categories={movieCategories}
              series={series}
              seasons={seasons}
              episodes={episodes}
              favorites={favorites}
              downloads={downloads}
              watchHistory={watchHistory}
              deviceVideos={deviceVideos}
              onScanDeviceVideos={(files) => handleScanDeviceFiles(files, 'video')}
              onPlayMovie={handlePlayMovie}
              onPlayEpisode={(ep, allEps) => handlePlayEpisode(ep, allEps)}
              onPlayDeviceVideo={(vid, subtitleUrl) => {
                setIsAudioPlaying(false);
                setActiveVideo({
                  id: vid.id,
                  mediaType: 'device_video',
                  title: vid.title,
                  subtitle: vid.folder,
                  streamUrl: vid.objectUrl,
                  captionsUrl: subtitleUrl,
                  downloadAllowed: false,
                });
              }}
              onToggleWatchlist={(id, type) => handleToggleFavorite(id, type)}
              onDownloadVideo={(item) => handleDownloadMedia(item)}
              onReportMedia={async (mediaId, title) => {
                if (!authToken) {
                  setShowAuthScreen(true);
                  return;
                }
                await fetch('/api/user/reports', {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${authToken}`,
                  },
                  body: JSON.stringify({
                    mediaId,
                    reason: 'Content moderation / playback report',
                    details: `User reported media: ${title}`,
                  }),
                });
                showToast(`Report submitted for "${title}".`);
              }}
              initialSelectedSeries={initialSelectedSeries}
            />
          )}

          {activeTab === 'library' && (
            <LibraryView
              songs={songs}
              albums={albums}
              artists={artists}
              musicCategories={musicCategories}
              lyrics={lyrics}
              videos={videos}
              movies={movies}
              series={series}
              downloads={downloads}
              favorites={favorites}
              offlineLyrics={offlineLyrics}
              activeTrackId={activeTrack?.id}
              isAudioPlaying={isAudioPlaying}
              activeAudioTimeSec={activeAudioTimeSec}
              isOfflineMode={effectiveOffline}
              ads={ads}
              onPlayAudio={handlePlayAudioTrack}
              onTogglePlayPause={() => setIsAudioPlaying((p) => !p)}
              onPlayVideo={handlePlayVideoItem}
              onPlayMovie={handlePlayMovie}
              onOpenSeries={(sr) => {
                setInitialSelectedSeries(sr);
                setActiveTab('movies');
              }}
              onDownloadMedia={(item) => handleDownloadMedia(item)}
              onToggleFavorite={handleToggleFavorite}
              onSaveOfflineLyric={handleSaveOfflineLyric}
              onRemoveOfflineLyric={handleRemoveOfflineLyric}
              onNavigateMusicStudio={() => setActiveTab('music')}
              onNavigateMoviesCinema={() => setActiveTab('movies')}
              onTrackAd={trackEvent}
            />
          )}

          {activeTab === 'reading' && (
            <ReadingArchiveView
              books={books}
              audiobooks={audiobooks}
              podcasts={podcasts}
              podcastEpisodes={podcastEpisodes}
              readingProgress={readingProgress}
              ads={ads}
              onOpenBook={(b) => setActiveBook(b)}
              onPlayAudio={handlePlayAudioTrack}
              onDownloadItem={(item) => handleDownloadMedia(item)}
              onOpenVoiceTools={() => setShowVoiceModal(true)}
              onTrackAd={trackEvent}
            />
          )}

          {activeTab === 'offline' && (
            <OfflineAndSyncView
              operatingMode={operatingMode}
              effectiveOffline={effectiveOffline}
              isNavigatorOnline={isNavigatorOnline}
              syncStatusLabel={syncStatusLabel}
              lastSyncedAt={lastSyncedAt}
              downloadNetworkMode={downloadNetworkMode}
              downloads={downloads}
              savedLyrics={offlineLyrics}
              playlists={playlists}
              playlistItems={playlistItems}
              songs={songs}
              watchHistory={watchHistory}
              listeningHistory={listeningHistory}
              offlineBlobUrls={offlineBlobUrls}
              activeTrackId={activeTrack?.id}
              isAudioPlaying={isAudioPlaying}
              offlineAdminDrafts={offlineAdminDrafts}
              userId={user?.uid || 'guest'}
              onChangeOperatingMode={(mode) => handleUpdateSettings({ operatingMode: mode })}
              onChangeDownloadNetworkMode={(mode) =>
                handleUpdateSettings({ downloadNetworkMode: mode })
              }
              onSyncNow={triggerSyncNow}
              onResolveConflict={async (op: SyncOperationRecord, resolution) => {
                if (!authToken) {
                  showToast('Sign in online to resolve sync conflicts.');
                  return;
                }
                const ok = await resolveSyncConflict(op, resolution, authToken);
                if (ok) {
                  await fetchBootstrap(authToken);
                  showToast(
                    resolution === 'keep_local'
                      ? 'Local change applied to cloud database.'
                      : 'Kept cloud database revision cleanly.'
                  );
                } else {
                  showToast('Conflict resolution retry failed.');
                }
              }}
              onPauseDownload={handlePauseDownload}
              onResumeDownload={handleResumeDownload}
              onCancelDownload={handleCancelDownload}
              onDeleteDownload={handleDeleteDownload}
              onPlayDownloaded={(item, offlineUrl) => {
                const key = makeMediaBlobKey(item.mediaType, item.mediaId);
                const targetUrl = offlineUrl || offlineBlobUrls[key] || item.fileUrl;
                if (item.mediaType === 'book') {
                  const foundBook = books.find((b) => b.id === item.mediaId);
                  if (foundBook) setActiveBook(foundBook);
                } else if (
                  item.mediaType === 'movie' ||
                  item.mediaType === 'video' ||
                  item.mediaType === 'episode'
                ) {
                  setIsAudioPlaying(false);
                  setActiveVideo({
                    id: item.mediaId,
                    mediaType: item.mediaType,
                    title: `${item.title} (Offline)`,
                    subtitle: item.subtitle || 'Downloaded Media',
                    streamUrl: targetUrl,
                    downloadAllowed: false,
                  });
                } else {
                  handlePlayAudioTrack({
                    id: item.mediaId,
                    mediaType: item.mediaType,
                    title: `${item.title} (Offline)`,
                    subtitle: item.subtitle || 'Downloaded Audio',
                    artworkUrl: item.artworkUrl || BRAND_IMAGES.emblem,
                    streamUrl: targetUrl,
                    durationSec: 26,
                    downloadAllowed: false,
                  });
                }
              }}
              onPlayTrack={handlePlayAudioTrack}
              onRefreshSavedLyrics={refreshSavedLyrics}
              onNotify={showToast}
            />
          )}

          {activeTab === 'downloads' && (
            <DownloadsView
              downloads={downloads}
              wifiOnly={userSettings.wifiOnlyDownloads}
              downloadNetworkMode={downloadNetworkMode}
              isOffline={effectiveOffline}
              offlineBlobUrls={offlineBlobUrls}
              onPauseDownload={handlePauseDownload}
              onResumeDownload={handleResumeDownload}
              onCancelDownload={handleCancelDownload}
              onDeleteDownload={handleDeleteDownload}
              onPlayDownloaded={(item, offlineUrl) => {
                const key = makeMediaBlobKey(item.mediaType, item.mediaId);
                const targetUrl = offlineUrl || offlineBlobUrls[key] || item.fileUrl;
                if (item.mediaType === 'book') {
                  const foundBook = books.find((b) => b.id === item.mediaId);
                  if (foundBook) setActiveBook(foundBook);
                  else showToast('Opening offline edition…');
                } else if (
                  item.mediaType === 'movie' ||
                  item.mediaType === 'video' ||
                  item.mediaType === 'episode'
                ) {
                  setIsAudioPlaying(false);
                  setActiveVideo({
                    id: item.mediaId,
                    mediaType: item.mediaType,
                    title: `${item.title} (Offline)`,
                    subtitle: item.subtitle || 'Downloaded Video',
                    streamUrl: targetUrl,
                    downloadAllowed: false,
                  });
                } else {
                  handlePlayAudioTrack({
                    id: item.mediaId,
                    mediaType: item.mediaType,
                    title: `${item.title} (Offline)`,
                    subtitle: item.subtitle || 'Downloaded Audio',
                    artworkUrl: item.artworkUrl || BRAND_IMAGES.emblem,
                    streamUrl: targetUrl,
                    durationSec: 26,
                    downloadAllowed: false,
                  });
                }
              }}
            />
          )}

          {activeTab === 'profile' && (
            <ProfileAndSettingsView
              user={user}
              profile={profile}
              userSettings={userSettings}
              appSettings={appSettings}
              adSettings={adSettings}
              personalizedAdsOptOut={personalizedAdsOptOut}
              onTogglePersonalizedAds={(optOut) => {
                setPersonalizedAdsOptOut(optOut);
                try {
                  window.localStorage.setItem('pamz_ads_opt_out', optOut ? '1' : '0');
                } catch {}
              }}
              notifications={notifications}
              downloads={downloads}
              authToken={authToken}
              onUpdateSettings={handleUpdateSettings}
              onUpdateProfile={handleUpdateProfile}
              onUpdateAvatar={handleUpdateAvatar}
              onMarkNotificationRead={(id) => {
                setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
                if (authToken && !effectiveOffline) {
                  fetch(`/api/user/notifications/${id}/read`, {
                    method: 'PATCH',
                    headers: { Authorization: `Bearer ${authToken}` },
                  }).catch(() => {});
                }
              }}
              onSubmitReport={async (reason, details) => {
                if (!authToken) return;
                await fetch('/api/user/reports', {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${authToken}`,
                  },
                  body: JSON.stringify({ reason, details }),
                });
              }}
              onSignInRequest={() => setShowAuthScreen(true)}
              onLogout={handleLogout}
              onDeleteAccount={handleDeleteAccount}
              onOpenAdminCms={handleOpenAdminWorkspace}
              onOpenDownloads={() => setActiveTab('downloads')}
              onOpenOfflineCenter={() => setActiveTab('offline')}
            />
          )}

          {activeCustomPage && (
            <div className="rounded-3xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 p-6 sm:p-10 space-y-5">
              <h1 className="text-2xl sm:text-3xl font-display font-bold">{activeCustomPage.title}</h1>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                {activeCustomPage.customBody ||
                  `Curated "${activeCustomPage.title}" channel managed via PAMZ Admin Page Manager.`}
              </p>
              {activeCustomPage.sections && activeCustomPage.sections.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                  {activeCustomPage.sections.map((sec) => (
                    <div
                      key={sec}
                      className="rounded-2xl bg-slate-50 dark:bg-[#0B0B0F] border border-slate-200 dark:border-white/10 p-4"
                    >
                      <p className="text-xs font-semibold uppercase tracking-wider text-[#D4AF37]">
                        {sec.replace(/_/g, ' ')}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                        Live curated module connected to PAMZ catalog.
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {adSettings.provider !== 'disabled' &&
            adSettings.personalizedAdsConsentRequired &&
            !adConsentAck && (
              <div className="mt-8 rounded-2xl bg-slate-100 dark:bg-[#14141B] border border-[#D4AF37]/30 p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                <p className="text-slate-600 dark:text-slate-300 flex-1 min-w-[220px]">
                  {adSettings.consentBannerText}
                </p>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setPersonalizedAdsOptOut(true);
                      setAdConsentAck(true);
                      try {
                        window.localStorage.setItem('pamz_ads_opt_out', '1');
                        window.localStorage.setItem('pamz_ad_consent', '1');
                      } catch {}
                      showToast('Non-personalized ads preference saved.');
                    }}
                    className="min-h-[34px] px-3 rounded-lg border border-slate-300 dark:border-white/15 font-medium"
                  >
                    Opt Out Personalized
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      try {
                        window.localStorage.setItem('pamz_ad_consent', '1');
                      } catch {}
                      setAdConsentAck(true);
                    }}
                    className="min-h-[34px] px-3 rounded-lg bg-[#D4AF37] text-[#0B0B0F] font-semibold"
                  >
                    Acknowledge
                  </button>
                </div>
              </div>
            )}
        </main>
      </div>

      {/* Mobile 6-Tab Bottom Navigation Bar */}
      <nav
        aria-label="Main navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 h-16 bg-white/95 dark:bg-[#0B0B0F]/95 backdrop-blur-md border-t border-slate-200 dark:border-white/10 px-1 flex items-center justify-around"
      >
        {[
          { slug: 'home', label: 'Home', Icon: Home },
          { slug: 'music', label: 'Music', Icon: Music },
          { slug: 'movies', label: 'Movies', Icon: Film },
          { slug: 'library', label: 'Library', Icon: Library },
          { slug: 'downloads', label: 'Downloads', Icon: Download },
          { slug: 'profile', label: 'Profile', Icon: UserIcon },
        ].map(({ slug, label, Icon }) => {
          const matchedPage = visiblePages.find((p) => p.slug === slug);
          if (pages.length > 0 && !matchedPage) return null;
          const isActive = activeTab === slug;
          return (
            <button
              key={slug}
              type="button"
              onClick={() => {
                if (slug !== 'movies') setInitialSelectedSeries(null);
                setActiveTab(slug);
              }}
              className={`min-h-[44px] flex-1 flex flex-col items-center justify-center gap-0.5 rounded-xl transition-colors ${
                isActive ? 'text-[#B58F1F] dark:text-[#D4AF37]' : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="text-[10px] font-semibold leading-none">
                {matchedPage?.title || label}
              </span>
            </button>
          );
        })}
      </nav>

      {/* Persistent Audio Engine (500ms timeline synced with Lyrics + Offline Blob support) */}
      <PersistentAudioEngine
        track={activeTrack}
        queue={audioQueue}
        isPlaying={isAudioPlaying}
        shuffle={shuffle}
        repeatMode={repeatMode}
        audioQuality={userSettings.audioQuality}
        audioOutput={userSettings.audioOutput}
        playbackSpeed={userSettings.playbackSpeed}
        isFavorite={
          activeTrack
            ? favorites.some((f) => f.mediaId === activeTrack.id && f.mediaType === 'song')
            : false
        }
        playlists={playlists}
        onTogglePlay={() => setIsAudioPlaying((p) => !p)}
        onNext={handleNextTrack}
        onPrev={handlePrevTrack}
        onToggleShuffle={() => setShuffle((s) => !s)}
        onCycleRepeat={() =>
          setRepeatMode((m) => (m === 'off' ? 'all' : m === 'all' ? 'one' : 'off'))
        }
        onChangeQuality={(q) => handleUpdateSettings({ audioQuality: q })}
        onChangeOutput={(o) => handleUpdateSettings({ audioOutput: o })}
        onChangeSpeed={(sp) => handleUpdateSettings({ playbackSpeed: sp })}
        onToggleFavorite={() => activeTrack && handleToggleFavorite(activeTrack.id, 'song')}
        onAddToPlaylist={(plId) => activeTrack && handleAddToPlaylist(plId, activeTrack.id)}
        onDownloadTrack={() =>
          activeTrack &&
          handleDownloadMedia({
            mediaId: activeTrack.id,
            mediaType:
              activeTrack.mediaType === 'audiobook' || activeTrack.mediaType === 'podcast_episode'
                ? activeTrack.mediaType
                : 'song',
            title: activeTrack.title,
            subtitle: activeTrack.subtitle,
            artworkUrl: activeTrack.artworkUrl,
          })
        }
        onSelectFromQueue={(t) => handlePlayAudioTrack(t, audioQueue)}
        onTimeUpdateSec={(pos) => setActiveAudioTimeSec(pos)}
        onProgressTick={(pos, dur) => {
          if (
            authToken &&
            !effectiveOffline &&
            activeTrack &&
            (activeTrack.mediaType === 'song' ||
              activeTrack.mediaType === 'audiobook' ||
              activeTrack.mediaType === 'podcast_episode')
          ) {
            fetch('/api/user/history/listen', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${authToken}`,
              },
              body: JSON.stringify({
                mediaId: activeTrack.id,
                mediaType: activeTrack.mediaType,
                positionSec: Math.round(pos),
                durationSec: Math.round(dur),
              }),
            }).catch(() => {});
          }
        }}
        onVerifiedPlay={(trackId, playbackId, pos, dur) => {
          trackEvent('song_play', trackId, { playbackId, positionSec: pos, durationSec: dur });
        }}
        onEnded={() => {
          if (userSettings.autoplay) handleNextTrack();
          else setIsAudioPlaying(false);
        }}
      />

      {/* Video Player Modal */}
      {activeVideo && (
        <VideoPlayerModal
          media={{
            ...activeVideo,
            initialPositionSec:
              activeVideo.initialPositionSec ?? activeVideoPlaybackHistory?.positionSec ?? 0,
          }}
          hasNextEpisode={Boolean(
            activeVideo.mediaType === 'episode' &&
              activeVideo.seriesEpisodes &&
              activeVideo.seriesEpisodes.findIndex((e) => e.id === activeVideo.id) <
                activeVideo.seriesEpisodes.length - 1
          )}
          onNextEpisode={() => {
            if (!activeVideo.seriesEpisodes) return;
            const idx = activeVideo.seriesEpisodes.findIndex((e) => e.id === activeVideo.id);
            const nextEp = activeVideo.seriesEpisodes[idx + 1];
            if (nextEp) handlePlayEpisode(nextEp, activeVideo.seriesEpisodes);
          }}
          onClose={() => setActiveVideo(null)}
          onSavePosition={(pos, dur) => {
            if (
              authToken &&
              !effectiveOffline &&
              (activeVideo.mediaType === 'movie' ||
                activeVideo.mediaType === 'video' ||
                activeVideo.mediaType === 'episode')
            ) {
              fetch('/api/user/history/watch', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  Authorization: `Bearer ${authToken}`,
                },
                body: JSON.stringify({
                  mediaId: activeVideo.id,
                  mediaType: activeVideo.mediaType,
                  positionSec: Math.round(pos),
                  durationSec: Math.round(dur),
                }),
              }).catch(() => {});
            }
          }}
          onVerifiedView={(mediaId, playbackId, pos, dur) => {
            if (activeVideo.mediaType === 'video') {
              trackEvent('video_view', mediaId, { playbackId, positionSec: pos, durationSec: dur });
            } else {
              trackEvent('movie_view', mediaId, { playbackId, positionSec: pos, durationSec: dur });
            }
          }}
          onDownload={(quality) => {
            if (
              activeVideo.mediaType === 'movie' ||
              activeVideo.mediaType === 'video' ||
              activeVideo.mediaType === 'episode'
            ) {
              handleDownloadMedia({
                mediaId: activeVideo.id,
                mediaType: activeVideo.mediaType,
                title: activeVideo.title,
                subtitle: activeVideo.subtitle,
                artworkUrl: BRAND_IMAGES.movieCrown,
                quality,
              });
            }
          }}
        />
      )}

      {/* Book Reader Modal */}
      {activeBook && (
        <BookReaderModal
          book={activeBook}
          initialPage={currentReadingProg?.currentPage || 1}
          initialBookmarks={currentReadingProg?.bookmarks || []}
          onClose={() => setActiveBook(null)}
          onSaveProgress={(page, total, bookmarks) => {
            setReadingProgress((prev) => {
              const others = prev.filter((r) => r.bookId !== activeBook.id);
              return [
                ...others,
                {
                  id: `rp_${activeBook.id}`,
                  userId: user?.uid || 'guest',
                  bookId: activeBook.id,
                  currentPage: page,
                  totalPages: total,
                  bookmarks,
                  updatedAt: new Date().toISOString(),
                },
              ];
            });
            if (authToken && !effectiveOffline) {
              fetch('/api/user/reading', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  Authorization: `Bearer ${authToken}`,
                },
                body: JSON.stringify({
                  bookId: activeBook.id,
                  currentPage: page,
                  totalPages: total,
                  bookmarks,
                }),
              }).catch(() => {});
            }
          }}
          onDownloadBook={(book) =>
            handleDownloadMedia({
              mediaId: book.id,
              mediaType: 'book',
              title: book.title,
              subtitle: `${book.author} · ${book.format.toUpperCase()}`,
              artworkUrl: book.coverUrl,
            })
          }
        />
      )}

      {/* Universal Search Modal */}
      {showSearchModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-start justify-center p-4 sm:pt-16">
          <div className="w-full max-w-2xl rounded-3xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 shadow-2xl overflow-hidden">
            <div className="p-4 border-b border-slate-200 dark:border-white/10 flex items-center gap-2">
              <Search className="w-5 h-5 text-[#D4AF37] shrink-0" />
              <input
                type="text"
                autoFocus
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search songs, lyrics, videos, artists, movies, books…"
                className="flex-1 min-h-[42px] bg-transparent text-sm focus:outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  setShowSearchModal(false);
                  setShowVoiceModal(true);
                }}
                aria-label="Voice search"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-[#D4AF37] hover:bg-slate-100 dark:hover:bg-white/10"
              >
                <Mic className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setShowSearchModal(false)}
                aria-label="Close search"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-white/10"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="max-h-[70vh] overflow-y-auto p-4 space-y-5">
              {!searchQuery.trim() ? (
                <p className="text-xs text-slate-500 text-center py-8">
                  Type a title, artist, lyrics phrase, or genre — or tap the microphone icon to speak.
                </p>
              ) : searching ? (
                <p className="text-xs text-slate-500 text-center py-8">Searching worldwide catalog…</p>
              ) : searchResults ? (
                <>
                  {searchResults.songs.length > 0 && (
                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-[#D4AF37]">Songs</p>
                      {searchResults.songs.map((s) => (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => {
                            handlePlayAudioTrack({
                              id: s.id,
                              mediaType: 'song',
                              title: s.title,
                              subtitle: s.artistName,
                              artworkUrl: s.artworkUrl,
                              streamUrl: s.streamUrl,
                              durationSec: s.durationSec,
                              downloadAllowed: s.downloadAllowed,
                            });
                            setShowSearchModal(false);
                          }}
                          className="w-full flex items-center gap-3 p-2.5 rounded-xl hover:bg-slate-50 dark:hover:bg-white/5 text-left"
                        >
                          <SafeImage
                            src={s.artworkUrl}
                            alt={s.title}
                            className="w-10 h-10 rounded-lg object-cover"
                          />
                          <div className="min-w-0">
                            <p className="text-sm font-semibold truncate">{s.title}</p>
                            <p className="text-xs text-slate-500 truncate">
                              {s.artistName} · {s.genre}
                            </p>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}

                  {searchResults.videos && searchResults.videos.length > 0 && (
                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-[#D4AF37]">Videos</p>
                      {searchResults.videos.map((v) => (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() => {
                            handlePlayVideoItem(v);
                            setShowSearchModal(false);
                          }}
                          className="w-full flex items-center gap-3 p-2.5 rounded-xl hover:bg-slate-50 dark:hover:bg-white/5 text-left"
                        >
                          <SafeImage
                            src={v.thumbnailUrl}
                            alt={v.title}
                            className="w-14 h-10 rounded-lg object-cover"
                          />
                          <div className="min-w-0">
                            <p className="text-sm font-semibold truncate">{v.title}</p>
                            <p className="text-xs text-slate-500 truncate">
                              {v.artistOrCreator} · {v.category.replace('_', ' ')}
                            </p>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}

                  {searchResults.lyrics && searchResults.lyrics.length > 0 && (
                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-[#D4AF37]">Lyrics</p>
                      {searchResults.lyrics.map((l) => (
                        <button
                          key={l.id}
                          type="button"
                          onClick={() => {
                            setActiveTab('library');
                            setShowSearchModal(false);
                          }}
                          className="w-full flex items-center gap-3 p-2.5 rounded-xl hover:bg-slate-50 dark:hover:bg-white/5 text-left"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-semibold truncate">{l.title}</p>
                            <p className="text-xs text-slate-500 truncate">
                              {l.artistName} · {l.lyricsText.slice(0, 60)}…
                            </p>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}

                  {searchResults.movies.length > 0 && (
                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-[#D4AF37]">Movies</p>
                      {searchResults.movies.map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => {
                            handlePlayMovie(m);
                            setShowSearchModal(false);
                          }}
                          className="w-full flex items-center gap-3 p-2.5 rounded-xl hover:bg-slate-50 dark:hover:bg-white/5 text-left"
                        >
                          <SafeImage
                            src={m.posterUrl}
                            alt={m.title}
                            className="w-10 h-14 rounded-lg object-cover"
                          />
                          <div className="min-w-0">
                            <p className="text-sm font-semibold truncate">{m.title}</p>
                            <p className="text-xs text-slate-500 truncate">
                              {m.genre} · {m.releaseYear}
                            </p>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}

                  {searchResults.books.length > 0 && (
                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-[#D4AF37]">Digital Books</p>
                      {searchResults.books.map((b) => (
                        <button
                          key={b.id}
                          type="button"
                          onClick={() => {
                            setActiveBook(b);
                            setShowSearchModal(false);
                          }}
                          className="w-full flex items-center gap-3 p-2.5 rounded-xl hover:bg-slate-50 dark:hover:bg-white/5 text-left"
                        >
                          <SafeImage
                            src={b.coverUrl}
                            alt={b.title}
                            className="w-10 h-14 rounded-lg object-cover"
                          />
                          <div className="min-w-0">
                            <p className="text-sm font-semibold truncate">{b.title}</p>
                            <p className="text-xs text-slate-500 truncate">
                              {b.author} · {b.format.toUpperCase()}
                            </p>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}

                  {searchResults.audiobooks.length > 0 && (
                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-[#D4AF37]">Audiobooks</p>
                      {searchResults.audiobooks.map((ab) => (
                        <button
                          key={ab.id}
                          type="button"
                          onClick={() => {
                            handlePlayAudioTrack({
                              id: ab.id,
                              mediaType: 'audiobook',
                              title: ab.title,
                              subtitle: ab.author,
                              artworkUrl: ab.coverUrl,
                              streamUrl: ab.streamUrl,
                              durationSec: ab.durationSec,
                              downloadAllowed: ab.downloadAllowed,
                            });
                            setShowSearchModal(false);
                          }}
                          className="w-full flex items-center gap-3 p-2.5 rounded-xl hover:bg-slate-50 dark:hover:bg-white/5 text-left"
                        >
                          <SafeImage
                            src={ab.coverUrl}
                            alt={ab.title}
                            className="w-10 h-10 rounded-lg object-cover"
                          />
                          <div className="min-w-0">
                            <p className="text-sm font-semibold truncate">{ab.title}</p>
                            <p className="text-xs text-slate-500 truncate">{ab.author}</p>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}

                  {searchResults.songs.length +
                    (searchResults.videos?.length || 0) +
                    (searchResults.lyrics?.length || 0) +
                    searchResults.movies.length +
                    searchResults.books.length +
                    searchResults.audiobooks.length +
                    searchResults.series.length +
                    searchResults.podcasts.length ===
                    0 && (
                    <p className="text-xs text-slate-500 text-center py-8">
                      No matching results found for "{searchQuery}".
                    </p>
                  )}
                </>
              ) : null}
            </div>
          </div>
        </div>
      )}

      {/* Voice Search & Personal Voice Notes Modal */}
      <VoiceSearchModal
        open={showVoiceModal}
        onClose={() => setShowVoiceModal(false)}
        onVoiceSearchQuery={(q) => {
          setSearchQuery(q);
          setShowSearchModal(true);
        }}
        voiceNotes={voiceNotes}
        onAddVoiceNote={(note) => setVoiceNotes((prev) => [note, ...prev])}
        onDeleteVoiceNote={(id) => {
          const found = voiceNotes.find((n) => n.id === id);
          if (found) URL.revokeObjectURL(found.blobUrl);
          setVoiceNotes((prev) => prev.filter((n) => n.id !== id));
        }}
      />

      {/* Mobile Data Cellular Download Confirmation Modal */}
      {cellularPrompt && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#14141B] border border-[#D4AF37]/40 p-6 space-y-4 shadow-2xl">
            <h3 className="text-lg font-display font-bold">Confirm Mobile Data Download</h3>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              You are connected via cellular mobile data. Downloading{' '}
              <strong>{cellularPrompt.req.title}</strong> (~
              {((cellularPrompt.req.estimatedBytes || 0) / (1024 * 1024)).toFixed(1)} MB) will count toward your mobile carrier allowance.
            </p>
            <div className="flex flex-wrap gap-2 justify-end pt-1">
              <button
                type="button"
                onClick={() => setCellularPrompt(null)}
                className="min-h-[40px] px-4 rounded-xl border border-slate-200 dark:border-white/15 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const req = cellularPrompt.req;
                  setCellularPrompt(null);
                  handleDownloadMedia(req, true);
                }}
                className="min-h-[40px] px-4 rounded-xl bg-[#D4AF37] text-[#0B0B0F] text-xs font-semibold"
              >
                Download Using Mobile Data
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Full Role-Scoped CMS Console (Online + AES-GCM Offline Admin Workspace) */}
      {showAdminCms && user && user.role !== 'user' && (authToken || offlineAdminUnlocked) && (
        <AdminDashboardView
          authToken={authToken || ''}
          userRole={user.role}
          userUid={user.uid}
          isOfflineMode={effectiveOffline}
          offlineAdminDrafts={offlineAdminDrafts}
          onClose={() => setShowAdminCms(false)}
          onRefreshBootstrap={async () => {
            if (authToken && !effectiveOffline) {
              await fetchBootstrap(authToken);
            } else {
              const vault = await unlockEncryptedAdminVault(user.uid);
              if (vault) setOfflineAdminDrafts(vault.drafts || []);
            }
          }}
          onSyncNow={triggerSyncNow}
        />
      )}

      {/* Windows Desktop Keyboard Shortcuts Overlay */}
      {showShortcutsModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-3xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-display font-bold inline-flex items-center gap-2">
                <Keyboard className="w-5 h-5 text-[#D4AF37]" />
                <span>Desktop Keyboard Shortcuts</span>
              </h2>
              <button
                type="button"
                onClick={() => setShowShortcutsModal(false)}
                aria-label="Close shortcuts"
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl hover:bg-slate-100 dark:hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2 text-xs">
              {[
                { key: 'Ctrl+K or /', desc: 'Open Universal Search' },
                { key: 'Space', desc: 'Play / Pause active audio track' },
                { key: 'Alt + Left / Right', desc: 'Previous / Next audio track' },
                { key: '?', desc: 'Toggle Keyboard Shortcuts help' },
                { key: 'Esc', desc: 'Close open modal dialogs' },
              ].map((s) => (
                <div
                  key={s.key}
                  className="flex items-center justify-between py-2 border-b border-slate-100 dark:border-white/5"
                >
                  <span className="text-slate-600 dark:text-slate-300">{s.desc}</span>
                  <kbd className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-white/10 font-mono-tabular font-semibold">
                    {s.key}
                  </kbd>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Global Toast */}
      {toastMessage && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 rounded-2xl bg-[#14141B] text-[#F5F2EB] border border-[#D4AF37]/50 px-4 py-2.5 text-xs font-semibold shadow-2xl">
          {toastMessage}
        </div>
      )}
    </div>
  );
}
