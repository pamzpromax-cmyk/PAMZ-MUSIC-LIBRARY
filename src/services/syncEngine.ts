import type { OfflineAdminDraft, OfflineAdminUploadItem, SyncOperationRecord } from '../types.ts';
import {
  deleteOfflineAdminUploadBlob,
  getOfflineAdminUploadBlob,
  listSyncOps,
  saveEncryptedAdminVault,
  unlockEncryptedAdminVault,
  updateSyncOp,
} from './offlineStorage.ts';
import { recordNetworkBytes } from './networkMonitor.ts';

export interface SyncRunSummary {
  applied: number;
  conflicts: number;
  failed: number;
  adminSynced: number;
  lastSyncedAt: string;
}

export async function runHybridSyncBatch(
  userId: string,
  authToken: string
): Promise<SyncRunSummary> {
  const ops = await listSyncOps(userId);
  const pending = ops.filter((o) => o.status === 'pending' || o.status === 'failed');
  let applied = 0;
  let conflicts = 0;
  let failed = 0;

  if (pending.length > 0) {
    for (const op of pending) {
      await updateSyncOp({ ...op, status: 'syncing' });
    }
    try {
      const bodyStr = JSON.stringify({
        operations: pending.map((op) => ({
          operationId: op.operationId,
          entityType: op.entityType,
          entityId: op.entityId,
          action: op.action,
          payload: op.payload,
          localUpdatedAt: op.localUpdatedAt,
          baseUpdatedAt: op.baseUpdatedAt,
        })),
      });
      await recordNetworkBytes('upload', new TextEncoder().encode(bodyStr).length);

      const resp = await fetch('/api/sync/batch', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: bodyStr,
      });

      const text = await resp.text();
      await recordNetworkBytes('download', new TextEncoder().encode(text).length);
      const data = JSON.parse(text || '{}') as {
        results?: Array<{
          operationId: string;
          status: 'applied' | 'completed' | 'duplicate' | 'conflict' | 'failed';
          error?: string;
          serverRecord?: Record<string, unknown>;
        }>;
        error?: string;
      };

      if (!resp.ok || !Array.isArray(data.results)) {
        throw new Error(data.error || `Sync failed (${resp.status})`);
      }

      const resultById = new Map(data.results.map((r) => [r.operationId, r]));
      for (const op of pending) {
        const res = resultById.get(op.operationId);
        if (!res) {
          failed += 1;
          await updateSyncOp({
            ...op,
            status: 'failed',
            retries: op.retries + 1,
            error: 'No server confirmation returned.',
          });
          continue;
        }
        if (res.status === 'applied' || res.status === 'completed' || res.status === 'duplicate') {
          applied += 1;
          await updateSyncOp({ ...op, status: 'completed', error: undefined });
        } else if (res.status === 'conflict') {
          conflicts += 1;
          await updateSyncOp({
            ...op,
            status: 'conflict',
            error: res.error || 'Server has a newer version of this record.',
            serverRecord: res.serverRecord,
          });
        } else {
          failed += 1;
          await updateSyncOp({
            ...op,
            status: 'failed',
            retries: op.retries + 1,
            error: res.error || 'Operation rejected by server.',
          });
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Network error during sync.';
      for (const op of pending) {
        failed += 1;
        await updateSyncOp({
          ...op,
          status: 'failed',
          retries: op.retries + 1,
          error: msg,
        });
      }
    }
  }

  return {
    applied,
    conflicts,
    failed,
    adminSynced: 0,
    lastSyncedAt: new Date().toISOString(),
  };
}

export async function resolveSyncConflict(
  op: SyncOperationRecord,
  resolution: 'keep_local' | 'keep_server',
  authToken: string
): Promise<boolean> {
  if (resolution === 'keep_server') {
    await updateSyncOp({
      ...op,
      status: 'completed',
      error: undefined,
      serverRecord: undefined,
    });
    return true;
  }

  // Keep local: resubmit without conflicting baseUpdatedAt timestamp
  const updatedOp: SyncOperationRecord = {
    ...op,
    baseUpdatedAt: undefined,
    localUpdatedAt: new Date().toISOString(),
    status: 'pending',
    error: undefined,
    serverRecord: undefined,
  };
  await updateSyncOp(updatedOp);
  const summary = await runHybridSyncBatch(op.userId, authToken);
  return summary.failed === 0 && summary.conflicts === 0;
}

export async function syncOfflineAdminVaultQueue(
  userUid: string,
  authToken: string
): Promise<{ syncedDrafts: number; syncedUploads: number; failed: number }> {
  const vault = await unlockEncryptedAdminVault(userUid);
  if (!vault) return { syncedDrafts: 0, syncedUploads: 0, failed: 0 };

  let syncedDrafts = 0;
  let syncedUploads = 0;
  let failed = 0;

  // Verify admin role hasn't been revoked on reconnect before pushing offline drafts
  const meResp = await fetch('/api/auth/me', {
    headers: { Authorization: `Bearer ${authToken}` },
  }).catch(() => null);
  if (!meResp || !meResp.ok) return { syncedDrafts: 0, syncedUploads: 0, failed: 0 };
  const meData = await meResp.json().catch(() => null);
  const serverRole = meData?.user?.role;
  if (serverRole !== 'admin' && serverRole !== 'editor') {
    // Role revoked on backend -> mark items failed & respect server revocation
    return { syncedDrafts: 0, syncedUploads: 0, failed: vault.drafts.length + vault.uploads.length };
  }

  const uploadedUrlsByDraftId = new Map<string, { mediaUrl?: string; artworkUrl?: string }>();

  // 1. Upload offline queued files first
  const nextUploads: OfflineAdminUploadItem[] = [];
  for (const up of vault.uploads) {
    if (up.status === 'completed') {
      nextUploads.push(up);
      continue;
    }
    const blob = await getOfflineAdminUploadBlob(up.id);
    if (!blob) {
      failed += 1;
      nextUploads.push({ ...up, status: 'failed', error: 'Local file missing from IndexedDB.' });
      continue;
    }
    try {
      const resp = await fetch(
        `/api/admin/upload-binary?filename=${encodeURIComponent(up.filename)}&mimeType=${encodeURIComponent(up.mimeType || 'application/octet-stream')}`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${authToken}`,
            'Content-Type': up.mimeType || 'application/octet-stream',
          },
          body: blob,
        }
      );
      await recordNetworkBytes('upload', blob.size);
      const parsed = await resp.json().catch(() => ({}));
      if (!resp.ok || !parsed.asset) {
        throw new Error(parsed.error || `Upload rejected (${resp.status})`);
      }
      if (up.draftId) {
        const entry = uploadedUrlsByDraftId.get(up.draftId) || {};
        if (up.targetField === 'artwork') entry.artworkUrl = parsed.asset.storagePath;
        else entry.mediaUrl = parsed.asset.storagePath;
        uploadedUrlsByDraftId.set(up.draftId, entry);
      }
      await deleteOfflineAdminUploadBlob(up.id);
      syncedUploads += 1;
      nextUploads.push({ ...up, status: 'completed', error: undefined });
    } catch (err) {
      failed += 1;
      nextUploads.push({
        ...up,
        status: 'failed',
        error: err instanceof Error ? err.message : 'Upload failed',
      });
    }
  }

  // 2. Push offline CMS content drafts
  const nextDrafts: OfflineAdminDraft[] = [];
  for (const draft of vault.drafts) {
    if (draft.statusLabel === 'UPLOAD COMPLETE') {
      nextDrafts.push(draft);
      continue;
    }
    const resolvedUrls = uploadedUrlsByDraftId.get(draft.id);
    const payload: Record<string, unknown> = { ...draft.payload };
    if (resolvedUrls?.mediaUrl) {
      if (draft.collection === 'books') payload.contentUrl = resolvedUrls.mediaUrl;
      else payload.streamUrl = resolvedUrls.mediaUrl;
    }
    if (resolvedUrls?.artworkUrl) {
      if (draft.collection === 'movies') payload.posterUrl = resolvedUrls.artworkUrl;
      else if (draft.collection === 'videos') payload.thumbnailUrl = resolvedUrls.artworkUrl;
      else if (
        draft.collection === 'books' ||
        draft.collection === 'audiobooks' ||
        draft.collection === 'podcasts'
      ) {
        payload.coverUrl = resolvedUrls.artworkUrl;
      } else {
        payload.artworkUrl = resolvedUrls.artworkUrl;
      }
    }
    for (const urlField of [
      'streamUrl',
      'contentUrl',
      'artworkUrl',
      'posterUrl',
      'thumbnailUrl',
      'coverUrl',
    ]) {
      const val = payload[urlField];
      if (typeof val === 'string' && val.startsWith('blob:')) {
        delete payload[urlField];
      }
    }

    try {
      const resp = await fetch(`/api/admin/content/${draft.collection}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify(payload),
      });
      if (!resp.ok) {
        const err = await resp.json().catch(() => ({}));
        throw new Error(err.error || `Failed (${resp.status})`);
      }
      syncedDrafts += 1;
      nextDrafts.push({ ...draft, payload, statusLabel: 'UPLOAD COMPLETE', error: undefined });
    } catch (err) {
      failed += 1;
      nextDrafts.push({
        ...draft,
        statusLabel: 'SYNC FAILED',
        error: err instanceof Error ? err.message : 'Draft sync failed',
      });
    }
  }

  await saveEncryptedAdminVault({
    ...vault,
    role: serverRole,
    drafts: nextDrafts,
    uploads: nextUploads,
    savedAt: new Date().toISOString(),
  });

  return { syncedDrafts, syncedUploads, failed };
}
