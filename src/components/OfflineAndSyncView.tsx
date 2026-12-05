import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookText,
  CheckCircle2,
  Cloud,
  CloudOff,
  Download,
  FileText,
  Film,
  HardDrive,
  ListMusic,
  Music,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Trash2,
  Video,
  Wifi,
  WifiOff,
  XCircle,
} from 'lucide-react';
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type {
  ActiveAudioTrack,
  DownloadItem,
  DownloadNetworkPreference,
  ListeningHistoryItem,
  OfflineAdminDraft,
  OfflineSavedLyric,
  OperatingMode,
  Playlist,
  PlaylistItem,
  Song,
  SyncOperationRecord,
  SyncStatusLabel,
  WatchHistoryItem,
} from '../types.ts';
import { formatDataBytes } from '../services/networkMonitor.ts';
import {
  clearCompletedSyncOps,
  clearOfflineCategory,
  computeStorageBreakdown,
  deleteOfflineLyric,
  listSyncOps,
  type StorageBreakdown,
} from '../services/offlineStorage.ts';
import { SafeImage } from './SafeImage.tsx';

interface OfflineAndSyncViewProps {
  operatingMode: OperatingMode;
  effectiveOffline: boolean;
  isNavigatorOnline: boolean;
  syncStatusLabel: SyncStatusLabel;
  lastSyncedAt: string | null;
  downloadNetworkMode: DownloadNetworkPreference;
  downloads: DownloadItem[];
  savedLyrics: OfflineSavedLyric[];
  playlists: Playlist[];
  playlistItems: PlaylistItem[];
  songs: Song[];
  watchHistory: WatchHistoryItem[];
  listeningHistory: ListeningHistoryItem[];
  offlineBlobUrls: Record<string, string>;
  activeTrackId?: string;
  isAudioPlaying?: boolean;
  offlineAdminDrafts?: OfflineAdminDraft[];
  userId: string;
  onChangeOperatingMode: (mode: OperatingMode) => void;
  onChangeDownloadNetworkMode: (mode: DownloadNetworkPreference) => void;
  onSyncNow: () => Promise<void>;
  onResolveConflict: (op: SyncOperationRecord, resolution: 'keep_local' | 'keep_server') => Promise<void>;
  onPauseDownload: (id: string) => void;
  onResumeDownload: (item: DownloadItem) => void;
  onCancelDownload: (id: string) => void;
  onDeleteDownload: (id: string) => void;
  onPlayDownloaded: (item: DownloadItem, offlineUrl?: string) => void;
  onPlayTrack: (track: ActiveAudioTrack, queue?: ActiveAudioTrack[]) => void;
  onRefreshSavedLyrics: () => void;
  onNotify: (msg: string) => void;
}

const STORAGE_QUOTA_MB = 512;

export const OfflineAndSyncView: React.FC<OfflineAndSyncViewProps> = ({
  operatingMode,
  effectiveOffline,
  isNavigatorOnline,
  syncStatusLabel,
  lastSyncedAt,
  downloadNetworkMode,
  downloads,
  savedLyrics,
  playlists,
  playlistItems,
  songs,
  watchHistory,
  listeningHistory,
  offlineBlobUrls,
  activeTrackId,
  isAudioPlaying,
  offlineAdminDrafts = [],
  userId,
  onChangeOperatingMode,
  onChangeDownloadNetworkMode,
  onSyncNow,
  onResolveConflict,
  onPauseDownload,
  onResumeDownload,
  onCancelDownload,
  onDeleteDownload,
  onPlayDownloaded,
  onPlayTrack,
  onRefreshSavedLyrics,
  onNotify,
}) => {
  const [subTab, setSubTab] = useState<
    | 'music'
    | 'movies'
    | 'videos'
    | 'lyrics'
    | 'playlists'
    | 'recent'
    | 'pending'
    | 'storage'
    | 'settings'
    | 'sync'
  >('music');
  const [breakdown, setBreakdown] = useState<StorageBreakdown>({
    musicBytes: 0,
    moviesBytes: 0,
    videosBytes: 0,
    lyricsBytes: 0,
    otherBytes: 0,
    totalBytes: 0,
    counts: { music: 0, movies: 0, videos: 0, lyrics: 0, other: 0 },
  });
  const [syncOps, setSyncOps] = useState<SyncOperationRecord[]>([]);
  const [selectedLyric, setSelectedLyric] = useState<OfflineSavedLyric | null>(null);
  const [clearConfirmCategory, setClearConfirmCategory] = useState<
    'music' | 'movies' | 'videos' | 'lyrics' | 'all' | null
  >(null);
  const [syncBusy, setSyncBusy] = useState(false);

  const refreshMetrics = useCallback(async () => {
    const [b, ops] = await Promise.all([computeStorageBreakdown(), listSyncOps(userId)]);
    setBreakdown(b);
    setSyncOps(ops);
  }, [userId]);

  useEffect(() => {
    refreshMetrics();
  }, [refreshMetrics, downloads.length, savedLyrics.length, syncStatusLabel]);

  const downloadedMusic = useMemo(
    () =>
      downloads.filter(
        (d) =>
          d.status === 'completed' &&
          (d.mediaType === 'song' || d.mediaType === 'audiobook' || d.mediaType === 'podcast_episode')
      ),
    [downloads]
  );

  const downloadedMovies = useMemo(
    () =>
      downloads.filter(
        (d) => d.status === 'completed' && (d.mediaType === 'movie' || d.mediaType === 'episode')
      ),
    [downloads]
  );

  const downloadedVideos = useMemo(
    () => downloads.filter((d) => d.status === 'completed' && d.mediaType === 'video'),
    [downloads]
  );

  const pendingDownloads = useMemo(
    () => downloads.filter((d) => d.status !== 'completed' && d.status !== 'cancelled'),
    [downloads]
  );

  const offlinePlaylists = useMemo(() => {
    const completedSongIds = new Set(downloadedMusic.map((d) => d.mediaId));
    return playlists.map((pl) => {
      const items = playlistItems
        .filter((pi) => pi.playlistId === pl.id)
        .filter((pi) => pi.isDeviceTrack || completedSongIds.has(pi.songId));
      return { pl, items };
    });
  }, [playlists, playlistItems, downloadedMusic]);

  const storageChartData = useMemo(() => {
    const toMb = (bytes: number) => Number((bytes / (1024 * 1024)).toFixed(3));
    const usedMb = toMb(breakdown.totalBytes);
    const freeMb = Math.max(0, Number((STORAGE_QUOTA_MB - usedMb).toFixed(3)));
    return [
      {
        name: 'Offline Vault',
        Music: toMb(breakdown.musicBytes),
        Movies: toMb(breakdown.moviesBytes),
        Videos: toMb(breakdown.videosBytes),
        Lyrics: toMb(breakdown.lyricsBytes),
        Free: freeMb,
      },
    ];
  }, [breakdown]);

  const handleConfirmClear = async () => {
    if (!clearConfirmCategory) return;
    const removed = await clearOfflineCategory(clearConfirmCategory);
    if (clearConfirmCategory === 'all' || clearConfirmCategory === 'music') {
      downloadedMusic.forEach((d) => onDeleteDownload(d.id));
    }
    if (clearConfirmCategory === 'all' || clearConfirmCategory === 'movies') {
      downloadedMovies.forEach((d) => onDeleteDownload(d.id));
    }
    if (clearConfirmCategory === 'all' || clearConfirmCategory === 'videos') {
      downloadedVideos.forEach((d) => onDeleteDownload(d.id));
    }
    if (clearConfirmCategory === 'all' || clearConfirmCategory === 'lyrics') {
      onRefreshSavedLyrics();
    }
    setClearConfirmCategory(null);
    await refreshMetrics();
    onNotify(`Cleared ${removed} cached offline item(s) (${clearConfirmCategory.toUpperCase()}).`);
  };

  const pendingOps = syncOps.filter((o) => o.status === 'pending' || o.status === 'syncing');
  const failedOps = syncOps.filter((o) => o.status === 'failed');
  const conflictOps = syncOps.filter((o) => o.status === 'conflict');
  const completedOps = syncOps.filter((o) => o.status === 'completed');

  const statusTone =
    syncStatusLabel === 'SYNC FAILED'
      ? 'bg-red-500/15 text-red-400 border-red-500/30'
      : syncStatusLabel === 'WAITING FOR INTERNET' || syncStatusLabel === 'OFFLINE'
        ? 'bg-amber-500/15 text-amber-400 border-amber-500/30'
        : syncStatusLabel === 'SYNCHRONIZING'
          ? 'bg-sky-500/15 text-sky-400 border-sky-500/30'
          : 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30';

  return (
    <div className="space-y-6">
      {/* Header + 3-Mode Control Bar */}
      <div className="rounded-3xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-[#D4AF37]/25 p-5 sm:p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl sm:text-3xl font-display font-bold text-slate-900 dark:text-[#F5F2EB]">
                Offline Workspace &amp; Sync Center
              </h1>
              <span
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg border text-[11px] font-bold tracking-wide ${statusTone}`}
              >
                {effectiveOffline ? <WifiOff className="w-3.5 h-3.5" /> : <Wifi className="w-3.5 h-3.5" />}
                <span>{syncStatusLabel}</span>
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5">
              Hybrid Permanent Storage · Local vault synced with PAMZ Cloud ·{' '}
              {isNavigatorOnline ? 'Internet Connected' : 'Internet Disconnected'}
              {lastSyncedAt ? ` · Last sync: ${new Date(lastSyncedAt).toLocaleTimeString()}` : ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { id: 'online', label: 'ONLINE', Icon: Cloud },
                { id: 'offline', label: 'OFFLINE', Icon: CloudOff },
                { id: 'automatic', label: 'AUTOMATIC MODE', Icon: RefreshCw },
              ] as const
            ).map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => onChangeOperatingMode(id)}
                className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
                  operatingMode === id
                    ? 'bg-[#D4AF37] text-[#0B0B0F]'
                    : 'bg-slate-100 dark:bg-[#0B0B0F] border border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{label}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Sub-navigation */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
          {[
            { id: 'music', label: `Downloaded Music (${downloadedMusic.length})`, Icon: Music },
            { id: 'movies', label: `Downloaded Movies (${downloadedMovies.length})`, Icon: Film },
            { id: 'videos', label: `Downloaded Videos (${downloadedVideos.length})`, Icon: Video },
            { id: 'lyrics', label: `Saved Lyrics (${savedLyrics.length})`, Icon: BookText },
            { id: 'playlists', label: `Offline Playlists (${offlinePlaylists.length})`, Icon: ListMusic },
            { id: 'recent', label: 'Recently Played', Icon: Play },
            { id: 'pending', label: `Pending (${pendingDownloads.length})`, Icon: Download },
            { id: 'storage', label: 'Storage Manager', Icon: HardDrive },
            { id: 'sync', label: `Sync Queue (${pendingOps.length + failedOps.length + conflictOps.length})`, Icon: RefreshCw },
            { id: 'settings', label: 'Offline Settings', Icon: Wifi },
          ].map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setSubTab(id as typeof subTab);
                setSelectedLyric(null);
              }}
              className={`min-h-[38px] px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                subTab === id
                  ? 'bg-[#D4AF37] text-[#0B0B0F]'
                  : 'bg-slate-50 dark:bg-[#0B0B0F] border border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Downloaded Music / Movies / Videos */}
      {(subTab === 'music' || subTab === 'movies' || subTab === 'videos') && (
        <div className="rounded-2xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 divide-y divide-slate-100 dark:divide-white/5">
          {(() => {
            const list =
              subTab === 'music' ? downloadedMusic : subTab === 'movies' ? downloadedMovies : downloadedVideos;
            if (list.length === 0) {
              return (
                <div className="p-10 text-center space-y-2">
                  <Download className="w-8 h-8 text-[#D4AF37] mx-auto opacity-80" />
                  <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                    No downloaded {subTab} saved offline yet
                  </p>
                  <p className="text-xs text-slate-500">
                    Save authorized items while connected to play them seamlessly without internet.
                  </p>
                </div>
              );
            }
            return list.map((item) => {
              const isPlayingThis = activeTrackId === item.mediaId && isAudioPlaying;
              return (
                <div key={item.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3.5 min-w-0 flex-1">
                    <SafeImage
                      src={item.artworkUrl}
                      alt={item.title}
                      className="w-14 h-14 rounded-xl object-cover shrink-0"
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">{item.title}</p>
                      <p className="text-xs text-slate-500 truncate mt-0.5">
                        {item.subtitle} · {item.quality} · {formatDataBytes(item.sizeBytes || 0)}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onPlayDownloaded(item, offlineBlobUrls[item.id])}
                      className="min-h-[40px] px-4 rounded-xl bg-[#D4AF37] text-[#0B0B0F] text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      {isPlayingThis ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 fill-current" />}
                      <span>{isPlayingThis ? 'Playing' : 'Play Offline'}</span>
                    </button>
                    <button
                      type="button"
                      aria-label={`Remove ${item.title}`}
                      onClick={() => onDeleteDownload(item.id)}
                      className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-red-500 hover:bg-red-500/10"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            });
          })()}
        </div>
      )}

      {/* Saved Lyrics Offline */}
      {subTab === 'lyrics' && (
        selectedLyric ? (
          <div className="rounded-3xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 p-6 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setSelectedLyric(null)}
                className="text-xs font-semibold text-[#B58F1F] dark:text-[#D4AF37]"
              >
                ← All Saved Lyrics
              </button>
              <button
                type="button"
                onClick={async () => {
                  await deleteOfflineLyric(selectedLyric.lyricId);
                  setSelectedLyric(null);
                  onRefreshSavedLyrics();
                  await refreshMetrics();
                  onNotify('Removed lyric from offline vault.');
                }}
                className="min-h-[36px] px-3 rounded-xl text-xs text-red-400 border border-red-500/20 hover:bg-red-500/10"
              >
                Remove Offline Copy
              </button>
            </div>
            <div>
              <h2 className="text-2xl font-display font-bold">{selectedLyric.title}</h2>
              <p className="text-xs text-slate-500 mt-1">
                {selectedLyric.artistName}
                {selectedLyric.albumTitle ? ` · ${selectedLyric.albumTitle}` : ''} · Saved{' '}
                {new Date(selectedLyric.savedAt).toLocaleDateString()}
              </p>
            </div>
            <pre className="whitespace-pre-wrap font-sans text-sm leading-relaxed text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-[#0B0B0F] rounded-2xl p-5 border border-slate-200 dark:border-white/10">
              {selectedLyric.lyricsText}
            </pre>
            {selectedLyric.copyAllowed ? (
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(selectedLyric.lyricsText);
                  onNotify('Lyrics copied to clipboard.');
                }}
                className="min-h-[40px] px-4 rounded-xl bg-[#D4AF37] text-[#0B0B0F] text-xs font-semibold"
              >
                Copy Lyrics
              </button>
            ) : (
              <p className="text-xs text-amber-500">Copying disabled by copyright holder — offline reading enabled.</p>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {savedLyrics.length === 0 ? (
              <div className="md:col-span-2 rounded-2xl border border-dashed border-slate-300 dark:border-white/15 p-10 text-center">
                <FileText className="w-8 h-8 text-[#D4AF37] mx-auto mb-2 opacity-80" />
                <p className="text-sm font-semibold">No offline lyrics saved yet</p>
                <p className="text-xs text-slate-500 mt-1">Open any lyric in Library → Lyrics and tap Save Offline.</p>
              </div>
            ) : (
              savedLyrics.map((ly) => (
                <div
                  key={ly.lyricId}
                  className="rounded-2xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 p-4 flex items-center justify-between gap-3"
                >
                  <button
                    type="button"
                    onClick={() => setSelectedLyric(ly)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <p className="text-sm font-semibold truncate">{ly.title}</p>
                    <p className="text-xs text-slate-500 truncate mt-0.5">
                      {ly.artistName} · {formatDataBytes(ly.sizeBytes)}
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedLyric(ly)}
                    className="min-h-[38px] px-3.5 rounded-xl bg-[#D4AF37] text-[#0B0B0F] text-xs font-semibold"
                  >
                    Read
                  </button>
                </div>
              ))
            )}
          </div>
        )
      )}

      {/* Offline Playlists */}
      {subTab === 'playlists' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {offlinePlaylists.length === 0 ? (
            <div className="md:col-span-2 rounded-2xl border border-dashed border-slate-300 dark:border-white/15 p-10 text-center text-xs text-slate-500">
              Create playlists in Music tab and download songs to build offline playlists.
            </div>
          ) : (
            offlinePlaylists.map(({ pl, items }) => (
              <div
                key={pl.id}
                className="rounded-2xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 p-4 space-y-3"
              >
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h3 className="text-base font-display font-bold">{pl.title}</h3>
                    <p className="text-xs text-slate-500">{items.length} offline-available track(s)</p>
                  </div>
                  {items.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        const queue: ActiveAudioTrack[] = items
                          .map((pi) => {
                            const dl = downloadedMusic.find((d) => d.mediaId === pi.songId);
                            const song = songs.find((s) => s.id === pi.songId);
                            const streamUrl = (dl && offlineBlobUrls[dl.id]) || pi.streamUrl || song?.streamUrl || '';
                            if (!streamUrl) return null;
                            return {
                              id: pi.songId,
                              mediaType: pi.isDeviceTrack ? 'device_audio' : 'song',
                              title: pi.title || song?.title || 'Track',
                              subtitle: pi.subtitle || song?.artistName || 'PAMZ Offline',
                              artworkUrl: pi.artworkUrl || song?.artworkUrl || '',
                              streamUrl,
                              durationSec: pi.durationSec || song?.durationSec || 26,
                              downloadAllowed: false,
                            } as ActiveAudioTrack;
                          })
                          .filter(Boolean) as ActiveAudioTrack[];
                        if (queue[0]) onPlayTrack(queue[0], queue);
                      }}
                      className="min-h-[38px] px-3.5 rounded-xl bg-[#D4AF37] text-[#0B0B0F] text-xs font-semibold"
                    >
                      Play Offline
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Recently Played Offline */}
      {subTab === 'recent' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="rounded-2xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 p-4 space-y-3">
            <h3 className="text-base font-display font-bold">Recent Listening</h3>
            {listeningHistory.length === 0 ? (
              <p className="text-xs text-slate-500">No recent listening records cached yet.</p>
            ) : (
              listeningHistory.slice(0, 10).map((lh) => {
                const s = songs.find((x) => x.id === lh.mediaId);
                return (
                  <div key={lh.id} className="flex items-center justify-between text-xs py-1.5 border-b border-slate-100 dark:border-white/5 last:border-0">
                    <span className="font-medium truncate">{s?.title || lh.mediaId}</span>
                    <span className="font-mono-tabular text-slate-500">{lh.positionSec}s / {lh.durationSec}s</span>
                  </div>
                );
              })
            )}
          </div>
          <div className="rounded-2xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 p-4 space-y-3">
            <h3 className="text-base font-display font-bold">Recent Watching</h3>
            {watchHistory.length === 0 ? (
              <p className="text-xs text-slate-500">No recent watch history cached yet.</p>
            ) : (
              watchHistory.slice(0, 10).map((wh) => (
                <div key={wh.id} className="flex items-center justify-between text-xs py-1.5 border-b border-slate-100 dark:border-white/5 last:border-0">
                  <span className="font-medium truncate">{wh.mediaId}</span>
                  <span className="font-mono-tabular text-slate-500">{wh.positionSec}s / {wh.durationSec}s</span>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Pending / Active Downloads */}
      {subTab === 'pending' && (
        <div className="rounded-2xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 divide-y divide-slate-100 dark:divide-white/5">
          {pendingDownloads.length === 0 ? (
            <p className="p-8 text-center text-xs text-slate-500">No pending or queued downloads.</p>
          ) : (
            pendingDownloads.map((item) => (
              <div key={item.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold truncate">{item.title}</p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {item.status.toUpperCase()} · {item.progressPct}% ·{' '}
                    {effectiveOffline ? 'WAITING FOR INTERNET' : item.failureReason || 'Transfer active'}
                  </p>
                  <div className="mt-2 h-1.5 w-full max-w-sm rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
                    <div className="h-full bg-[#D4AF37]" style={{ width: `${item.progressPct}%` }} />
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {item.status === 'downloading' ? (
                    <button
                      type="button"
                      onClick={() => onPauseDownload(item.id)}
                      className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-white/15 text-xs font-semibold inline-flex items-center gap-1"
                    >
                      <Pause className="w-3.5 h-3.5" />
                      <span>Pause</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onResumeDownload(item)}
                      className="min-h-[38px] px-3 rounded-xl bg-[#D4AF37] text-[#0B0B0F] text-xs font-semibold inline-flex items-center gap-1"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Resume</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onCancelDownload(item.id)}
                    className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-400 hover:text-amber-500"
                    aria-label="Cancel download"
                  >
                    <XCircle className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Storage Manager (Recharts Horizontal Disk Usage Visualization + Per-Category Clear Cache) */}
      {subTab === 'storage' && (
        <div className="space-y-5">
          <div className="rounded-3xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-xl font-display font-bold">Offline Storage Manager</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Disk usage across downloaded Music, Movies, Videos, and Lyrics saved in your private IndexedDB vault
                </p>
              </div>
              <div className="text-right">
                <p className="text-lg font-mono-tabular font-bold text-[#D4AF37]">
                  {formatDataBytes(breakdown.totalBytes)}
                </p>
                <p className="text-[11px] text-slate-500">of {STORAGE_QUOTA_MB} MB offline vault allocation</p>
              </div>
            </div>

            {/* Recharts Stacked Visual Disk Usage Bar */}
            <div className="w-full h-24 rounded-2xl bg-slate-50 dark:bg-[#0B0B0F] border border-slate-200 dark:border-white/10 p-3">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={storageChartData} layout="vertical" margin={{ top: 4, right: 12, left: 4, bottom: 4 }}>
                  <XAxis type="number" domain={[0, STORAGE_QUOTA_MB]} hide />
                  <YAxis type="category" dataKey="name" hide />
                  <Tooltip
                    formatter={(value: unknown, name: unknown) => [`${Number(value || 0).toFixed(2)} MB`, String(name)]}
                    contentStyle={{
                      backgroundColor: '#14141B',
                      borderColor: 'rgba(212,175,55,0.4)',
                      borderRadius: '12px',
                      fontSize: '12px',
                      color: '#F5F2EB',
                    }}
                  />
                  <Bar dataKey="Music" stackId="disk" fill="#D4AF37" radius={[8, 0, 0, 8]} />
                  <Bar dataKey="Movies" stackId="disk" fill="#38BDF8" />
                  <Bar dataKey="Videos" stackId="disk" fill="#A855F7" />
                  <Bar dataKey="Lyrics" stackId="disk" fill="#10B981" />
                  <Bar dataKey="Free" stackId="disk" fill="#27272F" radius={[0, 8, 8, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>

            {/* Category Cards & Per-Category Clear Cache */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {[
                {
                  key: 'music' as const,
                  label: 'Music Audio',
                  color: '#D4AF37',
                  bytes: breakdown.musicBytes,
                  count: breakdown.counts.music,
                },
                {
                  key: 'movies' as const,
                  label: 'Movies & Series',
                  color: '#38BDF8',
                  bytes: breakdown.moviesBytes,
                  count: breakdown.counts.movies,
                },
                {
                  key: 'videos' as const,
                  label: 'Videos',
                  color: '#A855F7',
                  bytes: breakdown.videosBytes,
                  count: breakdown.counts.videos,
                },
                {
                  key: 'lyrics' as const,
                  label: 'Saved Lyrics',
                  color: '#10B981',
                  bytes: breakdown.lyricsBytes,
                  count: breakdown.counts.lyrics,
                },
              ].map((cat) => (
                <div
                  key={cat.key}
                  className="rounded-2xl bg-slate-50 dark:bg-[#0B0B0F] border border-slate-200 dark:border-white/10 p-4 flex flex-col justify-between gap-3"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 text-xs font-semibold">
                        <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: cat.color }} />
                        <span>{cat.label}</span>
                      </span>
                      <span className="text-[11px] font-mono-tabular text-slate-500">{cat.count} item(s)</span>
                    </div>
                    <p className="mt-2 text-lg font-mono-tabular font-bold">{formatDataBytes(cat.bytes)}</p>
                  </div>
                  <button
                    type="button"
                    disabled={cat.count === 0 && cat.bytes === 0}
                    onClick={() => setClearConfirmCategory(cat.key)}
                    className="min-h-[36px] px-3 rounded-xl border border-red-500/30 text-red-400 text-xs font-semibold hover:bg-red-500/10 disabled:opacity-40"
                  >
                    Clear Cache
                  </button>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-end pt-2 border-t border-slate-200 dark:border-white/10">
              <button
                type="button"
                onClick={() => setClearConfirmCategory('all')}
                className="min-h-[42px] px-4 rounded-xl bg-red-600/90 hover:bg-red-600 text-white text-xs font-semibold inline-flex items-center gap-2"
              >
                <Trash2 className="w-4 h-4" />
                <span>Clear All Offline Cache</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Synchronization Center */}
      {subTab === 'sync' && (
        <div className="space-y-5">
          <div className="rounded-3xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-xl font-display font-bold">Cloud Synchronization Center</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Accounts, playlists, favourites, listening &amp; watch history, and settings sync automatically when connected.
                </p>
              </div>
              <div className="flex items-center gap-2">
                {completedOps.length > 0 && (
                  <button
                    type="button"
                    onClick={async () => {
                      await clearCompletedSyncOps(userId);
                      await refreshMetrics();
                    }}
                    className="min-h-[40px] px-3.5 rounded-xl border border-slate-200 dark:border-white/15 text-xs font-semibold"
                  >
                    Clear History
                  </button>
                )}
                <button
                  type="button"
                  disabled={syncBusy || effectiveOffline}
                  onClick={async () => {
                    setSyncBusy(true);
                    try {
                      await onSyncNow();
                      await refreshMetrics();
                    } finally {
                      setSyncBusy(false);
                    }
                  }}
                  className="min-h-[40px] px-4 rounded-xl bg-[#D4AF37] text-[#0B0B0F] text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncBusy ? 'animate-spin' : ''}`} />
                  <span>{effectiveOffline ? 'Waiting for Internet' : syncBusy ? 'Synchronizing…' : 'Sync Now'}</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[
                { label: 'Pending Changes', val: pendingOps.length, tone: 'text-amber-400' },
                { label: 'Failed Syncs', val: failedOps.length, tone: 'text-red-400' },
                { label: 'Conflicts', val: conflictOps.length, tone: 'text-orange-400' },
                { label: 'Completed Syncs', val: completedOps.length, tone: 'text-emerald-400' },
              ].map((stat) => (
                <div key={stat.label} className="rounded-2xl bg-slate-50 dark:bg-[#0B0B0F] border border-slate-200 dark:border-white/10 p-3.5">
                  <p className="text-[11px] text-slate-500">{stat.label}</p>
                  <p className={`text-xl font-mono-tabular font-bold mt-1 ${stat.tone}`}>{stat.val}</p>
                </div>
              ))}
            </div>

            {offlineAdminDrafts.length > 0 && (
              <div className="rounded-2xl bg-[#D4AF37]/10 border border-[#D4AF37]/30 p-4 space-y-2">
                <p className="text-xs font-bold text-[#D4AF37]">
                  Offline Admin Workspace Drafts ({offlineAdminDrafts.length})
                </p>
                {offlineAdminDrafts.map((d) => (
                  <div key={d.id} className="flex items-center justify-between text-xs py-1">
                    <span className="truncate font-medium">
                      [{d.collection}] {d.title}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-black/30 text-[#D4AF37] font-mono-tabular text-[11px]">
                      {d.statusLabel}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {syncOps.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500 flex flex-col items-center gap-2">
                <CheckCircle2 className="w-7 h-7 text-emerald-500" />
                <span>All devices &amp; cloud records are fully synchronized.</span>
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-white/5">
                {syncOps.map((op) => (
                  <div key={op.operationId} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold">
                        {op.action.toUpperCase()} {op.entityType} · {op.entityId}
                      </p>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        Status: <span className="font-semibold uppercase">{op.status}</span> · Updated{' '}
                        {new Date(op.localUpdatedAt).toLocaleString()}
                        {op.error ? ` · ${op.error}` : ''}
                      </p>
                    </div>
                    {op.status === 'conflict' && (
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={async () => {
                            await onResolveConflict(op, 'keep_local');
                            await refreshMetrics();
                          }}
                          className="min-h-[34px] px-3 rounded-lg bg-[#D4AF37] text-[#0B0B0F] text-xs font-semibold"
                        >
                          Keep Local
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await onResolveConflict(op, 'keep_server');
                            await refreshMetrics();
                          }}
                          className="min-h-[34px] px-3 rounded-lg border border-slate-300 dark:border-white/20 text-xs font-semibold"
                        >
                          Keep Server
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Offline Settings */}
      {subTab === 'settings' && (
        <div className="rounded-3xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 p-6 space-y-5">
          <div>
            <h2 className="text-xl font-display font-bold">Offline &amp; Network Mode Settings</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Choose how PAMZ behaves online, offline, and which network connections allow media downloads.
            </p>
          </div>
          <div className="space-y-4 max-w-xl">
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Operating Mode</span>
              <select
                value={operatingMode}
                onChange={(e) => onChangeOperatingMode(e.target.value as OperatingMode)}
                className="w-full min-h-[44px] rounded-xl bg-slate-50 dark:bg-[#0B0B0F] border border-slate-200 dark:border-white/15 px-3.5 text-sm"
              >
                <option value="automatic">Automatic Mode (Auto-detect &amp; sync seamlessly)</option>
                <option value="online">Online Mode (Prefer live cloud catalog)</option>
                <option value="offline">Offline Mode (Play downloaded &amp; cached vault only)</option>
              </select>
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">Download Network</span>
              <select
                value={downloadNetworkMode}
                onChange={(e) => onChangeDownloadNetworkMode(e.target.value as DownloadNetworkPreference)}
                className="w-full min-h-[44px] rounded-xl bg-slate-50 dark:bg-[#0B0B0F] border border-slate-200 dark:border-white/15 px-3.5 text-sm"
              >
                <option value="wifi_only">Wi-Fi only</option>
                <option value="mobile_only">Mobile data only</option>
                <option value="any">Wi-Fi or mobile data</option>
              </select>
            </label>
          </div>
        </div>
      )}

      {/* Inline Clear Cache Confirmation Modal */}
      {clearConfirmCategory && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="max-w-sm w-full rounded-3xl bg-white dark:bg-[#14141B] border border-[#D4AF37]/40 p-6 space-y-4 shadow-2xl">
            <div className="flex items-center gap-3 text-amber-500">
              <AlertTriangle className="w-6 h-6 shrink-0" />
              <h3 className="text-base font-display font-bold text-slate-900 dark:text-white">
                Clear Offline {clearConfirmCategory.toUpperCase()} Cache?
              </h3>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              This removes locally cached {clearConfirmCategory} files on this device to free storage space. Your cloud library, playlists, and favourites remain safely stored in PAMZ Cloud.
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setClearConfirmCategory(null)}
                className="min-h-[40px] px-4 rounded-xl border border-slate-200 dark:border-white/15 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmClear}
                className="min-h-[40px] px-4 rounded-xl bg-red-600 text-white text-xs font-semibold"
              >
                Clear Now
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
