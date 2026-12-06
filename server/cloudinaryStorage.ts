import path from 'path';
import { Readable } from 'stream';
import { v2 as cloudinary, type UploadApiOptions, type UploadApiResponse } from 'cloudinary';

export type StorageProviderKind = 'cloudinary' | 'local' | 'r2';
export type CloudinaryResourceType = 'image' | 'video' | 'raw';
export type CloudinaryDeliveryType = 'upload' | 'authenticated' | 'private';

export type CloudinaryMediaFolder =
  | 'pamz/audio'
  | 'pamz/video'
  | 'pamz/documents'
  | 'pamz/artwork'
  | 'pamz/avatars'
  | 'pamz/captions'
  | 'pamz/uploads';

export interface CloudinaryConfig {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
}

export interface CloudinaryFreePlanLimits {
  monthlyCredits: number;
  maxImageBytes: number;
  maxRawBytes: number;
  maxVideoAudioBytes: number;
}

export const CLOUDINARY_FREE_PLAN_LIMITS: CloudinaryFreePlanLimits = {
  monthlyCredits: 25,
  maxImageBytes: 10 * 1024 * 1024, // 10 MB Cloudinary Free Plan image limit
  maxRawBytes: 10 * 1024 * 1024, // 10 MB Cloudinary Free Plan raw/document limit
  maxVideoAudioBytes: 100 * 1024 * 1024, // 100 MB Cloudinary Free Plan video/audio limit
};

export interface CloudinaryStatusSummary {
  provider: 'cloudinary' | 'local';
  cloudinaryConfigured: boolean;
  cloudName: string | null;
  cloudinaryObjectsCount: number;
  localUploadsCount: number;
  totalAssetBytes: number;
  freePlanLimits: CloudinaryFreePlanLimits;
}

export interface CloudinaryUploadResult {
  publicId: string;
  resourceType: CloudinaryResourceType;
  deliveryType: CloudinaryDeliveryType;
  version: number;
  folder: string;
  format: string;
  bytes: number;
  secureUrl: string;
}

const CHUNKED_UPLOAD_THRESHOLD_BYTES = 20 * 1024 * 1024;
const CHUNK_SIZE_BYTES = 6 * 1024 * 1024; // Cloudinary minimum chunk >= 5 MB

let lastConfiguredKey = '';

export function getCloudinaryConfig(): CloudinaryConfig {
  return {
    cloudName: String(process.env.CLOUDINARY_CLOUD_NAME || '').trim(),
    apiKey: String(process.env.CLOUDINARY_API_KEY || '').trim(),
    apiSecret: String(process.env.CLOUDINARY_API_SECRET || '').trim(),
  };
}

export function isCloudinaryConfigured(): boolean {
  const cfg = getCloudinaryConfig();
  return Boolean(cfg.cloudName && cfg.apiKey && cfg.apiSecret);
}

export function ensureCloudinaryClient(): typeof cloudinary {
  const cfg = getCloudinaryConfig();
  if (!cfg.cloudName || !cfg.apiKey || !cfg.apiSecret) {
    throw new Error(
      'Cloudinary is not configured in server environment variables (CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET).'
    );
  }
  const cacheKey = `${cfg.cloudName}:${cfg.apiKey}`;
  if (lastConfiguredKey !== cacheKey) {
    cloudinary.config({
      cloud_name: cfg.cloudName,
      api_key: cfg.apiKey,
      api_secret: cfg.apiSecret,
      secure: true,
    });
    lastConfiguredKey = cacheKey;
  }
  return cloudinary;
}

export function resolveCloudinaryFolder(mimeType: string, hint?: string): CloudinaryMediaFolder {
  const cleanHint = String(hint || '').toLowerCase().trim();
  const cleanMime = String(mimeType || '').toLowerCase().trim();

  if (cleanHint === 'avatar' || cleanHint === 'avatars' || cleanHint === 'profile') {
    return 'pamz/avatars';
  }
  if (cleanHint === 'captions' || cleanHint === 'caption' || cleanMime.startsWith('text/vtt')) {
    return 'pamz/captions';
  }
  if (
    cleanHint === 'artwork' ||
    cleanHint === 'cover' ||
    cleanHint === 'poster' ||
    cleanHint === 'thumbnail' ||
    cleanHint === 'banner' ||
    cleanMime.startsWith('image/')
  ) {
    return 'pamz/artwork';
  }
  if (
    cleanHint === 'audio' ||
    cleanHint === 'song' ||
    cleanHint === 'audiobook' ||
    cleanHint === 'podcast' ||
    cleanMime.startsWith('audio/')
  ) {
    return 'pamz/audio';
  }
  if (
    cleanHint === 'video' ||
    cleanHint === 'movie' ||
    cleanHint === 'episode' ||
    cleanMime.startsWith('video/')
  ) {
    return 'pamz/video';
  }
  if (
    cleanHint === 'book' ||
    cleanHint === 'document' ||
    cleanHint === 'documents' ||
    cleanMime === 'application/pdf' ||
    cleanMime === 'application/epub+zip' ||
    cleanMime.startsWith('text/plain')
  ) {
    return 'pamz/documents';
  }
  return 'pamz/uploads';
}

export function resolveCloudinaryResourceType(mimeType: string, filename?: string): CloudinaryResourceType {
  const cleanMime = String(mimeType || '').toLowerCase().split(';')[0].trim();
  const ext = path.extname(String(filename || '')).toLowerCase();

  if (cleanMime.startsWith('image/') || ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif'].includes(ext)) {
    return 'image';
  }
  // Cloudinary stores and streams audio files (mp3, wav, m4a, ogg, flac, aac) under resource_type='video'
  if (
    cleanMime.startsWith('audio/') ||
    cleanMime.startsWith('video/') ||
    ['.mp3', '.wav', '.m4a', '.ogg', '.flac', '.aac', '.mp4', '.webm', '.mov'].includes(ext)
  ) {
    return 'video';
  }
  return 'raw';
}

export function inferFileFormat(filename: string, mimeType?: string): string {
  const ext = path.extname(String(filename || '')).replace(/^\./, '').toLowerCase();
  if (ext && /^[a-z0-9]{1,10}$/.test(ext)) return ext;
  const cleanMime = String(mimeType || '').toLowerCase().split(';')[0].trim();
  const mimeMap: Record<string, string> = {
    'audio/mpeg': 'mp3',
    'audio/mp3': 'mp3',
    'audio/wav': 'wav',
    'audio/x-wav': 'wav',
    'audio/flac': 'flac',
    'audio/ogg': 'ogg',
    'audio/aac': 'aac',
    'audio/mp4': 'm4a',
    'video/mp4': 'mp4',
    'video/webm': 'webm',
    'video/quicktime': 'mov',
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'image/gif': 'gif',
    'image/avif': 'avif',
    'application/pdf': 'pdf',
    'application/epub+zip': 'epub',
    'text/vtt': 'vtt',
    'text/plain': 'txt',
  };
  return mimeMap[cleanMime] || 'bin';
}

export function validateCloudinaryFreePlanSize(
  sizeBytes: number,
  resourceType: CloudinaryResourceType
): { ok: true } | { ok: false; error: string; maxBytes: number } {
  const maxBytes =
    resourceType === 'image'
      ? CLOUDINARY_FREE_PLAN_LIMITS.maxImageBytes
      : resourceType === 'video'
        ? CLOUDINARY_FREE_PLAN_LIMITS.maxVideoAudioBytes
        : CLOUDINARY_FREE_PLAN_LIMITS.maxRawBytes;

  if (sizeBytes > maxBytes) {
    const mb = Math.round(maxBytes / (1024 * 1024));
    return {
      ok: false,
      maxBytes,
      error: `File exceeds the Cloudinary free-plan ${resourceType} size limit (${mb} MB maximum). Compress or upgrade your plan to upload larger files.`,
    };
  }
  return { ok: true };
}

export function buildCloudinaryPublicId(uniqueFilename: string, resourceType: CloudinaryResourceType): string {
  const base = path
    .basename(String(uniqueFilename || 'asset'))
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+/, '');
  if (resourceType === 'raw') {
    return base || `asset_${Date.now()}.bin`;
  }
  const parsed = path.parse(base || `asset_${Date.now()}`);
  return parsed.name || `asset_${Date.now()}`;
}

export async function uploadBufferToCloudinary(params: {
  body: Buffer;
  filename: string;
  mimeType: string;
  folderHint?: string;
  deliveryType?: CloudinaryDeliveryType;
  context?: Record<string, string>;
}): Promise<CloudinaryUploadResult> {
  const client = ensureCloudinaryClient();
  const resourceType = resolveCloudinaryResourceType(params.mimeType, params.filename);
  const sizeCheck = validateCloudinaryFreePlanSize(params.body.length, resourceType);
  if (!sizeCheck.ok) {
    throw new Error(sizeCheck.error);
  }

  const folder = resolveCloudinaryFolder(params.mimeType, params.folderHint);
  const publicIdBase = buildCloudinaryPublicId(params.filename, resourceType);
  const deliveryType: CloudinaryDeliveryType = params.deliveryType || 'authenticated';
  const format = inferFileFormat(params.filename, params.mimeType);

  const options: UploadApiOptions = {
    folder,
    public_id: publicIdBase,
    resource_type: resourceType,
    type: deliveryType,
    overwrite: true,
    unique_filename: false,
    use_filename: true,
    ...(params.context
      ? {
          context: Object.entries(params.context)
            .map(([k, v]) => `${k}=${String(v).replace(/[|=]/g, '_')}`)
            .join('|'),
        }
      : {}),
  };

  const result = await new Promise<UploadApiResponse>((resolve, reject) => {
    const callback = (err: unknown, res?: UploadApiResponse) => {
      if (err || !res) {
        reject(err instanceof Error ? err : new Error(String((err as { message?: string })?.message || 'Cloudinary upload failed.')));
        return;
      }
      resolve(res);
    };

    const uploadStream =
      params.body.length >= CHUNKED_UPLOAD_THRESHOLD_BYTES
        ? client.uploader.upload_chunked_stream({ ...options, chunk_size: CHUNK_SIZE_BYTES }, callback)
        : client.uploader.upload_stream(options, callback);

    Readable.from(params.body).pipe(uploadStream);
  });

  return {
    publicId: result.public_id,
    resourceType: (result.resource_type as CloudinaryResourceType) || resourceType,
    deliveryType: (result.type as CloudinaryDeliveryType) || deliveryType,
    version: Number(result.version) || Math.floor(Date.now() / 1000),
    folder,
    format: result.format || format,
    bytes: Number(result.bytes) || params.body.length,
    secureUrl: result.secure_url,
  };
}

export function generateSignedCloudinaryUploadParams(params: {
  filename: string;
  mimeType: string;
  folderHint?: string;
  deliveryType?: CloudinaryDeliveryType;
}): {
  cloudName: string;
  apiKey: string;
  timestamp: number;
  signature: string;
  folder: CloudinaryMediaFolder;
  publicId: string;
  resourceType: CloudinaryResourceType;
  type: CloudinaryDeliveryType;
  uploadUrl: string;
  maxFileSizeBytes: number;
} {
  const client = ensureCloudinaryClient();
  const cfg = getCloudinaryConfig();
  const resourceType = resolveCloudinaryResourceType(params.mimeType, params.filename);
  const folder = resolveCloudinaryFolder(params.mimeType, params.folderHint);
  const publicId = buildCloudinaryPublicId(`${Date.now()}_${params.filename}`, resourceType);
  const type: CloudinaryDeliveryType = params.deliveryType || 'authenticated';
  const timestamp = Math.floor(Date.now() / 1000);

  const paramsToSign = {
    folder,
    public_id: publicId,
    timestamp,
    type,
  };

  const signature = client.utils.api_sign_request(paramsToSign, cfg.apiSecret);
  const maxFileSizeBytes =
    resourceType === 'image'
      ? CLOUDINARY_FREE_PLAN_LIMITS.maxImageBytes
      : resourceType === 'video'
        ? CLOUDINARY_FREE_PLAN_LIMITS.maxVideoAudioBytes
        : CLOUDINARY_FREE_PLAN_LIMITS.maxRawBytes;

  return {
    cloudName: cfg.cloudName,
    apiKey: cfg.apiKey,
    timestamp,
    signature,
    folder,
    publicId,
    resourceType,
    type,
    uploadUrl: `https://api.cloudinary.com/v1_1/${encodeURIComponent(cfg.cloudName)}/${resourceType}/upload`,
    maxFileSizeBytes,
  };
}

export function getSignedCloudinaryDeliveryUrl(params: {
  publicId: string;
  resourceType?: CloudinaryResourceType;
  deliveryType?: CloudinaryDeliveryType;
  version?: string | number;
  format?: string;
  expiresInSec?: number;
  attachment?: boolean;
}): string {
  const client = ensureCloudinaryClient();
  const resourceType = params.resourceType || 'raw';
  const deliveryType = params.deliveryType || 'authenticated';
  const safeTtl = Math.max(60, Math.min(3600, Math.round(params.expiresInSec ?? 300)));
  const expiresAt = Math.floor(Date.now() / 1000) + safeTtl;

  if (params.attachment) {
    const cleanFmt = resourceType === 'raw' ? '' : params.format || '';
    return client.utils.private_download_url(params.publicId, cleanFmt, {
      resource_type: resourceType,
      type: deliveryType,
      attachment: true,
      expires_at: expiresAt,
    });
  }

  return client.url(params.publicId, {
    resource_type: resourceType,
    type: deliveryType,
    sign_url: true,
    secure: true,
    ...(params.version ? { version: params.version } : {}),
    ...(params.format && resourceType !== 'raw' ? { format: params.format } : {}),
  });
}

export async function deleteCloudinaryAsset(
  publicId: string,
  resourceType: CloudinaryResourceType = 'image',
  deliveryType: CloudinaryDeliveryType = 'authenticated'
): Promise<void> {
  if (!isCloudinaryConfigured() || !publicId) return;
  const client = ensureCloudinaryClient();
  await client.uploader.destroy(publicId, {
    resource_type: resourceType,
    type: deliveryType,
    invalidate: true,
  });
}

export function getCloudinaryStatusSummary(counts: {
  cloudinaryObjectsCount: number;
  localUploadsCount: number;
  totalAssetBytes: number;
}): CloudinaryStatusSummary {
  const cfg = getCloudinaryConfig();
  const configured = isCloudinaryConfigured();
  return {
    provider: configured ? 'cloudinary' : 'local',
    cloudinaryConfigured: configured,
    cloudName: configured ? cfg.cloudName : null,
    cloudinaryObjectsCount: counts.cloudinaryObjectsCount,
    localUploadsCount: counts.localUploadsCount,
    totalAssetBytes: counts.totalAssetBytes,
    freePlanLimits: CLOUDINARY_FREE_PLAN_LIMITS,
  };
}

const REMOTE_DB_PUBLIC_ID = 'pamz/system/pamz_db_state.json';

export async function uploadDatabaseSnapshotToCloudinary(jsonBuffer: Buffer): Promise<{ version: number; bytes: number }> {
  const client = ensureCloudinaryClient();
  const sizeCheck = validateCloudinaryFreePlanSize(jsonBuffer.length, 'raw');
  if (!sizeCheck.ok) {
    throw new Error(sizeCheck.error);
  }

  const result = await new Promise<UploadApiResponse>((resolve, reject) => {
    const uploadStream = client.uploader.upload_stream(
      {
        public_id: REMOTE_DB_PUBLIC_ID,
        resource_type: 'raw',
        type: 'authenticated',
        overwrite: true,
        invalidate: true,
        unique_filename: false,
        use_filename: false,
      },
      (err, res) => {
        if (err || !res) {
          reject(err instanceof Error ? err : new Error(String((err as { message?: string })?.message || 'Snapshot upload failed')));
          return;
        }
        resolve(res);
      }
    );
    Readable.from(jsonBuffer).pipe(uploadStream);
  });

  return {
    version: Number(result.version) || Math.floor(Date.now() / 1000),
    bytes: Number(result.bytes) || jsonBuffer.length,
  };
}

export async function downloadDatabaseSnapshotFromCloudinary(): Promise<Record<string, unknown> | null> {
  if (!isCloudinaryConfigured()) return null;
  const client = ensureCloudinaryClient();
  let version: string | number | undefined;
  try {
    const resource = (await client.api.resource(REMOTE_DB_PUBLIC_ID, {
      resource_type: 'raw',
      type: 'authenticated',
    })) as { version?: string | number };
    version = resource?.version;
  } catch (err: unknown) {
    const httpCode = (err as { http_code?: number; error?: { http_code?: number } })?.http_code ??
      (err as { error?: { http_code?: number } })?.error?.http_code;
    if (httpCode === 404) {
      return null;
    }
    throw err;
  }

  const signedUrl = getSignedCloudinaryDeliveryUrl({
    publicId: REMOTE_DB_PUBLIC_ID,
    resourceType: 'raw',
    deliveryType: 'authenticated',
    version,
    expiresInSec: 120,
  });

  const parsedUrl = new URL(signedUrl);
  if (parsedUrl.protocol !== 'https:' || !parsedUrl.hostname.endsWith('.cloudinary.com')) {
    throw new Error('Unexpected snapshot delivery origin');
  }

  const resp = await fetch(parsedUrl.toString(), { signal: AbortSignal.timeout(10000) });
  if (!resp.ok) {
    if (resp.status === 404) return null;
    throw new Error(`Snapshot download returned HTTP ${resp.status}`);
  }
  const parsed = (await resp.json()) as unknown;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return null;
  }
  return parsed as Record<string, unknown>;
}
