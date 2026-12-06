import crypto from 'node:crypto';

type ServiceAccount = {
  project_id: string;
  client_email: string;
  private_key: string;
  token_uri?: string;
};

type Manifest = {
  version: 1;
  migratedAt: string;
  savedAt: string;
  syncRevision?: string;
  tables: Record<string, string[]>;
};

const TABLES = [
  'users', 'user_profiles', 'user_settings', 'user_roles', 'permissions',
  'artists', 'music_categories', 'albums', 'songs', 'lyrics', 'playlists',
  'playlist_items', 'movies', 'movie_categories', 'videos', 'series',
  'seasons', 'episodes', 'books', 'audiobooks', 'podcasts',
  'podcast_episodes', 'downloads', 'favorites', 'watch_history',
  'listening_history', 'reading_progress', 'media_assets', 'upload_jobs',
  'sync_operations', 'banners', 'app_pages', 'ui_configuration',
  'app_settings', 'advertisements', 'ad_settings', 'analytics_events',
  'notifications', 'reports', 'audit_logs', 'content_rights', 'admin_users',
] as const;

const CHUNK_BYTES = 600 * 1024;
const MAX_WRITES_PER_COMMIT = 400;

function base64url(value: string | Buffer): string {
  return Buffer.from(value).toString('base64url');
}

function hash(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function splitIntoChunks(items: unknown[]): string[] {
  const chunks: string[] = [];
  let current: unknown[] = [];
  let currentBytes = 2;

  for (const item of items) {
    const encoded = JSON.stringify(item);
    if (encoded === undefined) throw new Error('A database record could not be serialized.');
    const itemBytes = Buffer.byteLength(encoded, 'utf8') + (current.length ? 1 : 0);
    if (itemBytes > CHUNK_BYTES) {
      throw new Error('A single database record is too large for safe Firestore storage.');
    }
    if (current.length && currentBytes + itemBytes > CHUNK_BYTES) {
      chunks.push(JSON.stringify(current));
      current = [];
      currentBytes = 2;
    }
    current.push(item);
    currentBytes += itemBytes;
  }

  if (current.length || chunks.length === 0) chunks.push(JSON.stringify(current));
  return chunks;
}

export class FirestoreSnapshotStore {
  private readonly account: ServiceAccount;
  private readonly projectId: string;
  private readonly databaseId: string;
  private readonly documentsRoot: string;
  private accessToken = '';
  private tokenExpiresAt = 0;
  private manifest: Manifest | null = null;
  private readonly hashes = new Map<string, string>();

  constructor(projectId: string, databaseId: string, serviceAccountJson: string) {
    if (!projectId || !databaseId || !serviceAccountJson) {
      throw new Error('Firestore project, database, and service account are required.');
    }
    this.account = JSON.parse(serviceAccountJson) as ServiceAccount;
    if (!this.account.client_email || !this.account.private_key || this.account.project_id !== projectId) {
      throw new Error('The Firebase service-account JSON does not match this project.');
    }
    this.projectId = projectId;
    this.databaseId = databaseId;
    this.documentsRoot =
      'https://firestore.googleapis.com/v1/projects/' +
      encodeURIComponent(projectId) +
      '/databases/' +
      encodeURIComponent(databaseId) +
      '/documents';
  }

  private async getAccessToken(): Promise<string> {
    if (this.accessToken && Date.now() < this.tokenExpiresAt - 60_000) return this.accessToken;

    const tokenUri = this.account.token_uri || 'https://oauth2.googleapis.com/token';
    const now = Math.floor(Date.now() / 1000);
    const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const claims = base64url(JSON.stringify({
      iss: this.account.client_email,
      scope: 'https://www.googleapis.com/auth/datastore',
      aud: tokenUri,
      iat: now,
      exp: now + 3600,
    }));
    const unsigned = header + '.' + claims;
    const signer = crypto.createSign('RSA-SHA256');
    signer.update(unsigned);
    signer.end();
    const assertion = unsigned + '.' + signer.sign(this.account.private_key, 'base64url');

    const response = await fetch(tokenUri, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }),
    });
    if (!response.ok) throw new Error('Google service-account authentication failed (' + response.status + ').');
    const token = await response.json() as { access_token?: string; expires_in?: number };
    if (!token.access_token) throw new Error('Google did not return a Firestore access token.');
    this.accessToken = token.access_token;
    this.tokenExpiresAt = Date.now() + Number(token.expires_in || 3600) * 1000;
    return this.accessToken;
  }

  private async request(path: string, init?: RequestInit): Promise<any> {
    const token = await this.getAccessToken();
    const response = await fetch(this.documentsRoot + path, {
      ...init,
      headers: {
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json',
        ...(init?.headers || {}),
      },
    });
    if (!response.ok) {
      const detail = (await response.text()).slice(0, 500);
      throw new Error('Firestore request failed (' + response.status + '): ' + detail);
    }
    if (response.status === 204) return null;
    return response.json();
  }

  private documentName(id: string): string {
    return this.documentsRoot + '/pamz_app_state/' + encodeURIComponent(id);
  }

  private async readPayload(id: string): Promise<string | null> {
    try {
      const doc = await this.request('/pamz_app_state/' + encodeURIComponent(id));
      const payload = doc?.fields?.payload?.stringValue;
      return typeof payload === 'string' ? payload : null;
    } catch (error) {
      if (error instanceof Error && error.message.includes('(404)')) return null;
      throw error;
    }
  }

  async load(): Promise<Record<string, unknown> | null> {
    const raw = await this.readPayload('__meta__');
    if (!raw) return null;
    const manifest = JSON.parse(raw) as Manifest;
    if (manifest.version !== 1 || !manifest.tables || typeof manifest.tables !== 'object') return null;

    const result: Record<string, unknown> = {};
    this.hashes.clear();
    for (const table of TABLES) {
      const ids = Array.isArray(manifest.tables[table]) ? manifest.tables[table] : [];
      const chunks: string[] = [];
      for (const id of ids) {
        const payload = await this.readPayload(id);
        if (payload === null) throw new Error('Firestore snapshot is incomplete: missing ' + table + ' chunk ' + id + '.');
        this.hashes.set(id, hash(payload));
        chunks.push(payload);
      }
      result[table] = chunks.flatMap((chunk) => {
        const parsed = JSON.parse(chunk);
        if (!Array.isArray(parsed)) throw new Error('Firestore snapshot contains an invalid collection: ' + table + '.');
        return parsed;
      });
    }
    result.syncRevision = manifest.syncRevision || manifest.savedAt;
    this.manifest = manifest;
    return result;
  }

  async save(snapshot: Record<string, unknown>): Promise<void> {
    const writes: Array<Record<string, unknown>> = [];
    const nextTables: Record<string, string[]> = {};
    const generation = Date.now().toString(36) + crypto.randomBytes(4).toString('hex');
    const previousIds = new Set<string>();

    for (const table of TABLES) {
      const value = snapshot[table];
      const items = Array.isArray(value) ? value : [];
      const chunks = splitIntoChunks(items);
      const oldIds = this.manifest?.tables[table] || [];
      const nextIds: string[] = [];

      for (let offset = 0; offset < chunks.length; offset += 1) {
        const payload = chunks[offset];
        const digest = hash(payload);
        const oldId = oldIds[offset];
        if (oldId && this.hashes.get(oldId) === digest) {
          nextIds.push(oldId);
          previousIds.add(oldId);
          continue;
        }
        const id = table + '__' + generation + '__' + String(offset).padStart(4, '0');
        writes.push({
          update: {
            name: this.documentName(id),
            fields: { payload: { stringValue: payload } },
          },
        });
        nextIds.push(id);
        this.hashes.set(id, digest);
      }

      nextTables[table] = nextIds;
      for (const oldId of oldIds) {
        if (!nextIds.includes(oldId)) previousIds.add(oldId);
      }
    }

    for (let offset = 0; offset < writes.length; offset += MAX_WRITES_PER_COMMIT) {
      await this.request(':commit', {
        method: 'POST',
        body: JSON.stringify({ writes: writes.slice(offset, offset + MAX_WRITES_PER_COMMIT) }),
      });
    }

    const savedAt = new Date().toISOString();
    const nextManifest: Manifest = {
      version: 1,
      migratedAt: this.manifest?.migratedAt || savedAt,
      savedAt,
      syncRevision: typeof snapshot.syncRevision === 'string' ? snapshot.syncRevision : savedAt,
      tables: nextTables,
    };
    await this.request(':commit', {
      method: 'POST',
      body: JSON.stringify({
        writes: [{
          update: {
            name: this.documentName('__meta__'),
            fields: { payload: { stringValue: JSON.stringify(nextManifest) } },
          },
        }],
      }),
    });
    this.manifest = nextManifest;

    const retainedIds = new Set(Object.values(nextTables).flat());
    const obsoleteIds = [...previousIds].filter((id) => !retainedIds.has(id));
    const deletes = obsoleteIds.map((id) => ({ delete: this.documentName(id) }));
    for (let offset = 0; offset < deletes.length; offset += MAX_WRITES_PER_COMMIT) {
      await this.request(':commit', {
        method: 'POST',
        body: JSON.stringify({ writes: deletes.slice(offset, offset + MAX_WRITES_PER_COMMIT) }),
      });
      for (const write of deletes.slice(offset, offset + MAX_WRITES_PER_COMMIT)) {
        const deletedName = String(write.delete).split('/').pop() || '';
        this.hashes.delete(deletedName);
      }
    }
  }
}
