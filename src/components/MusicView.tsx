import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Disc3,
  Download,
  Edit3,
  FolderOpen,
  Heart,
  ImagePlus,
  ListPlus,
  Music2,
  Pause,
  Play,
  Plus,
  Search,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import type {
  ActiveAudioTrack,
  Album,
  Artist,
  DeviceMediaItem,
  DownloadItem,
  FavoriteItem,
  ListeningHistoryItem,
  MusicCategory,
  Playlist,
  PlaylistItem,
  Song,
} from '../types.ts';
import { SafeImage } from './SafeImage.tsx';

interface MusicViewProps {
  songs: Song[];
  artists: Artist[];
  albums: Album[];
  userAlbums: Album[];
  musicCategories: MusicCategory[];
  playlists: Playlist[];
  playlistItems: PlaylistItem[];
  favorites: FavoriteItem[];
  downloads: DownloadItem[];
  listeningHistory: ListeningHistoryItem[];
  deviceAudio: DeviceMediaItem[];
  devicePermissionNote: string | null;
  activeTrackId?: string;
  isAudioPlaying: boolean;
  currentUserId?: string;
  onScanDeviceAudio: (files: FileList | null) => void;
  onPlayTrack: (track: ActiveAudioTrack, queue?: ActiveAudioTrack[]) => void;
  onTogglePlayPause: () => void;
  onToggleFavorite: (mediaId: string, mediaType: FavoriteItem['mediaType']) => void;
  onCreatePlaylist: (title: string, description: string, coverUrl?: string) => void;
  onUpdatePlaylist: (
    playlistId: string,
    patch: { title?: string; description?: string; coverUrl?: string; isPublic?: boolean; orderedItemIds?: string[] }
  ) => void;
  onDeletePlaylist: (playlistId: string) => void;
  onAddToPlaylist: (playlistId: string, songId: string, deviceTrack?: DeviceMediaItem) => void;
  onRemovePlaylistItem: (playlistId: string, itemId: string) => void;
  onCreateUserAlbum: (album: {
    title: string;
    artistName: string;
    genre: string;
    releaseYear: number;
    description: string;
    artworkUrl: string;
    trackIds: string[];
  }) => void;
  onUpdateUserAlbum: (
    albumId: string,
    patch: Partial<Pick<Album, 'title' | 'artistName' | 'genre' | 'releaseYear' | 'description' | 'artworkUrl' | 'trackIds'>>
  ) => void;
  onDeleteUserAlbum: (albumId: string) => void;
  onDownloadSong: (song: Song) => void;
}

const fileToSmallDataUrl = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const max = 512;
        const scale = Math.min(1, max / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result || ''));
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.85));
      };
      img.onerror = () => resolve(String(reader.result || ''));
      img.src = String(reader.result || '');
    };
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.readAsDataURL(file);
  });

export const MusicView: React.FC<MusicViewProps> = ({
  songs,
  artists,
  albums,
  userAlbums,
  musicCategories,
  playlists,
  playlistItems,
  favorites,
  downloads,
  listeningHistory,
  deviceAudio,
  devicePermissionNote,
  activeTrackId,
  isAudioPlaying,
  currentUserId,
  onScanDeviceAudio,
  onPlayTrack,
  onTogglePlayPause,
  onToggleFavorite,
  onCreatePlaylist,
  onUpdatePlaylist,
  onDeletePlaylist,
  onAddToPlaylist,
  onRemovePlaylistItem,
  onCreateUserAlbum,
  onUpdateUserAlbum,
  onDeleteUserAlbum,
  onDownloadSong,
}) => {
  const [subTab, setSubTab] = useState<'browse' | 'artists' | 'albums' | 'playlists' | 'favorites' | 'device'>('browse');
  const [selectedCategoryId, setSelectedCategoryId] = useState('All');
  const [query, setQuery] = useState('');
  const [deviceGroupBy, setDeviceGroupBy] = useState<'all' | 'artists' | 'albums' | 'folders'>('all');
  const [deviceSort, setDeviceSort] = useState<'title' | 'artist'>('title');
  const [newPlaylistTitle, setNewPlaylistTitle] = useState('');
  const [newPlaylistCover, setNewPlaylistCover] = useState('');
  const [selectedArtist, setSelectedArtist] = useState<Artist | null>(null);
  const [selectedAlbum, setSelectedAlbum] = useState<Album | null>(null);
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(null);

  // User album create/edit modal state
  const [albumModalOpen, setAlbumModalOpen] = useState(false);
  const [editingAlbumId, setEditingAlbumId] = useState<string | null>(null);
  const [albumForm, setAlbumForm] = useState({
    title: '',
    artistName: '',
    genre: 'Afrobeats',
    releaseYear: new Date().getFullYear(),
    description: '',
    artworkUrl: '',
    trackIds: [] as string[],
  });

  // Playlist edit fields
  const [editingPlaylistId, setEditingPlaylistId] = useState<string | null>(null);
  const [playlistEditForm, setPlaylistEditForm] = useState({
    title: '',
    description: '',
    coverUrl: '',
    isPublic: false,
  });

  const activeCategories = useMemo(
    () =>
      [...musicCategories]
        .filter((mc) => mc.enabled && mc.status === 'published')
        .sort((a, b) => a.sortOrder - b.sortOrder),
    [musicCategories]
  );

  const genres = useMemo(() => Array.from(new Set(songs.map((s) => s.genre))), [songs]);

  const filteredSongs = useMemo(() => {
    const q = query.trim().toLowerCase();
    return songs.filter((s) => {
      const cat = activeCategories.find((c) => c.id === selectedCategoryId);
      const matchCat =
        selectedCategoryId === 'All' ||
        s.categoryId === selectedCategoryId ||
        (cat ? s.genre.toLowerCase() === cat.name.toLowerCase() : s.genre === selectedCategoryId);
      const matchQuery =
        !q ||
        s.title.toLowerCase().includes(q) ||
        s.artistName.toLowerCase().includes(q) ||
        (s.albumTitle || '').toLowerCase().includes(q);
      return matchCat && matchQuery;
    });
  }, [songs, activeCategories, selectedCategoryId, query]);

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

  const isFav = (mediaId: string, mediaType: FavoriteItem['mediaType']) =>
    favorites.some((f) => f.mediaId === mediaId && f.mediaType === mediaType);

  const getSongDownload = (songId: string) =>
    downloads.find((d) => d.mediaId === songId && d.mediaType === 'song');

  const sortedDeviceAudio = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...deviceAudio]
      .filter((d) => !q || d.title.toLowerCase().includes(q) || (d.artist || '').toLowerCase().includes(q))
      .sort((a, b) =>
        deviceSort === 'artist'
          ? (a.artist || '').localeCompare(b.artist || '')
          : a.title.localeCompare(b.title)
      );
  }, [deviceAudio, query, deviceSort]);

  const deviceQueue: ActiveAudioTrack[] = sortedDeviceAudio.map((d) => ({
    id: d.id,
    mediaType: 'device_audio',
    title: d.title,
    subtitle: `${d.artist || 'Device Track'} · ${d.folder}`,
    artworkUrl: '',
    streamUrl: d.objectUrl,
    durationSec: d.durationSec,
    downloadAllowed: false,
  }));

  const allAlbums = useMemo(() => {
    const map = new Map<string, Album>();
    for (const al of userAlbums) map.set(al.id, al);
    for (const al of albums) if (!map.has(al.id)) map.set(al.id, al);
    const q = query.trim().toLowerCase();
    return Array.from(map.values()).filter(
      (al) => !q || al.title.toLowerCase().includes(q) || al.artistName.toLowerCase().includes(q)
    );
  }, [albums, userAlbums, query]);

  const selectedPlaylist = playlists.find((p) => p.id === selectedPlaylistId) || null;

  const openCreateAlbumModal = () => {
    setEditingAlbumId(null);
    setAlbumForm({
      title: '',
      artistName: '',
      genre: genres[0] || 'Afrobeats',
      releaseYear: new Date().getFullYear(),
      description: '',
      artworkUrl: songs[0]?.artworkUrl || '',
      trackIds: [],
    });
    setAlbumModalOpen(true);
  };

  const openEditAlbumModal = (al: Album) => {
    setEditingAlbumId(al.id);
    setAlbumForm({
      title: al.title,
      artistName: al.artistName,
      genre: al.genre,
      releaseYear: al.releaseYear,
      description: al.description || '',
      artworkUrl: al.artworkUrl,
      trackIds: al.trackIds || songs.filter((s) => s.albumId === al.id).map((s) => s.id),
    });
    setAlbumModalOpen(true);
  };

  const submitAlbumModal = (e: React.FormEvent) => {
    e.preventDefault();
    if (!albumForm.title.trim()) return;
    if (editingAlbumId) {
      onUpdateUserAlbum(editingAlbumId, albumForm);
      if (selectedAlbum?.id === editingAlbumId) {
        setSelectedAlbum({ ...selectedAlbum, ...albumForm });
      }
    } else {
      onCreateUserAlbum(albumForm);
    }
    setAlbumModalOpen(false);
  };

  const resolvePlaylistTrack = (pi: PlaylistItem): ActiveAudioTrack | null => {
    const catalogSong = songs.find((s) => s.id === pi.songId);
    if (catalogSong) {
      return {
        id: catalogSong.id,
        mediaType: 'song',
        title: catalogSong.title,
        subtitle: catalogSong.artistName,
        artworkUrl: catalogSong.artworkUrl,
        streamUrl: catalogSong.streamUrl,
        durationSec: catalogSong.durationSec,
        downloadAllowed: catalogSong.downloadAllowed,
      };
    }
    const dev = deviceAudio.find((d) => d.id === pi.songId);
    if (dev) {
      return {
        id: dev.id,
        mediaType: 'device_audio',
        title: dev.title,
        subtitle: dev.artist || dev.folder,
        artworkUrl: '',
        streamUrl: dev.objectUrl,
        durationSec: dev.durationSec,
        downloadAllowed: false,
      };
    }
    if (pi.streamUrl) {
      return {
        id: pi.songId,
        mediaType: pi.isDeviceTrack ? 'device_audio' : 'song',
        title: pi.title || pi.songId,
        subtitle: pi.subtitle || 'Playlist Track',
        artworkUrl: pi.artworkUrl || '',
        streamUrl: pi.streamUrl,
        durationSec: pi.durationSec || 0,
        downloadAllowed: false,
      };
    }
    return null;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-display font-bold text-slate-900 dark:text-[#F5F2EB]">
            Music Streaming
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Stream curated tracks, personal albums, playlists, and locally permitted device audio
          </p>
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter songs, artists, albums…"
            className="w-full min-h-[42px] rounded-xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/15 pl-10 pr-3.5 text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#D4AF37]"
          />
        </div>
      </div>

      {/* Navigation Sub-tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
        {[
          { id: 'browse', label: 'Songs' },
          { id: 'artists', label: 'Artists' },
          { id: 'albums', label: 'Albums' },
          { id: 'playlists', label: 'Playlists' },
          { id: 'favorites', label: 'Favorites & History' },
          { id: 'device', label: 'My Device Music' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => {
              setSubTab(t.id as typeof subTab);
              setSelectedArtist(null);
              setSelectedAlbum(null);
              setSelectedPlaylistId(null);
            }}
            className={`min-h-[40px] px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
              subTab === t.id
                ? 'bg-[#D4AF37] text-[#0B0B0F]'
                : 'bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300 hover:border-[#D4AF37]/40'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {subTab === 'browse' && (
        <div className="space-y-4">
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
            <button
              type="button"
              onClick={() => setSelectedCategoryId('All')}
              className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                selectedCategoryId === 'All'
                  ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                  : 'bg-slate-100 dark:bg-white/5 text-slate-600 dark:text-slate-400'
              }`}
            >
              All Music
            </button>
            {activeCategories.map((mc) => (
              <button
                key={mc.id}
                type="button"
                onClick={() => setSelectedCategoryId(mc.id)}
                className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                  selectedCategoryId === mc.id
                    ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                    : 'bg-slate-100 dark:bg-white/5 text-slate-600 dark:text-slate-400'
                }`}
              >
                {mc.name}
              </button>
            ))}
            {genres
              .filter((g) => !activeCategories.some((c) => c.name.toLowerCase() === g.toLowerCase()))
              .map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => setSelectedCategoryId(g)}
                  className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                    selectedCategoryId === g
                      ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                      : 'bg-slate-100 dark:bg-white/5 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {g}
                </button>
              ))}
          </div>

          <div className="rounded-2xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 divide-y divide-slate-100 dark:divide-white/5">
            {filteredSongs.length === 0 ? (
              <p className="p-8 text-center text-sm text-slate-500">No songs match your filter.</p>
            ) : (
              filteredSongs.map((song) => {
                const isCurrent = activeTrackId === song.id;
                const dl = getSongDownload(song.id);
                return (
                  <div
                    key={song.id}
                    className={`flex items-center gap-3 p-3.5 transition-colors ${
                      isCurrent ? 'bg-[#D4AF37]/10' : 'hover:bg-slate-50 dark:hover:bg-white/5'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() =>
                        isCurrent
                          ? onTogglePlayPause()
                          : onPlayTrack(queueFromSongs([song])[0], queueFromSongs(filteredSongs))
                      }
                      className="relative w-12 h-12 rounded-xl overflow-hidden shrink-0 group"
                    >
                      <SafeImage src={song.artworkUrl} alt={song.title} className="w-full h-full object-cover" />
                      <div
                        className={`absolute inset-0 bg-black/45 flex items-center justify-center transition-opacity ${
                          isCurrent ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                        }`}
                      >
                        {isCurrent && isAudioPlaying ? (
                          <Pause className="w-5 h-5 text-[#D4AF37]" />
                        ) : (
                          <Play className="w-5 h-5 text-white fill-white" />
                        )}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        isCurrent
                          ? onTogglePlayPause()
                          : onPlayTrack(queueFromSongs([song])[0], queueFromSongs(filteredSongs))
                      }
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="flex items-center gap-2">
                        <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">{song.title}</p>
                        {isCurrent && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-[#D4AF37] text-[#0B0B0F] uppercase shrink-0">
                            {isAudioPlaying ? 'Playing' : 'Paused'}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 truncate mt-0.5">
                        {song.artistName} · {song.albumTitle || song.genre}
                      </p>
                    </button>
                    <span className="text-xs font-mono-tabular text-slate-500 hidden sm:inline">
                      {Math.floor(song.durationSec / 60)}:{String(song.durationSec % 60).padStart(2, '0')}
                    </span>
                    <button
                      type="button"
                      aria-label="Toggle favorite"
                      onClick={() => onToggleFavorite(song.id, 'song')}
                      className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-400 hover:text-[#D4AF37]"
                    >
                      <Heart className={`w-4 h-4 ${isFav(song.id, 'song') ? 'fill-[#D4AF37] text-[#D4AF37]' : ''}`} />
                    </button>
                    {playlists[0] && (
                      <button
                        type="button"
                        aria-label={`Add ${song.title} to ${playlists[0].title}`}
                        onClick={() => onAddToPlaylist(playlists[0].id, song.id)}
                        className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-400 hover:text-[#D4AF37]"
                        title={`Add to ${playlists[0].title}`}
                      >
                        <ListPlus className="w-4 h-4" />
                      </button>
                    )}
                    {song.downloadAllowed && (
                      <button
                        type="button"
                        aria-label={`Download ${song.title}`}
                        onClick={() => onDownloadSong(song)}
                        className={`min-h-[38px] px-2.5 flex items-center justify-center gap-1 rounded-xl border text-xs font-semibold ${
                          dl?.status === 'completed'
                            ? 'border-emerald-500/40 text-emerald-500 bg-emerald-500/10'
                            : 'border-transparent text-slate-400 hover:text-[#D4AF37]'
                        }`}
                      >
                        {dl?.status === 'completed' ? (
                          <Check className="w-4 h-4" />
                        ) : dl?.status === 'downloading' ? (
                          <span className="text-[11px] font-mono-tabular text-[#D4AF37]">{dl.progressPct}%</span>
                        ) : (
                          <Download className="w-4 h-4" />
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

      {subTab === 'artists' && (
        <div className="space-y-4">
          {selectedArtist ? (
            <div className="rounded-2xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 p-6 space-y-4">
              <button
                type="button"
                onClick={() => setSelectedArtist(null)}
                className="text-xs font-semibold text-[#B58F1F] dark:text-[#D4AF37]"
              >
                ← Back to Artists
              </button>
              <div className="flex flex-col sm:flex-row sm:items-center gap-5">
                <SafeImage src={selectedArtist.artworkUrl} alt={selectedArtist.name} className="w-24 h-24 rounded-2xl object-cover" />
                <div>
                  <h2 className="text-2xl font-display font-bold text-slate-900 dark:text-white">{selectedArtist.name}</h2>
                  <p className="text-xs text-slate-500 mt-1">
                    {selectedArtist.genre} · {selectedArtist.country} · {selectedArtist.monthlyListeners.toLocaleString()} monthly listeners
                  </p>
                  <p className="text-sm text-slate-600 dark:text-slate-300 mt-2">{selectedArtist.bio}</p>
                </div>
              </div>
              <div className="pt-4 border-t border-slate-100 dark:border-white/10 space-y-2">
                {songs.filter((s) => s.artistId === selectedArtist.id).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => onPlayTrack(queueFromSongs([s])[0], queueFromSongs(songs))}
                    className="w-full flex items-center justify-between p-3 rounded-xl hover:bg-slate-50 dark:hover:bg-white/5 text-left"
                  >
                    <span className="text-sm font-medium">{s.title}</span>
                    {activeTrackId === s.id && isAudioPlaying ? (
                      <Pause className="w-4 h-4 text-[#D4AF37]" />
                    ) : (
                      <Play className="w-4 h-4 text-[#D4AF37]" />
                    )}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {artists.map((ar) => (
                <button
                  key={ar.id}
                  type="button"
                  onClick={() => setSelectedArtist(ar)}
                  className="text-left rounded-2xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 p-4 hover:border-[#D4AF37]/50 transition-colors"
                >
                  <SafeImage src={ar.artworkUrl} alt={ar.name} className="w-full h-40 rounded-xl object-cover" />
                  <p className="mt-3 text-base font-display font-bold text-slate-900 dark:text-white truncate">{ar.name}</p>
                  <p className="text-xs text-slate-500 mt-0.5">{ar.genre} · {ar.country}</p>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {subTab === 'albums' && (
        <div className="space-y-4">
          {selectedAlbum ? (
            <div className="rounded-2xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedAlbum(null)}
                  className="text-xs font-semibold text-[#B58F1F] dark:text-[#D4AF37]"
                >
                  ← Back to Albums
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onToggleFavorite(selectedAlbum.id, 'album')}
                    className="min-h-[36px] px-3 rounded-xl border border-slate-200 dark:border-white/15 text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <Heart className={`w-3.5 h-3.5 ${isFav(selectedAlbum.id, 'album') ? 'fill-[#D4AF37] text-[#D4AF37]' : ''}`} />
                    <span>{isFav(selectedAlbum.id, 'album') ? 'Favorited' : 'Favorite Album'}</span>
                  </button>
                  {selectedAlbum.ownerUserId === currentUserId && (
                    <>
                      <button
                        type="button"
                        onClick={() => openEditAlbumModal(selectedAlbum)}
                        className="min-h-[36px] px-3 rounded-xl bg-[#D4AF37]/15 text-[#B58F1F] dark:text-[#D4AF37] text-xs font-semibold inline-flex items-center gap-1"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>Edit Album</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onDeleteUserAlbum(selectedAlbum.id);
                          setSelectedAlbum(null);
                        }}
                        className="min-h-[36px] px-3 rounded-xl bg-red-500/15 text-red-500 text-xs font-semibold inline-flex items-center gap-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete</span>
                      </button>
                    </>
                  )}
                </div>
              </div>
              <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                <SafeImage src={selectedAlbum.artworkUrl} alt={selectedAlbum.title} className="w-24 h-24 rounded-2xl object-cover shrink-0" />
                <div>
                  <h2 className="text-xl font-display font-bold">{selectedAlbum.title}</h2>
                  <p className="text-xs text-slate-500">
                    {selectedAlbum.artistName} · {selectedAlbum.genre} · {selectedAlbum.releaseYear}
                  </p>
                  {selectedAlbum.description && (
                    <p className="text-xs text-slate-600 dark:text-slate-300 mt-1.5">{selectedAlbum.description}</p>
                  )}
                </div>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-white/5">
                {(() => {
                  const albumSongs =
                    selectedAlbum.trackIds && selectedAlbum.trackIds.length > 0
                      ? songs.filter((s) => selectedAlbum.trackIds!.includes(s.id))
                      : songs.filter((s) => s.albumId === selectedAlbum.id);
                  if (albumSongs.length === 0) {
                    return <p className="py-4 text-xs text-slate-500">No tracks assigned to this album yet.</p>;
                  }
                  return albumSongs.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => onPlayTrack(queueFromSongs([s])[0], queueFromSongs(albumSongs))}
                      className="w-full flex items-center justify-between py-3 text-left hover:text-[#D4AF37]"
                    >
                      <span className="text-sm font-medium">{s.title} — {s.artistName}</span>
                      {activeTrackId === s.id && isAudioPlaying ? (
                        <Pause className="w-4 h-4 text-[#D4AF37]" />
                      ) : (
                        <Play className="w-4 h-4 text-[#D4AF37]" />
                      )}
                    </button>
                  ));
                })()}
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <p className="text-xs text-slate-500">Official releases and personal user-created albums</p>
                <button
                  type="button"
                  onClick={openCreateAlbumModal}
                  className="min-h-[40px] px-4 rounded-xl bg-[#D4AF37] text-[#0B0B0F] text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Plus className="w-4 h-4" />
                  <span>Create Album</span>
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                {allAlbums.map((al) => (
                  <div
                    key={al.id}
                    className="rounded-2xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 p-4 hover:border-[#D4AF37]/50 transition-colors flex flex-col justify-between gap-3"
                  >
                    <button type="button" onClick={() => setSelectedAlbum(al)} className="text-left">
                      <SafeImage src={al.artworkUrl} alt={al.title} className="w-full aspect-square rounded-xl object-cover" />
                      <div className="flex items-center justify-between gap-2 mt-3">
                        <p className="text-base font-display font-bold truncate">{al.title}</p>
                        {al.ownerUserId === currentUserId && (
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-[#D4AF37]/15 text-[#D4AF37]">
                            Yours
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5">{al.artistName} · {al.releaseYear}</p>
                    </button>
                    <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-white/5">
                      <button
                        type="button"
                        onClick={() => setSelectedAlbum(al)}
                        className="text-xs font-semibold text-[#D4AF37]"
                      >
                        Open Album →
                      </button>
                      <button
                        type="button"
                        aria-label={`Favorite ${al.title}`}
                        onClick={() => onToggleFavorite(al.id, 'album')}
                        className="p-1.5 text-slate-400 hover:text-[#D4AF37]"
                      >
                        <Heart className={`w-4 h-4 ${isFav(al.id, 'album') ? 'fill-[#D4AF37] text-[#D4AF37]' : ''}`} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {subTab === 'playlists' && (
        selectedPlaylist ? (
          <div className="rounded-2xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  setSelectedPlaylistId(null);
                  setEditingPlaylistId(null);
                }}
                className="text-xs font-semibold text-[#B58F1F] dark:text-[#D4AF37]"
              >
                ← Back to Playlists
              </button>
              <div className="flex flex-wrap items-center gap-2">
                {(() => {
                  const items = playlistItems
                    .filter((pi) => pi.playlistId === selectedPlaylist.id)
                    .sort((a, b) => a.position - b.position);
                  const queue = items.map(resolvePlaylistTrack).filter(Boolean) as ActiveAudioTrack[];
                  return queue[0] ? (
                    <button
                      type="button"
                      onClick={() => onPlayTrack(queue[0], queue)}
                      className="min-h-[38px] px-3.5 rounded-xl bg-[#D4AF37] text-[#0B0B0F] text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>Play All ({queue.length})</span>
                    </button>
                  ) : null;
                })()}
                <button
                  type="button"
                  onClick={() => {
                    if (editingPlaylistId === selectedPlaylist.id) {
                      setEditingPlaylistId(null);
                    } else {
                      setEditingPlaylistId(selectedPlaylist.id);
                      setPlaylistEditForm({
                        title: selectedPlaylist.title,
                        description: selectedPlaylist.description || '',
                        coverUrl: selectedPlaylist.coverUrl || '',
                        isPublic: selectedPlaylist.isPublic,
                      });
                    }
                  }}
                  className="min-h-[38px] px-3.5 rounded-xl border border-slate-200 dark:border-white/15 text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>{editingPlaylistId === selectedPlaylist.id ? 'Close Editor' : 'Edit Details'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onDeletePlaylist(selectedPlaylist.id);
                    setSelectedPlaylistId(null);
                  }}
                  className="min-h-[38px] px-3 rounded-xl bg-red-500/15 text-red-500 text-xs font-semibold inline-flex items-center gap-1"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete</span>
                </button>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-4">
              {selectedPlaylist.coverUrl ? (
                <SafeImage src={selectedPlaylist.coverUrl} alt={selectedPlaylist.title} className="w-24 h-24 rounded-2xl object-cover shrink-0" />
              ) : (
                <div className="w-24 h-24 rounded-2xl bg-[#D4AF37]/15 text-[#D4AF37] flex items-center justify-center shrink-0">
                  <Music2 className="w-8 h-8" />
                </div>
              )}
              <div>
                <h2 className="text-xl font-display font-bold">{selectedPlaylist.title}</h2>
                <p className="text-xs text-slate-500 mt-1">{selectedPlaylist.description || 'Personal playlist'}</p>
                <p className="text-[11px] text-[#D4AF37] mt-1 font-semibold">
                  {selectedPlaylist.isPublic ? 'Public Playlist' : 'Private Playlist'}
                </p>
              </div>
            </div>

            {editingPlaylistId === selectedPlaylist.id && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  onUpdatePlaylist(selectedPlaylist.id, playlistEditForm);
                  setEditingPlaylistId(null);
                }}
                className="rounded-2xl bg-slate-50 dark:bg-[#0B0B0F] border border-slate-200 dark:border-white/10 p-4 space-y-3"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="text"
                    value={playlistEditForm.title}
                    onChange={(e) => setPlaylistEditForm((p) => ({ ...p, title: e.target.value }))}
                    placeholder="Playlist title"
                    className="min-h-[40px] rounded-xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/15 px-3 text-sm"
                  />
                  <input
                    type="text"
                    value={playlistEditForm.description}
                    onChange={(e) => setPlaylistEditForm((p) => ({ ...p, description: e.target.value }))}
                    placeholder="Description"
                    className="min-h-[40px] rounded-xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/15 px-3 text-sm"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <label className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-white/15 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
                    <ImagePlus className="w-3.5 h-3.5 text-[#D4AF37]" />
                    <span>Upload Cover Photo</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        if (f) {
                          const dataUrl = await fileToSmallDataUrl(f);
                          setPlaylistEditForm((p) => ({ ...p, coverUrl: dataUrl }));
                        }
                      }}
                      className="hidden"
                    />
                  </label>
                  <label className="inline-flex items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={playlistEditForm.isPublic}
                      onChange={(e) => setPlaylistEditForm((p) => ({ ...p, isPublic: e.target.checked }))}
                    />
                    <span>Public visibility</span>
                  </label>
                  <button
                    type="submit"
                    className="ml-auto min-h-[38px] px-4 rounded-xl bg-[#D4AF37] text-[#0B0B0F] text-xs font-semibold"
                  >
                    Save Changes
                  </button>
                </div>
              </form>
            )}

            {/* Track list with Reorder & Remove */}
            {(() => {
              const items = playlistItems
                .filter((pi) => pi.playlistId === selectedPlaylist.id)
                .sort((a, b) => a.position - b.position);
              const queue = items.map(resolvePlaylistTrack).filter(Boolean) as ActiveAudioTrack[];
              const moveItem = (idx: number, dir: -1 | 1) => {
                const target = idx + dir;
                if (target < 0 || target >= items.length) return;
                const ordered = items.map((x) => x.id);
                const tmp = ordered[idx];
                ordered[idx] = ordered[target];
                ordered[target] = tmp;
                onUpdatePlaylist(selectedPlaylist.id, { orderedItemIds: ordered });
              };
              return (
                <div className="space-y-4">
                  <div className="divide-y divide-slate-100 dark:divide-white/5">
                    {items.length === 0 ? (
                      <p className="py-4 text-xs text-slate-500">No tracks in this playlist yet. Add from catalog or your device below.</p>
                    ) : (
                      items.map((pi, idx) => {
                        const track = resolvePlaylistTrack(pi);
                        if (!track) return null;
                        const catalogSong = songs.find((s) => s.id === pi.songId);
                        return (
                          <div key={pi.id} className="flex items-center justify-between gap-2 py-2.5">
                            <button
                              type="button"
                              onClick={() => onPlayTrack(track, queue)}
                              className="min-w-0 flex-1 text-left flex items-center gap-3"
                            >
                              <span className="text-xs font-mono-tabular text-slate-400 w-5">{idx + 1}.</span>
                              <div className="min-w-0">
                                <p className="text-sm font-semibold truncate">{track.title}</p>
                                <p className="text-xs text-slate-500 truncate">
                                  {track.subtitle} {pi.isDeviceTrack ? '· Local Device Track' : ''}
                                </p>
                              </div>
                            </button>
                            <div className="flex items-center gap-1 shrink-0">
                              {catalogSong?.downloadAllowed && (
                                <button
                                  type="button"
                                  aria-label={`Download ${track.title}`}
                                  onClick={() => onDownloadSong(catalogSong)}
                                  className="p-2 text-slate-400 hover:text-[#D4AF37]"
                                >
                                  <Download className="w-3.5 h-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                aria-label="Move track up"
                                disabled={idx === 0}
                                onClick={() => moveItem(idx, -1)}
                                className="p-2 text-slate-400 hover:text-[#D4AF37] disabled:opacity-30"
                              >
                                <ArrowUp className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                aria-label="Move track down"
                                disabled={idx === items.length - 1}
                                onClick={() => moveItem(idx, 1)}
                                className="p-2 text-slate-400 hover:text-[#D4AF37] disabled:opacity-30"
                              >
                                <ArrowDown className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                aria-label="Remove track"
                                onClick={() => onRemovePlaylistItem(selectedPlaylist.id, pi.id)}
                                className="p-2 text-red-500 hover:bg-red-500/10 rounded-lg"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>

                  {/* Quick Add Songs / Device Tracks */}
                  <div className="pt-4 border-t border-slate-100 dark:border-white/10 grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-slate-500 uppercase">Add Catalog Songs</p>
                      <div className="max-h-44 overflow-y-auto space-y-1 pr-1">
                        {songs.map((s) => (
                          <button
                            key={s.id}
                            type="button"
                            onClick={() => onAddToPlaylist(selectedPlaylist.id, s.id)}
                            className="w-full flex items-center justify-between px-3 py-2 rounded-xl bg-slate-50 dark:bg-white/5 hover:border-[#D4AF37] text-xs text-left"
                          >
                            <span className="truncate">{s.title} — {s.artistName}</span>
                            <Plus className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="space-y-2">
                      <p className="text-xs font-semibold text-slate-500 uppercase">Add Local Device Music</p>
                      {deviceAudio.length === 0 ? (
                        <p className="text-xs text-slate-500">
                          Load tracks in the "My Device Music" tab to add local files to this playlist.
                        </p>
                      ) : (
                        <div className="max-h-44 overflow-y-auto space-y-1 pr-1">
                          {deviceAudio.map((d) => (
                            <button
                              key={d.id}
                              type="button"
                              onClick={() => onAddToPlaylist(selectedPlaylist.id, d.id, d)}
                              className="w-full flex items-center justify-between px-3 py-2 rounded-xl bg-slate-50 dark:bg-white/5 hover:border-[#D4AF37] text-xs text-left"
                            >
                              <span className="truncate">{d.title}</span>
                              <Plus className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>
        ) : (
          <div className="space-y-4">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!newPlaylistTitle.trim()) return;
                onCreatePlaylist(newPlaylistTitle.trim(), 'Personal music collection', newPlaylistCover || undefined);
                setNewPlaylistTitle('');
                setNewPlaylistCover('');
              }}
              className="flex flex-wrap gap-2"
            >
              <input
                type="text"
                value={newPlaylistTitle}
                onChange={(e) => setNewPlaylistTitle(e.target.value)}
                placeholder="New playlist name…"
                className="flex-1 min-w-[200px] min-h-[44px] rounded-xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/15 px-3.5 text-sm"
              />
              <label className="min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-white/15 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
                <ImagePlus className="w-4 h-4 text-[#D4AF37]" />
                <span>{newPlaylistCover ? 'Cover Ready' : 'Cover'}</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (f) setNewPlaylistCover(await fileToSmallDataUrl(f));
                  }}
                  className="hidden"
                />
              </label>
              <button
                type="submit"
                className="min-h-[44px] px-4 rounded-xl bg-[#D4AF37] text-[#0B0B0F] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                <span>Create Playlist</span>
              </button>
            </form>

            {playlists.length === 0 ? (
              <p className="text-sm text-slate-500 py-6 text-center">No playlists created yet. Sign in and create one above.</p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {playlists.map((pl) => {
                  const tracks = playlistItems
                    .filter((pi) => pi.playlistId === pl.id)
                    .map(resolvePlaylistTrack)
                    .filter(Boolean) as ActiveAudioTrack[];
                  return (
                    <div key={pl.id} className="rounded-2xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 p-4 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => setSelectedPlaylistId(pl.id)}
                          className="flex items-center gap-3 text-left min-w-0 flex-1"
                        >
                          {pl.coverUrl ? (
                            <SafeImage src={pl.coverUrl} alt={pl.title} className="w-12 h-12 rounded-xl object-cover shrink-0" />
                          ) : (
                            <div className="w-12 h-12 rounded-xl bg-[#D4AF37]/15 text-[#D4AF37] flex items-center justify-center shrink-0">
                              <Music2 className="w-5 h-5" />
                            </div>
                          )}
                          <div className="min-w-0">
                            <h3 className="text-base font-display font-bold truncate">{pl.title}</h3>
                            <p className="text-xs text-slate-500">{tracks.length} tracks · Manage &amp; Reorder</p>
                          </div>
                        </button>
                        <div className="flex items-center gap-1">
                          {tracks[0] && (
                            <button
                              type="button"
                              onClick={() => onPlayTrack(tracks[0], tracks)}
                              className="min-h-[38px] px-3 rounded-xl bg-[#D4AF37] text-[#0B0B0F] text-xs font-semibold"
                            >
                              Play All
                            </button>
                          )}
                          <button
                            type="button"
                            aria-label={`Delete ${pl.title}`}
                            onClick={() => onDeletePlaylist(pl.id)}
                            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-red-500 hover:bg-red-500/10"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                      {tracks.slice(0, 4).map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => onPlayTrack(t, tracks)}
                          className="w-full flex items-center justify-between py-1.5 text-left text-xs hover:text-[#D4AF37]"
                        >
                          <span className="truncate">{t.title} — {t.subtitle}</span>
                          <Play className="w-3.5 h-3.5 shrink-0" />
                        </button>
                      ))}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )
      )}

      {subTab === 'favorites' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="rounded-2xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 p-4 space-y-3">
            <h3 className="text-base font-display font-bold">Favorite Songs &amp; Albums</h3>
            {favorites.filter((f) => f.mediaType === 'song' || f.mediaType === 'album').length === 0 ? (
              <p className="text-xs text-slate-500 py-4">Tap the heart icon on any song or album to save it here.</p>
            ) : (
              favorites
                .filter((f) => f.mediaType === 'song' || f.mediaType === 'album')
                .map((f) => {
                  const song = f.mediaType === 'song' ? songs.find((s) => s.id === f.mediaId) : undefined;
                  const album = f.mediaType === 'album' ? allAlbums.find((a) => a.id === f.mediaId) : undefined;
                  if (!song && !album) return null;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => {
                        if (song) onPlayTrack(queueFromSongs([song])[0], queueFromSongs(songs));
                        else if (album) {
                          setSelectedAlbum(album);
                          setSubTab('albums');
                        }
                      }}
                      className="w-full flex items-center justify-between py-2 text-left text-sm"
                    >
                      <span className="truncate">
                        {song ? `${song.title} · ${song.artistName}` : `Album: ${album?.title} · ${album?.artistName}`}
                      </span>
                      <Play className="w-4 h-4 text-[#D4AF37]" />
                    </button>
                  );
                })
            )}
          </div>
          <div className="rounded-2xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 p-4 space-y-3">
            <h3 className="text-base font-display font-bold">Listening History</h3>
            {listeningHistory.length === 0 ? (
              <p className="text-xs text-slate-500 py-4">Your listening history appears here after playback.</p>
            ) : (
              listeningHistory.slice(0, 8).map((lh) => {
                const song = songs.find((s) => s.id === lh.mediaId);
                return (
                  <div key={lh.id} className="flex items-center justify-between text-xs py-1.5">
                    <span className="truncate font-medium">{song?.title || lh.mediaId}</span>
                    <span className="text-slate-500 font-mono-tabular">
                      {new Date(lh.updatedAt).toLocaleDateString()}
                    </span>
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
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                <UserCheck className="w-4 h-4 text-[#D4AF37]" />
                <span>My Device Music (Private Local Playback)</span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Select permitted audio files or folders on your device. Private files stay strictly local and are never uploaded.
              </p>
              {devicePermissionNote && (
                <p className="text-xs text-amber-500 pt-1">{devicePermissionNote}</p>
              )}
            </div>

            <div className="flex flex-wrap gap-2 shrink-0">
              <label className="min-h-[44px] px-4 py-2 rounded-xl bg-[#D4AF37] text-[#0B0B0F] text-xs font-semibold inline-flex items-center gap-2 cursor-pointer hover:bg-[#E5C158]">
                <FolderOpen className="w-4 h-4" />
                <span>Select Songs</span>
                <input
                  type="file"
                  accept="audio/*"
                  multiple
                  onChange={(e) => onScanDeviceAudio(e.target.files)}
                  className="hidden"
                />
              </label>
              <label className="min-h-[44px] px-4 py-2 rounded-xl border border-[#D4AF37]/50 text-[#B58F1F] dark:text-[#D4AF37] text-xs font-semibold inline-flex items-center gap-2 cursor-pointer hover:bg-[#D4AF37]/10">
                <FolderOpen className="w-4 h-4" />
                <span>Browse Folder (Desktop)</span>
                <input
                  type="file"
                  accept="audio/*"
                  multiple
                  {...({ webkitdirectory: '', directory: '' } as React.InputHTMLAttributes<HTMLInputElement>)}
                  onChange={(e) => onScanDeviceAudio(e.target.files)}
                  className="hidden"
                />
              </label>
            </div>
          </div>

          {sortedDeviceAudio.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1">
                {(['all', 'artists', 'albums', 'folders'] as const).map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setDeviceGroupBy(g)}
                    className={`px-3 py-1.5 rounded-lg text-xs capitalize ${
                      deviceGroupBy === g ? 'bg-[#D4AF37] text-[#0B0B0F] font-semibold' : 'bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10'
                    }`}
                  >
                    {g}
                  </button>
                ))}
              </div>
              <select
                value={deviceSort}
                onChange={(e) => setDeviceSort(e.target.value as 'title' | 'artist')}
                className="min-h-[36px] rounded-lg bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 px-2.5 text-xs"
              >
                <option value="title">Sort: Title</option>
                <option value="artist">Sort: Artist</option>
              </select>
            </div>
          )}

          {sortedDeviceAudio.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 dark:border-white/15 p-8 text-center">
              <Music2 className="w-8 h-8 text-[#D4AF37] mx-auto mb-2 opacity-80" />
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                No local songs loaded yet
              </p>
              <p className="text-xs text-slate-500 mt-1">
                Tap "Select Songs" or "Browse Folder" to browse and play permitted MP3, WAV, M4A, or FLAC files offline.
              </p>
            </div>
          ) : (
            <div className="rounded-2xl bg-white dark:bg-[#14141B] border border-slate-200 dark:border-white/10 divide-y divide-slate-100 dark:divide-white/5">
              {sortedDeviceAudio.map((d, i) => (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => onPlayTrack(deviceQueue[i], deviceQueue)}
                  className="w-full flex items-center gap-3 p-3.5 text-left hover:bg-slate-50 dark:hover:bg-white/5"
                >
                  <div className="w-10 h-10 rounded-xl bg-[#D4AF37]/15 text-[#D4AF37] flex items-center justify-center shrink-0">
                    <Disc3 className="w-5 h-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold truncate">{d.title}</p>
                    <p className="text-xs text-slate-500 truncate">
                      {deviceGroupBy === 'folders' ? d.folder : `${d.artist || 'Unknown Artist'} · ${d.album || d.folder}`}
                    </p>
                  </div>
                  <Play className="w-4 h-4 text-[#D4AF37]" />
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* User Album Modal */}
      {albumModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={submitAlbumModal}
            className="w-full max-w-lg rounded-3xl bg-white dark:bg-[#14141B] border border-[#D4AF37]/30 p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-display font-bold">
                {editingAlbumId ? 'Edit Personal Album' : 'Create Personal Album'}
              </h3>
              <button type="button" onClick={() => setAlbumModalOpen(false)} className="p-1.5 text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                required
                value={albumForm.title}
                onChange={(e) => setAlbumForm((a) => ({ ...a, title: e.target.value }))}
                placeholder="Album title"
                className="min-h-[42px] rounded-xl bg-slate-50 dark:bg-[#0B0B0F] border border-slate-200 dark:border-white/15 px-3 text-sm"
              />
              <input
                type="text"
                value={albumForm.artistName}
                onChange={(e) => setAlbumForm((a) => ({ ...a, artistName: e.target.value }))}
                placeholder="Artist or curator name"
                className="min-h-[42px] rounded-xl bg-slate-50 dark:bg-[#0B0B0F] border border-slate-200 dark:border-white/15 px-3 text-sm"
              />
              <input
                type="text"
                value={albumForm.genre}
                onChange={(e) => setAlbumForm((a) => ({ ...a, genre: e.target.value }))}
                placeholder="Genre"
                className="min-h-[42px] rounded-xl bg-slate-50 dark:bg-[#0B0B0F] border border-slate-200 dark:border-white/15 px-3 text-sm"
              />
              <input
                type="number"
                value={albumForm.releaseYear}
                onChange={(e) => setAlbumForm((a) => ({ ...a, releaseYear: Number(e.target.value) || new Date().getFullYear() }))}
                placeholder="Release year"
                className="min-h-[42px] rounded-xl bg-slate-50 dark:bg-[#0B0B0F] border border-slate-200 dark:border-white/15 px-3 text-sm"
              />
            </div>
            <textarea
              value={albumForm.description}
              onChange={(e) => setAlbumForm((a) => ({ ...a, description: e.target.value }))}
              placeholder="Album description or liner notes…"
              rows={2}
              className="w-full rounded-xl bg-slate-50 dark:bg-[#0B0B0F] border border-slate-200 dark:border-white/15 px-3 py-2 text-sm"
            />
            <div className="flex items-center gap-3">
              {albumForm.artworkUrl && (
                <SafeImage src={albumForm.artworkUrl} alt="Cover" className="w-14 h-14 rounded-xl object-cover" />
              )}
              <label className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-white/15 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
                <ImagePlus className="w-4 h-4 text-[#D4AF37]" />
                <span>Upload Artwork</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (f) {
                      const artworkUrl = await fileToSmallDataUrl(f);
                      setAlbumForm((a) => ({ ...a, artworkUrl }));
                    }
                  }}
                  className="hidden"
                />
              </label>
            </div>
            <div>
              <p className="text-xs font-semibold text-slate-500 mb-1.5">Select Tracks ({albumForm.trackIds.length})</p>
              <div className="max-h-40 overflow-y-auto rounded-xl border border-slate-200 dark:border-white/10 p-2 space-y-1">
                {songs.map((s) => {
                  const checked = albumForm.trackIds.includes(s.id);
                  return (
                    <label key={s.id} className="flex items-center gap-2 text-xs py-1 px-2 rounded hover:bg-slate-50 dark:hover:bg-white/5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setAlbumForm((a) => ({
                            ...a,
                            trackIds: checked ? a.trackIds.filter((id) => id !== s.id) : [...a.trackIds, s.id],
                          }))
                        }
                      />
                      <span className="truncate">{s.title} — {s.artistName}</span>
                    </label>
                  );
                })}
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAlbumModalOpen(false)}
                className="min-h-[40px] px-4 rounded-xl border border-slate-200 dark:border-white/15 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="min-h-[40px] px-5 rounded-xl bg-[#D4AF37] text-[#0B0B0F] text-xs font-semibold"
              >
                {editingAlbumId ? 'Update Album' : 'Save Album'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
