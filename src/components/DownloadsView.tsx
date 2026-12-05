import React, { useMemo, useState } from 'react';
import {
  Download,
  HardDrive,
  Pause,
  Play,
  RotateCcw,
  Trash2,
  Wifi,
  WifiOff,
  XCircle,
} from 'lucide-react';
import type { DownloadItem, DownloadNetworkPreference } from '../types.ts';
import { SafeImage } from './SafeImage.tsx';

interface DownloadsViewProps {
  downloads: DownloadItem[];
  wifiOnly: boolean;
  downloadNetworkMode?: DownloadNetworkPreference;
  isOffline?: boolean;
  offlineBlobUrls: Record<string, string>;
  onPauseDownload: (id: string) => void;
  onResumeDownload: (item: DownloadItem) => void;
  onCancelDownload: (id: string) => void;
  onDeleteDownload: (id: string) => void;
  onPlayDownloaded: (item: DownloadItem, offlineUrl?: string) => void;
}

export const DownloadsView: React.FC<DownloadsViewProps> = ({
  downloads,
  wifiOnly,
  downloadNetworkMode,
  isOffline = false,
  offlineBlobUrls,
  onPauseDownload,
  onResumeDownload,
  onCancelDownload,
  onDeleteDownload,
  onPlayDownloaded,
}) => {
  const [category, setCategory] = useState<'all' | DownloadItem['mediaType']>('all');

  const filtered = useMemo(() => {
    if (category === 'all') return downloads;
    return downloads.filter((d) => d.mediaType === category);
  }, [downloads, category]);

  const totalBytes = downloads.reduce((acc, d) => acc + (d.sizeBytes || 0), 0);
  const totalMb = (totalBytes / (1024 * 1024)).toFixed(2);

  const networkLabel =
    downloadNetworkMode === 'wifi_only' || (!downloadNetworkMode && wifiOnly)
      ? 'Wi-Fi Only'
      : downloadNetworkMode === 'mobile_only'
        ? 'Mobile Data Only'
        : 'Wi-Fi or Mobile Data';

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-display font-bold text-slate-900 dark:text-[#F5F2EB]">
            Download Center
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Authorized offline media saved to device storage · Respects licensing, network preferences &amp; expiration
          </p>
        </div>

        <div className="flex items-center gap-3 rounded-2xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 px-4 py-2.5 text-xs">
          <HardDrive className="w-4 h-4 text-[#D4AF37]" />
          <span className="font-mono-tabular font-semibold">{totalMb} MB used</span>
          <span className="text-slate-400">·</span>
          <span className="inline-flex items-center gap-1 text-slate-500">
            {isOffline ? <WifiOff className="w-3.5 h-3.5 text-amber-500" /> : <Wifi className="w-3.5 h-3.5 text-emerald-500" />}
            <span>{isOffline ? 'Offline' : networkLabel}</span>
          </span>
        </div>
      </div>

      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
        {[
          { id: 'all', label: 'All Downloads' },
          { id: 'song', label: 'Music' },
          { id: 'video', label: 'Videos' },
          { id: 'movie', label: 'Movies' },
          { id: 'episode', label: 'TV Episodes' },
          { id: 'audiobook', label: 'Audiobooks' },
          { id: 'podcast_episode', label: 'Podcasts' },
          { id: 'book', label: 'eBooks' },
        ].map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => setCategory(c.id as typeof category)}
            className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
              category === c.id
                ? 'bg-[#D4AF37] text-[#0B0B0F]'
                : 'bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300'
            }`}
          >
            {c.label}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-white/15 p-10 text-center">
          <Download className="w-8 h-8 text-[#D4AF37] mx-auto mb-2 opacity-80" />
          <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
            No downloads in this category
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Items with authorized download permissions show a Save or Download button across Music, Videos, Movies, and Books.
          </p>
        </div>
      ) : (
        <div className="rounded-2xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 divide-y divide-slate-100 dark:divide-white/5">
          {filtered.map((item) => {
            const offlineUrl = offlineBlobUrls[item.id];
            const waitingForNet =
              item.status === 'waiting_for_internet' ||
              ((item.status === 'queued' || item.status === 'paused') && isOffline);
            return (
              <div key={item.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-3.5 min-w-0 flex-1">
                  <SafeImage
                    src={item.artworkUrl}
                    alt={item.title}
                    className="w-14 h-14 rounded-xl object-cover shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                        {item.title}
                      </p>
                      {waitingForNet && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-500/15 text-amber-500 uppercase shrink-0">
                          WAITING FOR INTERNET
                        </span>
                      )}
                      {item.status === 'completed' && offlineUrl && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-500 uppercase shrink-0">
                          Device Cached
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 truncate mt-0.5">
                      {item.mediaType.replace('_', ' ')} · {item.quality} ·{' '}
                      <span className="font-mono-tabular">
                        {item.progressPct}% · {(item.sizeBytes / 1024).toFixed(0)} KB
                      </span>{' '}
                      · <span className="capitalize">{item.status}</span>
                    </p>
                    <div className="mt-2 h-1.5 w-full max-w-xs rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
                      <div
                        className="h-full bg-[#D4AF37] transition-all duration-150"
                        style={{ width: `${item.progressPct}%` }}
                      />
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {item.status === 'completed' && (
                    <>
                      <button
                        type="button"
                        onClick={() => onPlayDownloaded(item, offlineUrl)}
                        className="min-h-[40px] px-3.5 rounded-xl bg-[#D4AF37] text-[#0B0B0F] text-xs font-semibold inline-flex items-center gap-1.5"
                      >
                        <Play className="w-3.5 h-3.5 fill-current" />
                        <span>Play Offline</span>
                      </button>
                      <a
                        href={offlineUrl || item.fileUrl}
                        download={item.title}
                        className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-white/15 text-xs font-semibold inline-flex items-center gap-1"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Save File</span>
                      </a>
                    </>
                  )}
                  {item.status === 'downloading' && (
                    <button
                      type="button"
                      onClick={() => onPauseDownload(item.id)}
                      className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-white/15 text-xs font-semibold inline-flex items-center gap-1"
                    >
                      <Pause className="w-3.5 h-3.5" />
                      <span>Pause</span>
                    </button>
                  )}
                  {(item.status === 'paused' ||
                    item.status === 'failed' ||
                    item.status === 'queued' ||
                    item.status === 'waiting_for_internet') && (
                    <button
                      type="button"
                      onClick={() => onResumeDownload(item)}
                      className="min-h-[40px] px-3 rounded-xl bg-[#D4AF37] text-[#0B0B0F] text-xs font-semibold inline-flex items-center gap-1"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>{item.status === 'failed' ? 'Retry' : 'Resume'}</span>
                    </button>
                  )}
                  {item.status !== 'completed' && item.status !== 'cancelled' && (
                    <button
                      type="button"
                      aria-label="Cancel download"
                      onClick={() => onCancelDownload(item.id)}
                      className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-400 hover:text-amber-500"
                    >
                      <XCircle className="w-4 h-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label="Delete download"
                    onClick={() => onDeleteDownload(item.id)}
                    className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-red-500 hover:bg-red-500/10"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
