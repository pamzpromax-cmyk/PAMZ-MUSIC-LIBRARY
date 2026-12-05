import React, { useMemo, useState } from 'react';
import {
  Bookmark,
  Check,
  Copy,
  Download,
  FileText,
  Film,
  Heart,
  Lock,
  Music,
  Pause,
  Play,
  Search,
  Tv,
  Video as VideoIcon,
} from 'lucide-react';
import type {
  ActiveAudioTrack,
  AdvertisementItem,
  Album,
  Artist,
  DownloadItem,
  FavoriteItem,
  LyricItem,
  Movie,
  MusicCategory,
  OfflineSavedLyric,
  Series,
  Song,
  VideoCategory,
  VideoItem,
} from '../types.ts';
import { AdBanner } from './AdBanner.tsx';
import { SafeImage } from './SafeImage.tsx';

export type LibraryMainCategory = 'music_audio' | 'lyrics' | 'videos' | 'movies';

interface LibraryViewProps {
  songs: Song[];
  albums: Album[];
  artists: Artist[];
  musicCategories: MusicCategory[];
  lyrics: LyricItem[];
  videos: VideoItem[];
  movies: Movie[];
  series: Series[];
  downloads: DownloadItem[];
  favorites: FavoriteItem[];
  offlineLyrics: OfflineSavedLyric[];
  activeTrackId?: string;
  isAudioPlaying: boolean;
  activeAudioTimeSec: number;
  isOfflineMode: boolean;
  ads: AdvertisementItem[];
  initialCategory?: LibraryMainCategory;
  onPlayAudio: (track: ActiveAudioTrack, queue?: ActiveAudioTrack[]) => void;
  onTogglePlayPause: () => void;
  onPlayVideo: (video: VideoItem) => void;
  onPlayMovie: (movie: Movie, trailer?: boolean) => void;
  onOpenSeries: (series: Series) => void;
  onDownloadMedia: (item: {
    mediaId: string;
    mediaType: 'song' | 'movie' | 'video';
    title: string;
    subtitle: string;
    artworkUrl: string;
  }) => void;
  onToggleFavorite: (mediaId: string, mediaType: FavoriteItem['mediaType']) => void;
  onSaveOfflineLyric: (lyric: LyricItem) => void;
  onRemoveOfflineLyric: (lyricId: string) => void;
  onNavigateMusicStudio: () => void;
  onNavigateMoviesCinema: () => void;
  onTrackAd: (type: 'ad_impression' | 'ad_click', adId: string) => void;
}

const VIDEO_CATEGORY_LABELS: { id: 'all' | VideoCategory; label: string }[] = [
  { id: 'all', label: 'All Videos' },
  { id: 'music_video', label: 'Music Videos' },
  { id: 'short', label: 'Shorts' },
  { id: 'entertainment', label: 'Entertainment' },
  { id: 'educational', label: 'Educational' },
  { id: 'other', label: 'Other' },
];

export const LibraryView: React.FC<LibraryViewProps> = ({
  songs,
  albums,
  artists,
  musicCategories,
  lyrics,
  videos,
  movies,
  series,
  downloads,
  favorites,
  offlineLyrics,
  activeTrackId,
  isAudioPlaying,
  activeAudioTimeSec,
  isOfflineMode,
  ads,
  initialCategory = 'music_audio',
  onPlayAudio,
  onTogglePlayPause,
  onPlayVideo,
  onPlayMovie,
  onOpenSeries,
  onDownloadMedia,
  onToggleFavorite,
  onSaveOfflineLyric,
  onRemoveOfflineLyric,
  onNavigateMusicStudio,
  onNavigateMoviesCinema,
  onTrackAd,
}) => {
  const [category, setCategory] = useState<LibraryMainCategory>(initialCategory);
  const [query, setQuery] = useState('');
  const [selectedMusicCategoryId, setSelectedMusicCategoryId] = useState<string>('all');
  const [selectedVideoCategory, setSelectedVideoCategory] = useState<'all' | VideoCategory>('all');
  const [selectedLyric, setSelectedLyric] = useState<LyricItem | null>(null);
  const [copiedLyricId, setCopiedLyricId] = useState<string | null>(null);
  const [selectedMovieDetail, setSelectedMovieDetail] = useState<Movie | null>(null);

  const q = query.trim().toLowerCase();

  const queueFromSongs = (list: Song[]): ActiveAudioTrack[] =>
    list.map((s) => ({
      id: s.id,
      mediaType: 'song',
      title: s.title,
      subtitle: s.artistName,
      artworkUrl: s.artworkUrl,
      streamUrl: s.streamUrl,
      durationSec: s.durationSec,
      downloadAllowed: s.downloadAllowed,
    }));

  const getDownloadState = (mediaId: string, mediaType: DownloadItem['mediaType']) =>
    downloads.find((d) => d.mediaId === mediaId && d.mediaType === mediaType);

  const isFavorite = (mediaId: string, mediaType: FavoriteItem['mediaType']) =>
    favorites.some((f) => f.mediaId === mediaId && f.mediaType === mediaType);

  const activeMusicCategories = useMemo(
    () =>
      [...musicCategories]
        .filter((mc) => mc.enabled && mc.status === 'published')
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [musicCategories]
  );

  const filteredSongs = useMemo(() => {
    return songs.filter((s) => {
      const catObj = activeMusicCategories.find((c) => c.id === selectedMusicCategoryId);
      const matchCat =
        selectedMusicCategoryId === 'all' ||
        s.categoryId === selectedMusicCategoryId ||
        (catObj && s.genre.toLowerCase() === catObj.name.toLowerCase());
      const matchQ =
        !q ||
        s.title.toLowerCase().includes(q) ||
        s.artistName.toLowerCase().includes(q) ||
        (s.albumTitle || '').toLowerCase().includes(q) ||
        s.genre.toLowerCase().includes(q);
      return matchCat && matchQ;
    });
  }, [songs, activeMusicCategories, selectedMusicCategoryId, q]);

  const filteredLyrics = useMemo(() => {
    return lyrics.filter((l) => {
      if (isOfflineMode) {
        const isSavedOffline = offlineLyrics.some((ol) => ol.lyricId === l.id);
        if (!isSavedOffline && lyrics.length > 0 && offlineLyrics.length > 0) {
          // Still show cached lyrics from snapshot; highlight offline saved ones
        }
      }
      return (
        !q ||
        l.title.toLowerCase().includes(q) ||
        l.artistName.toLowerCase().includes(q) ||
        (l.albumTitle || '').toLowerCase().includes(q) ||
        l.lyricsText.toLowerCase().includes(q)
      );
    });
  }, [lyrics, offlineLyrics, isOfflineMode, q]);

  const filteredVideos = useMemo(() => {
    return videos.filter((v) => {
      const matchCat = selectedVideoCategory === 'all' || v.category === selectedVideoCategory;
      const matchQ =
        !q ||
        v.title.toLowerCase().includes(q) ||
        v.artistOrCreator.toLowerCase().includes(q) ||
        v.description.toLowerCase().includes(q);
      return matchCat && matchQ;
    });
  }, [videos, selectedVideoCategory, q]);

  const filteredMovies = useMemo(() => {
    return movies.filter(
      (m) =>
        !q ||
        m.title.toLowerCase().includes(q) ||
        m.genre.toLowerCase().includes(q) ||
        (m.cast || []).some((c) => c.toLowerCase().includes(q)) ||
        (m.directors || []).some((d) => d.toLowerCase().includes(q))
    );
  }, [movies, q]);

  const activeSyncIndex = useMemo(() => {
    if (!selectedLyric?.syncedLines?.length) return -1;
    const linked = selectedLyric.songId && activeTrackId === selectedLyric.songId;
    if (!linked) return -1;
    let idx = -1;
    for (let i = 0; i < selectedLyric.syncedLines.length; i += 1) {
      if (activeAudioTimeSec >= selectedLyric.syncedLines[i].timeSec) {
        idx = i;
      }
    }
    return idx;
  }, [selectedLyric, activeTrackId, activeAudioTimeSec]);

  const handleCopyLyrics = async (lyric: LyricItem) => {
    if (!lyric.copyAllowed) return;
    try {
      await navigator.clipboard.writeText(`${lyric.title} — ${lyric.artistName}\n\n${lyric.lyricsText}`);
      setCopiedLyricId(lyric.id);
      setTimeout(() => setCopiedLyricId(null), 2000);
    } catch {
      // Clipboard blocked in restricted iframe fallback
    }
  };

  const libraryAd = ads.find((a) => a.placement === 'library_feed') || ads[1] || ads[0];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-display font-bold text-slate-900 dark:text-[#F5F2EB]">
            PAMZ Library
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Explore Music Audio, Synced Lyrics, Videos, and Cinema — online or from saved offline storage
          </p>
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search library…"
            className="w-full min-h-[42px] rounded-xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/15 pl-10 pr-3.5 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#D4AF37]"
          />
        </div>
      </div>

      {/* Strictly 4 Main Categories */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        {[
          { id: 'music_audio' as const, label: 'Music Audio', count: songs.length, icon: Music },
          { id: 'lyrics' as const, label: 'Lyrics', count: lyrics.length, icon: FileText },
          { id: 'videos' as const, label: 'Videos', count: videos.length, icon: VideoIcon },
          { id: 'movies' as const, label: 'Movies', count: movies.length, icon: Film },
        ].map((cat) => {
          const Icon = cat.icon;
          const active = category === cat.id;
          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => {
                setCategory(cat.id);
                setSelectedLyric(null);
                setSelectedMovieDetail(null);
              }}
              className={`min-h-[54px] rounded-2xl px-4 py-3 text-left border transition-all flex items-center justify-between gap-2 ${
                active
                  ? 'bg-[#D4AF37] text-[#0B0B0F] border-[#D4AF37] shadow-lg shadow-[#D4AF37]/15'
                  : 'bg-white dark:bg-[#14141B] border-slate-200 dark:border-white/10 text-slate-800 dark:text-[#F5F2EB] hover:border-[#D4AF37]/40'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#0B0B0F]' : 'text-[#D4AF37]'}`} />
                <span className="text-xs sm:text-sm font-display font-bold truncate">{cat.label}</span>
              </div>
              <span
                className={`text-[11px] font-mono-tabular px-2 py-0.5 rounded-lg ${
                  active ? 'bg-[#0B0B0F]/15 text-[#0B0B0F]' : 'bg-slate-100 dark:bg-white/5 text-slate-500'
                }`}
              >
                {cat.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* 1. MUSIC AUDIO */}
      {category === 'music_audio' && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
              <button
                type="button"
                onClick={() => setSelectedMusicCategoryId('all')}
                className={`min-h-[36px] px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap ${
                  selectedMusicCategoryId === 'all'
                    ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                    : 'bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300'
                }`}
              >
                All Categories
              </button>
              {activeMusicCategories.map((mc) => (
                <button
                  key={mc.id}
                  type="button"
                  onClick={() => setSelectedMusicCategoryId(mc.id)}
                  className={`min-h-[36px] px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap ${
                    selectedMusicCategoryId === mc.id
                      ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                      : 'bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {mc.name}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={onNavigateMusicStudio}
              className="text-xs font-semibold text-[#B58F1F] dark:text-[#D4AF37] hover:underline"
            >
              Open Full Music Studio ({artists.length} Artists · {albums.length} Albums) →
            </button>
          </div>

          <div className="rounded-2xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 divide-y divide-slate-100 dark:divide-white/5">
            {filteredSongs.length === 0 ? (
              <p className="p-8 text-center text-sm text-slate-500">No songs match your search or category.</p>
            ) : (
              filteredSongs.map((song) => {
                const isCurrent = activeTrackId === song.id;
                const dl = getDownloadState(song.id, 'song');
                const fav = isFavorite(song.id, 'song');
                return (
                  <div
                    key={song.id}
                    className={`flex items-center gap-3 p-3.5 transition-colors ${
                      isCurrent ? 'bg-[#D4AF37]/10' : 'hover:bg-slate-50 dark:hover:bg-white/5'
                    }`}
                  >
                    <SafeImage src={song.artworkUrl} alt={song.title} className="w-12 h-12 rounded-xl object-cover shrink-0" />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">{song.title}</p>
                      <p className="text-xs text-slate-500 truncate mt-0.5">
                        {song.artistName} · {song.albumTitle || song.genre}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (isCurrent) {
                          onTogglePlayPause();
                        } else {
                          onPlayAudio(queueFromSongs([song])[0], queueFromSongs(filteredSongs));
                        }
                      }}
                      className={`min-h-[36px] px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 ${
                        isCurrent
                          ? 'bg-[#D4AF37] text-[#0B0B0F]'
                          : 'bg-slate-100 dark:bg-white/10 text-slate-900 dark:text-white hover:bg-[#D4AF37] hover:text-[#0B0B0F]'
                      }`}
                    >
                      {isCurrent && isAudioPlaying ? (
                        <>
                          <Pause className="w-3.5 h-3.5" />
                          <span>Playing</span>
                        </>
                      ) : isCurrent ? (
                        <>
                          <Play className="w-3.5 h-3.5 fill-current" />
                          <span>Paused</span>
                        </>
                      ) : (
                        <>
                          <Play className="w-3.5 h-3.5 fill-current" />
                          <span>Play</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      aria-label={`Favorite ${song.title}`}
                      onClick={() => onToggleFavorite(song.id, 'song')}
                      className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-400 hover:text-[#D4AF37]"
                    >
                      <Heart className={`w-4 h-4 ${fav ? 'fill-[#D4AF37] text-[#D4AF37]' : ''}`} />
                    </button>
                    {song.downloadAllowed && (
                      <button
                        type="button"
                        onClick={() =>
                          onDownloadMedia({
                            mediaId: song.id,
                            mediaType: 'song',
                            title: song.title,
                            subtitle: song.artistName,
                            artworkUrl: song.artworkUrl,
                          })
                        }
                        className={`min-h-[36px] px-2.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1 ${
                          dl?.status === 'completed'
                            ? 'border-emerald-500/40 text-emerald-500 bg-emerald-500/10'
                            : 'border-slate-200 dark:border-white/15 text-slate-600 dark:text-slate-300 hover:border-[#D4AF37]'
                        }`}
                      >
                        {dl?.status === 'completed' ? (
                          <>
                            <Check className="w-3.5 h-3.5" />
                            <span className="hidden sm:inline">Saved</span>
                          </>
                        ) : dl?.status === 'downloading' ? (
                          <span>Saving…</span>
                        ) : (
                          <>
                            <Download className="w-3.5 h-3.5" />
                            <span className="hidden sm:inline">Save</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* 2. LYRICS */}
      {category === 'lyrics' && (
        selectedLyric ? (
          <div className="rounded-3xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setSelectedLyric(null)}
                className="text-xs font-semibold text-[#B58F1F] dark:text-[#D4AF37]"
              >
                ← All Lyrics
              </button>
              <div className="flex flex-wrap items-center gap-2">
                {(() => {
                  const linkedSong = songs.find((s) => s.id === selectedLyric.songId);
                  if (!linkedSong) return null;
                  const playingThis = activeTrackId === linkedSong.id && isAudioPlaying;
                  return (
                    <button
                      type="button"
                      onClick={() => {
                        if (activeTrackId === linkedSong.id) onTogglePlayPause();
                        else onPlayAudio(queueFromSongs([linkedSong])[0], queueFromSongs(songs));
                      }}
                      className="min-h-[38px] px-3.5 rounded-xl bg-[#D4AF37] text-[#0B0B0F] text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      {playingThis ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 fill-current" />}
                      <span>{playingThis ? 'Pause Song' : 'Play Linked Song'}</span>
                    </button>
                  );
                })()}

                {(() => {
                  const saved = offlineLyrics.some((ol) => ol.lyricId === selectedLyric.id);
                  return (
                    <button
                      type="button"
                      onClick={() =>
                        saved ? onRemoveOfflineLyric(selectedLyric.id) : onSaveOfflineLyric(selectedLyric)
                      }
                      className={`min-h-[38px] px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 ${
                        saved
                          ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-500'
                          : 'border-slate-200 dark:border-white/15 hover:border-[#D4AF37]'
                      }`}
                    >
                      {saved ? <Check className="w-3.5 h-3.5" /> : <Download className="w-3.5 h-3.5" />}
                      <span>{saved ? 'Saved Offline' : 'Save Offline'}</span>
                    </button>
                  );
                })()}

                {selectedLyric.copyAllowed ? (
                  <button
                    type="button"
                    onClick={() => handleCopyLyrics(selectedLyric)}
                    className="min-h-[38px] px-3.5 rounded-xl border border-slate-200 dark:border-white/15 text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>{copiedLyricId === selectedLyric.id ? 'Copied!' : 'Copy Lyrics'}</span>
                  </button>
                ) : (
                  <span className="min-h-[38px] px-3 rounded-xl bg-slate-100 dark:bg-white/5 text-xs text-slate-500 inline-flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5" />
                    <span>Copy Restricted</span>
                  </span>
                )}
              </div>
            </div>

            <div>
              <p className="text-xs font-semibold text-[#D4AF37]">
                {selectedLyric.artistName}
                {selectedLyric.albumTitle ? ` · ${selectedLyric.albumTitle}` : ''}
                {selectedLyric.language ? ` · ${selectedLyric.language}` : ''}
              </p>
              <h2 className="text-2xl font-display font-bold mt-1">{selectedLyric.title}</h2>
            </div>

            {selectedLyric.syncedLines && selectedLyric.syncedLines.length > 0 ? (
              <div className="rounded-2xl bg-slate-50 dark:bg-[#0B0B0F] border border-slate-200 dark:border-white/10 p-5 space-y-2.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-2">
                  Live Synced Lyrics (500ms precision)
                </p>
                {selectedLyric.syncedLines.map((line, i) => {
                  const active = i === activeSyncIndex;
                  return (
                    <p
                      key={`${line.timeSec}-${i}`}
                      className={`text-sm sm:text-base transition-all duration-200 rounded-lg px-2.5 py-1.5 ${
                        active
                          ? 'bg-[#D4AF37]/20 text-[#D4AF37] font-display font-bold scale-[1.01]'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      <span className="text-[11px] font-mono-tabular opacity-60 mr-3">
                        {Math.floor(line.timeSec / 60)}:{String(Math.floor(line.timeSec % 60)).padStart(2, '0')}
                      </span>
                      {line.text}
                    </p>
                  );
                })}
              </div>
            ) : (
              <div className="rounded-2xl bg-slate-50 dark:bg-[#0B0B0F] border border-slate-200 dark:border-white/10 p-5 whitespace-pre-wrap text-sm leading-7 text-slate-700 dark:text-slate-200">
                {selectedLyric.lyricsText}
              </div>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filteredLyrics.length === 0 ? (
              <p className="col-span-full p-8 text-center text-sm text-slate-500">
                No published lyrics match your filter.
              </p>
            ) : (
              filteredLyrics.map((l) => {
                const isSaved = offlineLyrics.some((ol) => ol.lyricId === l.id);
                const fav = isFavorite(l.id, 'lyric');
                return (
                  <div
                    key={l.id}
                    className="rounded-2xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 p-4 flex flex-col justify-between gap-3"
                  >
                    <button type="button" onClick={() => setSelectedLyric(l)} className="text-left">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-[#D4AF37] uppercase">
                          {l.syncedLines?.length ? 'Synced Lyrics' : 'Lyrics'} · {l.language || 'English'}
                        </span>
                        {isSaved && (
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-500">
                            Offline Ready
                          </span>
                        )}
                      </div>
                      <h3 className="text-base font-display font-bold mt-1 truncate">{l.title}</h3>
                      <p className="text-xs text-slate-500 truncate">
                        {l.artistName} {l.albumTitle ? `· ${l.albumTitle}` : ''}
                      </p>
                      <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2 mt-2 italic">
                        {l.lyricsText}
                      </p>
                    </button>
                    <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-white/5">
                      <button
                        type="button"
                        onClick={() => setSelectedLyric(l)}
                        className="text-xs font-semibold text-[#B58F1F] dark:text-[#D4AF37]"
                      >
                        Read Full Lyrics →
                      </button>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          aria-label={`Favorite ${l.title}`}
                          onClick={() => onToggleFavorite(l.id, 'lyric')}
                          className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-lg text-slate-400 hover:text-[#D4AF37]"
                        >
                          <Heart className={`w-4 h-4 ${fav ? 'fill-[#D4AF37] text-[#D4AF37]' : ''}`} />
                        </button>
                        <button
                          type="button"
                          onClick={() => (isSaved ? onRemoveOfflineLyric(l.id) : onSaveOfflineLyric(l))}
                          className="min-h-[34px] px-2.5 rounded-lg border border-slate-200 dark:border-white/15 text-xs font-semibold inline-flex items-center gap-1"
                        >
                          {isSaved ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Download className="w-3.5 h-3.5" />}
                          <span>{isSaved ? 'Saved' : 'Offline'}</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )
      )}

      {/* 3. VIDEOS */}
      {category === 'videos' && (
        <div className="space-y-4">
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
            {VIDEO_CATEGORY_LABELS.map((vc) => (
              <button
                key={vc.id}
                type="button"
                onClick={() => setSelectedVideoCategory(vc.id)}
                className={`min-h-[36px] px-3.5 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap ${
                  selectedVideoCategory === vc.id
                    ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                    : 'bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300'
                }`}
              >
                {vc.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {filteredVideos.length === 0 ? (
              <p className="col-span-full p-8 text-center text-sm text-slate-500">No videos match your filter.</p>
            ) : (
              filteredVideos.map((vid) => {
                const dl = getDownloadState(vid.id, 'video');
                const fav = isFavorite(vid.id, 'video');
                return (
                  <div
                    key={vid.id}
                    className="rounded-2xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 overflow-hidden flex flex-col justify-between"
                  >
                    <button
                      type="button"
                      onClick={() => onPlayVideo(vid)}
                      className="relative aspect-video w-full group text-left"
                    >
                      <SafeImage src={vid.thumbnailUrl} alt={vid.title} className="w-full h-full object-cover" />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent flex items-center justify-center">
                        <span className="w-12 h-12 rounded-full bg-[#D4AF37] text-[#0B0B0F] flex items-center justify-center shadow-lg group-hover:scale-105 transition-transform">
                          <Play className="w-5 h-5 fill-current ml-0.5" />
                        </span>
                      </div>
                      <span className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded-lg bg-black/70 text-[10px] font-semibold uppercase text-[#D4AF37]">
                        {vid.category.replace('_', ' ')}
                      </span>
                      <span className="absolute bottom-2.5 right-2.5 px-2 py-0.5 rounded bg-black/75 text-[11px] font-mono-tabular text-white">
                        {Math.floor(vid.durationSec / 60)}:{String(vid.durationSec % 60).padStart(2, '0')}
                      </span>
                    </button>

                    <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                      <div>
                        <h3 className="text-base font-display font-bold line-clamp-1">{vid.title}</h3>
                        <p className="text-xs text-slate-500 mt-0.5">
                          {vid.artistOrCreator} · {vid.viewCount.toLocaleString()} views
                        </p>
                        <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2 mt-1.5">
                          {vid.description}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 pt-2 border-t border-slate-100 dark:border-white/5">
                        <button
                          type="button"
                          onClick={() => onPlayVideo(vid)}
                          className="flex-1 min-h-[38px] rounded-xl bg-[#D4AF37] text-[#0B0B0F] text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                        >
                          <Play className="w-3.5 h-3.5 fill-current" />
                          <span>Watch</span>
                        </button>
                        <button
                          type="button"
                          aria-label={`Favorite ${vid.title}`}
                          onClick={() => onToggleFavorite(vid.id, 'video')}
                          className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl border border-slate-200 dark:border-white/15"
                        >
                          <Heart className={`w-4 h-4 ${fav ? 'fill-[#D4AF37] text-[#D4AF37]' : 'text-slate-400'}`} />
                        </button>
                        {vid.downloadAllowed && (
                          <button
                            type="button"
                            onClick={() =>
                              onDownloadMedia({
                                mediaId: vid.id,
                                mediaType: 'video',
                                title: vid.title,
                                subtitle: vid.artistOrCreator,
                                artworkUrl: vid.thumbnailUrl,
                              })
                            }
                            className={`min-h-[38px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1 ${
                              dl?.status === 'completed'
                                ? 'border-emerald-500/40 text-emerald-500 bg-emerald-500/10'
                                : 'border-slate-200 dark:border-white/15'
                            }`}
                          >
                            {dl?.status === 'completed' ? <Check className="w-3.5 h-3.5" /> : <Download className="w-3.5 h-3.5" />}
                            <span>{dl?.status === 'completed' ? 'Saved' : 'Save'}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* 4. MOVIES */}
      {category === 'movies' && (
        selectedMovieDetail ? (
          <div className="rounded-3xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 p-6 space-y-5">
            <button
              type="button"
              onClick={() => setSelectedMovieDetail(null)}
              className="text-xs font-semibold text-[#B58F1F] dark:text-[#D4AF37]"
            >
              ← Back to Movies
            </button>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <SafeImage
                src={selectedMovieDetail.posterUrl}
                alt={selectedMovieDetail.title}
                className="w-full aspect-[3/4] rounded-2xl object-cover"
              />
              <div className="md:col-span-2 flex flex-col justify-between space-y-4">
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[#D4AF37]">
                    <span>{selectedMovieDetail.genre}</span>
                    <span>·</span>
                    <span>{selectedMovieDetail.releaseDate || selectedMovieDetail.releaseYear}</span>
                    {selectedMovieDetail.ageRating && (
                      <span className="px-2 py-0.5 rounded bg-[#D4AF37]/15 border border-[#D4AF37]/40">
                        {selectedMovieDetail.ageRating}
                      </span>
                    )}
                    <span className="text-slate-500 font-normal">
                      {selectedMovieDetail.viewCount.toLocaleString()} views
                    </span>
                  </div>
                  <h2 className="text-2xl sm:text-3xl font-display font-bold">{selectedMovieDetail.title}</h2>
                  <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    {selectedMovieDetail.description}
                  </p>
                  {selectedMovieDetail.directors && selectedMovieDetail.directors.length > 0 && (
                    <p className="text-xs text-slate-500">
                      <span className="font-semibold text-slate-700 dark:text-slate-300">Directors:</span>{' '}
                      {selectedMovieDetail.directors.join(', ')}
                    </p>
                  )}
                  {selectedMovieDetail.cast && selectedMovieDetail.cast.length > 0 && (
                    <p className="text-xs text-slate-500">
                      <span className="font-semibold text-slate-700 dark:text-slate-300">Cast:</span>{' '}
                      {selectedMovieDetail.cast.join(', ')}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => onPlayMovie(selectedMovieDetail, false)}
                    className="min-h-[44px] px-5 rounded-xl bg-[#D4AF37] text-[#0B0B0F] text-sm font-semibold inline-flex items-center gap-2"
                  >
                    <Play className="w-4 h-4 fill-current" />
                    <span>Watch Movie</span>
                  </button>
                  {selectedMovieDetail.trailerUrl && (
                    <button
                      type="button"
                      onClick={() => onPlayMovie(selectedMovieDetail, true)}
                      className="min-h-[44px] px-4 rounded-xl border border-slate-300 dark:border-white/15 text-xs font-semibold"
                    >
                      Play Trailer
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onToggleFavorite(selectedMovieDetail.id, 'movie')}
                    className="min-h-[44px] px-4 rounded-xl border border-slate-300 dark:border-white/15 text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <Bookmark
                      className={`w-4 h-4 ${
                        isFavorite(selectedMovieDetail.id, 'movie') ? 'fill-[#D4AF37] text-[#D4AF37]' : ''
                      }`}
                    />
                    <span>{isFavorite(selectedMovieDetail.id, 'movie') ? 'Saved' : 'Watchlist'}</span>
                  </button>
                  {selectedMovieDetail.downloadAllowed && (
                    <button
                      type="button"
                      onClick={() =>
                        onDownloadMedia({
                          mediaId: selectedMovieDetail.id,
                          mediaType: 'movie',
                          title: selectedMovieDetail.title,
                          subtitle: `${selectedMovieDetail.genre} · ${selectedMovieDetail.releaseYear}`,
                          artworkUrl: selectedMovieDetail.posterUrl,
                        })
                      }
                      className="min-h-[44px] px-4 rounded-xl border border-[#D4AF37]/40 text-[#B58F1F] dark:text-[#D4AF37] text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <Download className="w-4 h-4" />
                      <span>
                        {getDownloadState(selectedMovieDetail.id, 'movie')?.status === 'completed'
                          ? 'Saved Offline'
                          : 'Download'}
                      </span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-slate-500">
                Full-length films, trailers, cast &amp; crew metadata, and TV series
              </p>
              <button
                type="button"
                onClick={onNavigateMoviesCinema}
                className="text-xs font-semibold text-[#B58F1F] dark:text-[#D4AF37] hover:underline"
              >
                Open Full Cinema &amp; TV Series →
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
              {filteredMovies.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setSelectedMovieDetail(m)}
                  className="text-left rounded-2xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 overflow-hidden hover:border-[#D4AF37]/50 transition-colors"
                >
                  <div className="relative aspect-[3/4]">
                    <SafeImage src={m.posterUrl} alt={m.title} className="w-full h-full object-cover" />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-transparent to-transparent" />
                    {m.ageRating && (
                      <span className="absolute top-2.5 right-2.5 px-2 py-0.5 rounded bg-black/75 text-[10px] font-semibold text-[#D4AF37]">
                        {m.ageRating}
                      </span>
                    )}
                    <span className="absolute bottom-2.5 left-2.5 text-xs font-semibold text-white inline-flex items-center gap-1">
                      <Film className="w-3.5 h-3.5 text-[#D4AF37]" />
                      <span>Details &amp; Watch</span>
                    </span>
                  </div>
                  <div className="p-3">
                    <p className="text-sm font-semibold truncate">{m.title}</p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      {m.genre} · {m.releaseDate || m.releaseYear}
                    </p>
                  </div>
                </button>
              ))}
            </div>

            {series.length > 0 && (
              <div className="pt-4 border-t border-slate-200 dark:border-white/10 space-y-3">
                <h2 className="text-base font-display font-bold flex items-center gap-2">
                  <Tv className="w-4 h-4 text-[#D4AF37]" />
                  <span>TV Series &amp; Seasons</span>
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {series.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => onOpenSeries(s)}
                      className="flex items-center gap-4 text-left rounded-2xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 p-3.5 hover:border-[#D4AF37]/50"
                    >
                      <SafeImage src={s.posterUrl} alt={s.title} className="w-16 h-22 rounded-xl object-cover shrink-0" />
                      <div className="min-w-0">
                        <p className="text-[11px] font-semibold text-[#D4AF37]">{s.genre}</p>
                        <p className="text-sm font-bold truncate">{s.title}</p>
                        <p className="text-xs text-slate-500 line-clamp-2 mt-1">{s.description}</p>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )
      )}

      <AdBanner
        ad={libraryAd}
        onTrack={onTrackAd}
        onAction={() => (category === 'movies' ? onNavigateMoviesCinema() : onNavigateMusicStudio())}
      />
    </div>
  );
};
