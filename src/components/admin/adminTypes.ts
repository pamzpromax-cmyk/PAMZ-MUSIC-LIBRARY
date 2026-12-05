import type {
  AdSettings,
  AdvertisementItem,
  Album,
  AnalyticsEventRecord,
  AppPage,
  AppSettings,
  Artist,
  Audiobook,
  AuditLogItem,
  BannerItem,
  Book,
  ContentRight,
  Episode,
  LyricItem,
  MediaAsset,
  Movie,
  MovieCategory,
  MusicCategory,
  PermissionItem,
  Podcast,
  PodcastEpisode,
  ReportItem,
  Season,
  Series,
  Song,
  UiConfiguration,
  UploadJob,
  UserAccount,
  UserRole,
  UserRoleType,
  VideoItem,
} from '../../types.ts';

export type AdminSection =
  | 'dashboard'
  | 'ui'
  | 'content'
  | 'pages'
  | 'downloads'
  | 'ads'
  | 'users'
  | 'system'
  | 'analytics';

export type DateRangePreset = 'today' | '7d' | '30d' | '90d' | 'all' | 'custom';

export interface AdminTimeSeriesBucket {
  date: string;
  plays: number;
  views: number;
  downloads: number;
  adImpressions: number;
  adClicks: number;
  newUsers: number;
  searches: number;
}

export interface AdminDownloadRecord {
  id: string;
  userId: string;
  userEmail: string;
  userDisplayName: string;
  mediaId: string;
  mediaType: 'song' | 'movie' | 'video' | 'episode' | 'audiobook' | 'podcast_episode' | 'book';
  title: string;
  quality: string;
  sizeBytes: number;
  status: string;
  failureReason?: string | null;
  progressPct: number;
  downloadAllowed: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AdminOverviewPayload {
  roleScope?: UserRoleType;
  syncRevision: string;
  filter: {
    range: string;
    startDate: string;
    endDate: string;
  };
  stats: {
    totalUsers: number;
    activeUsers: number;
    activeAccountsCount: number;
    newUsers: number;
    musicPlays: number;
    movieViews: number;
    videoViews?: number;
    totalDownloads: number;
    completedDownloads: number;
    failedDownloads: number;
    totalDownloadedBytes: number;
    storageBytes: number;
    storageBreakdown: {
      dbBytes: number;
      cacheBytes: number;
      uploadsBytes: number;
      totalBytes: number;
    };
    adImpressions: number;
    adClicks: number;
    contentPublished: number;
    draftContent?: number;
    totalSongs: number;
    totalLyrics?: number;
    totalVideos?: number;
    totalMovies: number;
    totalBooks: number;
    totalPlaylists: number;
    totalUploadJobs?: number;
    completedUploadJobs?: number;
    syncActivityCount?: number;
    searches: number;
    readingSessions: number;
  };
  storageStatus?: {
    provider: 'cloudinary' | 'local';
    cloudinaryConfigured: boolean;
    cloudName: string | null;
    cloudinaryObjectsCount: number;
    localUploadsCount: number;
    totalAssetBytes: number;
    freePlanLimits?: {
      monthlyCredits: number;
      maxImageBytes: number;
      maxRawBytes: number;
      maxVideoAudioBytes: number;
    };
  };
  timeSeries: AdminTimeSeriesBucket[];
  recentEvents: AnalyticsEventRecord[];
  downloadsList: AdminDownloadRecord[];
  uploadJobs?: UploadJob[];
  users: UserAccount[];
  roles?: UserRole[];
  permissions?: PermissionItem[];
  reports: ReportItem[];
  auditLogs: AuditLogItem[];
  mediaAssets: MediaAsset[];
  uiVersions: UiConfiguration[];
  appSettings: AppSettings;
  adSettings?: AdSettings;
  allCatalog: {
    songs: Song[];
    artists: Artist[];
    musicCategories?: MusicCategory[];
    albums: Album[];
    lyrics?: LyricItem[];
    movies: Movie[];
    videos?: VideoItem[];
    movieCategories: MovieCategory[];
    series: Series[];
    seasons: Season[];
    episodes: Episode[];
    books: Book[];
    audiobooks: Audiobook[];
    podcasts: Podcast[];
    podcastEpisodes: PodcastEpisode[];
    banners: BannerItem[];
    pages: AppPage[];
    ads: AdvertisementItem[];
    contentRights: ContentRight[];
  };
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function downloadCsvFile(
  filename: string,
  headers: string[],
  rows: Array<Array<string | number | boolean | null | undefined>>
) {
  const escape = (v: unknown) => {
    const str = v == null ? '' : String(v);
    return `"${str.replace(/"/g, '""')}"`;
  };
  const csv = [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function uploadBinaryWithProgress(
  file: File,
  authToken: string,
  onProgress?: (pct: number) => void
): Promise<MediaAsset> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const url = `/api/admin/upload-binary?filename=${encodeURIComponent(file.name)}&mimeType=${encodeURIComponent(file.type || 'application/octet-stream')}`;
    xhr.open('POST', url);
    xhr.setRequestHeader('Authorization', `Bearer ${authToken}`);
    xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && onProgress) {
        onProgress(Math.min(99, Math.round((ev.loaded / ev.total) * 100)));
      }
    };

    xhr.onload = () => {
      try {
        const parsed = JSON.parse(xhr.responseText || '{}');
        if (xhr.status >= 200 && xhr.status < 300 && parsed.asset) {
          onProgress?.(100);
          resolve(parsed.asset as MediaAsset);
        } else {
          reject(new Error(parsed.error || `Upload failed (${xhr.status})`));
        }
      } catch {
        reject(new Error(`Upload failed (${xhr.status})`));
      }
    };

    xhr.onerror = () => reject(new Error('Network error while uploading file.'));
    xhr.send(file);
  });
}

export async function createUploadJob(
  file: File,
  authToken: string
): Promise<UploadJob> {
  const resp = await fetch('/api/admin/upload-jobs', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${authToken}`,
    },
    body: JSON.stringify({
      filename: file.name,
      mimeType: file.type || 'application/octet-stream',
      totalBytes: file.size,
    }),
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || !data.job) {
    throw new Error(data.error || 'Could not initialize chunked upload job.');
  }
  return data.job as UploadJob;
}

export async function streamFileChunksToJob(
  jobId: string,
  file: File,
  authToken: string,
  startOffset = 0,
  shouldStop?: () => boolean,
  onProgress?: (uploadedBytes: number, totalBytes: number) => void
): Promise<{ job: UploadJob; asset?: MediaAsset; paused?: boolean }> {
  const chunkSize = 2 * 1024 * 1024; // 2 MB chunks
  let offset = Math.max(0, startOffset);
  let latestJob: UploadJob | null = null;

  while (offset < file.size) {
    if (shouldStop?.()) {
      return {
        job: latestJob || {
          id: jobId,
          filename: file.name,
          mimeType: file.type || 'application/octet-stream',
          totalBytes: file.size,
          uploadedBytes: offset,
          status: 'paused',
          uploadedBy: '',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
        paused: true,
      };
    }

    const slice = file.slice(offset, Math.min(file.size, offset + chunkSize));
    const resp = await fetch(`/api/admin/upload-jobs/${jobId}/chunk`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${authToken}`,
        'Content-Type': file.type || 'application/octet-stream',
      },
      body: slice,
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok || !data.job) {
      throw new Error(data.error || `Chunk upload failed (${resp.status})`);
    }
    latestJob = data.job as UploadJob;
    offset += slice.size;
    onProgress?.(offset, file.size);
  }

  // Handle zero-byte edge case gracefully
  if (file.size === 0) {
    await fetch(`/api/admin/upload-jobs/${jobId}/chunk`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${authToken}`,
        'Content-Type': 'application/octet-stream',
      },
      body: new Blob([' ']),
    });
  }

  const finResp = await fetch(`/api/admin/upload-jobs/${jobId}/finalize`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${authToken}` },
  });
  const finData = await finResp.json().catch(() => ({}));
  if (!finResp.ok || !finData.job) {
    throw new Error(finData.error || 'Failed to finalize upload.');
  }
  return { job: finData.job as UploadJob, asset: finData.asset as MediaAsset };
}

export async function updateUploadJobStatus(
  jobId: string,
  status: 'paused' | 'cancelled' | 'uploading' | 'failed',
  authToken: string
): Promise<UploadJob | null> {
  const resp = await fetch(`/api/admin/upload-jobs/${jobId}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${authToken}`,
    },
    body: JSON.stringify({ status }),
  });
  if (!resp.ok) return null;
  const data = await resp.json().catch(() => ({}));
  return (data.job as UploadJob) || null;
}
