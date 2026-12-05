import React, { useMemo, useState } from 'react';
import { Bookmark, Check, Download, Film, Flag, FolderOpen, Play, Search, Tv } from 'lucide-react';
import type {
  DeviceMediaItem,
  DownloadItem,
  Episode,
  FavoriteItem,
  Movie,
  MovieCategory,
  Season,
  Series,
  WatchHistoryItem,
} from '../types.ts';
import { SafeImage } from './SafeImage.tsx';

interface MoviesViewProps {
  movies: Movie[];
  categories: MovieCategory[];
  series: Series[];
  seasons: Season[];
  episodes: Episode[];
  favorites: FavoriteItem[];
  downloads: DownloadItem[];
  watchHistory: WatchHistoryItem[];
  deviceVideos: DeviceMediaItem[];
  onScanDeviceVideos: (files: FileList | null) => void;
  onPlayMovie: (movie: Movie, trailer?: boolean) => void;
  onPlayEpisode: (ep: Episode, allSeriesEpisodes: Episode[]) => void;
  onPlayDeviceVideo: (vid: DeviceMediaItem, subtitleUrl?: string) => void;
  onToggleWatchlist: (mediaId: string, mediaType: 'movie' | 'series') => void;
  onDownloadVideo: (item: { mediaId: string; mediaType: 'movie' | 'episode'; title: string; subtitle: string; artworkUrl: string }) => void;
  onReportMedia: (mediaId: string, title: string) => void;
  initialSelectedSeries?: Series | null;
}

export const MoviesView: React.FC<MoviesViewProps> = ({
  movies,
  categories,
  series,
  seasons,
  episodes,
  favorites,
  downloads,
  watchHistory,
  deviceVideos,
  onScanDeviceVideos,
  onPlayMovie,
  onPlayEpisode,
  onPlayDeviceVideo,
  onToggleWatchlist,
  onDownloadVideo,
  onReportMedia,
  initialSelectedSeries = null,
}) => {
  const [subTab, setSubTab] = useState<'movies' | 'series' | 'watchlist' | 'device'>(
    initialSelectedSeries ? 'series' : 'movies'
  );
  const [selectedGenre, setSelectedGenre] = useState('All');
  const [query, setQuery] = useState('');
  const [selectedMovie, setSelectedMovie] = useState<Movie | null>(null);
  const [selectedSeries, setSelectedSeries] = useState<Series | null>(initialSelectedSeries);
  const [deviceSubUrl, setDeviceSubUrl] = useState<string | undefined>(undefined);

  const filteredMovies = useMemo(() => {
    const q = query.trim().toLowerCase();
    return movies.filter((m) => {
      const matchGenre = selectedGenre === 'All' || m.genre === selectedGenre;
      const matchQ =
        !q ||
        m.title.toLowerCase().includes(q) ||
        m.description.toLowerCase().includes(q) ||
        (m.cast || []).some((c) => c.toLowerCase().includes(q)) ||
        (m.directors || []).some((d) => d.toLowerCase().includes(q));
      return matchGenre && matchQ;
    });
  }, [movies, selectedGenre, query]);

  const inWatchlist = (id: string, type: 'movie' | 'series') =>
    favorites.some((f) => f.mediaId === id && f.mediaType === type);

  const getDl = (mediaId: string, mediaType: 'movie' | 'episode') =>
    downloads.find((d) => d.mediaId === mediaId && d.mediaType === mediaType);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-display font-bold text-slate-900 dark:text-[#F5F2EB]">
            Movies &amp; TV Series
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Stream HD cinema with cast &amp; crew credits, closed captions, multi-season series, and local device videos
          </p>
        </div>
        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search movies, cast, series…"
            className="w-full min-h-[42px] rounded-xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/15 pl-10 pr-3.5 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#D4AF37]"
          />
        </div>
      </div>

      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
        {[
          { id: 'movies', label: 'Movies' },
          { id: 'series', label: 'TV Series' },
          { id: 'watchlist', label: 'Watchlist & History' },
          { id: 'device', label: 'My Device Videos' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => {
              setSubTab(t.id as typeof subTab);
              setSelectedMovie(null);
            }}
            className={`min-h-[40px] px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
              subTab === t.id
                ? 'bg-[#D4AF37] text-[#0B0B0F]'
                : 'bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {subTab === 'movies' && (
        selectedMovie ? (
          <div className="rounded-3xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 p-6 space-y-5">
            <button
              type="button"
              onClick={() => setSelectedMovie(null)}
              className="text-xs font-semibold text-[#B58F1F] dark:text-[#D4AF37]"
            >
              ← Back to Movies
            </button>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <SafeImage src={selectedMovie.posterUrl} alt={selectedMovie.title} className="w-full aspect-[3/4] rounded-2xl object-cover" />
              <div className="md:col-span-2 flex flex-col justify-between space-y-4">
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#B58F1F] dark:text-[#D4AF37] font-medium">
                    <span>{selectedMovie.genre}</span>
                    <span>·</span>
                    <span>{selectedMovie.releaseDate || selectedMovie.releaseYear}</span>
                    {selectedMovie.ageRating && (
                      <span className="px-2 py-0.5 rounded bg-[#D4AF37]/15 border border-[#D4AF37]/40 font-semibold">
                        {selectedMovie.ageRating}
                      </span>
                    )}
                    <span>·</span>
                    <span>{selectedMovie.viewCount.toLocaleString()} views</span>
                  </div>
                  <h2 className="mt-1 text-2xl sm:text-3xl font-display font-bold">{selectedMovie.title}</h2>
                  <p className="mt-3 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    {selectedMovie.description}
                  </p>
                  {selectedMovie.directors && selectedMovie.directors.length > 0 && (
                    <p className="text-xs text-slate-500">
                      <span className="font-semibold text-slate-700 dark:text-slate-300">Directors:</span>{' '}
                      {selectedMovie.directors.join(', ')}
                    </p>
                  )}
                  {selectedMovie.cast && selectedMovie.cast.length > 0 && (
                    <p className="text-xs text-slate-500">
                      <span className="font-semibold text-slate-700 dark:text-slate-300">Cast:</span>{' '}
                      {selectedMovie.cast.join(', ')}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2.5 pt-4">
                  <button
                    type="button"
                    onClick={() => onPlayMovie(selectedMovie, false)}
                    className="min-h-[44px] px-5 rounded-xl bg-[#D4AF37] text-[#0B0B0F] text-sm font-semibold inline-flex items-center gap-2"
                  >
                    <Play className="w-4 h-4 fill-current" />
                    <span>Play Movie</span>
                  </button>
                  {selectedMovie.trailerUrl && (
                    <button
                      type="button"
                      onClick={() => onPlayMovie(selectedMovie, true)}
                      className="min-h-[44px] px-4 rounded-xl border border-slate-300 dark:border-white/15 text-xs font-semibold"
                    >
                      Watch Trailer
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onToggleWatchlist(selectedMovie.id, 'movie')}
                    className="min-h-[44px] px-4 rounded-xl border border-slate-300 dark:border-white/15 text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <Bookmark className={`w-4 h-4 ${inWatchlist(selectedMovie.id, 'movie') ? 'fill-[#D4AF37] text-[#D4AF37]' : ''}`} />
                    <span>{inWatchlist(selectedMovie.id, 'movie') ? 'In Watchlist' : 'Add Watchlist'}</span>
                  </button>
                  {selectedMovie.downloadAllowed && (() => {
                    const dl = getDl(selectedMovie.id, 'movie');
                    return (
                      <button
                        type="button"
                        onClick={() =>
                          onDownloadVideo({
                            mediaId: selectedMovie.id,
                            mediaType: 'movie',
                            title: selectedMovie.title,
                            subtitle: `${selectedMovie.genre} · ${selectedMovie.releaseYear}`,
                            artworkUrl: selectedMovie.posterUrl,
                          })
                        }
                        className={`min-h-[44px] px-4 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 ${
                          dl?.status === 'completed'
                            ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-500'
                            : 'border-[#D4AF37]/40 text-[#B58F1F] dark:text-[#D4AF37]'
                        }`}
                      >
                        {dl?.status === 'completed' ? <Check className="w-4 h-4" /> : <Download className="w-4 h-4" />}
                        <span>
                          {dl?.status === 'completed'
                            ? 'Saved Offline'
                            : dl?.status === 'downloading'
                              ? `Saving ${dl.progressPct}%`
                              : 'Download'}
                        </span>
                      </button>
                    );
                  })()}
                  <button
                    type="button"
                    onClick={() => onReportMedia(selectedMovie.id, selectedMovie.title)}
                    className="min-h-[44px] px-3 rounded-xl text-xs text-slate-500 hover:text-red-500 inline-flex items-center gap-1"
                  >
                    <Flag className="w-3.5 h-3.5" />
                    <span>Report</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
              {['All', ...categories.map((c) => c.name)].map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => setSelectedGenre(g)}
                  className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 ${
                    selectedGenre === g
                      ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                      : 'bg-slate-100 dark:bg-white/5 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {g}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
              {filteredMovies.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setSelectedMovie(m)}
                  className="text-left rounded-2xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 overflow-hidden hover:border-[#D4AF37]/50 transition-colors"
                >
                  <div className="relative aspect-[3/4]">
                    <SafeImage src={m.posterUrl} alt={m.title} className="w-full h-full object-cover" />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent" />
                    {m.ageRating && (
                      <span className="absolute top-2.5 right-2.5 px-2 py-0.5 rounded bg-black/75 text-[10px] font-semibold text-[#D4AF37]">
                        {m.ageRating}
                      </span>
                    )}
                    <span className="absolute bottom-2.5 left-2.5 text-xs font-semibold text-white inline-flex items-center gap-1">
                      <Film className="w-3.5 h-3.5 text-[#D4AF37]" />
                      <span>Details</span>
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
          </div>
        )
      )}

      {subTab === 'series' && (
        selectedSeries ? (
          <div className="rounded-3xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 p-6 space-y-5">
            <button
              type="button"
              onClick={() => setSelectedSeries(null)}
              className="text-xs font-semibold text-[#B58F1F] dark:text-[#D4AF37]"
            >
              ← All TV Series
            </button>
            <div className="flex flex-col sm:flex-row gap-5">
              <SafeImage src={selectedSeries.posterUrl} alt={selectedSeries.title} className="w-32 h-44 rounded-2xl object-cover shrink-0" />
              <div className="space-y-2">
                <p className="text-xs text-[#D4AF37] font-medium">{selectedSeries.genre}</p>
                <h2 className="text-2xl font-display font-bold">{selectedSeries.title}</h2>
                <p className="text-sm text-slate-600 dark:text-slate-300">{selectedSeries.description}</p>
                <button
                  type="button"
                  onClick={() => onToggleWatchlist(selectedSeries.id, 'series')}
                  className="mt-2 min-h-[38px] px-3.5 rounded-xl border border-slate-300 dark:border-white/15 text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Bookmark className={`w-3.5 h-3.5 ${inWatchlist(selectedSeries.id, 'series') ? 'fill-[#D4AF37] text-[#D4AF37]' : ''}`} />
                  <span>{inWatchlist(selectedSeries.id, 'series') ? 'In Series Watchlist' : 'Save Series'}</span>
                </button>
              </div>
            </div>

            {seasons
              .filter((se) => se.seriesId === selectedSeries.id)
              .map((se) => {
                const eps = episodes
                  .filter((ep) => ep.seasonId === se.id)
                  .sort((a, b) => a.episodeNumber - b.episodeNumber);
                return (
                  <div key={se.id} className="pt-4 border-t border-slate-200 dark:border-white/10 space-y-3">
                    <h3 className="text-sm font-semibold text-[#B58F1F] dark:text-[#D4AF37]">
                      {se.title || `Season ${se.seasonNumber}`}
                    </h3>
                    <div className="space-y-2">
                      {eps.map((ep) => {
                        const dl = getDl(ep.id, 'episode');
                        return (
                          <div
                            key={ep.id}
                            className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 dark:bg-[#0B0B0F] border border-slate-200 dark:border-white/10 p-3"
                          >
                            <button
                              type="button"
                              onClick={() => onPlayEpisode(ep, eps)}
                              className="flex items-center gap-3 min-w-0 flex-1 text-left"
                            >
                              <SafeImage src={ep.artworkUrl} alt={ep.title} className="w-16 h-11 rounded-lg object-cover shrink-0" />
                              <div className="min-w-0">
                                <p className="text-sm font-semibold truncate">
                                  E{ep.episodeNumber}. {ep.title}
                                </p>
                                <p className="text-xs text-slate-500 line-clamp-1">{ep.description}</p>
                              </div>
                            </button>
                            {ep.downloadAllowed && (
                              <button
                                type="button"
                                aria-label={`Download ${ep.title}`}
                                onClick={() =>
                                  onDownloadVideo({
                                    mediaId: ep.id,
                                    mediaType: 'episode',
                                    title: ep.title,
                                    subtitle: `${selectedSeries.title} · Ep ${ep.episodeNumber}`,
                                    artworkUrl: ep.artworkUrl,
                                  })
                                }
                                className={`min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl ${
                                  dl?.status === 'completed' ? 'text-emerald-500' : 'text-slate-400 hover:text-[#D4AF37]'
                                }`}
                              >
                                {dl?.status === 'completed' ? <Check className="w-4 h-4" /> : <Download className="w-4 h-4" />}
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {series.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setSelectedSeries(s)}
                className="flex items-center gap-4 text-left rounded-2xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 p-4 hover:border-[#D4AF37]/50 transition-colors"
              >
                <SafeImage src={s.posterUrl} alt={s.title} className="w-20 h-28 rounded-xl object-cover shrink-0" />
                <div className="min-w-0">
                  <p className="text-xs text-[#D4AF37] font-medium">{s.genre}</p>
                  <h3 className="text-lg font-display font-bold truncate mt-0.5">{s.title}</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2 mt-1">{s.description}</p>
                </div>
              </button>
            ))}
          </div>
        )
      )}

      {subTab === 'watchlist' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="rounded-2xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 p-4 space-y-3">
            <h3 className="text-base font-display font-bold">Saved Watchlist</h3>
            {favorites.filter((f) => f.mediaType === 'movie' || f.mediaType === 'series').length === 0 ? (
              <p className="text-xs text-slate-500 py-4">Add movies or series to your watchlist from their detail screens.</p>
            ) : (
              favorites
                .filter((f) => f.mediaType === 'movie' || f.mediaType === 'series')
                .map((f) => {
                  const m = movies.find((mv) => mv.id === f.mediaId);
                  const sr = series.find((se) => se.id === f.mediaId);
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => {
                        if (m) onPlayMovie(m);
                        else if (sr) {
                          setSelectedSeries(sr);
                          setSubTab('series');
                        }
                      }}
                      className="w-full flex items-center justify-between py-2 text-left text-sm"
                    >
                      <span className="truncate">{m?.title || sr?.title || f.mediaId}</span>
                      <Tv className="w-4 h-4 text-[#D4AF37]" />
                    </button>
                  );
                })
            )}
          </div>
          <div className="rounded-2xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 p-4 space-y-3">
            <h3 className="text-base font-display font-bold">Watch History</h3>
            {watchHistory.length === 0 ? (
              <p className="text-xs text-slate-500 py-4">Your playback positions are saved automatically when watching.</p>
            ) : (
              watchHistory.map((wh) => {
                const m = movies.find((mv) => mv.id === wh.mediaId);
                const ep = episodes.find((e) => e.id === wh.mediaId);
                return (
                  <div key={wh.id} className="flex items-center justify-between text-xs py-1.5">
                    <span className="truncate font-medium">{m?.title || ep?.title || wh.mediaId}</span>
                    <span className="font-mono-tabular text-slate-500">{wh.positionSec}s / {wh.durationSec}s</span>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {subTab === 'device' && (
        <div className="space-y-4">
          <div className="rounded-2xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                My Device Videos (Offline Local Player)
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                Play permitted local MP4/WebM/MOV files and attach optional `.vtt` subtitle tracks without uploading.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <label className="min-h-[44px] px-4 py-2 rounded-xl bg-[#D4AF37] text-[#0B0B0F] text-xs font-semibold inline-flex items-center gap-2 cursor-pointer">
                <FolderOpen className="w-4 h-4" />
                <span>Select Videos</span>
                <input
                  type="file"
                  accept="video/*"
                  multiple
                  onChange={(e) => onScanDeviceVideos(e.target.files)}
                  className="hidden"
                />
              </label>
              <label className="min-h-[44px] px-4 py-2 rounded-xl border border-[#D4AF37]/50 text-[#B58F1F] dark:text-[#D4AF37] text-xs font-semibold inline-flex items-center gap-2 cursor-pointer hover:bg-[#D4AF37]/10">
                <FolderOpen className="w-4 h-4" />
                <span>Browse Folder (Desktop)</span>
                <input
                  type="file"
                  accept="video/*"
                  multiple
                  {...({ webkitdirectory: '', directory: '' } as React.InputHTMLAttributes<HTMLInputElement>)}
                  onChange={(e) => onScanDeviceVideos(e.target.files)}
                  className="hidden"
                />
              </label>
              <label className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 dark:border-white/15 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
                <span>Attach .VTT Captions</span>
                <input
                  type="file"
                  accept=".vtt"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) setDeviceSubUrl(URL.createObjectURL(f));
                  }}
                  className="hidden"
                />
              </label>
            </div>
          </div>

          {deviceVideos.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 dark:border-white/15 p-8 text-center">
              <Film className="w-8 h-8 text-[#D4AF37] mx-auto mb-2 opacity-80" />
              <p className="text-sm text-slate-600 dark:text-slate-300">No local videos selected yet</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {deviceVideos.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => onPlayDeviceVideo(v, deviceSubUrl)}
                  className="text-left rounded-2xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 p-4 hover:border-[#D4AF37]/50"
                >
                  <p className="text-sm font-semibold truncate">{v.title}</p>
                  <p className="text-xs text-slate-500 mt-1">{v.folder} · {(v.sizeBytes / (1024 * 1024)).toFixed(1)} MB</p>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
