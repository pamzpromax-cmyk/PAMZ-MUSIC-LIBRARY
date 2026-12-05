import React, { useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Edit3,
  FileText,
  Film,
  FolderUp,
  HardDrive,
  Headphones,
  Layers,
  Mic2,
  Music,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Upload,
  UserPlus,
  Video as VideoIcon,
  X,
} from 'lucide-react';
import type {
  Artist,
  LyricsSyncLine,
  OfflineAdminDraft,
  OfflineAdminUploadItem,
  Season,
  UploadJob,
  UserRoleType,
  VideoCategory,
} from '../../types.ts';
import { SafeImage } from '../SafeImage.tsx';
import {
  type AdminOverviewPayload,
  createUploadJob,
  formatBytes,
  streamFileChunksToJob,
  updateUploadJobStatus,
  uploadBinaryWithProgress,
} from './adminTypes.ts';

type ContentTab =
  | 'songs'
  | 'music_categories'
  | 'albums'
  | 'artists'
  | 'lyrics'
  | 'videos'
  | 'movies'
  | 'series'
  | 'books'
  | 'audiobooks'
  | 'podcasts'
  | 'assets';

interface AdminContentPanelProps {
  authToken: string;
  userRole: UserRoleType;
  userUid: string;
  overview: AdminOverviewPayload;
  isOfflineMode?: boolean;
  onRefresh: () => Promise<void>;
  onSaveOfflineDraft?: (
    draft: OfflineAdminDraft,
    pendingFiles?: { id: string; file: File; targetField: 'media' | 'artwork' }[]
  ) => Promise<void>;
  onToast: (msg: string) => void;
}

interface PreviewState {
  title: string;
  subtitle: string;
  kind: 'audio' | 'video' | 'book' | 'lyrics';
  src?: string;
  chapters?: { title: string; content: string }[];
  lyricsText?: string;
}

interface LocalChunkQueueItem {
  id: string;
  jobId?: string;
  file: File;
  uploadedBytes: number;
  totalBytes: number;
  status: 'queued' | 'uploading' | 'paused' | 'completed' | 'failed' | 'cancelled';
  error?: string;
  storagePath?: string;
}

function parseSyncedLinesInput(raw: string): LyricsSyncLine[] {
  const lines: LyricsSyncLine[] = [];
  for (const row of raw.split('\n')) {
    const trimmed = row.trim();
    if (!trimmed) continue;
    const match = trimmed.match(/^(\d{1,2}):(\d{2})(?:\.\d+)?\s*[|\-]?\s*(.+)$/);
    if (match) {
      const mins = Number(match[1]);
      const secs = Number(match[2]);
      lines.push({ timeSec: mins * 60 + secs, text: match[3].trim() });
    }
  }
  return lines;
}

function formatSyncedLinesInput(lines?: LyricsSyncLine[]): string {
  if (!Array.isArray(lines) || lines.length === 0) return '';
  return lines
    .map((l) => {
      const m = Math.floor(l.timeSec / 60)
        .toString()
        .padStart(2, '0');
      const s = Math.floor(l.timeSec % 60)
        .toString()
        .padStart(2, '0');
      return `${m}:${s} | ${l.text}`;
    })
    .join('\n');
}

export const AdminContentPanel: React.FC<AdminContentPanelProps> = ({
  authToken,
  userRole,
  overview,
  isOfflineMode = false,
  onRefresh,
  onSaveOfflineDraft,
  onToast,
}) => {
  const [tab, setTab] = useState<ContentTab>('songs');
  const [search, setSearch] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);

  // Common create / edit fields
  const [title, setTitle] = useState('');
  const [creator, setCreator] = useState('');
  const [creatorId, setCreatorId] = useState(''); // Empty by default so Admin intentionally searches/picks an artist
  const [artistQuery, setArtistQuery] = useState('');
  const [artistDropdownOpen, setArtistDropdownOpen] = useState(false);

  const [secondaryRefId, setSecondaryRefId] = useState('');
  const [genre, setGenre] = useState('Afro-Jazz');
  const [description, setDescription] = useState('');
  const [releaseYear, setReleaseYear] = useState(2026);
  const [releaseDate, setReleaseDate] = useState('2026-01-15');
  const [durationSec, setDurationSec] = useState(28);
  const [artworkUrl, setArtworkUrl] = useState('/src/assets/images/album_golden_horizon_1796380503169.jpg');
  const [mediaFileUrl, setMediaFileUrl] = useState('');

  // Movie & Video metadata
  const [castInput, setCastInput] = useState('');
  const [directorsInput, setDirectorsInput] = useState('');
  const [ageRating, setAgeRating] = useState('PG-13');
  const [videoCategory, setVideoCategory] = useState<VideoCategory>('music_video');

  // Music Category sort order / enabled
  const [sortOrder, setSortOrder] = useState(1);

  // Lyrics CMS state
  const [lyricsSongId, setLyricsSongId] = useState('');
  const [lyricsLang, setLyricsLang] = useState('English');
  const [lyricsText, setLyricsText] = useState('');
  const [syncedLinesInput, setSyncedLinesInput] = useState('');
  const [copyAllowed, setCopyAllowed] = useState(true);

  // Book CMS state
  const [bookFormat, setBookFormat] = useState<'epub' | 'pdf' | 'ebook'>('epub');
  const [bookChapterTitle, setBookChapterTitle] = useState('Chapter 1: Introduction');
  const [bookChapterBody, setBookChapterBody] = useState('');

  const [rightsId, setRightsId] = useState('rights_pamz_original');
  const [status, setStatus] = useState<'published' | 'draft' | 'pending' | 'unpublished' | 'scheduled'>('published');
  const [scheduledAt, setScheduledAt] = useState('');
  const [downloadAllowed, setDownloadAllowed] = useState(true);
  const [featured, setFeatured] = useState(true);

  // Inline Create/Edit Artist Modal (so ALL artists can be picked/managed inline)
  const [artistModalOpen, setArtistModalOpen] = useState(false);
  const [inlineArtistId, setInlineArtistId] = useState<string | null>(null);
  const [inlineArtistName, setInlineArtistName] = useState('');
  const [inlineArtistGenre, setInlineArtistGenre] = useState('Afrobeats');
  const [inlineArtistCountry, setInlineArtistCountry] = useState('Uganda');
  const [inlineArtistBio, setInlineArtistBio] = useState('');
  const [inlineArtistArtwork, setInlineArtistArtwork] = useState('/src/assets/images/artist_spotlight_portrait_1796380502509.jpg');

  // Offline local pending File handles if created offline
  const [offlineMediaFile, setOfflineMediaFile] = useState<File | null>(null);
  const [offlineArtFile, setOfflineArtFile] = useState<File | null>(null);

  // Chunked multi-file / folder upload queue
  const [chunkQueue, setChunkQueue] = useState<LocalChunkQueueItem[]>([]);
  const pausedFlagsRef = useRef<Record<string, boolean>>({});

  // Single-upload progress & sub-modals
  const [uploadProgress, setUploadProgress] = useState<{ label: string; pct: number } | null>(null);
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<{ col: string; id: string; label: string } | null>(null);

  // Nested Series Season/Episode & Podcast Episode quick creator
  const [selectedSeriesId, setSelectedSeriesId] = useState<string>(overview.allCatalog.series[0]?.id || '');
  const [nestedTitle, setNestedTitle] = useState('');
  const [nestedStreamUrl, setNestedStreamUrl] = useState('');

  // Filtered full list of ALL artists (NEVER truncated)
  const filteredArtists = useMemo(() => {
    const q = artistQuery.trim().toLowerCase();
    if (!q) return overview.allCatalog.artists;
    return overview.allCatalog.artists.filter((a) =>
      `${a.name} ${a.genre} ${a.country}`.toLowerCase().includes(q)
    );
  }, [artistQuery, overview.allCatalog.artists]);

  const selectedArtistObj = useMemo(
    () => overview.allCatalog.artists.find((a) => a.id === creatorId) || null,
    [creatorId, overview.allCatalog.artists]
  );

  const resetForm = () => {
    setEditingId(null);
    setTitle('');
    setCreator('');
    setCreatorId('');
    setArtistQuery('');
    setArtistDropdownOpen(false);
    setSecondaryRefId('');
    setDescription('');
    setMediaFileUrl('');
    setCastInput('');
    setDirectorsInput('');
    setAgeRating('PG-13');
    setReleaseDate('2026-01-15');
    setVideoCategory('music_video');
    setLyricsSongId('');
    setLyricsLang('English');
    setLyricsText('');
    setSyncedLinesInput('');
    setCopyAllowed(true);
    setBookChapterTitle('Chapter 1: Introduction');
    setBookChapterBody('');
    setStatus('published');
    setScheduledAt('');
    setDownloadAllowed(true);
    setFeatured(true);
    setOfflineMediaFile(null);
    setOfflineArtFile(null);
  };

  const handleBinaryUpload = async (file: File, target: 'artwork' | 'media' | 'nestedMedia') => {
    if (isOfflineMode) {
      const localObjUrl = URL.createObjectURL(file);
      if (target === 'artwork') {
        setArtworkUrl(localObjUrl);
        setOfflineArtFile(file);
      } else {
        setMediaFileUrl(localObjUrl);
        setOfflineMediaFile(file);
      }
      onToast(`Staged ${file.name} locally — will upload once internet reconnects.`);
      return;
    }

    try {
      setUploadProgress({ label: file.name, pct: 5 });
      const asset = await uploadBinaryWithProgress(file, authToken, (pct) =>
        setUploadProgress({ label: file.name, pct })
      );
      if (target === 'artwork') setArtworkUrl(asset.storagePath);
      else if (target === 'nestedMedia') setNestedStreamUrl(asset.storagePath);
      else setMediaFileUrl(asset.storagePath);
      await onRefresh();
      onToast(`Uploaded ${file.name} (${formatBytes(asset.sizeBytes)}).`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      window.setTimeout(() => setUploadProgress(null), 600);
    }
  };

  /* ---------------- Resumable Multi-File & Folder Chunked Upload Engine ---------------- */
  const processChunkQueueItem = async (item: LocalChunkQueueItem, resumeJobId?: string, offsetBytes = 0) => {
    pausedFlagsRef.current[item.id] = false;
    try {
      const jobId = resumeJobId || (await createUploadJob(item.file, authToken)).id;
      setChunkQueue((prev) =>
        prev.map((q) => (q.id === item.id ? { ...q, jobId, status: 'uploading', error: undefined } : q))
      );

      const res = await streamFileChunksToJob(
        jobId,
        item.file,
        authToken,
        offsetBytes,
        () => Boolean(pausedFlagsRef.current[item.id]),
        (uploaded) => {
          setChunkQueue((prev) =>
            prev.map((q) =>
              q.id === item.id ? { ...q, uploadedBytes: uploaded, status: 'uploading' } : q
            )
          );
        }
      );

      if (res.paused) {
        await updateUploadJobStatus(jobId, 'paused', authToken);
        setChunkQueue((prev) =>
          prev.map((q) =>
            q.id === item.id ? { ...q, status: 'paused', uploadedBytes: res.job.uploadedBytes } : q
          )
        );
        return;
      }

      setChunkQueue((prev) =>
        prev.map((q) =>
          q.id === item.id
            ? {
                ...q,
                status: 'completed',
                uploadedBytes: item.file.size,
                storagePath: res.asset?.storagePath,
              }
            : q
        )
      );
      await onRefresh();
      onToast(`Completed upload: ${item.file.name}`);
    } catch (err) {
      setChunkQueue((prev) =>
        prev.map((q) =>
          q.id === item.id
            ? {
                ...q,
                status: 'failed',
                error: err instanceof Error ? err.message : 'Chunk upload failed',
              }
            : q
        )
      );
    }
  };

  const handleEnqueueMultiFiles = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    if (isOfflineMode) {
      onToast('Chunked cloud upload queue requires internet. Create offline drafts with attached files instead.');
      return;
    }
    const items: LocalChunkQueueItem[] = Array.from(files).map((f, idx) => ({
      id: `cq_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
      file: f,
      uploadedBytes: 0,
      totalBytes: f.size,
      status: 'queued',
    }));
    setChunkQueue((prev) => [...items, ...prev]);
    // Process up to 2 concurrently
    items.forEach((it) => {
      processChunkQueueItem(it);
    });
  };

  const populateEdit = (item: any) => {
    setEditingId(item.id);
    setTitle(item.title || item.name || '');
    setCreator(item.artistName || item.artistOrCreator || item.author || item.host || item.narrator || item.country || '');
    setCreatorId(item.artistId || '');
    setArtistQuery(item.artistName || '');
    setSecondaryRefId(item.albumId || item.categoryId || '');
    setGenre(item.genre || item.category || 'Afro-Jazz');
    setDescription(item.description || item.bio || '');
    setReleaseYear(item.releaseYear || 2026);
    setReleaseDate(item.releaseDate || `${item.releaseYear || 2026}-01-15`);
    setDurationSec(item.durationSec || 28);
    setSortOrder(item.sortOrder || 1);
    setArtworkUrl(
      item.artworkUrl || item.posterUrl || item.thumbnailUrl || item.coverUrl || '/src/assets/images/album_golden_horizon_1796380503169.jpg'
    );
    setMediaFileUrl(item.streamUrl || item.contentUrl || '');
    setCastInput(Array.isArray(item.cast) ? item.cast.join(', ') : '');
    setDirectorsInput(Array.isArray(item.directors) ? item.directors.join(', ') : '');
    setAgeRating(item.ageRating || 'PG-13');
    if (item.category) setVideoCategory(item.category);
    if (tab === 'lyrics') {
      setLyricsSongId(item.songId || '');
      setLyricsLang(item.language || 'English');
      setLyricsText(item.lyricsText || '');
      setSyncedLinesInput(formatSyncedLinesInput(item.syncedLines));
      setCopyAllowed(item.copyAllowed !== false);
    }
    if (item.format) setBookFormat(item.format);
    if (Array.isArray(item.chapters) && item.chapters[0]) {
      setBookChapterTitle(item.chapters[0].title);
      setBookChapterBody(item.chapters[0].content);
    }
    setRightsId(item.rightsId || 'rights_pamz_original');
    setStatus(item.status || 'published');
    setScheduledAt(item.scheduledAt || '');
    setDownloadAllowed(item.downloadAllowed !== false);
    setFeatured(Boolean(item.featured));
  };

  const handleSaveInlineArtist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inlineArtistName.trim()) return;
    const id = inlineArtistId || `art_${Date.now()}`;
    const payload: Partial<Artist> = {
      id,
      name: inlineArtistName.trim(),
      genre: inlineArtistGenre.trim() || 'Afrobeats',
      country: inlineArtistCountry.trim() || 'Uganda',
      bio: inlineArtistBio.trim() || 'Featured creator on PAMZ MUSIC & LIBRARY.',
      artworkUrl: inlineArtistArtwork,
      status: 'published',
    };

    if (isOfflineMode && onSaveOfflineDraft) {
      await onSaveOfflineDraft({
        id: `draft_art_${Date.now()}`,
        collection: 'artists',
        action: 'create',
        title: inlineArtistName.trim(),
        payload: payload as Record<string, unknown>,
        statusLabel: 'WAITING FOR INTERNET',
        createdAt: new Date().toISOString(),
      });
      setCreatorId(id);
      setCreator(inlineArtistName.trim());
      setArtistQuery(inlineArtistName.trim());
      setArtistModalOpen(false);
      onToast(`Artist "${inlineArtistName.trim()}" queued offline.`);
      return;
    }

    const resp = await fetch('/api/admin/content/artists', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify(payload),
    });
    if (resp.ok) {
      const { item } = await resp.json();
      await onRefresh();
      setCreatorId(item.id);
      setCreator(item.name);
      setArtistQuery(item.name);
      setArtistModalOpen(false);
      onToast(`Saved artist "${item.name}" and selected automatically.`);
    } else {
      onToast('Could not save artist.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const id = editingId || `${tab.slice(0, 4)}_${Date.now()}`;
    let payload: Record<string, unknown> = {};

    const resolvedArtist =
      selectedArtistObj ||
      overview.allCatalog.artists.find((a) => a.name.toLowerCase() === creator.trim().toLowerCase());

    if (tab === 'songs') {
      if (!resolvedArtist && !creator.trim()) {
        onToast('Select or enter an Artist using the searchable Artist Picker.');
        return;
      }
      const selectedAlbum = overview.allCatalog.albums.find((al) => al.id === secondaryRefId);
      payload = {
        id,
        title: title.trim(),
        artistId: resolvedArtist?.id || creatorId || `art_${Date.now()}`,
        artistName: resolvedArtist?.name || creator.trim(),
        albumId: selectedAlbum?.id || undefined,
        albumTitle: selectedAlbum?.title || undefined,
        genre,
        durationSec: Math.max(5, Number(durationSec) || 28),
        streamUrl: mediaFileUrl.trim() || `/api/media/audio/${id}.wav`,
        artworkUrl,
        downloadAllowed,
        featured,
        rightsId,
        status,
        scheduledAt: scheduledAt || undefined,
      };
    } else if (tab === 'music_categories') {
      payload = {
        id,
        name: title.trim(),
        description: description.trim() || `${title.trim()} curated tracks.`,
        artworkUrl,
        sortOrder: Number(sortOrder) || overview.allCatalog.musicCategories?.length || 1,
        enabled: true,
        status,
      };
    } else if (tab === 'artists') {
      payload = {
        id,
        name: title.trim(),
        genre,
        country: creator.trim() || 'Uganda',
        bio: description.trim() || 'Featured creator on PAMZ MUSIC & LIBRARY.',
        artworkUrl,
        status,
      };
    } else if (tab === 'albums') {
      if (!resolvedArtist && !creator.trim()) {
        onToast('Select an Artist using the searchable Artist Picker.');
        return;
      }
      payload = {
        id,
        title: title.trim(),
        artistId: resolvedArtist?.id || creatorId || `art_${Date.now()}`,
        artistName: resolvedArtist?.name || creator.trim(),
        genre,
        releaseYear: Number(releaseYear) || 2026,
        artworkUrl,
        status,
      };
    } else if (tab === 'lyrics') {
      payload = {
        id,
        title: title.trim(),
        artistId: resolvedArtist?.id || creatorId || undefined,
        artistName: resolvedArtist?.name || creator.trim() || 'PAMZ Artist',
        songId: lyricsSongId || undefined,
        language: lyricsLang.trim() || 'English',
        lyricsText: lyricsText.trim(),
        syncedLines: parseSyncedLinesInput(syncedLinesInput),
        copyAllowed,
        rightsId,
        status,
      };
    } else if (tab === 'videos') {
      payload = {
        id,
        title: title.trim(),
        description: description.trim() || `${title.trim()} — PAMZ Video channel.`,
        category: videoCategory,
        artistOrCreator: resolvedArtist?.name || creator.trim() || 'PAMZ Creator',
        durationSec: Math.max(5, Number(durationSec) || 24),
        thumbnailUrl: artworkUrl,
        streamUrl: mediaFileUrl.trim() || `/api/media/video/${id}.mp4`,
        captionsUrl: `/api/media/captions/${id}.vtt`,
        downloadAllowed,
        featured,
        rightsId,
        status,
      };
    } else if (tab === 'movies') {
      payload = {
        id,
        title: title.trim(),
        description: description.trim() || `${title.trim()} — curated release on PAMZ Cinema.`,
        categoryId: secondaryRefId || overview.allCatalog.movieCategories[0]?.id || 'cat_drama',
        genre,
        releaseYear: Number(releaseYear) || 2026,
        releaseDate: releaseDate || `${releaseYear}-01-15`,
        durationSec: Math.max(5, Number(durationSec) || 18),
        cast: castInput.split(',').map((c) => c.trim()).filter(Boolean),
        directors: directorsInput.split(',').map((d) => d.trim()).filter(Boolean),
        ageRating: ageRating.trim() || 'PG-13',
        posterUrl: artworkUrl,
        streamUrl: mediaFileUrl.trim() || `/api/media/video/${id}.mp4`,
        captionsUrl: `/api/media/captions/${id}.vtt`,
        downloadAllowed,
        featured,
        rightsId,
        status,
        scheduledAt: scheduledAt || undefined,
      };
    } else if (tab === 'series') {
      payload = {
        id,
        title: title.trim(),
        description: description.trim() || 'Original episodic series on PAMZ Cinema.',
        genre,
        posterUrl: artworkUrl,
        status,
      };
    } else if (tab === 'books') {
      payload = {
        id,
        title: title.trim(),
        author: creator.trim() || 'PAMZ Author',
        category: genre,
        format: bookFormat,
        description: description.trim() || 'Published digital book edition on PAMZ Library.',
        coverUrl: artworkUrl,
        contentUrl: mediaFileUrl.trim() || `/api/downloads/file/book/${id}`,
        pagesCount: 1,
        chapters: [
          {
            title: bookChapterTitle.trim() || 'Chapter 1',
            content: bookChapterBody.trim() || `${title.trim()} — full authorized edition.`,
          },
        ],
        downloadAllowed,
        status,
      };
    } else if (tab === 'audiobooks') {
      payload = {
        id,
        title: title.trim(),
        author: creator.trim() || 'PAMZ Author',
        narrator: description.trim() || 'PAMZ Narrator',
        category: genre,
        durationSec: Math.max(5, Number(durationSec) || 30),
        coverUrl: artworkUrl,
        streamUrl: mediaFileUrl.trim() || `/api/media/audio/${id}.wav`,
        downloadAllowed,
        status,
      };
    } else if (tab === 'podcasts') {
      payload = {
        id,
        title: title.trim(),
        host: creator.trim() || 'PAMZ Host',
        category: genre,
        description: description.trim() || 'Podcast series on PAMZ Library.',
        coverUrl: artworkUrl,
        status,
      };
    }

    if (isOfflineMode && onSaveOfflineDraft && tab !== 'assets') {
      const draftId = `odraft_${Date.now()}`;
      const pendingFiles: { id: string; file: File; targetField: 'media' | 'artwork' }[] = [];
      if (offlineMediaFile) {
        pendingFiles.push({ id: `oup_med_${Date.now()}`, file: offlineMediaFile, targetField: 'media' });
      }
      if (offlineArtFile) {
        pendingFiles.push({ id: `oup_art_${Date.now()}`, file: offlineArtFile, targetField: 'artwork' });
      }
      await onSaveOfflineDraft(
        {
          id: draftId,
          collection: tab,
          action: editingId ? 'update' : 'create',
          title: title.trim(),
          payload,
          statusLabel: 'WAITING FOR INTERNET',
          createdAt: new Date().toISOString(),
        },
        pendingFiles
      );
      resetForm();
      onToast(`Saved "${title.trim()}" to Encrypted Offline Vault (WAITING FOR INTERNET).`);
      return;
    }

    const resp = await fetch(`/api/admin/content/${tab}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify(payload),
    });
    if (resp.ok) {
      resetForm();
      await onRefresh();
      onToast(`${editingId ? 'Updated' : 'Published'} item successfully.`);
    } else {
      const err = await resp.json().catch(() => ({}));
      onToast(err.error || 'Failed to save item.');
    }
  };

  const handleToggleStatus = async (col: string, item: { id: string; status: string }) => {
    if (isOfflineMode) {
      onToast('Publishing status updates synchronize when online.');
      return;
    }
    const nextStatus = item.status === 'published' ? 'draft' : 'published';
    const resp = await fetch(`/api/admin/content/${col}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
      body: JSON.stringify({ ...item, status: nextStatus }),
    });
    if (resp.ok) {
      await onRefresh();
      onToast(`Updated status to ${nextStatus}.`);
    }
  };

  const executeDelete = async () => {
    if (!confirmDelete) return;
    if (isOfflineMode) {
      onToast('Permanent deletion requires internet verification.');
      return;
    }
    const url =
      confirmDelete.col === 'media_assets'
        ? `/api/admin/media-assets/${confirmDelete.id}`
        : `/api/admin/content/${confirmDelete.col}/${confirmDelete.id}`;
    const resp = await fetch(url, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${authToken}` },
    });
    if (resp.ok) {
      setConfirmDelete(null);
      await onRefresh();
      onToast(`Deleted ${confirmDelete.label}.`);
    } else {
      const err = await resp.json().catch(() => ({}));
      onToast(err.error || 'Delete requires administrator permission.');
    }
  };

  const musicCategoriesList = overview.allCatalog.musicCategories || [];
  const lyricsList = overview.allCatalog.lyrics || [];
  const videosList = overview.allCatalog.videos || [];

  const activeItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    const raw =
      tab === 'songs'
        ? overview.allCatalog.songs
        : tab === 'music_categories'
          ? musicCategoriesList
          : tab === 'albums'
            ? overview.allCatalog.albums
            : tab === 'artists'
              ? overview.allCatalog.artists
              : tab === 'lyrics'
                ? lyricsList
                : tab === 'videos'
                  ? videosList
                  : tab === 'movies'
                    ? overview.allCatalog.movies
                    : tab === 'series'
                      ? overview.allCatalog.series
                      : tab === 'books'
                        ? overview.allCatalog.books
                        : tab === 'audiobooks'
                          ? overview.allCatalog.audiobooks
                          : tab === 'podcasts'
                            ? overview.allCatalog.podcasts
                            : [];
    if (!q) return raw;
    return raw.filter((item: any) =>
      `${item.title || item.name || ''} ${item.artistName || item.artistOrCreator || item.author || item.host || ''} ${item.genre || item.category || ''}`
        .toLowerCase()
        .includes(q)
    );
  }, [tab, search, overview, musicCategoriesList, lyricsList, videosList]);

  const tabOptions: { id: ContentTab; label: string; Icon: React.ElementType }[] = [
    { id: 'songs', label: `Songs (${overview.allCatalog.songs.length})`, Icon: Music },
    { id: 'music_categories', label: `Categories (${musicCategoriesList.length})`, Icon: Layers },
    { id: 'albums', label: `Albums (${overview.allCatalog.albums.length})`, Icon: Music },
    { id: 'artists', label: `Artists (${overview.allCatalog.artists.length})`, Icon: Headphones },
    { id: 'lyrics', label: `Lyrics (${lyricsList.length})`, Icon: FileText },
    { id: 'videos', label: `Videos (${videosList.length})`, Icon: VideoIcon },
    { id: 'movies', label: `Movies (${overview.allCatalog.movies.length})`, Icon: Film },
    { id: 'series', label: `Series (${overview.allCatalog.series.length})`, Icon: Film },
    { id: 'books', label: `Books (${overview.allCatalog.books.length})`, Icon: BookOpen },
    { id: 'audiobooks', label: `Audiobooks (${overview.allCatalog.audiobooks.length})`, Icon: Headphones },
    { id: 'podcasts', label: `Podcasts (${overview.allCatalog.podcasts.length})`, Icon: Mic2 },
    { id: 'assets', label: `Media Storage (${overview.mediaAssets.length})`, Icon: HardDrive },
  ];

  const needsArtistPicker = tab === 'songs' || tab === 'albums' || tab === 'lyrics';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-2xl font-display font-bold">Content, Metadata &amp; Storage Manager</h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Upload audio/video/lyrics/artwork via chunked queues, manage music categories &amp; cast metadata, and work online or in Encrypted Offline Draft Mode.
          </p>
        </div>
        <div className="relative w-full sm:w-64">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter catalog…"
            className="w-full min-h-[38px] rounded-xl bg-[#14141B] border border-white/15 pl-9 pr-3 text-xs"
          />
        </div>
      </div>

      {/* Category Tabs */}
      <div className="flex flex-wrap gap-1.5">
        {tabOptions.map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => {
              setTab(id);
              resetForm();
            }}
            className={`min-h-[36px] px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
              tab === id ? 'bg-[#D4AF37] text-[#0B0B0F]' : 'bg-[#14141B] border border-white/10 text-slate-300'
            }`}
          >
            <Icon className="w-3.5 h-3.5" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {uploadProgress && (
        <div className="rounded-xl bg-[#14141B] border border-[#D4AF37]/40 p-3 space-y-1.5">
          <div className="flex justify-between text-xs">
            <span>Uploading {uploadProgress.label}…</span>
            <span className="font-mono-tabular text-[#D4AF37]">{uploadProgress.pct}%</span>
          </div>
          <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
            <div className="h-full bg-[#D4AF37] transition-all" style={{ width: `${uploadProgress.pct}%` }} />
          </div>
        </div>
      )}

      {tab === 'assets' ? (
        <div className="space-y-4">
          <div className="rounded-2xl bg-[#14141B] border border-white/10 p-4 flex flex-wrap items-center justify-between gap-4 text-xs">
            <div>
              <p className="font-semibold text-sm text-[#D4AF37]">
                Total Storage Used: {formatBytes(overview.stats.storageBytes)}
              </p>
              <p className="text-slate-400 mt-0.5">
                Database: {formatBytes(overview.stats.storageBreakdown.dbBytes)} · Uploads: {formatBytes(overview.stats.storageBreakdown.uploadsBytes)} · Transcoded Cache: {formatBytes(overview.stats.storageBreakdown.cacheBytes)}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <label className="min-h-[38px] px-3.5 rounded-xl bg-[#D4AF37] text-[#0B0B0F] font-semibold inline-flex items-center gap-1.5 cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                <span>Multi-File Upload Queue</span>
                <input
                  type="file"
                  multiple
                  className="hidden"
                  onChange={(e) => handleEnqueueMultiFiles(e.target.files)}
                />
              </label>
              <label className="min-h-[38px] px-3.5 rounded-xl border border-[#D4AF37]/40 text-[#D4AF37] font-semibold inline-flex items-center gap-1.5 cursor-pointer hover:bg-[#D4AF37]/10">
                <FolderUp className="w-3.5 h-3.5" />
                <span>Select Folder</span>
                <input
                  type="file"
                  {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
                  multiple
                  className="hidden"
                  onChange={(e) => handleEnqueueMultiFiles(e.target.files)}
                />
              </label>
            </div>
          </div>

          {/* Cloudinary Media Storage & Free-Plan Limits Card */}
          <div className="rounded-2xl bg-[#14141B] border border-[#D4AF37]/25 p-4 text-xs space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-sm text-[#F5F2EB]">
                  Cloudinary Media Storage &amp; Delivery Engine
                </span>
                <span
                  className={`px-2 py-0.5 rounded-md font-semibold uppercase tracking-wide text-[10px] border ${
                    overview.storageStatus?.cloudinaryConfigured
                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                      : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                  }`}
                >
                  {overview.storageStatus?.cloudinaryConfigured ? 'Cloudinary Active' : 'Local Preview Fallback'}
                </span>
              </div>
              <div className="font-mono-tabular text-[11px] text-slate-400">
                Cloudinary Objects: <strong className="text-[#D4AF37]">{overview.storageStatus?.cloudinaryObjectsCount ?? 0}</strong> · Local:{' '}
                <strong className="text-slate-200">{overview.storageStatus?.localUploadsCount ?? overview.mediaAssets.length}</strong>
                {overview.storageStatus?.cloudName ? ` · Cloud: ${overview.storageStatus.cloudName}` : ''}
              </div>
            </div>
            <p className="text-slate-400 leading-relaxed">
              {overview.storageStatus?.cloudinaryConfigured
                ? 'Authorized uploads stream server-side to Cloudinary with authenticated delivery, signed proxy URLs, and automatic resource-type routing (image, audio/video, raw documents).'
                : 'Cloudinary server secrets (CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET) are currently unset in preview mode, so uploads store locally in /uploads while preserving full playback and downloads.'}
            </p>
            <p className="text-[11px] text-slate-500">
              Cloudinary Free Plan Limits: {overview.storageStatus?.freePlanLimits?.monthlyCredits ?? 25} monthly credits shared across storage, bandwidth &amp; transformations; max 10 MB image / 10 MB raw documents &amp; lyrics / 100 MB audio &amp; video uploads.
            </p>
          </div>

          {/* Live Chunked Upload Queue */}
          {chunkQueue.length > 0 && (
            <div className="rounded-2xl bg-[#14141B] border border-[#D4AF37]/30 p-4 space-y-3">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#D4AF37]">
                Active Resumable Upload Queue ({chunkQueue.length})
              </h3>
              <div className="space-y-2">
                {chunkQueue.map((q) => {
                  const pct =
                    q.totalBytes > 0 ? Math.min(100, Math.round((q.uploadedBytes / q.totalBytes) * 100)) : 100;
                  return (
                    <div key={q.id} className="p-3 rounded-xl bg-[#0B0B0F] border border-white/10 text-xs space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-semibold truncate">{q.file.name}</p>
                          <p className="text-[11px] text-slate-400 font-mono-tabular">
                            {formatBytes(q.uploadedBytes)} / {formatBytes(q.totalBytes)} ({pct}%) · {q.status.toUpperCase()}
                            {q.error ? ` — ${q.error}` : ''}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5">
                          {q.status === 'uploading' && (
                            <button
                              type="button"
                              onClick={() => {
                                pausedFlagsRef.current[q.id] = true;
                              }}
                              className="px-2.5 py-1 rounded-lg border border-white/15 inline-flex items-center gap-1"
                            >
                              <Pause className="w-3 h-3" />
                              <span>Pause</span>
                            </button>
                          )}
                          {(q.status === 'paused' || q.status === 'failed') && (
                            <button
                              type="button"
                              onClick={() =>
                                processChunkQueueItem(q, q.jobId, q.status === 'paused' ? q.uploadedBytes : 0)
                              }
                              className="px-2.5 py-1 rounded-lg bg-[#D4AF37] text-[#0B0B0F] font-semibold inline-flex items-center gap-1"
                            >
                              <RotateCcw className="w-3 h-3" />
                              <span>{q.status === 'failed' ? 'Retry' : 'Resume'}</span>
                            </button>
                          )}
                          {q.status !== 'completed' && q.status !== 'cancelled' && (
                            <button
                              type="button"
                              onClick={async () => {
                                pausedFlagsRef.current[q.id] = true;
                                if (q.jobId) await updateUploadJobStatus(q.jobId, 'cancelled', authToken);
                                setChunkQueue((prev) =>
                                  prev.map((x) => (x.id === q.id ? { ...x, status: 'cancelled' } : x))
                                );
                              }}
                              className="px-2.5 py-1 rounded-lg border border-red-500/30 text-red-400"
                            >
                              Cancel
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                        <div
                          className={`h-full transition-all ${q.status === 'failed' ? 'bg-red-500' : 'bg-[#D4AF37]'}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Server Upload Jobs History */}
          {overview.uploadJobs && overview.uploadJobs.length > 0 && (
            <div className="rounded-2xl bg-[#14141B] border border-white/10 p-4 space-y-2">
              <h3 className="text-xs font-semibold text-slate-400">
                Server Upload Jobs ({overview.uploadJobs.length})
              </h3>
              <div className="max-h-48 overflow-y-auto divide-y divide-white/5 text-xs">
                {overview.uploadJobs.map((job: UploadJob) => (
                  <div key={job.id} className="py-2 flex items-center justify-between gap-2">
                    <span className="truncate font-medium">{job.filename}</span>
                    <span className="font-mono-tabular text-[11px] text-[#D4AF37] shrink-0">
                      {job.status} · {formatBytes(job.uploadedBytes)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="rounded-2xl bg-[#14141B] border border-white/10 divide-y divide-white/10">
            {overview.mediaAssets.length === 0 ? (
              <p className="p-6 text-center text-xs text-slate-500">No uploaded binary files yet.</p>
            ) : (
              overview.mediaAssets.map((ast) => (
                <div key={ast.id} className="p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="font-semibold text-sm truncate">{ast.filename}</p>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase ${
                          ast.storageProvider === 'cloudinary'
                            ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                            : 'bg-white/5 text-slate-300 border border-white/15'
                        }`}
                      >
                        {ast.storageProvider === 'cloudinary' ? 'Cloudinary' : ast.storageProvider === 'r2' ? 'R2' : 'Local'}
                      </span>
                      {ast.cloudinaryResourceType && (
                        <span className="px-1.5 py-0.5 rounded bg-white/5 text-[10px] font-mono-tabular uppercase text-slate-400">
                          {ast.cloudinaryResourceType}
                        </span>
                      )}
                      {ast.fileFormat && (
                        <span className="px-1.5 py-0.5 rounded bg-white/5 text-[10px] font-mono-tabular uppercase text-slate-400">
                          {ast.fileFormat}
                        </span>
                      )}
                    </div>
                    <p className="text-slate-400 font-mono-tabular mt-0.5">
                      {ast.cloudinaryPublicId || ast.storageKey || ast.storagePath} · {ast.mimeType} · {formatBytes(ast.sizeBytes)}
                    </p>
                  </div>
                  {userRole === 'admin' && !isOfflineMode && (
                    <button
                      type="button"
                      onClick={() => setConfirmDelete({ col: 'media_assets', id: ast.id, label: ast.filename })}
                      className="px-3 py-1.5 rounded-lg text-red-400 border border-red-400/20 hover:bg-red-500/10"
                    >
                      Delete File
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      ) : (
        <>
          {/* Create / Edit Form */}
          <form onSubmit={handleSubmit} className="rounded-2xl bg-[#14141B] border border-white/10 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-[#D4AF37]">
                {editingId
                  ? `Editing ${tab.replace('_', ' ')} (${editingId})`
                  : `Add New ${tab.replace('_', ' ')}`}
              </h3>
              {editingId && (
                <button type="button" onClick={resetForm} className="text-xs text-slate-400 hover:text-white">
                  Cancel Edit
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={
                  tab === 'artists'
                    ? 'Artist Name'
                    : tab === 'music_categories'
                      ? 'Category Name (e.g. Afrobeats)'
                      : 'Title'
                }
                className="min-h-[40px] rounded-xl bg-[#0B0B0F] border border-white/15 px-3 text-xs"
              />

              {/* Empty-by-default Searchable Full Artist Picker + Inline Create/Edit */}
              {needsArtistPicker ? (
                <div className="relative flex gap-1.5">
                  <div className="relative flex-1">
                    <input
                      type="text"
                      value={artistQuery}
                      onFocus={() => setArtistDropdownOpen(true)}
                      onChange={(e) => {
                        setArtistQuery(e.target.value);
                        setCreator(e.target.value);
                        setCreatorId('');
                        setArtistDropdownOpen(true);
                      }}
                      placeholder={`Search all ${overview.allCatalog.artists.length} artists…`}
                      className="w-full min-h-[40px] rounded-xl bg-[#0B0B0F] border border-white/15 px-3 text-xs"
                    />
                    {artistDropdownOpen && (
                      <div className="absolute left-0 right-0 top-11 z-40 max-h-56 overflow-y-auto rounded-xl bg-[#0B0B0F] border border-[#D4AF37]/40 shadow-2xl divide-y divide-white/5">
                        {filteredArtists.length === 0 ? (
                          <div className="p-3 text-xs text-slate-400">
                            No matching artists. Click + to create one.
                          </div>
                        ) : (
                          filteredArtists.map((a) => (
                            <button
                              key={a.id}
                              type="button"
                              onClick={() => {
                                setCreatorId(a.id);
                                setCreator(a.name);
                                setArtistQuery(a.name);
                                setArtistDropdownOpen(false);
                              }}
                              className={`w-full text-left px-3 py-2 text-xs hover:bg-white/10 flex items-center justify-between gap-2 ${
                                creatorId === a.id ? 'text-[#D4AF37] font-semibold' : 'text-slate-200'
                              }`}
                            >
                              <span className="truncate">{a.name}</span>
                              <span className="text-[10px] text-slate-400 shrink-0">
                                {a.genre} · {a.country}
                              </span>
                            </button>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    title="Create or Edit Artist inline"
                    onClick={() => {
                      if (selectedArtistObj) {
                        setInlineArtistId(selectedArtistObj.id);
                        setInlineArtistName(selectedArtistObj.name);
                        setInlineArtistGenre(selectedArtistObj.genre);
                        setInlineArtistCountry(selectedArtistObj.country);
                        setInlineArtistBio(selectedArtistObj.bio);
                        setInlineArtistArtwork(selectedArtistObj.artworkUrl);
                      } else {
                        setInlineArtistId(null);
                        setInlineArtistName(artistQuery.trim());
                        setInlineArtistGenre('Afrobeats');
                        setInlineArtistCountry('Uganda');
                        setInlineArtistBio('');
                      }
                      setArtistDropdownOpen(false);
                      setArtistModalOpen(true);
                    }}
                    className="min-h-[40px] px-2.5 rounded-xl border border-[#D4AF37]/40 text-[#D4AF37] hover:bg-[#D4AF37]/10 shrink-0"
                  >
                    <UserPlus className="w-4 h-4" />
                  </button>
                </div>
              ) : tab !== 'music_categories' ? (
                <input
                  type="text"
                  value={creator}
                  onChange={(e) => setCreator(e.target.value)}
                  placeholder={
                    tab === 'artists'
                      ? 'Country (e.g. Uganda)'
                      : tab === 'books' || tab === 'audiobooks'
                        ? 'Author Name'
                        : tab === 'podcasts'
                          ? 'Host Name'
                          : 'Creator / Studio'
                  }
                  className="min-h-[40px] rounded-xl bg-[#0B0B0F] border border-white/15 px-3 text-xs"
                />
              ) : (
                <input
                  type="number"
                  min={1}
                  value={sortOrder}
                  onChange={(e) => setSortOrder(Number(e.target.value))}
                  placeholder="Sort Order (e.g. 1)"
                  className="min-h-[40px] rounded-xl bg-[#0B0B0F] border border-white/15 px-3 text-xs font-mono-tabular"
                />
              )}

              {tab !== 'music_categories' && tab !== 'lyrics' && tab !== 'videos' && (
                <input
                  type="text"
                  value={genre}
                  onChange={(e) => setGenre(e.target.value)}
                  placeholder="Genre / Category"
                  className="min-h-[40px] rounded-xl bg-[#0B0B0F] border border-white/15 px-3 text-xs"
                />
              )}

              {tab === 'videos' && (
                <select
                  value={videoCategory}
                  onChange={(e) => setVideoCategory(e.target.value as VideoCategory)}
                  className="min-h-[40px] rounded-xl bg-[#0B0B0F] border border-white/15 px-3 text-xs"
                >
                  <option value="music_video">Music Video</option>
                  <option value="short">Short</option>
                  <option value="entertainment">Entertainment</option>
                  <option value="educational">Educational</option>
                  <option value="other">Other</option>
                </select>
              )}

              {tab === 'lyrics' && (
                <>
                  <input
                    type="text"
                    value={lyricsLang}
                    onChange={(e) => setLyricsLang(e.target.value)}
                    placeholder="Language (e.g. English / Luganda)"
                    className="min-h-[40px] rounded-xl bg-[#0B0B0F] border border-white/15 px-3 text-xs"
                  />
                  <select
                    value={lyricsSongId}
                    onChange={(e) => setLyricsSongId(e.target.value)}
                    className="min-h-[40px] rounded-xl bg-[#0B0B0F] border border-white/15 px-3 text-xs"
                  >
                    <option value="">Link to Song (Optional)</option>
                    {overview.allCatalog.songs.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.title} — {s.artistName}
                      </option>
                    ))}
                  </select>
                </>
              )}

              {tab === 'songs' && (
                <select
                  value={secondaryRefId}
                  onChange={(e) => setSecondaryRefId(e.target.value)}
                  className="min-h-[40px] rounded-xl bg-[#0B0B0F] border border-white/15 px-3 text-xs"
                >
                  <option value="">Assign Album (Optional)</option>
                  {overview.allCatalog.albums.map((al) => (
                    <option key={al.id} value={al.id}>
                      {al.title}
                    </option>
                  ))}
                </select>
              )}

              {tab === 'movies' && (
                <>
                  <select
                    value={secondaryRefId}
                    onChange={(e) => setSecondaryRefId(e.target.value)}
                    className="min-h-[40px] rounded-xl bg-[#0B0B0F] border border-white/15 px-3 text-xs"
                  >
                    <option value="">Select Movie Category…</option>
                    {overview.allCatalog.movieCategories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={ageRating}
                    onChange={(e) => setAgeRating(e.target.value)}
                    placeholder="Age Rating (e.g. PG-13)"
                    className="min-h-[40px] rounded-xl bg-[#0B0B0F] border border-white/15 px-3 text-xs"
                  />
                  <input
                    type="date"
                    value={releaseDate}
                    onChange={(e) => {
                      setReleaseDate(e.target.value);
                      const yr = Number(e.target.value.slice(0, 4));
                      if (yr >= 1900) setReleaseYear(yr);
                    }}
                    className="min-h-[40px] rounded-xl bg-[#0B0B0F] border border-white/15 px-3 text-xs"
                  />
                  <input
                    type="text"
                    value={castInput}
                    onChange={(e) => setCastInput(e.target.value)}
                    placeholder="Cast (comma-separated)"
                    className="min-h-[40px] rounded-xl bg-[#0B0B0F] border border-white/15 px-3 text-xs"
                  />
                  <input
                    type="text"
                    value={directorsInput}
                    onChange={(e) => setDirectorsInput(e.target.value)}
                    placeholder="Director(s) (comma-separated)"
                    className="min-h-[40px] rounded-xl bg-[#0B0B0F] border border-white/15 px-3 text-xs"
                  />
                </>
              )}

              {tab === 'albums' && (
                <input
                  type="number"
                  value={releaseYear}
                  onChange={(e) => setReleaseYear(Number(e.target.value))}
                  placeholder="Release Year"
                  className="min-h-[40px] rounded-xl bg-[#0B0B0F] border border-white/15 px-3 text-xs font-mono-tabular"
                />
              )}

              {(tab === 'songs' || tab === 'movies' || tab === 'videos' || tab === 'audiobooks') && (
                <input
                  type="number"
                  min={5}
                  value={durationSec}
                  onChange={(e) => setDurationSec(Number(e.target.value))}
                  placeholder="Duration (sec)"
                  className="min-h-[40px] rounded-xl bg-[#0B0B0F] border border-white/15 px-3 text-xs font-mono-tabular"
                />
              )}

              {(tab === 'songs' || tab === 'movies' || tab === 'videos' || tab === 'lyrics') && (
                <select
                  value={rightsId}
                  onChange={(e) => setRightsId(e.target.value)}
                  className="min-h-[40px] rounded-xl bg-[#0B0B0F] border border-white/15 px-3 text-xs"
                >
                  {overview.allCatalog.contentRights.map((r) => (
                    <option key={r.id} value={r.id}>
                      Rights: {r.rightsHolder}
                    </option>
                  ))}
                </select>
              )}

              {tab === 'books' && (
                <select
                  value={bookFormat}
                  onChange={(e) => setBookFormat(e.target.value as 'epub' | 'pdf' | 'ebook')}
                  className="min-h-[40px] rounded-xl bg-[#0B0B0F] border border-white/15 px-3 text-xs"
                >
                  <option value="epub">EPUB</option>
                  <option value="pdf">PDF</option>
                  <option value="ebook">eBook</option>
                </select>
              )}

              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as 'published' | 'draft' | 'pending' | 'unpublished' | 'scheduled')}
                className="min-h-[40px] rounded-xl bg-[#0B0B0F] border border-white/15 px-3 text-xs"
              >
                <option value="published">Published</option>
                <option value="draft">Draft</option>
                <option value="pending">Pending Review</option>
                <option value="unpublished">Unpublished</option>
                <option value="scheduled">Scheduled</option>
              </select>

              {status === 'scheduled' && (
                <input
                  type="datetime-local"
                  value={scheduledAt}
                  onChange={(e) => setScheduledAt(e.target.value)}
                  className="min-h-[40px] rounded-xl bg-[#0B0B0F] border border-white/15 px-3 text-xs"
                />
              )}

              {tab !== 'lyrics' && (
                <label className="min-h-[40px] rounded-xl bg-[#0B0B0F] border border-white/15 px-3 text-xs flex items-center gap-2 cursor-pointer">
                  <Upload className="w-3.5 h-3.5 text-[#D4AF37]" />
                  <span className="truncate">{editingId || artworkUrl ? 'Replace Artwork / Cover' : 'Upload Artwork / Cover'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleBinaryUpload(f, 'artwork');
                    }}
                  />
                </label>
              )}

              {(tab === 'songs' || tab === 'movies' || tab === 'videos' || tab === 'books' || tab === 'audiobooks') && (
                <label className="min-h-[40px] rounded-xl bg-[#0B0B0F] border border-white/15 px-3 text-xs flex items-center gap-2 cursor-pointer">
                  <Upload className="w-3.5 h-3.5 text-[#D4AF37]" />
                  <span className="truncate">
                    {mediaFileUrl
                      ? `${editingId ? 'Replace' : 'Uploaded'} (${mediaFileUrl.slice(-20)})`
                      : 'Upload Audio/Video/Book File'}
                  </span>
                  <input
                    type="file"
                    accept={
                      tab === 'movies' || tab === 'videos'
                        ? 'video/*'
                        : tab === 'books'
                          ? '.pdf,.epub,.txt'
                          : 'audio/*'
                    }
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleBinaryUpload(f, 'media');
                    }}
                  />
                </label>
              )}
            </div>

            {tab === 'lyrics' && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">Full Lyrics Text</label>
                  <textarea
                    rows={5}
                    required
                    value={lyricsText}
                    onChange={(e) => setLyricsText(e.target.value)}
                    placeholder="Paste complete song lyrics here…"
                    className="w-full rounded-xl bg-[#0B0B0F] border border-white/15 p-3 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">
                    Timestamp Synced Lines (Optional, mm:ss | Line)
                  </label>
                  <textarea
                    rows={5}
                    value={syncedLinesInput}
                    onChange={(e) => setSyncedLinesInput(e.target.value)}
                    placeholder={'00:02 | Verse 1 opening line\n00:08 | Chorus highlights automatically'}
                    className="w-full rounded-xl bg-[#0B0B0F] border border-white/15 p-3 text-xs font-mono-tabular"
                  />
                </div>
              </div>
            )}

            {(tab === 'artists' ||
              tab === 'music_categories' ||
              tab === 'movies' ||
              tab === 'videos' ||
              tab === 'series' ||
              tab === 'books' ||
              tab === 'podcasts' ||
              tab === 'audiobooks') && (
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={tab === 'audiobooks' ? 'Narrator name' : 'Description / Bio'}
                className="w-full rounded-xl bg-[#0B0B0F] border border-white/15 p-3 text-xs"
              />
            )}

            {tab === 'books' && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input
                  type="text"
                  value={bookChapterTitle}
                  onChange={(e) => setBookChapterTitle(e.target.value)}
                  placeholder="Chapter Title"
                  className="min-h-[38px] rounded-xl bg-[#0B0B0F] border border-white/15 px-3 text-xs"
                />
                <input
                  type="text"
                  value={bookChapterBody}
                  onChange={(e) => setBookChapterBody(e.target.value)}
                  placeholder="Chapter Reader Text"
                  className="sm:col-span-2 min-h-[38px] rounded-xl bg-[#0B0B0F] border border-white/15 px-3 text-xs"
                />
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-4 text-xs">
                {(tab === 'songs' || tab === 'movies' || tab === 'videos' || tab === 'books' || tab === 'audiobooks') && (
                  <label className="inline-flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={downloadAllowed}
                      onChange={(e) => setDownloadAllowed(e.target.checked)}
                      className="accent-[#D4AF37]"
                    />
                    <span>Allow Offline Download</span>
                  </label>
                )}
                {tab === 'lyrics' && (
                  <label className="inline-flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={copyAllowed}
                      onChange={(e) => setCopyAllowed(e.target.checked)}
                      className="accent-[#D4AF37]"
                    />
                    <span>Allow Copy Lyrics</span>
                  </label>
                )}
                {(tab === 'songs' || tab === 'movies' || tab === 'videos') && (
                  <label className="inline-flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={featured}
                      onChange={(e) => setFeatured(e.target.checked)}
                      className="accent-[#D4AF37]"
                    />
                    <span>Featured on Home</span>
                  </label>
                )}
              </div>
              <button
                type="submit"
                className="min-h-[40px] px-4 rounded-xl bg-[#D4AF37] text-[#0B0B0F] text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                <span>
                  {isOfflineMode
                    ? 'Save to Offline Draft Vault'
                    : editingId
                      ? 'Save Changes'
                      : `Save ${tab.replace('_', ' ')}`}
                </span>
              </button>
            </div>
          </form>

          {/* Nested Episode Publisher for Series & Podcasts */}
          {!isOfflineMode && (tab === 'series' || tab === 'podcasts') && (
            <div className="rounded-2xl bg-[#14141B] border border-white/10 p-4 space-y-3">
              <h4 className="text-xs font-semibold text-[#D4AF37]">
                {tab === 'series' ? 'Add Episode to TV Series' : 'Add Episode to Podcast Show'}
              </h4>
              <div className="flex flex-wrap gap-2">
                <select
                  value={selectedSeriesId}
                  onChange={(e) => setSelectedSeriesId(e.target.value)}
                  className="min-h-[38px] rounded-xl bg-[#0B0B0F] border border-white/15 px-3 text-xs"
                >
                  {(tab === 'series' ? overview.allCatalog.series : overview.allCatalog.podcasts).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={nestedTitle}
                  onChange={(e) => setNestedTitle(e.target.value)}
                  placeholder="Episode title"
                  className="flex-1 min-w-[180px] min-h-[38px] rounded-xl bg-[#0B0B0F] border border-white/15 px-3 text-xs"
                />
                <label className="min-h-[38px] px-3 rounded-xl bg-[#0B0B0F] border border-white/15 text-xs inline-flex items-center gap-1.5 cursor-pointer">
                  <Upload className="w-3.5 h-3.5 text-[#D4AF37]" />
                  <span>{nestedStreamUrl ? 'File Ready' : 'Upload File'}</span>
                  <input
                    type="file"
                    accept={tab === 'series' ? 'video/*' : 'audio/*'}
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleBinaryUpload(f, 'nestedMedia');
                    }}
                  />
                </label>
                <button
                  type="button"
                  onClick={async () => {
                    if (!nestedTitle.trim() || !selectedSeriesId) return;
                    const id = `${tab === 'series' ? 'ep' : 'pe'}_${Date.now()}`;
                    if (tab === 'series') {
                      let season = overview.allCatalog.seasons.find((s) => s.seriesId === selectedSeriesId);
                      if (!season) {
                        const sr = await fetch('/api/admin/content/seasons', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
                          body: JSON.stringify({
                            id: `season_${Date.now()}`,
                            seriesId: selectedSeriesId,
                            seasonNumber: 1,
                            title: 'Season 1',
                            status: 'published',
                          }),
                        });
                        if (sr.ok) season = (await sr.json()).item as Season;
                      }
                      await fetch('/api/admin/content/episodes', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
                        body: JSON.stringify({
                          id,
                          seriesId: selectedSeriesId,
                          seasonId: season?.id || 'season_1',
                          episodeNumber: overview.allCatalog.episodes.filter((x) => x.seriesId === selectedSeriesId).length + 1,
                          title: nestedTitle.trim(),
                          description: 'Published via PAMZ Content Manager.',
                          durationSec: 16,
                          artworkUrl: '/src/assets/images/hero_cinema_banner_1796380504646.jpg',
                          streamUrl: nestedStreamUrl || `/api/media/video/${id}.mp4`,
                          captionsUrl: `/api/media/captions/${id}.vtt`,
                          downloadAllowed: true,
                          status: 'published',
                        }),
                      });
                    } else {
                      await fetch('/api/admin/content/podcast_episodes', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${authToken}` },
                        body: JSON.stringify({
                          id,
                          podcastId: selectedSeriesId,
                          title: nestedTitle.trim(),
                          description: 'Published via PAMZ Content Manager.',
                          durationSec: 26,
                          streamUrl: nestedStreamUrl || `/api/media/audio/${id}.wav`,
                          downloadAllowed: true,
                          status: 'published',
                        }),
                      });
                    }
                    setNestedTitle('');
                    setNestedStreamUrl('');
                    await onRefresh();
                    onToast('Episode added.');
                  }}
                  className="min-h-[38px] px-4 rounded-xl bg-[#D4AF37] text-[#0B0B0F] text-xs font-semibold"
                >
                  Add Episode
                </button>
              </div>
            </div>
          )}

          {/* Catalog Items List */}
          <div className="rounded-2xl bg-[#14141B] border border-white/10 divide-y divide-white/10">
            {activeItems.length === 0 ? (
              <p className="p-6 text-center text-xs text-slate-500">No items match this category filter.</p>
            ) : (
              activeItems.map((item: any) => {
                const img = item.artworkUrl || item.posterUrl || item.thumbnailUrl || item.coverUrl;
                const displayTitle = item.title || item.name;
                return (
                  <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 p-3.5 text-xs">
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      {img && (
                        <SafeImage src={img} alt={displayTitle} className="w-11 h-11 rounded-lg object-cover shrink-0" />
                      )}
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <p className="font-semibold text-sm truncate">{displayTitle}</p>
                          {(item.storageProvider || item.fileFormat) && (
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase ${
                                item.storageProvider === 'cloudinary'
                                  ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                                  : 'bg-white/5 text-slate-400 border border-white/10'
                              }`}
                            >
                              {item.storageProvider === 'cloudinary' ? 'Cloudinary' : item.storageProvider === 'r2' ? 'R2' : 'Local'}
                              {item.fileFormat ? ` · ${item.fileFormat}` : ''}
                            </span>
                          )}
                        </div>
                        <p className="text-slate-400 capitalize truncate">
                          {item.artistName || item.artistOrCreator || item.author || item.host || item.country || item.genre || item.category || item.description} ·{' '}
                          <strong className="text-[#D4AF37]">{item.status}</strong>
                          {typeof item.fileSizeBytes === 'number' && item.fileSizeBytes > 0 ? ` · ${formatBytes(item.fileSizeBytes)}` : ''}
                          {typeof item.playCount === 'number' ? ` · ${item.playCount} plays` : ''}
                          {typeof item.viewCount === 'number' ? ` · ${item.viewCount} views` : ''}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {(tab === 'songs' || tab === 'audiobooks' || tab === 'movies' || tab === 'videos' || tab === 'books' || tab === 'lyrics') && (
                        <button
                          type="button"
                          onClick={() => {
                            if (tab === 'books') {
                              setPreview({
                                title: item.title,
                                subtitle: `${item.author} · Admin Preview`,
                                kind: 'book',
                                chapters: item.chapters || [{ title: item.title, content: item.description }],
                              });
                            } else if (tab === 'lyrics') {
                              setPreview({
                                title: item.title,
                                subtitle: `${item.artistName} · ${item.language || 'Lyrics'}`,
                                kind: 'lyrics',
                                lyricsText: item.lyricsText,
                              });
                            } else if (tab === 'movies' || tab === 'videos') {
                              setPreview({
                                title: item.title,
                                subtitle: `${item.genre || item.category} · Admin Preview`,
                                kind: 'video',
                                src: item.streamUrl,
                              });
                            } else {
                              setPreview({
                                title: item.title,
                                subtitle: `${item.artistName || item.author} · Admin Preview`,
                                kind: 'audio',
                                src: item.streamUrl,
                              });
                            }
                          }}
                          className="px-2.5 py-1.5 rounded-lg border border-white/15 hover:border-[#D4AF37] inline-flex items-center gap-1"
                        >
                          <Play className="w-3 h-3 text-[#D4AF37]" />
                          <span>Preview</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => populateEdit(item)}
                        className="px-2.5 py-1.5 rounded-lg border border-white/15 hover:border-[#D4AF37] inline-flex items-center gap-1"
                      >
                        <Edit3 className="w-3 h-3" />
                        <span>Edit</span>
                      </button>
                      {!isOfflineMode && (
                        <button
                          type="button"
                          onClick={() => handleToggleStatus(tab, item)}
                          className="px-2.5 py-1.5 rounded-lg border border-white/15 hover:border-[#D4AF37]"
                        >
                          {item.status === 'published' ? 'Unpublish' : 'Publish'}
                        </button>
                      )}
                      {userRole === 'admin' && !isOfflineMode && (
                        <button
                          type="button"
                          onClick={() => setConfirmDelete({ col: tab, id: item.id, label: displayTitle })}
                          className="p-1.5 rounded-lg text-red-400 hover:bg-red-500/10"
                          aria-label={`Delete ${displayTitle}`}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </>
      )}

      {/* Inline Create / Edit Artist Modal */}
      {artistModalOpen && (
        <div className="fixed inset-0 z-[60] bg-black/80 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveInlineArtist}
            className="w-full max-w-md rounded-2xl bg-[#14141B] border border-[#D4AF37]/40 p-5 space-y-3"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-display font-bold text-[#D4AF37]">
                {inlineArtistId ? 'Edit Artist Profile' : 'Create Artist Inline'}
              </h3>
              <button
                type="button"
                onClick={() => setArtistModalOpen(false)}
                className="p-1.5 rounded-lg hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              type="text"
              required
              value={inlineArtistName}
              onChange={(e) => setInlineArtistName(e.target.value)}
              placeholder="Artist Name"
              className="w-full min-h-[40px] rounded-xl bg-[#0B0B0F] border border-white/15 px-3 text-xs"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={inlineArtistGenre}
                onChange={(e) => setInlineArtistGenre(e.target.value)}
                placeholder="Primary Genre"
                className="min-h-[38px] rounded-xl bg-[#0B0B0F] border border-white/15 px-3 text-xs"
              />
              <input
                type="text"
                value={inlineArtistCountry}
                onChange={(e) => setInlineArtistCountry(e.target.value)}
                placeholder="Country"
                className="min-h-[38px] rounded-xl bg-[#0B0B0F] border border-white/15 px-3 text-xs"
              />
            </div>
            <textarea
              rows={2}
              value={inlineArtistBio}
              onChange={(e) => setInlineArtistBio(e.target.value)}
              placeholder="Short artist biography…"
              className="w-full rounded-xl bg-[#0B0B0F] border border-white/15 p-3 text-xs"
            />
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setArtistModalOpen(false)}
                className="min-h-[38px] px-4 rounded-xl border border-white/15 text-xs"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="min-h-[38px] px-4 rounded-xl bg-[#D4AF37] text-[#0B0B0F] text-xs font-semibold"
              >
                Save &amp; Select Artist
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Safe Admin Preview Modal (Strictly excluded from public play/view statistics) */}
      {preview && (
        <div className="fixed inset-0 z-[60] bg-black/80 flex items-center justify-center p-4">
          <div className="w-full max-w-xl rounded-2xl bg-[#14141B] border border-[#D4AF37]/40 p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-semibold text-[#D4AF37]">
                  Admin CMS Private Preview · Excluded from public plays &amp; views
                </p>
                <h3 className="text-lg font-display font-bold mt-0.5">{preview.title}</h3>
                <p className="text-xs text-slate-400">{preview.subtitle}</p>
              </div>
              <button
                type="button"
                onClick={() => setPreview(null)}
                className="p-2 rounded-lg hover:bg-white/10"
                aria-label="Close preview"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {preview.kind === 'audio' && preview.src && (
              <audio controls autoPlay src={preview.src} className="w-full" />
            )}
            {preview.kind === 'video' && preview.src && (
              <video controls autoPlay src={preview.src} className="w-full rounded-xl max-h-80 bg-black" />
            )}
            {preview.kind === 'lyrics' && (
              <div className="max-h-72 overflow-y-auto bg-[#0B0B0F] rounded-xl p-4 border border-white/10 text-xs leading-relaxed whitespace-pre-line text-slate-200">
                {preview.lyricsText}
              </div>
            )}
            {preview.kind === 'book' && preview.chapters && (
              <div className="max-h-72 overflow-y-auto space-y-3 text-xs bg-[#0B0B0F] rounded-xl p-4 border border-white/10">
                {preview.chapters.map((ch, idx) => (
                  <div key={idx} className="space-y-1">
                    <p className="font-semibold text-[#D4AF37]">{ch.title}</p>
                    <p className="text-slate-300 leading-relaxed whitespace-pre-line">{ch.content}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {confirmDelete && (
        <div className="fixed inset-0 z-[60] bg-black/80 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-[#14141B] border border-red-500/40 p-5 space-y-4">
            <h3 className="text-base font-display font-bold text-red-400">Confirm Permanent Delete</h3>
            <p className="text-xs text-slate-300 leading-relaxed">
              Are you sure you want to permanently delete <strong>{confirmDelete.label}</strong> from{' '}
              <code>{confirmDelete.col}</code>? This action is recorded in the audit log.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                className="min-h-[38px] px-4 rounded-xl border border-white/15 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={executeDelete}
                className="min-h-[38px] px-4 rounded-xl bg-red-500 text-white text-xs font-semibold"
              >
                Delete Item
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
