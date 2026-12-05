import React from 'react';
import {
  BookOpen,
  ChevronRight,
  Download,
  Film,
  HardDrive,
  Headphones,
  Mic2,
  Music,
  Play,
  Video as VideoIcon,
} from 'lucide-react';
import type {
  ActiveAudioTrack,
  AdvertisementItem,
  Album,
  Artist,
  Audiobook,
  BannerItem,
  Book,
  Episode,
  HomepageSectionItem,
  ListeningHistoryItem,
  Movie,
  MusicCategory,
  Playlist,
  Podcast,
  Series,
  Song,
  UiConfiguration,
  VideoItem,
  WatchHistoryItem,
} from '../types.ts';
import { AdBanner } from './AdBanner.tsx';
import { SafeImage } from './SafeImage.tsx';

interface HomeViewProps {
  uiConfig: UiConfiguration;
  banners: BannerItem[];
  songs: Song[];
  albums: Album[];
  userAlbums?: Album[];
  artists: Artist[];
  musicCategories?: MusicCategory[];
  videos?: VideoItem[];
  movies: Movie[];
  series: Series[];
  episodes: Episode[];
  books: Book[];
  audiobooks: Audiobook[];
  podcasts: Podcast[];
  playlists: Playlist[];
  watchHistory: WatchHistoryItem[];
  listeningHistory: ListeningHistoryItem[];
  ads: AdvertisementItem[];
  onNavigateTab: (tab: string) => void;
  onPlayTrack: (track: ActiveAudioTrack, queue?: ActiveAudioTrack[]) => void;
  onPlayVideo?: (video: VideoItem) => void;
  onPlayMovie: (movie: Movie) => void;
  onPlayEpisode: (ep: Episode) => void;
  onOpenBook: (book: Book) => void;
  onOpenSeries: (series: Series) => void;
  onDownloadMedia: (item: {
    mediaId: string;
    mediaType: 'song' | 'movie' | 'video' | 'episode' | 'audiobook' | 'podcast_episode' | 'book';
    title: string;
    subtitle: string;
    artworkUrl: string;
  }) => void;
  onTrackAd: (type: 'ad_impression' | 'ad_click', adId: string) => void;
}

export const HomeView: React.FC<HomeViewProps> = ({
  uiConfig,
  banners,
  songs,
  albums,
  userAlbums = [],
  artists,
  musicCategories = [],
  videos = [],
  movies,
  series,
  episodes,
  books,
  audiobooks,
  podcasts,
  playlists,
  watchHistory,
  listeningHistory,
  ads,
  onNavigateTab,
  onPlayTrack,
  onPlayVideo,
  onPlayMovie,
  onPlayEpisode,
  onOpenBook,
  onOpenSeries,
  onDownloadMedia,
  onTrackAd,
}) => {
  const hidden = new Set(uiConfig.hiddenSections || []);
  const catalogueMap = new Map<string, HomepageSectionItem>(
    (uiConfig.homepageCatalogue || []).map((item) => [item.key, item])
  );

  // Build effective ordered keys merging CMS homepageCatalogue & sectionsOrder
  const baseOrder = uiConfig.sectionsOrder || [];
  const cmsExtraKeys = (uiConfig.homepageCatalogue || [])
    .slice()
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((x) => x.key)
    .filter((k) => !baseOrder.includes(k));
  const order = [...baseOrder, ...cmsExtraKeys];

  const getSectionMeta = (key: string, defaultTitle: string, defaultDescription = '') => {
    const cfg = catalogueMap.get(key);
    return {
      title: cfg?.title || defaultTitle,
      description: cfg?.description || defaultDescription,
      visible: cfg ? cfg.visible : !hidden.has(key),
      featuredItemIds: cfg?.featuredItemIds || [],
      maxItems: cfg?.maxItems,
    };
  };

  const songQueue: ActiveAudioTrack[] = songs.map((s) => ({
    id: s.id,
    mediaType: 'song',
    title: s.title,
    subtitle: s.artistName,
    artworkUrl: s.artworkUrl,
    streamUrl: s.streamUrl,
    durationSec: s.durationSec,
    downloadAllowed: s.downloadAllowed,
  }));

  const heroBanner = banners[0];
  const homeAd = ads.find((a) => a.placement === 'home_mid_feed') || ads[0];

  const renderSection = (key: string) => {
    if (hidden.has(key)) return null;
    const cmsCfg = catalogueMap.get(key);
    if (cmsCfg && !cmsCfg.visible) return null;

    switch (key) {
      case 'banners':
        return (
          <section key={key} className="space-y-4">
            {heroBanner && (
              <div className="relative rounded-3xl overflow-hidden border border-slate-200 dark:border-white/10 min-h-[260px] sm:min-h-[340px] flex items-end">
                <SafeImage
                  src={heroBanner.imageUrl}
                  alt={heroBanner.title}
                  className="absolute inset-0 w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/45 to-black/15" />
                <div className="relative z-10 p-6 sm:p-10 max-w-2xl space-y-3">
                  <p className="text-xs font-medium text-[#D4AF37]">
                    Featured Spotlight · Online &amp; Offline Hybrid Vault
                  </p>
                  <h2 className="text-2xl sm:text-4xl font-display font-bold text-white leading-tight text-balance">
                    {heroBanner.title}
                  </h2>
                  <p className="text-sm text-slate-200 leading-relaxed">
                    {heroBanner.subtitle}
                  </p>
                  <div className="pt-2 flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => onNavigateTab(heroBanner.targetRoute || 'movies')}
                      className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#D4AF37] text-[#0B0B0F] text-sm font-semibold hover:bg-[#E5C158] transition-colors inline-flex items-center gap-2 whitespace-nowrap"
                    >
                      <Play className="w-4 h-4 fill-current" />
                      <span>Explore Featured</span>
                    </button>
                    {songs[0] && (
                      <button
                        type="button"
                        onClick={() => onPlayTrack(songQueue[0], songQueue)}
                        className="min-h-[44px] px-4 py-2.5 rounded-xl bg-white/10 backdrop-blur-md text-white border border-white/20 text-sm font-semibold hover:bg-white/20 transition-colors inline-flex items-center gap-2 whitespace-nowrap"
                      >
                        <Headphones className="w-4 h-4" />
                        <span>Play Top Track</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onNavigateTab('offline')}
                      className="min-h-[44px] px-4 py-2.5 rounded-xl bg-white/10 backdrop-blur-md text-[#D4AF37] border border-[#D4AF37]/40 text-xs font-semibold hover:bg-[#D4AF37]/15 transition-colors inline-flex items-center gap-2 whitespace-nowrap"
                    >
                      <HardDrive className="w-4 h-4" />
                      <span>Offline Vault</span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </section>
        );

      case 'continue_watching':
        if (watchHistory.length === 0) return null;
        return (
          <section key={key} className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-display font-bold text-slate-900 dark:text-[#F5F2EB]">
                {getSectionMeta(key, 'Continue Watching').title}
              </h3>
              <button
                type="button"
                onClick={() => onNavigateTab('movies')}
                className="text-xs font-semibold text-[#B58F1F] dark:text-[#D4AF37] inline-flex items-center gap-1"
              >
                <span>Movies</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {watchHistory.slice(0, 3).map((wh) => {
                const movie = movies.find((m) => m.id === wh.mediaId);
                const ep = episodes.find((e) => e.id === wh.mediaId);
                const vid = videos.find((v) => v.id === wh.mediaId);
                const title = movie?.title || ep?.title || vid?.title || 'Saved Video';
                const img = movie?.posterUrl || ep?.artworkUrl || vid?.thumbnailUrl;
                const pct = Math.min(100, Math.round((wh.positionSec / Math.max(1, wh.durationSec)) * 100));
                return (
                  <button
                    key={wh.id}
                    type="button"
                    onClick={() =>
                      movie ? onPlayMovie(movie) : ep ? onPlayEpisode(ep) : vid && onPlayVideo ? onPlayVideo(vid) : undefined
                    }
                    className="group text-left rounded-2xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 overflow-hidden hover:border-[#D4AF37]/50 transition-colors"
                  >
                    <div className="relative h-36">
                      <SafeImage src={img} alt={title} className="w-full h-full object-cover" />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent" />
                      <span className="absolute bottom-3 left-3 text-xs font-semibold text-white">
                        Resume · {pct}%
                      </span>
                    </div>
                    <div className="p-3.5">
                      <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">{title}</p>
                      <div className="mt-2 h-1 rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
                        <div className="h-full bg-[#D4AF37]" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        );

      case 'recently_played':
        if (listeningHistory.length === 0) return null;
        return (
          <section key={key} className="space-y-3">
            <h3 className="text-lg font-display font-bold text-slate-900 dark:text-[#F5F2EB]">
              {getSectionMeta(key, 'Recently Played').title}
            </h3>
            <div className="flex gap-3 overflow-x-auto no-scrollbar pb-1">
              {listeningHistory.slice(0, 6).map((lh) => {
                const song = songs.find((s) => s.id === lh.mediaId);
                if (!song) return null;
                return (
                  <button
                    key={lh.id}
                    type="button"
                    onClick={() =>
                      onPlayTrack(
                        {
                          id: song.id,
                          mediaType: 'song',
                          title: song.title,
                          subtitle: song.artistName,
                          artworkUrl: song.artworkUrl,
                          streamUrl: song.streamUrl,
                          durationSec: song.durationSec,
                          downloadAllowed: song.downloadAllowed,
                        },
                        songQueue
                      )
                    }
                    className="w-40 shrink-0 text-left rounded-2xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 p-2.5 hover:border-[#D4AF37]/50 transition-colors"
                  >
                    <SafeImage src={song.artworkUrl} alt={song.title} className="w-full h-32 rounded-xl object-cover" />
                    <p className="mt-2 text-xs font-semibold text-slate-900 dark:text-white truncate">{song.title}</p>
                    <p className="text-[11px] text-slate-500 truncate">{song.artistName}</p>
                  </button>
                );
              })}
            </div>
          </section>
        );

      case 'featured_music':
      case 'featured_songs': {
        const meta = getSectionMeta(key, 'Featured Music');
        const curated =
          meta.featuredItemIds.length > 0
            ? songs.filter((s) => meta.featuredItemIds.includes(s.id))
            : songs.filter((s) => s.featured);
        const list = (curated.length > 0 ? curated : songs).slice(0, meta.maxItems || 6);
        return (
          <section key={key} className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-lg font-display font-bold text-slate-900 dark:text-[#F5F2EB]">
                  {meta.title}
                </h3>
                {meta.description && <p className="text-xs text-slate-500">{meta.description}</p>}
              </div>
              <button
                type="button"
                onClick={() => onNavigateTab('music')}
                className="text-xs font-semibold text-[#B58F1F] dark:text-[#D4AF37] inline-flex items-center gap-1"
              >
                <span>All Music</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {list.map((song) => (
                <div
                  key={song.id}
                  className="flex items-center gap-3.5 rounded-2xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 p-3 hover:border-[#D4AF37]/40 transition-colors"
                >
                  <button
                    type="button"
                    onClick={() =>
                      onPlayTrack(
                        {
                          id: song.id,
                          mediaType: 'song',
                          title: song.title,
                          subtitle: song.artistName,
                          artworkUrl: song.artworkUrl,
                          streamUrl: song.streamUrl,
                          durationSec: song.durationSec,
                          downloadAllowed: song.downloadAllowed,
                        },
                        songQueue
                      )
                    }
                    className="relative w-14 h-14 rounded-xl overflow-hidden shrink-0 group"
                  >
                    <SafeImage src={song.artworkUrl} alt={song.title} className="w-full h-full object-cover" />
                    <div className="absolute inset-0 bg-black/35 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                      <Play className="w-5 h-5 text-white fill-white" />
                    </div>
                  </button>
                  <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() =>
                        onPlayTrack(
                          {
                            id: song.id,
                            mediaType: 'song',
                            title: song.title,
                            subtitle: song.artistName,
                            artworkUrl: song.artworkUrl,
                            streamUrl: song.streamUrl,
                            durationSec: song.durationSec,
                            downloadAllowed: song.downloadAllowed,
                          },
                          songQueue
                        )
                      }
                      className="text-left w-full"
                    >
                      <p className="text-sm font-semibold text-slate-900 dark:text-[#F5F2EB] truncate">
                        {song.title}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {song.artistName} · {song.genre}
                      </p>
                    </button>
                  </div>
                  {song.downloadAllowed && (
                    <button
                      type="button"
                      aria-label={`Download ${song.title}`}
                      onClick={() =>
                        onDownloadMedia({
                          mediaId: song.id,
                          mediaType: 'song',
                          title: song.title,
                          subtitle: song.artistName,
                          artworkUrl: song.artworkUrl,
                        })
                      }
                      className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-400 hover:text-[#D4AF37]"
                    >
                      <Download className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>
            <AdBanner ad={homeAd} onTrack={onTrackAd} onAction={() => onNavigateTab('music')} />
          </section>
        );
      }

      case 'music_categories':
        if (musicCategories.length === 0) return null;
        return (
          <section key={key} className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-display font-bold text-slate-900 dark:text-[#F5F2EB]">
                {getSectionMeta(key, 'Curated Music Categories').title}
              </h3>
              <button
                type="button"
                onClick={() => onNavigateTab('music')}
                className="text-xs font-semibold text-[#B58F1F] dark:text-[#D4AF37] inline-flex items-center gap-1"
              >
                <span>Browse Genres</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
              {musicCategories
                .filter((mc) => mc.enabled && mc.status === 'published')
                .map((mc) => (
                  <button
                    key={mc.id}
                    type="button"
                    onClick={() => onNavigateTab('music')}
                    className="rounded-2xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 p-4 text-left hover:border-[#D4AF37]/50 transition-colors"
                  >
                    <Music className="w-4 h-4 text-[#D4AF37] mb-2" />
                    <p className="text-sm font-display font-bold truncate">{mc.name}</p>
                    <p className="text-xs text-slate-500 line-clamp-1 mt-0.5">{mc.description || 'Explore genre'}</p>
                  </button>
                ))}
            </div>
          </section>
        );

      case 'featured_videos':
      case 'videos': {
        if (videos.length === 0) return null;
        const meta = getSectionMeta(key, 'Music Videos, Shorts & Clips');
        return (
          <section key={key} className="space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-lg font-display font-bold text-slate-900 dark:text-[#F5F2EB]">
                  {meta.title}
                </h3>
                {meta.description && <p className="text-xs text-slate-500">{meta.description}</p>}
              </div>
              <button
                type="button"
                onClick={() => onNavigateTab('library')}
                className="text-xs font-semibold text-[#B58F1F] dark:text-[#D4AF37] inline-flex items-center gap-1"
              >
                <span>All Videos</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {videos.slice(0, meta.maxItems || 6).map((vid) => (
                <button
                  key={vid.id}
                  type="button"
                  onClick={() => (onPlayVideo ? onPlayVideo(vid) : onNavigateTab('library'))}
                  className="text-left rounded-2xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 overflow-hidden hover:border-[#D4AF37]/50 transition-colors"
                >
                  <div className="relative aspect-video">
                    <SafeImage src={vid.thumbnailUrl} alt={vid.title} className="w-full h-full object-cover" />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent" />
                    <span className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded bg-black/75 text-[10px] font-semibold uppercase text-[#D4AF37]">
                      {vid.category.replace('_', ' ')}
                    </span>
                    <span className="absolute bottom-2.5 left-2.5 text-xs font-semibold text-white inline-flex items-center gap-1">
                      <VideoIcon className="w-3.5 h-3.5 text-[#D4AF37]" />
                      <span>Play Video</span>
                    </span>
                  </div>
                  <div className="p-3.5">
                    <p className="text-sm font-semibold truncate">{vid.title}</p>
                    <p className="text-xs text-slate-500 truncate mt-0.5">{vid.artistOrCreator}</p>
                  </div>
                </button>
              ))}
            </div>
          </section>
        );
      }

      case 'trending_songs':
        return (
          <section key={key} className="space-y-3">
            <h3 className="text-lg font-display font-bold text-slate-900 dark:text-[#F5F2EB]">
              {getSectionMeta(key, 'Trending Worldwide').title}
            </h3>
            <div className="rounded-2xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 divide-y divide-slate-100 dark:divide-white/5">
              {[...songs]
                .sort((a, b) => b.playCount - a.playCount)
                .slice(0, 5)
                .map((song, idx) => (
                  <button
                    key={song.id}
                    type="button"
                    onClick={() =>
                      onPlayTrack(
                        {
                          id: song.id,
                          mediaType: 'song',
                          title: song.title,
                          subtitle: song.artistName,
                          artworkUrl: song.artworkUrl,
                          streamUrl: song.streamUrl,
                          durationSec: song.durationSec,
                          downloadAllowed: song.downloadAllowed,
                        },
                        songQueue
                      )
                    }
                    className="w-full flex items-center gap-4 px-4 py-3 text-left hover:bg-slate-50 dark:hover:bg-white/5 transition-colors"
                  >
                    <span className="w-6 text-xs font-mono-tabular text-[#B58F1F] dark:text-[#D4AF37] font-semibold">
                      0{idx + 1}
                    </span>
                    <SafeImage src={song.artworkUrl} alt={song.title} className="w-11 h-11 rounded-lg object-cover shrink-0" />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">{song.title}</p>
                      <p className="text-xs text-slate-500 truncate">{song.artistName} · {song.albumTitle || song.genre}</p>
                    </div>
                    <span className="text-xs font-mono-tabular text-slate-500 hidden sm:inline">
                      {song.playCount.toLocaleString()} plays
                    </span>
                  </button>
                ))}
            </div>
          </section>
        );

      case 'popular_albums':
      case 'new_albums': {
        const merged = [...userAlbums, ...albums];
        return (
          <section key={key} className="space-y-3">
            <h3 className="text-lg font-display font-bold text-slate-900 dark:text-[#F5F2EB]">
              {getSectionMeta(key, 'Popular & Personal Albums').title}
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
              {merged.slice(0, 8).map((al) => (
                <button
                  key={al.id}
                  type="button"
                  onClick={() => onNavigateTab('music')}
                  className="text-left rounded-2xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 p-3 hover:border-[#D4AF37]/50 transition-colors"
                >
                  <SafeImage src={al.artworkUrl} alt={al.title} className="w-full aspect-square rounded-xl object-cover" />
                  <p className="mt-2.5 text-sm font-semibold text-slate-900 dark:text-white truncate">{al.title}</p>
                  <p className="text-xs text-slate-500 truncate">{al.artistName} · {al.releaseYear}</p>
                </button>
              ))}
            </div>
          </section>
        );
      }

      case 'featured_artists':
      case 'artists':
        return (
          <section key={key} className="space-y-3">
            <h3 className="text-lg font-display font-bold text-slate-900 dark:text-[#F5F2EB]">
              {getSectionMeta(key, 'Featured Artists').title}
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              {artists.slice(0, 8).map((ar) => (
                <button
                  key={ar.id}
                  type="button"
                  onClick={() => onNavigateTab('music')}
                  className="text-center rounded-2xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 p-4 hover:border-[#D4AF37]/50 transition-colors"
                >
                  <SafeImage src={ar.artworkUrl} alt={ar.name} className="w-20 h-20 mx-auto rounded-full object-cover border border-[#D4AF37]/40" />
                  <p className="mt-3 text-sm font-semibold text-slate-900 dark:text-white truncate">{ar.name}</p>
                  <p className="text-xs text-slate-500 truncate">{ar.genre} · {ar.country}</p>
                </button>
              ))}
            </div>
          </section>
        );

      case 'latest_movies':
      case 'trending_movies':
        return (
          <section key={key} className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-display font-bold text-slate-900 dark:text-[#F5F2EB]">
                {getSectionMeta(key, 'Latest & Popular Movies').title}
              </h3>
              <button
                type="button"
                onClick={() => onNavigateTab('movies')}
                className="text-xs font-semibold text-[#B58F1F] dark:text-[#D4AF37] inline-flex items-center gap-1"
              >
                <span>Cinema Catalog</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
              {movies.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onPlayMovie(m)}
                  className="group text-left rounded-2xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 overflow-hidden hover:border-[#D4AF37]/50 transition-colors"
                >
                  <div className="relative aspect-[3/4]">
                    <SafeImage src={m.posterUrl} alt={m.title} className="w-full h-full object-cover" />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/20 to-transparent" />
                    <span className="absolute bottom-3 left-3 inline-flex items-center gap-1.5 text-xs font-semibold text-white">
                      <Film className="w-3.5 h-3.5 text-[#D4AF37]" />
                      <span>Watch</span>
                    </span>
                  </div>
                  <div className="p-3">
                    <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">{m.title}</p>
                    <p className="text-xs text-slate-500 truncate mt-0.5">{m.genre} · {m.releaseYear}</p>
                  </div>
                </button>
              ))}
            </div>
          </section>
        );

      case 'tv_series':
      case 'latest_series':
        return (
          <section key={key} className="space-y-3">
            <h3 className="text-lg font-display font-bold text-slate-900 dark:text-[#F5F2EB]">
              {getSectionMeta(key, 'TV Series & Originals').title}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {series.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => onOpenSeries(s)}
                  className="flex items-center gap-4 text-left rounded-2xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 p-3.5 hover:border-[#D4AF37]/50 transition-colors"
                >
                  <SafeImage src={s.posterUrl} alt={s.title} className="w-20 h-24 rounded-xl object-cover shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs text-[#B58F1F] dark:text-[#D4AF37] font-medium">{s.genre}</p>
                    <p className="text-base font-display font-bold text-slate-900 dark:text-white truncate mt-0.5">{s.title}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2 mt-1">{s.description}</p>
                  </div>
                </button>
              ))}
            </div>
          </section>
        );

      case 'recent_books':
      case 'books':
        return (
          <section key={key} className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-display font-bold text-slate-900 dark:text-[#F5F2EB]">
                {getSectionMeta(key, 'Reading Archive — eBooks & Documents').title}
              </h3>
              <button
                type="button"
                onClick={() => onNavigateTab('reading')}
                className="text-xs font-semibold text-[#B58F1F] dark:text-[#D4AF37] inline-flex items-center gap-1"
              >
                <span>Open Archive</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              {books.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => onOpenBook(b)}
                  className="flex gap-3.5 text-left rounded-2xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 p-3.5 hover:border-[#D4AF37]/50 transition-colors"
                >
                  <SafeImage src={b.coverUrl} alt={b.title} className="w-16 h-24 rounded-xl object-cover shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-medium text-[#B58F1F] dark:text-[#D4AF37] uppercase">{b.format} · {b.category}</p>
                    <p className="text-sm font-semibold text-slate-900 dark:text-white line-clamp-2 mt-0.5">{b.title}</p>
                    <p className="text-xs text-slate-500 truncate mt-1">{b.author}</p>
                    <span className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-slate-700 dark:text-slate-300">
                      <BookOpen className="w-3.5 h-3.5" />
                      <span>Read Now</span>
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </section>
        );

      case 'audiobooks':
        return (
          <section key={key} className="space-y-3">
            <h3 className="text-lg font-display font-bold text-slate-900 dark:text-[#F5F2EB]">
              {getSectionMeta(key, 'Audiobooks').title}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {audiobooks.map((ab) => (
                <button
                  key={ab.id}
                  type="button"
                  onClick={() =>
                    onPlayTrack({
                      id: ab.id,
                      mediaType: 'audiobook',
                      title: ab.title,
                      subtitle: `${ab.author} · Narrated by ${ab.narrator}`,
                      artworkUrl: ab.coverUrl,
                      streamUrl: ab.streamUrl,
                      durationSec: ab.durationSec,
                      downloadAllowed: ab.downloadAllowed,
                    })
                  }
                  className="flex items-center gap-3.5 text-left rounded-2xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 p-3.5 hover:border-[#D4AF37]/50 transition-colors"
                >
                  <SafeImage src={ab.coverUrl} alt={ab.title} className="w-16 h-16 rounded-xl object-cover shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">{ab.title}</p>
                    <p className="text-xs text-slate-500 truncate mt-0.5">{ab.author} · Narrated by {ab.narrator}</p>
                  </div>
                  <Play className="w-5 h-5 text-[#D4AF37] shrink-0" />
                </button>
              ))}
            </div>
          </section>
        );

      case 'podcasts':
        return (
          <section key={key} className="space-y-3">
            <h3 className="text-lg font-display font-bold text-slate-900 dark:text-[#F5F2EB]">
              {getSectionMeta(key, 'Podcasts').title}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {podcasts.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onNavigateTab('reading')}
                  className="flex items-center gap-3.5 text-left rounded-2xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 p-3.5 hover:border-[#D4AF37]/50 transition-colors"
                >
                  <SafeImage src={p.coverUrl} alt={p.title} className="w-16 h-16 rounded-xl object-cover shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">{p.title}</p>
                    <p className="text-xs text-slate-500 truncate mt-0.5">{p.host} · {p.category}</p>
                  </div>
                  <Mic2 className="w-5 h-5 text-[#D4AF37] shrink-0" />
                </button>
              ))}
            </div>
          </section>
        );

      case 'user_playlists':
        if (playlists.length === 0) return null;
        return (
          <section key={key} className="space-y-3">
            <h3 className="text-lg font-display font-bold text-slate-900 dark:text-[#F5F2EB]">
              {getSectionMeta(key, 'Your Playlists').title}
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              {playlists.map((pl) => (
                <button
                  key={pl.id}
                  type="button"
                  onClick={() => onNavigateTab('music')}
                  className="text-left rounded-2xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 p-4 hover:border-[#D4AF37]/50 transition-colors"
                >
                  <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">{pl.title}</p>
                  <p className="text-xs text-slate-500 truncate mt-1">{pl.description || 'Custom playlist'}</p>
                </button>
              ))}
            </div>
          </section>
        );

      case 'recommended':
        return (
          <section key={key} className="space-y-3">
            <h3 className="text-lg font-display font-bold text-slate-900 dark:text-[#F5F2EB]">
              {getSectionMeta(key, 'Recommended for You').title}
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {movies[0] && (
                <button
                  type="button"
                  onClick={() => onPlayMovie(movies[0])}
                  className="text-left rounded-2xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 p-4 hover:border-[#D4AF37]/50 transition-colors"
                >
                  <p className="text-xs text-[#B58F1F] dark:text-[#D4AF37] font-medium">Cinema Pick</p>
                  <p className="text-base font-display font-bold text-slate-900 dark:text-white mt-1">{movies[0].title}</p>
                  <p className="text-xs text-slate-500 mt-1 line-clamp-2">{movies[0].description}</p>
                </button>
              )}
              {songs[1] && (
                <button
                  type="button"
                  onClick={() => onPlayTrack(songQueue[1], songQueue)}
                  className="text-left rounded-2xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 p-4 hover:border-[#D4AF37]/50 transition-colors"
                >
                  <p className="text-xs text-[#B58F1F] dark:text-[#D4AF37] font-medium">Audio Spotlight</p>
                  <p className="text-base font-display font-bold text-slate-900 dark:text-white mt-1">{songs[1].title}</p>
                  <p className="text-xs text-slate-500 mt-1">{songs[1].artistName} · {songs[1].genre}</p>
                </button>
              )}
              {books[0] && (
                <button
                  type="button"
                  onClick={() => onOpenBook(books[0])}
                  className="text-left rounded-2xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 p-4 hover:border-[#D4AF37]/50 transition-colors"
                >
                  <p className="text-xs text-[#B58F1F] dark:text-[#D4AF37] font-medium">Library Essential</p>
                  <p className="text-base font-display font-bold text-slate-900 dark:text-white mt-1">{books[0].title}</p>
                  <p className="text-xs text-slate-500 mt-1">{books[0].author} · {books[0].format.toUpperCase()}</p>
                </button>
              )}
            </div>
          </section>
        );

      default:
        return null;
    }
  };

  return <div className="space-y-10">{order.map((sectionKey) => renderSection(sectionKey))}</div>;
};
