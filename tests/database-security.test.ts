import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {
  buildCloudinaryPublicId,
  CLOUDINARY_FREE_PLAN_LIMITS,
  generateSignedCloudinaryUploadParams,
  getCloudinaryStatusSummary,
  getSignedCloudinaryDeliveryUrl,
  inferFileFormat,
  resolveCloudinaryFolder,
  resolveCloudinaryResourceType,
  validateCloudinaryFreePlanSize,
} from '../server/cloudinaryStorage.ts';

const TEST_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'pamz-security-test-'));
const TEST_DB_PATH = path.join(TEST_DIR, 'pamz_test_db.json');
const TEST_UPLOADS_DIR = path.join(TEST_DIR, 'uploads');
let TEST_PORT = 3953;
let BASE_URL = `http://127.0.0.1:${TEST_PORT}`;

async function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (!addr || typeof addr === 'string') {
        srv.close();
        reject(new Error('Failed to get free port'));
        return;
      }
      const p = addr.port;
      srv.close(() => resolve(p));
    });
  });
}

async function waitForHealth(timeoutMs = 15000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const resp = await fetch(`${BASE_URL}/api/health`);
      if (resp.ok) return;
    } catch {
      // retry until bound
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('Test server failed to become healthy within timeout.');
}

function startApiServer(sessionSecret: string, extraEnv: Record<string, string> = {}): ChildProcess {
  const tsxBin = path.resolve(process.cwd(), 'node_modules/.bin/tsx');
  const proc = spawn(tsxBin, ['server.ts'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      PORT: String(TEST_PORT),
      PAMZ_DB_PATH: TEST_DB_PATH,
      PAMZ_UPLOADS_DIR: TEST_UPLOADS_DIR,
      PAMZ_API_ONLY: 'true',
      SESSION_SECRET: sessionSecret,
      ...extraEnv,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  proc.stderr?.on('data', (chunk) => {
    const msg = chunk.toString();
    if (msg.toLowerCase().includes('fatal')) console.error('[TestServer stderr]', msg);
  });
  return proc;
}

async function stopApiServer(proc: ChildProcess): Promise<void> {
  if (proc.exitCode === null) {
    await new Promise<void>((resolve) => {
      proc.once('exit', () => resolve());
      proc.kill('SIGTERM');
      setTimeout(() => {
        if (proc.exitCode === null) proc.kill('SIGKILL');
        resolve();
      }, 3000);
    });
  }
  // Ensure port has closed cleanly
  for (let i = 0; i < 20; i++) {
    try {
      await fetch(`${BASE_URL}/api/health`);
      await new Promise((r) => setTimeout(r, 100));
    } catch {
      break;
    }
  }
}

async function reqJson(
  urlPath: string,
  opts: { method?: string; token?: string; body?: unknown } = {}
): Promise<{ status: number; data: Record<string, any> }> {
  const headers: Record<string, string> = {};
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  const resp = await fetch(`${BASE_URL}${urlPath}`, {
    method: opts.method || 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  let data: Record<string, any> = {};
  try {
    data = (await resp.json()) as Record<string, any>;
  } catch {
    data = {};
  }
  return { status: resp.status, data };
}

async function runTests() {
  TEST_PORT = await getFreePort();
  BASE_URL = `http://127.0.0.1:${TEST_PORT}`;
  const SESSION_SECRET = 'test_secret_persist_across_restarts_0123456789abcdef';
  let server = startApiServer(SESSION_SECRET);

  try {
    await waitForHealth();
    console.log('✓ Test API server started with isolated DB:', TEST_DB_PATH);

    // Register test accounts: Super Admin (promoted in isolated DB), Editor, Moderator, User A, User B
    const regSuper = await reqJson('/api/auth/register', {
      method: 'POST',
      body: { email: 'superadmin@pamz.test', password: 'Password123!', displayName: 'Super Admin' },
    });
    assert.equal(regSuper.status, 201);
    const superUid = regSuper.data.user.uid;

    // Promote Super Admin in test DB cleanly and restart once so role loads cleanly
    await stopApiServer(server);
    const dbSnapshot = JSON.parse(fs.readFileSync(TEST_DB_PATH, 'utf8'));
    const adminRow = dbSnapshot.users.find((u: { uid: string }) => u.uid === superUid);
    adminRow.role = 'admin';
    fs.writeFileSync(TEST_DB_PATH, JSON.stringify(dbSnapshot, null, 2));

    server = startApiServer(SESSION_SECRET);
    await waitForHealth();

    const loginSuper = await reqJson('/api/auth/login', {
      method: 'POST',
      body: { email: 'superadmin@pamz.test', password: 'Password123!' },
    });
    assert.equal(loginSuper.status, 200);
    assert.equal(loginSuper.data.user.role, 'admin');
    const superToken = loginSuper.data.token as string;

    const regEditor = await reqJson('/api/auth/register', {
      method: 'POST',
      body: { email: 'editor@pamz.test', password: 'Password123!', displayName: 'Content Editor' },
    });
    const editorToken = regEditor.data.token as string;
    const editorUid = regEditor.data.user.uid as string;

    const regMod = await reqJson('/api/auth/register', {
      method: 'POST',
      body: { email: 'moderator@pamz.test', password: 'Password123!', displayName: 'Trust Moderator' },
    });
    const modToken = regMod.data.token as string;
    const modUid = regMod.data.user.uid as string;

    const regUserA = await reqJson('/api/auth/register', {
      method: 'POST',
      body: { email: 'listenera@pamz.test', password: 'Password123!', displayName: 'Listener A' },
    });
    const userAToken = regUserA.data.token as string;
    const userAUid = regUserA.data.user.uid as string;

    const regUserB = await reqJson('/api/auth/register', {
      method: 'POST',
      body: { email: 'listenerb@pamz.test', password: 'Password123!', displayName: 'Listener B' },
    });
    const userBToken = regUserB.data.token as string;

    // Assign Editor and Moderator roles via Super Admin API
    const promoteEd = await reqJson(`/api/admin/users/${editorUid}`, {
      method: 'PATCH',
      token: superToken,
      body: { role: 'editor' },
    });
    assert.equal(promoteEd.status, 200);
    assert.equal(promoteEd.data.user.role, 'editor');

    const promoteMod = await reqJson(`/api/admin/users/${modUid}`, {
      method: 'PATCH',
      token: superToken,
      body: { role: 'moderator' },
    });
    assert.equal(promoteMod.status, 200);
    assert.equal(promoteMod.data.user.role, 'moderator');

    // CASE 1: Normal user attempting to open admin dashboard -> 403
    const c1 = await reqJson('/api/admin/overview', { token: userAToken });
    assert.equal(c1.status, 403, 'Case 1: Normal user must get 403 on admin overview');
    console.log('✓ Case 1 passed: Normal user blocked from admin dashboard (403)');

    // CASE 2: Normal user attempting to view or delete another user's private records -> 403
    const c2Profile = await reqJson(`/api/user/profile/${editorUid}`, { token: userAToken });
    assert.equal(c2Profile.status, 403, 'Case 2a: User A cannot view foreign profile');
    const c2SelfProfile = await reqJson(`/api/user/profile/${userAUid}`, { token: userAToken });
    assert.equal(c2SelfProfile.status, 200, 'Case 2b: User A can view own profile');
    console.log('✓ Case 2 passed: Cross-user private profile access blocked (403)');

    // CASE 3: Normal user attempting to add/publish music -> 403
    const c3 = await reqJson('/api/admin/content/songs', {
      method: 'POST',
      token: userAToken,
      body: { title: 'Unauthorized Song', artistName: 'Hacker', genre: 'Pop', durationSec: 20 },
    });
    assert.equal(c3.status, 403, 'Case 3: Normal user cannot publish songs');
    console.log('✓ Case 3 passed: Normal user blocked from publishing songs (403)');

    // CASE 4: Editor adding/editing content (allowed 200) vs changing app settings/roles/ads (blocked 403)
    const c4Song = await reqJson('/api/admin/content/songs', {
      method: 'POST',
      token: editorToken,
      body: {
        id: 'song_editor_test',
        title: 'Editor Curated Track',
        artistName: 'Kato Ensemble',
        genre: 'Afro-Jazz',
        durationSec: 25,
        streamUrl: '/api/media/audio/song_editor_test.wav',
        artworkUrl: '/uploads/cover.jpg',
        downloadAllowed: true,
        status: 'published',
      },
    });
    assert.equal(c4Song.status, 200, 'Case 4a: Editor can create/edit song');
    const c4Settings = await reqJson('/api/admin/app-settings', {
      method: 'PUT',
      token: editorToken,
      body: { maintenanceMode: true },
    });
    assert.equal(c4Settings.status, 403, 'Case 4b: Editor cannot modify global settings');
    const c4Ads = await reqJson('/api/admin/content/advertisements', {
      method: 'POST',
      token: editorToken,
      body: { title: 'Editor Ad' },
    });
    assert.equal(c4Ads.status, 403, 'Case 4c: Editor cannot manage ads');
    const c4Roles = await reqJson('/api/admin/roles/editor', {
      method: 'PUT',
      token: editorToken,
      body: { permissionKeys: ['system.admin'] },
    });
    assert.equal(c4Roles.status, 403, 'Case 4d: Editor cannot edit roles');
    console.log('✓ Case 4 passed: Editor content allowed (200), settings/ads/roles blocked (403)');

    // CASE 5: Moderator moderating reports (allowed 200) vs changing global settings/roles/content (blocked 403)
    const submitRep = await reqJson('/api/user/reports', {
      method: 'POST',
      token: userAToken,
      body: { reason: 'Audio glitch', details: 'Check track timestamp' },
    });
    assert.equal(submitRep.status, 201);
    const repId = submitRep.data.report.id;

    const c5Mod = await reqJson(`/api/admin/reports/${repId}`, {
      method: 'PATCH',
      token: modToken,
      body: { status: 'reviewing' },
    });
    assert.equal(c5Mod.status, 200, 'Case 5a: Moderator can moderate reports');
    const c5Settings = await reqJson('/api/admin/app-settings', {
      method: 'PUT',
      token: modToken,
      body: { downloadsEnabled: false },
    });
    assert.equal(c5Settings.status, 403, 'Case 5b: Moderator cannot alter global settings');
    const c5Song = await reqJson('/api/admin/content/songs', {
      method: 'POST',
      token: modToken,
      body: { title: 'Moderator Song' },
    });
    assert.equal(c5Song.status, 403, 'Case 5c: Moderator cannot publish catalog content');
    console.log('✓ Case 5 passed: Moderator reports allowed (200), settings/content blocked (403)');

    // CASE 6: Super Admin full CMS, UI config, roles update, ads, backup & restore
    const c6Ui = await reqJson('/api/admin/ui-config', {
      method: 'POST',
      token: superToken,
      body: {
        action: 'publish',
        config: {
          appName: 'PAMZ MUSIC & LIBRARY',
          tagline: 'Global Edition Verified',
          accentColor: '#D4AF37',
          sectionsOrder: ['featured_songs', 'trending_songs'],
          hiddenSections: [],
        },
      },
    });
    assert.equal(c6Ui.status, 200);
    const c6Role = await reqJson('/api/admin/roles/moderator', {
      method: 'PUT',
      token: superToken,
      body: { description: 'Moderation and Trust & Safety Review' },
    });
    assert.equal(c6Role.status, 200);
    const c6Backup = await reqJson('/api/admin/backup', { token: superToken });
    assert.equal(c6Backup.status, 200);
    assert.ok(Array.isArray(c6Backup.data.database.songs));
    console.log('✓ Case 6 passed: Super Admin UI publish, RBAC update & backup succeeded (200)');

    // CASE 7: Download permissions (authorized signed token vs restricted & unauthenticated)
    const restrictedSong = await reqJson('/api/admin/content/songs', {
      method: 'POST',
      token: superToken,
      body: {
        id: 'song_no_dl',
        title: 'Stream Only Anthem',
        artistName: 'Studio Gold',
        genre: 'Soul',
        durationSec: 12,
        streamUrl: '/api/media/audio/song_no_dl.wav',
        artworkUrl: '/uploads/cover.jpg',
        downloadAllowed: false,
        status: 'published',
      },
    });
    assert.equal(restrictedSong.status, 200);

    const c7Blocked = await reqJson('/api/user/downloads', {
      method: 'POST',
      token: userAToken,
      body: {
        mediaId: 'song_no_dl',
        mediaType: 'song',
        title: 'Stream Only Anthem',
        subtitle: 'Studio Gold',
        artworkUrl: '',
      },
    });
    assert.equal(c7Blocked.status, 403, 'Case 7a: Non-downloadable item rejected (403)');

    const c7NoAuthFile = await fetch(`${BASE_URL}/api/downloads/file/song/song_editor_test`);
    assert.equal(c7NoAuthFile.status, 401, 'Case 7b: Unauthenticated download file rejected (401)');

    const c7Queue = await reqJson('/api/user/downloads', {
      method: 'POST',
      token: userAToken,
      body: {
        mediaId: 'song_editor_test',
        mediaType: 'song',
        title: 'Editor Curated Track',
        subtitle: 'Kato Ensemble',
        artworkUrl: '',
      },
    });
    assert.equal(c7Queue.status, 201);
    const signedFileUrl = c7Queue.data.download.fileUrl as string;
    assert.ok(signedFileUrl.includes('dlToken='), 'Case 7c: Download URL must contain signed dlToken');

    const c7SignedFetch = await fetch(`${BASE_URL}${signedFileUrl}`);
    assert.equal(c7SignedFetch.status, 200, 'Case 7d: Signed download URL streams binary audio (200)');
    await c7SignedFetch.arrayBuffer();

    // Ensure User B does not see User A's downloads
    const c7UserBDl = await reqJson('/api/user/downloads', { token: userBToken });
    assert.equal(c7UserBDl.status, 200);
    assert.equal(c7UserBDl.data.downloads.length, 0, 'Case 7e: Foreign user cannot see User A downloads');
    console.log('✓ Case 7 passed: Authorized signed download tokens & restriction enforcement');

    // CASE 8: Private / draft content hidden from normal users
    const createDraft = await reqJson('/api/admin/content/songs', {
      method: 'POST',
      token: editorToken,
      body: {
        id: 'song_private_draft',
        title: 'Secret Unreleased Demo',
        artistName: 'Vault Artist',
        genre: 'Ambient',
        durationSec: 10,
        streamUrl: '/api/media/audio/song_private_draft.wav',
        artworkUrl: '',
        downloadAllowed: false,
        status: 'draft',
      },
    });
    assert.equal(createDraft.status, 200);

    const bootUserA = await reqJson('/api/bootstrap', { token: userAToken });
    assert.equal(
      bootUserA.data.songs.some((s: { id: string }) => s.id === 'song_private_draft'),
      false,
      'Case 8a: Draft song excluded from public bootstrap'
    );
    const streamDraftAsUser = await fetch(`${BASE_URL}/api/media/audio/song_private_draft.wav`, {
      headers: { Authorization: `Bearer ${userAToken}` },
    });
    assert.equal(streamDraftAsUser.status, 403, 'Case 8b: Draft audio blocked for normal user (403)');
    const streamDraftAsEditor = await fetch(`${BASE_URL}/api/media/audio/song_private_draft.wav`, {
      headers: { Authorization: `Bearer ${editorToken}` },
    });
    assert.equal(streamDraftAsEditor.status, 200, 'Case 8c: Draft audio accessible to editor (200)');
    await streamDraftAsEditor.arrayBuffer();
    console.log('✓ Case 8 passed: Private/draft content hidden from public & blocked (403)');

    // CASE 9: User settings (theme, audioQuality, twoFactorEnabled) persist across logout -> 2FA re-login
    const patchSettings = await reqJson('/api/user/settings', {
      method: 'PATCH',
      token: userAToken,
      body: { theme: 'light', audioQuality: 'lossless', twoFactorEnabled: true },
    });
    assert.equal(patchSettings.status, 200);
    await reqJson('/api/auth/logout', { method: 'POST', token: userAToken });

    const loginChallenge = await reqJson('/api/auth/login', {
      method: 'POST',
      body: { email: 'listenera@pamz.test', password: 'Password123!' },
    });
    assert.equal(loginChallenge.status, 200);
    assert.equal(loginChallenge.data.requires2fa, true, 'Case 9a: 2FA required after enabling twoFactorEnabled');
    assert.ok(loginChallenge.data.challengeToken);

    const verify2fa = await reqJson('/api/auth/verify-2fa', {
      method: 'POST',
      body: {
        challengeToken: loginChallenge.data.challengeToken,
        code: loginChallenge.data.preview2faCode,
      },
    });
    assert.equal(verify2fa.status, 200);
    const newTokenA = verify2fa.data.token as string;
    const bootAfterRelogin = await reqJson('/api/bootstrap', { token: newTokenA });
    assert.equal(bootAfterRelogin.data.userSettings.theme, 'light');
    assert.equal(bootAfterRelogin.data.userSettings.audioQuality, 'lossless');
    assert.equal(bootAfterRelogin.data.userSettings.twoFactorEnabled, true);
    console.log('✓ Case 9 passed: User settings & 2FA challenge persisted across logout/re-login');

    // CASE 10: Admin UI & Catalog updates persist across complete Express server restart
    await stopApiServer(server);
    server = startApiServer(SESSION_SECRET);
    await waitForHealth();

    const bootAfterRestart = await reqJson('/api/bootstrap', { token: newTokenA });
    assert.equal(bootAfterRestart.status, 200);
    assert.equal(bootAfterRestart.data.uiConfig.tagline, 'Global Edition Verified');
    assert.equal(
      bootAfterRestart.data.songs.some((s: { id: string }) => s.id === 'song_editor_test'),
      true,
      'Case 10: Editor-published song survived full server restart'
    );
    console.log('✓ Case 10 passed: UI Designer & CMS content survived full server restart');

    // CASE 11: Zero-fabrication baseline, threshold playback gating, deduplication & admin preview exclusion
    const curatedSong = bootAfterRestart.data.songs.find((s: { id: string }) => s.id === 'song_editor_test');
    assert.equal(curatedSong.playCount, 0, 'Case 11a: New song starts at 0 verified plays');

    const belowThresh = await reqJson('/api/analytics/event', {
      method: 'POST',
      token: newTokenA,
      body: { type: 'song_play', mediaId: 'song_editor_test', positionSec: 1, durationSec: 25, playbackId: 'pb_1' },
    });
    assert.equal(belowThresh.data.skipped, 'below_playback_threshold', 'Case 11b: Sub-threshold play is ignored');

    const adminPrev = await reqJson('/api/analytics/event', {
      method: 'POST',
      token: superToken,
      body: { type: 'song_play', mediaId: 'song_editor_test', positionSec: 10, durationSec: 25, playbackId: 'pb_admin', isAdminPreview: true },
    });
    assert.equal(adminPrev.data.skipped, 'admin_preview', 'Case 11c: Admin preview excluded from public stats');

    const validPlay = await reqJson('/api/analytics/event', {
      method: 'POST',
      token: newTokenA,
      body: { type: 'song_play', mediaId: 'song_editor_test', positionSec: 8, durationSec: 25, playbackId: 'pb_1' },
    });
    assert.equal(validPlay.data.recorded, true, 'Case 11d: Threshold-verified play recorded');

    const dupPlay = await reqJson('/api/analytics/event', {
      method: 'POST',
      token: newTokenA,
      body: { type: 'song_play', mediaId: 'song_editor_test', positionSec: 12, durationSec: 25, playbackId: 'pb_1' },
    });
    assert.equal(dupPlay.data.recorded, false, 'Case 11e: Duplicate playbackId deduplicated');
    console.log('✓ Case 11 passed: Zero-fabrication counts, threshold gating & admin preview exclusion verified');

    // CASE 12: Download completion verification & privacy-safe user activity endpoint
    const dlUserB = await reqJson('/api/user/downloads', {
      method: 'POST',
      token: userBToken,
      body: {
        mediaId: 'song_editor_test',
        mediaType: 'song',
        title: 'Editor Curated Track',
        subtitle: 'Kato Ensemble',
        artworkUrl: '',
      },
    });
    assert.equal(dlUserB.status, 201);
    const dlBeforeStream = await reqJson(`/api/user/downloads/${dlUserB.data.download.id}`, {
      method: 'PATCH',
      token: userBToken,
      body: { status: 'completed' },
    });
    assert.equal(dlBeforeStream.status, 400, 'Case 12a: Cannot mark download completed before server delivers bytes');
    const dlStreamB = await fetch(`${BASE_URL}${dlUserB.data.download.fileUrl}`);
    assert.equal(dlStreamB.status, 200);
    await dlStreamB.arrayBuffer();
    const dlAfterStream = await reqJson(`/api/user/downloads/${dlUserB.data.download.id}`, {
      method: 'PATCH',
      token: userBToken,
      body: { status: 'completed' },
    });
    assert.equal(dlAfterStream.status, 200, 'Case 12b: Verified byte delivery allows completion');
    assert.equal(dlAfterStream.data.download.status, 'completed');
    assert.ok(dlAfterStream.data.download.sizeBytes > 0);
    console.log('✓ Case 12 passed: Server-verified download completion enforced');

    // CASE 13: AdMob production ID guard, user activity RBAC & date-filtered admin analytics
    const badAdProd = await reqJson('/api/admin/ad-settings', {
      method: 'PUT',
      token: superToken,
      body: { mode: 'production', androidAppId: 'ca-app-pub-3940256099942544~3347511713' },
    });
    assert.equal(badAdProd.status, 400, 'Case 13a: Reject production mode with Google sample test AdMob ID');

    const goodAdProd = await reqJson('/api/admin/ad-settings', {
      method: 'PUT',
      token: superToken,
      body: { mode: 'production', androidAppId: 'ca-app-pub-1234567890123456~9876543210' },
    });
    assert.equal(goodAdProd.status, 200, 'Case 13b: Accept real AdMob App ID in production mode');

    const foreignActivity = await reqJson(`/api/admin/users/${userAUid}/activity`, { token: newTokenA });
    assert.equal(foreignActivity.status, 403, 'Case 13c: Normal user blocked from admin user activity');

    const adminActivity = await reqJson(`/api/admin/users/${userAUid}/activity`, { token: superToken });
    assert.equal(adminActivity.status, 200);
    assert.equal(adminActivity.data.summary.musicPlays, 1);
    assert.equal('passwordHash' in adminActivity.data.user, false, 'Case 13d: Password hash never exposed');

    const overviewToday = await reqJson('/api/admin/overview?range=today', { token: superToken });
    assert.equal(overviewToday.status, 200);
    assert.equal(overviewToday.data.stats.musicPlays, 1);
    assert.equal(overviewToday.data.stats.completedDownloads, 1);
    assert.ok(Array.isArray(overviewToday.data.timeSeries));
    console.log('✓ Case 13 passed: Production Ad ID validation, privacy-safe activity & real date-filtered analytics');

    // CASE 14: Binary upload RBAC & sync status endpoint
    const userUploadResp = await fetch(`${BASE_URL}/api/admin/upload-binary?filename=test.txt`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${newTokenA}`, 'Content-Type': 'text/plain' },
      body: 'unauthorized',
    });
    assert.equal(userUploadResp.status, 403, 'Case 14a: Normal user blocked from binary upload');

    const editorUploadResp = await fetch(`${BASE_URL}/api/admin/upload-binary?filename=notes.txt`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${editorToken}`, 'Content-Type': 'text/plain' },
      body: 'PAMZ curated upload',
    });
    assert.equal(editorUploadResp.status, 201, 'Case 14b: Editor allowed binary upload');
    const uploadedAsset = await editorUploadResp.json();
    const delAsset = await reqJson(`/api/admin/media-assets/${uploadedAsset.asset.id}`, {
      method: 'DELETE',
      token: superToken,
    });
    assert.equal(delAsset.status, 200, 'Case 14c: Super Admin can delete uploaded media asset');

    const syncStatus = await reqJson('/api/sync/status');
    assert.equal(syncStatus.status, 200);
    assert.ok(syncStatus.data.syncRevision);
    console.log('✓ Case 14 passed: Binary upload RBAC, asset deletion & real-time sync status verified');

    // CASE 15: Avatar upload validation & hardened /uploads/:filename access control
    const png1x1 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const badAvatar = await reqJson('/api/user/avatar', {
      method: 'POST',
      token: newTokenA,
      body: { mimeType: 'image/svg+xml', base64Data: 'PHN2Zz48L3N2Zz4=' },
    });
    assert.equal(badAvatar.status, 400, 'Case 15a: SVG avatar rejected cleanly');

    const goodAvatar = await reqJson('/api/user/avatar', {
      method: 'POST',
      token: newTokenA,
      body: { mimeType: 'image/png', base64Data: `data:image/png;base64,${png1x1}` },
    });
    assert.equal(goodAvatar.status, 200, 'Case 15b: PNG avatar uploaded safely');
    const avatarUrl = goodAvatar.data.avatarUrl as string;
    assert.ok(avatarUrl.startsWith('/uploads/avatar_'));

    const draftOnlyUpload = await fetch(`${BASE_URL}/api/admin/upload-binary?filename=draft_secret.txt`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${editorToken}`, 'Content-Type': 'text/plain' },
      body: 'unreferenced draft secret',
    });
    assert.equal(draftOnlyUpload.status, 201);
    const draftAsset = await draftOnlyUpload.json();
    const unauthFetchDraftFile = await fetch(`${BASE_URL}${draftAsset.asset.storagePath}`);
    assert.equal(unauthFetchDraftFile.status, 401, 'Case 15c: Unauthenticated fetch of unreferenced /uploads asset blocked (401)');
    const foreignUserFetchDraftFile = await fetch(`${BASE_URL}${draftAsset.asset.storagePath}`, {
      headers: { Authorization: `Bearer ${userBToken}` },
    });
    assert.equal(foreignUserFetchDraftFile.status, 403, 'Case 15d: Normal user blocked from unreferenced/draft /uploads asset (403)');
    console.log('✓ Case 15 passed: Avatar validation & hardened /uploads access control verified');

    // CASE 16: User-Created Albums owner isolation & CRUD persistence
    const createAlbum = await reqJson('/api/user/albums', {
      method: 'POST',
      token: newTokenA,
      body: {
        title: 'User A Private Tape',
        artistName: 'Listener A',
        genre: 'Acoustic',
        releaseYear: 2026,
        description: 'My private album',
        artworkUrl: '/uploads/cover.jpg',
        isPublic: false,
        trackIds: ['song_editor_test'],
      },
    });
    assert.equal(createAlbum.status, 201);
    const userAlbumId = createAlbum.data.album.id as string;

    const foreignPatchAlbum = await reqJson(`/api/user/albums/${userAlbumId}`, {
      method: 'PATCH',
      token: userBToken,
      body: { title: 'Hijacked Album' },
    });
    assert.equal(foreignPatchAlbum.status, 404, 'Case 16a: User B cannot modify User A private album');

    const bootUserB = await reqJson('/api/bootstrap', { token: userBToken });
    assert.equal(
      bootUserB.data.albums.some((a: { id: string }) => a.id === userAlbumId),
      false,
      'Case 16b: Private user album excluded from foreign user bootstrap'
    );

    const selfDelAlbum = await reqJson(`/api/user/albums/${userAlbumId}`, {
      method: 'DELETE',
      token: newTokenA,
    });
    assert.equal(selfDelAlbum.status, 200);
    console.log('✓ Case 16 passed: User-created albums owner isolation & CRUD verified');

    // CASE 17: Playlist PATCH (cover, ordering), device tracks & DELETE item
    const createPl = await reqJson('/api/user/playlists', {
      method: 'POST',
      token: newTokenA,
      body: { title: 'Roadtrip Mix', description: 'Vibes' },
    });
    assert.equal(createPl.status, 201);
    const plId = createPl.data.playlist.id as string;
    const addTrack1 = await reqJson(`/api/user/playlists/${plId}/items`, {
      method: 'POST',
      token: newTokenA,
      body: { songId: 'song_editor_test' },
    });
    assert.equal(addTrack1.status, 201);
    const addDevTrack = await reqJson(`/api/user/playlists/${plId}/items`, {
      method: 'POST',
      token: newTokenA,
      body: { songId: 'dev_local_1', title: 'Local Demo', subtitle: 'Device', durationSec: 90, isDeviceTrack: true },
    });
    assert.equal(addDevTrack.status, 201);
    const patchPl = await reqJson(`/api/user/playlists/${plId}`, {
      method: 'PATCH',
      token: newTokenA,
      body: {
        title: 'Roadtrip Mix v2',
        orderedItemIds: [addDevTrack.data.item.id, addTrack1.data.item.id],
      },
    });
    assert.equal(patchPl.status, 200);
    assert.equal(patchPl.data.playlist.title, 'Roadtrip Mix v2');
    assert.equal(patchPl.data.items[0].id, addDevTrack.data.item.id);
    const delItem = await reqJson(`/api/user/playlists/${plId}/items/${addDevTrack.data.item.id}`, {
      method: 'DELETE',
      token: newTokenA,
    });
    assert.equal(delItem.status, 200);
    console.log('✓ Case 17 passed: Playlist PATCH ordering, device tracks & item removal verified');

    // CASE 18: Music Categories, Lyrics & Videos CMS + public visibility
    const addCat = await reqJson('/api/admin/content/music_categories', {
      method: 'POST',
      token: editorToken,
      body: { id: 'mcat_test', name: 'East African Gold', sortOrder: 1, enabled: true, status: 'published' },
    });
    assert.equal(addCat.status, 200);

    const addLyric = await reqJson('/api/admin/content/lyrics', {
      method: 'POST',
      token: editorToken,
      body: {
        id: 'lyr_test',
        title: 'Golden Horizon Lyrics',
        artistName: 'Kato Ensemble',
        songId: 'song_editor_test',
        lyricsText: 'Rising sun over Mitooma hills',
        copyAllowed: false,
        status: 'published',
      },
    });
    assert.equal(addLyric.status, 200);

    const addVideo = await reqJson('/api/admin/content/videos', {
      method: 'POST',
      token: editorToken,
      body: {
        id: 'vid_test',
        title: 'Studio Live Session',
        category: 'music_video',
        artistOrCreator: 'Kato Ensemble',
        durationSec: 45,
        streamUrl: '/api/media/video/vid_test.mp4',
        downloadAllowed: true,
        status: 'published',
      },
    });
    assert.equal(addVideo.status, 200);

    const pubBoot = await reqJson('/api/bootstrap', { token: newTokenA });
    assert.ok(pubBoot.data.musicCategories.some((c: { id: string }) => c.id === 'mcat_test'));
    const pubLyric = pubBoot.data.lyrics.find((l: { id: string }) => l.id === 'lyr_test');
    assert.equal(pubLyric?.copyAllowed, false);
    assert.ok(pubBoot.data.videos.some((v: { id: string }) => v.id === 'vid_test'));
    console.log('✓ Case 18 passed: Music Categories, Lyrics (copyAllowed) & Videos CMS verified');

    // CASE 19: Chunked Upload Jobs & Hybrid Sync Batch dedup / conflict detection
    const initJob = await reqJson('/api/admin/upload-jobs', {
      method: 'POST',
      token: editorToken,
      body: { filename: 'chunked_track.wav', mimeType: 'audio/wav', totalBytes: 12 },
    });
    assert.equal(initJob.status, 201);
    const jobId = initJob.data.job.id as string;

    const putChunk = await fetch(`${BASE_URL}/api/admin/upload-jobs/${jobId}/chunk`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${editorToken}`, 'Content-Type': 'audio/wav' },
      body: 'RIFF_CHUNK_1',
    });
    assert.equal(putChunk.status, 200);

    const finJob = await reqJson(`/api/admin/upload-jobs/${jobId}/finalize`, {
      method: 'POST',
      token: editorToken,
    });
    assert.equal(finJob.status, 200);
    assert.equal(finJob.data.job.status, 'completed');

    const opId = 'op_sync_unique_1';
    const syncFirst = await reqJson('/api/sync/batch', {
      method: 'POST',
      token: newTokenA,
      body: {
        operations: [
          {
            operationId: opId,
            entityType: 'playlist',
            entityId: plId,
            action: 'upsert',
            payload: { title: 'Roadtrip Synced' },
            localUpdatedAt: new Date().toISOString(),
          },
        ],
      },
    });
    assert.equal(syncFirst.status, 200);
    assert.equal(syncFirst.data.results[0].status, 'completed');

    const syncDup = await reqJson('/api/sync/batch', {
      method: 'POST',
      token: newTokenA,
      body: {
        operations: [
          {
            operationId: opId,
            entityType: 'playlist',
            entityId: plId,
            action: 'upsert',
            payload: { title: 'Roadtrip Synced' },
            localUpdatedAt: new Date().toISOString(),
          },
        ],
      },
    });
    assert.equal(syncDup.data.results[0].status, 'duplicate', 'Case 19a: Duplicate operationId deduplicated');

    const syncConflict = await reqJson('/api/sync/batch', {
      method: 'POST',
      token: newTokenA,
      body: {
        operations: [
          {
            operationId: 'op_sync_conflict_2',
            entityType: 'playlist',
            entityId: plId,
            action: 'upsert',
            payload: { title: 'Stale Offline Edit' },
            baseUpdatedAt: '2000-01-01T00:00:00.000Z',
            localUpdatedAt: new Date().toISOString(),
          },
        ],
      },
    });
    assert.equal(syncConflict.data.results[0].status, 'conflict', 'Case 19b: Stale offline baseUpdatedAt flagged as conflict');
    console.log('✓ Case 19 passed: Chunked upload jobs & hybrid sync dedup/conflict detection verified');

    // CASE 20: Security hardening — upload allowlist, URL validation, password recovery isolation & brute-force lockout, caption authz, HTTP headers
    const htmlUpload = await reqJson('/api/admin/upload', {
      method: 'POST',
      token: editorToken,
      body: { filename: 'xss.html', mimeType: 'text/html', base64Data: Buffer.from('<script>alert(1)</script>').toString('base64') },
    });
    assert.equal(htmlUpload.status, 400, 'Case 20a: HTML upload rejected');

    const svgBinUpload = await fetch(`${BASE_URL}/api/admin/upload-binary?filename=vector.svg&mimeType=image%2Fsvg%2Bxml`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${editorToken}`, 'Content-Type': 'image/svg+xml' },
      body: '<svg xmlns="http://www.w3.org/2000/svg"></svg>',
    });
    assert.equal(svgBinUpload.status, 400, 'Case 20b: SVG binary upload rejected');

    const badSongUrl = await reqJson('/api/admin/content/songs', {
      method: 'POST',
      token: editorToken,
      body: { title: 'Bad URL Song', artistName: 'Test', streamUrl: 'javascript:alert(1)' },
    });
    assert.equal(badSongUrl.status, 400, 'Case 20c: Unsafe javascript: streamUrl rejected in CMS');

    const badPlUrl = await reqJson('/api/user/playlists', {
      method: 'POST',
      token: newTokenA,
      body: { title: 'Bad Cover Mix', coverUrl: 'javascript:alert(2)' },
    });
    assert.equal(badPlUrl.status, 400, 'Case 20d: Unsafe javascript: coverUrl rejected in playlist');

    const recoverResp = await reqJson('/api/auth/recover', {
      method: 'POST',
      body: { email: 'listenera@pamz.test' },
    });
    assert.equal(recoverResp.status, 200);
    assert.equal('previewVerificationCode' in recoverResp.data, false, 'Case 20e: /api/auth/recover never discloses recovery code');

    let resetLockedStatus = 0;
    for (let attempt = 0; attempt < 5; attempt++) {
      const r = await reqJson('/api/auth/reset', {
        method: 'POST',
        body: { email: 'listenera@pamz.test', code: '000000', newPassword: 'NewPassword123!' },
      });
      resetLockedStatus = r.status;
    }
    assert.equal(resetLockedStatus, 429, 'Case 20f: 5 wrong recovery code attempts trigger lockout (429)');

    const draftVid = await reqJson('/api/admin/content/videos', {
      method: 'POST',
      token: editorToken,
      body: {
        id: 'vid_draft_caption_check',
        title: 'Secret Draft Video',
        category: 'short',
        artistOrCreator: 'Kato Ensemble',
        durationSec: 20,
        status: 'draft',
      },
    });
    assert.equal(draftVid.status, 200);
    const anonCaption = await fetch(`${BASE_URL}/api/media/captions/vid_draft_caption_check.vtt`);
    assert.equal(anonCaption.status, 403, 'Case 20g: Unpublished caption blocked for anonymous user');
    const editorCaption = await fetch(`${BASE_URL}/api/media/captions/vid_draft_caption_check.vtt`, {
      headers: { Authorization: `Bearer ${editorToken}` },
    });
    assert.equal(editorCaption.status, 200, 'Case 20h: Staff can access draft caption preview');
    assert.equal(editorCaption.headers.get('x-content-type-options'), 'nosniff', 'Case 20i: X-Content-Type-Options: nosniff header set');
    assert.equal(editorCaption.headers.get('x-frame-options'), null, 'Case 20j: X-Frame-Options omitted for iframe preview');
    console.log('✓ Case 20 passed: Upload allowlist, URL validation, recovery code protection, caption authz & security headers verified');

    // CASE 21: Expired download link handling & seamless token refresh
    const expiredPayload = Buffer.from(
      JSON.stringify({ uid: userAUid, mediaType: 'song', mediaId: 'song_editor_test', exp: Date.now() - 10_000 })
    ).toString('base64url');
    const expiredSig = crypto.createHmac('sha256', SESSION_SECRET).update(`dl:${expiredPayload}`).digest('base64url');
    const expiredDlResp = await fetch(
      `${BASE_URL}/api/downloads/file/song/song_editor_test?dlToken=${encodeURIComponent(`${expiredPayload}.${expiredSig}`)}`
    );
    assert.equal(expiredDlResp.status, 401, 'Case 21a: Expired download token rejected with 401');
    const expiredBody = (await expiredDlResp.json()) as { code?: string };
    assert.equal(expiredBody.code, 'DOWNLOAD_LINK_EXPIRED', 'Case 21b: Expired download returns DOWNLOAD_LINK_EXPIRED code');

    const createDl = await reqJson('/api/user/downloads', {
      method: 'POST',
      token: newTokenA,
      body: {
        mediaId: 'song_editor_test',
        mediaType: 'song',
        title: 'Editor Curated Track',
        subtitle: 'Kato Ensemble',
      },
    });
    assert.ok(createDl.status === 200 || createDl.status === 201);
    const dlId = createDl.data.download.id as string;

    const refreshDl = await reqJson(`/api/user/downloads/${dlId}/refresh`, {
      method: 'POST',
      token: newTokenA,
    });
    assert.equal(refreshDl.status, 200, 'Case 21c: Refresh download link returns 200');
    const refreshedFileResp = await fetch(`${BASE_URL}${refreshDl.data.download.fileUrl}`);
    assert.equal(refreshedFileResp.status, 200, 'Case 21d: Refreshed signed download URL streams 200');
    console.log('✓ Case 21 passed: Expired download link code & token refresh flow verified');

    // CASE 22: Cloudinary storage status, sign-upload validation, free-plan limits & signed URL/key helpers
    const userStorageStatus = await reqJson('/api/admin/storage/status', { token: newTokenA });
    assert.equal(userStorageStatus.status, 403, 'Case 22a: Normal user blocked from storage status');
    const edStorageStatus = await reqJson('/api/admin/storage/status', { token: editorToken });
    assert.equal(edStorageStatus.status, 200);
    assert.equal(edStorageStatus.data.provider, 'local', 'Case 22b: Defaults cleanly to local fallback when Cloudinary env vars unset');
    assert.equal(edStorageStatus.data.cloudinaryConfigured, false);
    assert.equal(edStorageStatus.data.freePlanLimits.monthlyCredits, 25);

    const badSign = await reqJson('/api/admin/storage/sign-upload', {
      method: 'POST',
      token: editorToken,
      body: { filename: 'bad.svg', mimeType: 'image/svg+xml' },
    });
    assert.equal(badSign.status, 400, 'Case 22c: Sign-upload rejects disallowed extensions');

    const oversizedImg = await reqJson('/api/admin/storage/sign-upload', {
      method: 'POST',
      token: editorToken,
      body: {
        filename: 'huge_cover.png',
        mimeType: 'image/png',
        sizeBytes: CLOUDINARY_FREE_PLAN_LIMITS.maxImageBytes + 1024,
      },
    });
    assert.equal(oversizedImg.status, 413, 'Case 22d: Rejects image exceeding Cloudinary free-plan 10 MB cap');

    const uncfgSign = await reqJson('/api/admin/storage/sign-upload', {
      method: 'POST',
      token: editorToken,
      body: { filename: 'album_track.mp3', mimeType: 'audio/mpeg', sizeBytes: 1024 * 1024 },
    });
    assert.equal(uncfgSign.status, 503, 'Case 22e: Sign-upload returns explicit 503 when Cloudinary env vars unset');

    assert.equal(resolveCloudinaryFolder('audio/mpeg'), 'pamz/audio');
    assert.equal(resolveCloudinaryFolder('video/mp4'), 'pamz/video');
    assert.equal(resolveCloudinaryFolder('application/pdf'), 'pamz/documents');
    assert.equal(resolveCloudinaryFolder('image/webp'), 'pamz/artwork');
    assert.equal(resolveCloudinaryFolder('image/png', 'avatar'), 'pamz/avatars');
    assert.equal(resolveCloudinaryResourceType('audio/mpeg', 'track.mp3'), 'video');
    assert.equal(resolveCloudinaryResourceType('video/mp4', 'movie.mp4'), 'video');
    assert.equal(resolveCloudinaryResourceType('image/webp', 'cover.webp'), 'image');
    assert.equal(resolveCloudinaryResourceType('application/pdf', 'book.pdf'), 'raw');
    assert.equal(inferFileFormat('track.mp3', 'audio/mpeg'), 'mp3');
    assert.equal(buildCloudinaryPublicId('123_my song.mp3', 'video'), '123_my_song');
    assert.equal(buildCloudinaryPublicId('123_book.pdf', 'raw'), '123_book.pdf');
    assert.equal(validateCloudinaryFreePlanSize(5 * 1024 * 1024, 'image').ok, true);
    assert.equal(validateCloudinaryFreePlanSize(15 * 1024 * 1024, 'image').ok, false);

    const origEnv = {
      CLOUDINARY_CLOUD_NAME: process.env.CLOUDINARY_CLOUD_NAME,
      CLOUDINARY_API_KEY: process.env.CLOUDINARY_API_KEY,
      CLOUDINARY_API_SECRET: process.env.CLOUDINARY_API_SECRET,
    };
    try {
      process.env.CLOUDINARY_CLOUD_NAME = 'pamz-test-cloud';
      process.env.CLOUDINARY_API_KEY = '999888777666555';
      process.env.CLOUDINARY_API_SECRET = 'super_secret_must_never_leak_to_client';

      const summaryCld = getCloudinaryStatusSummary({
        cloudinaryObjectsCount: 4,
        localUploadsCount: 1,
        totalAssetBytes: 8192,
      });
      assert.equal(summaryCld.provider, 'cloudinary');
      assert.equal(summaryCld.cloudinaryConfigured, true);
      assert.equal(summaryCld.cloudName, 'pamz-test-cloud');

      const signedUpload = generateSignedCloudinaryUploadParams({
        filename: 'album_cover.jpg',
        mimeType: 'image/jpeg',
        folderHint: 'artwork',
      });
      assert.equal(signedUpload.cloudName, 'pamz-test-cloud');
      assert.equal(signedUpload.resourceType, 'image');
      assert.equal(signedUpload.type, 'authenticated');
      assert.ok(signedUpload.signature.length >= 20);
      assert.equal(JSON.stringify(signedUpload).includes('super_secret_must_never_leak_to_client'), false);

      const signedMediaUrl = getSignedCloudinaryDeliveryUrl({
        publicId: 'pamz/audio/test_track',
        resourceType: 'video',
        deliveryType: 'authenticated',
        format: 'mp3',
      });
      assert.ok(signedMediaUrl.startsWith('https://res.cloudinary.com/pamz-test-cloud/'));
      assert.ok(signedMediaUrl.includes('/s--'));
      assert.equal(signedMediaUrl.includes('super_secret_must_never_leak_to_client'), false);

      const signedPrivateDl = getSignedCloudinaryDeliveryUrl({
        publicId: 'pamz/documents/manual.pdf',
        resourceType: 'raw',
        deliveryType: 'authenticated',
        attachment: true,
      });
      assert.ok(signedPrivateDl.startsWith('https://api.cloudinary.com/v1_1/pamz-test-cloud/raw/download?'));
      assert.equal(signedPrivateDl.includes('super_secret_must_never_leak_to_client'), false);
    } finally {
      for (const [k, v] of Object.entries(origEnv)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
    console.log('✓ Case 22 passed: Cloudinary storage status, signed upload/delivery URLs, free-plan limits & secret isolation verified');

    // CASE 23: Complete End-to-End Admin Upload -> Draft Protection -> Publish -> User Playback -> Offline Download -> Refresh -> Admin Delete
    const fakeWav = Buffer.concat([
      Buffer.from('RIFF'),
      Buffer.from([0x2c, 0x00, 0x00, 0x00]),
      Buffer.from('WAVEfmt '),
      Buffer.from([0x10, 0x00, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x22, 0x56, 0x00, 0x00, 0x44, 0xac, 0x00, 0x00, 0x02, 0x00, 0x10, 0x00]),
      Buffer.from('data'),
      Buffer.from([0x08, 0x00, 0x00, 0x00, 0x00, 0x00, 0x01, 0x00, 0x02, 0x00, 0x03, 0x00]),
    ]);
    const fakePng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X5pQAAAAASUVORK5CYII=', 'base64');

    const audioUploadResp = await fetch(
      `${BASE_URL}/api/admin/upload-binary?filename=e2e_single.wav&mimeType=audio%2Fwav&folderHint=audio`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${editorToken}`, 'Content-Type': 'audio/wav' },
        body: fakeWav,
      }
    );
    assert.equal(audioUploadResp.status, 201, 'Case 23a: Editor binary upload succeeds');
    const audioAsset = ((await audioUploadResp.json()) as { asset: { id: string; storagePath: string; fileFormat: string } }).asset;
    assert.ok(audioAsset.id && audioAsset.storagePath);
    assert.equal(audioAsset.fileFormat, 'wav');

    const artUploadResp = await reqJson('/api/admin/upload', {
      method: 'POST',
      token: editorToken,
      body: { filename: 'e2e_cover.png', mimeType: 'image/png', folderHint: 'artwork', base64Data: fakePng.toString('base64') },
    });
    assert.equal(artUploadResp.status, 201, 'Case 23b: Artwork upload succeeds');
    const artAsset = artUploadResp.data.asset as { id: string; storagePath: string };

    // Before publishing, link as draft and verify normal user cannot fetch unpublished bytes
    const draftSongCreate = await reqJson('/api/admin/content/songs', {
      method: 'POST',
      token: editorToken,
      body: {
        id: 'song_e2e_cloudinary',
        title: 'E2E Cloudinary Flow Track',
        artistId: 'art_kato',
        artistName: 'Kato Ensemble',
        genre: 'Afro-Soul',
        durationSec: 120,
        streamUrl: audioAsset.storagePath,
        artworkUrl: artAsset.storagePath,
        downloadAllowed: true,
        status: 'draft',
      },
    });
    assert.equal(draftSongCreate.status, 200);

    const blockedDraftFetch = await fetch(`${BASE_URL}${audioAsset.storagePath}`, {
      headers: { Authorization: `Bearer ${newTokenA}` },
    });
    assert.equal(blockedDraftFetch.status, 403, 'Case 23c: Normal listener blocked from unpublished draft media bytes');

    // Publish song
    const pubSongResp = await reqJson('/api/admin/content/songs', {
      method: 'POST',
      token: editorToken,
      body: {
        id: 'song_e2e_cloudinary',
        title: 'E2E Cloudinary Flow Track',
        artistId: 'art_kato',
        artistName: 'Kato Ensemble',
        genre: 'Afro-Soul',
        durationSec: 120,
        streamUrl: audioAsset.storagePath,
        artworkUrl: artAsset.storagePath,
        downloadAllowed: true,
        status: 'published',
      },
    });
    assert.equal(pubSongResp.status, 200, 'Case 23d: Publishing song succeeds');
    assert.equal(pubSongResp.data.item.fileFormat, 'wav');

    // User catalog visibility & playback streaming
    const bootResp = await reqJson('/api/bootstrap', { token: newTokenA });
    assert.equal(bootResp.status, 200);
    assert.ok(
      bootResp.data.songs.some((s: { id: string }) => s.id === 'song_e2e_cloudinary'),
      'Case 23e: Published song visible in user bootstrap catalog'
    );

    const playStreamResp = await fetch(`${BASE_URL}${audioAsset.storagePath}`, {
      headers: { Authorization: `Bearer ${newTokenA}` },
    });
    assert.equal(playStreamResp.status, 200, 'Case 23f: Listener playback stream returns 200');
    const playedBytes = Buffer.from(await playStreamResp.arrayBuffer());
    assert.equal(playedBytes.length, fakeWav.length, 'Case 23g: Playback stream returns exact uploaded bytes');

    // User authorized offline download -> download bytes -> mark completed -> refresh signed token
    const e2eCreateDl = await reqJson('/api/user/downloads', {
      method: 'POST',
      token: newTokenA,
      body: {
        mediaId: 'song_e2e_cloudinary',
        mediaType: 'song',
        title: 'E2E Cloudinary Flow Track',
        subtitle: 'Kato Ensemble',
      },
    });
    assert.equal(e2eCreateDl.status, 201);
    const e2eDlId = e2eCreateDl.data.download.id as string;
    const e2eDlUrl = e2eCreateDl.data.download.fileUrl as string;

    const e2eFileFetch = await fetch(`${BASE_URL}${e2eDlUrl}`);
    assert.equal(e2eFileFetch.status, 200, 'Case 23h: Authorized offline download delivers 200');
    const dlBytes = Buffer.from(await e2eFileFetch.arrayBuffer());
    assert.equal(dlBytes.length, fakeWav.length);

    const e2eCompleteDl = await reqJson(`/api/user/downloads/${e2eDlId}`, {
      method: 'PATCH',
      token: newTokenA,
      body: { status: 'completed', progressPct: 100, sizeBytes: dlBytes.length },
    });
    assert.equal(e2eCompleteDl.status, 200, 'Case 23i: Server confirms verified download completion');

    const e2eRefreshDl = await reqJson(`/api/user/downloads/${e2eDlId}/refresh`, {
      method: 'POST',
      token: newTokenA,
    });
    assert.equal(e2eRefreshDl.status, 200, 'Case 23j: Download link refresh succeeds');

    // Admin deletes uploaded media assets
    const delAudioAsset = await reqJson(`/api/admin/media-assets/${audioAsset.id}`, {
      method: 'DELETE',
      token: superToken,
    });
    assert.equal(delAudioAsset.status, 200, 'Case 23k: Super admin can delete uploaded audio asset');
    const delArtAsset = await reqJson(`/api/admin/media-assets/${artAsset.id}`, {
      method: 'DELETE',
      token: superToken,
    });
    assert.equal(delArtAsset.status, 200);
    console.log('✓ Case 23 passed: Complete E2E admin upload, draft protection, publishing, playback, download, refresh & delete workflow verified');

    // CASE 24: CMS metric integrity, production 2FA preview withholding & cascade account deletion
    const tamperSongUpdate = await reqJson('/api/admin/content/songs', {
      method: 'POST',
      token: editorToken,
      body: {
        id: 'song_editor_test',
        title: 'Editor Curated Track (Remastered)',
        artistId: 'art_kato',
        artistName: 'Kato Ensemble',
        genre: 'Afro-Soul',
        durationSec: 25,
        streamUrl: '/api/media/audio/song_editor_test.wav',
        playCount: 999999,
        status: 'published',
      },
    });
    assert.equal(tamperSongUpdate.status, 200);
    assert.equal(tamperSongUpdate.data.item.playCount, 1, 'Case 24a: Server preserves real verified playCount during CMS metadata edit');

    // Restart with NODE_ENV=production to verify preview2faCode is strictly suppressed
    await stopApiServer(server);
    server = startApiServer(SESSION_SECRET, { NODE_ENV: 'production' });
    await waitForHealth();
    const prod2faLogin = await reqJson('/api/auth/login', {
      method: 'POST',
      body: { email: 'listenera@pamz.test', password: 'Password123!' },
    });
    assert.equal(prod2faLogin.status, 200);
    assert.equal(prod2faLogin.data.requires2fa, true);
    assert.equal('preview2faCode' in prod2faLogin.data, false, 'Case 24b: Production login never leaks preview2faCode');

    // Create personal album + listen history for User A, then test cascade account deletion
    const ownedAlbumForDel = await reqJson('/api/user/albums', {
      method: 'POST',
      token: newTokenA,
      body: {
        title: 'User A Ephemeral Album',
        artistName: 'Listener A',
        genre: 'Soul',
        releaseYear: 2026,
        isPublic: true,
        trackIds: ['song_editor_test'],
      },
    });
    assert.equal(ownedAlbumForDel.status, 201);
    const delAlbumId = ownedAlbumForDel.data.album.id as string;

    const delAccount = await reqJson('/api/auth/account', {
      method: 'DELETE',
      token: newTokenA,
    });
    assert.equal(delAccount.status, 200, 'Case 24c: Account deletion returns 200');

    const postDeleteLogin = await reqJson('/api/auth/login', {
      method: 'POST',
      body: { email: 'listenera@pamz.test', password: 'Password123!' },
    });
    assert.equal(postDeleteLogin.status, 401, 'Case 24d: Deleted user cannot log in');

    const bootAfterDel = await reqJson('/api/bootstrap', { token: userBToken });
    assert.equal(
      bootAfterDel.data.albums.some((a: { id: string }) => a.id === delAlbumId),
      false,
      'Case 24e: Deleted user public album cascaded cleanly'
    );
    console.log('✓ Case 24 passed: CMS counter integrity, production 2FA secrecy & cascade account deletion verified');

    // CASE 25: Production native node startup, CORS allowlist, /api 404 JSON guard & malformed JSON error handling
    await stopApiServer(server);
    const prodProc = spawn(process.execPath, ['server.ts'], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        NODE_ENV: 'production',
        PORT: String(TEST_PORT),
        PAMZ_DB_PATH: TEST_DB_PATH,
        PAMZ_UPLOADS_DIR: TEST_UPLOADS_DIR,
        PAMZ_API_ONLY: 'true',
        SESSION_SECRET: SESSION_SECRET,
        CORS_ORIGINS: 'https://pamz-frontend.pages.dev',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    server = prodProc;
    await waitForHealth();

    const prodHealth = await reqJson('/api/health');
    assert.equal(prodHealth.status, 200);
    assert.equal(prodHealth.data.mode, 'production', 'Case 25a: Native node server.ts boots in production mode');

    const apiMissing = await reqJson('/api/nonexistent-route');
    assert.equal(apiMissing.status, 404);
    assert.equal(apiMissing.data.error, 'API endpoint not found', 'Case 25b: Unknown /api/* returns 404 JSON');

    const badJsonResp = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"email": bad_json',
    });
    assert.equal(badJsonResp.status, 400, 'Case 25c: Malformed JSON returns 400 JSON error');

    const allowedCorsPreflight = await fetch(`${BASE_URL}/api/bootstrap`, {
      method: 'OPTIONS',
      headers: { Origin: 'https://pamz-frontend.pages.dev' },
    });
    assert.equal(allowedCorsPreflight.status, 204);
    assert.equal(
      allowedCorsPreflight.headers.get('access-control-allow-origin'),
      'https://pamz-frontend.pages.dev',
      'Case 25d: Allowed CORS origin receives ACAO header'
    );

    const blockedCorsPreflight = await fetch(`${BASE_URL}/api/bootstrap`, {
      method: 'OPTIONS',
      headers: { Origin: 'https://evil-attacker.example' },
    });
    assert.equal(blockedCorsPreflight.status, 403);
    assert.equal(
      blockedCorsPreflight.headers.get('access-control-allow-origin'),
      null,
      'Case 25e: Disallowed CORS origin is rejected with 403 and no ACAO'
    );
    console.log('✓ Case 25 passed: Native production node server.ts, CORS allowlist, /api 404 guard & malformed JSON handling verified');

    // CASE 26: Render Free Plan persistence flags, ephemeral upload guard & /api/admin/cloud-db/sync RBAC
    await stopApiServer(server);
    server = startApiServer(SESSION_SECRET, {
      NODE_ENV: 'production',
      REQUIRE_CLOUDINARY_MEDIA: 'true',
      PAMZ_CLOUDINARY_DB_SYNC: 'true',
    });
    await waitForHealth();

    const freePlanHealth = await reqJson('/api/health');
    assert.equal(freePlanHealth.status, 200);
    assert.equal(freePlanHealth.data.persistence.requireCloudinaryMedia, true);
    assert.equal(freePlanHealth.data.persistence.ephemeralDiskRisk, true, 'Case 26a: Health accurately flags ephemeral risk when Cloudinary is unset');

    // Editor trying local upload when REQUIRE_CLOUDINARY_MEDIA=true -> 503 (never writes to ephemeral disk)
    const blockedUpload = await reqJson('/api/admin/upload', {
      method: 'POST',
      token: editorToken,
      body: {
        filename: 'ephemeral_test.png',
        mimeType: 'image/png',
        base64Data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      },
    });
    assert.equal(blockedUpload.status, 503, 'Case 26b: Ephemeral disk upload blocked when REQUIRE_CLOUDINARY_MEDIA=true');

    // Normal/Editor user cannot call /api/admin/cloud-db/sync -> 403
    const syncNonAdmin = await reqJson('/api/admin/cloud-db/sync', {
      method: 'POST',
      token: editorToken,
    });
    assert.equal(syncNonAdmin.status, 403, 'Case 26c: Only Super Admin can trigger cloud DB sync');

    // Admin calling /api/admin/cloud-db/sync without Cloudinary keys -> 503 cleanly
    const syncAdminNoKeys = await reqJson('/api/admin/cloud-db/sync', {
      method: 'POST',
      token: superToken,
    });
    assert.equal(syncAdminNoKeys.status, 503, 'Case 26d: Cloud DB sync returns 503 cleanly when Cloudinary keys unset');
    console.log('✓ Case 26 passed: Render Free Plan persistence guards & /api/admin/cloud-db/sync RBAC verified');

    // CASE 27: Development loopback CORS convenience vs strict production CORS & ADMIN_BOOTSTRAP_EMAIL="disabled"
    const prodBlockedLocalhostCors = await fetch(`${BASE_URL}/api/health`, {
      method: 'OPTIONS',
      headers: { Origin: 'http://localhost:5173' },
    });
    assert.equal(prodBlockedLocalhostCors.status, 403, 'Case 27a: Production rejects unlisted localhost:5173 CORS preflight');
    assert.equal(prodBlockedLocalhostCors.headers.get('access-control-allow-origin'), null);

    await stopApiServer(server);
    server = startApiServer(SESSION_SECRET, {
      NODE_ENV: 'development',
      ADMIN_BOOTSTRAP_EMAIL: 'disabled',
    });
    await waitForHealth();

    const devAllowedLocalhostCors = await fetch(`${BASE_URL}/api/health`, {
      method: 'OPTIONS',
      headers: { Origin: 'http://localhost:5173' },
    });
    assert.equal(devAllowedLocalhostCors.status, 204, 'Case 27b: Development mode allows local loopback CORS origin');
    assert.equal(devAllowedLocalhostCors.headers.get('access-control-allow-origin'), 'http://localhost:5173');

    const devBlockedExternalCors = await fetch(`${BASE_URL}/api/health`, {
      method: 'OPTIONS',
      headers: { Origin: 'https://evil-attacker.example' },
    });
    assert.equal(devBlockedExternalCors.status, 403, 'Case 27c: Development mode still blocks non-loopback external origins');
    console.log('✓ Case 27 passed: Safe dev loopback CORS, strict prod CORS & ADMIN_BOOTSTRAP_EMAIL disable verified');

    // CASE 28: Reverse proxy HTTPS/HTTP CORS parity, RENDER_EXTERNAL_URL, Android/Windows WebView origins & bootstrap/firebase-sync reliability
    await stopApiServer(server);
    server = startApiServer(SESSION_SECRET, {
      NODE_ENV: 'production',
      RENDER_EXTERNAL_URL: 'https://pamz-music-library.onrender.com',
    });
    await waitForHealth();

    const proxyHostCors = await fetch(`${BASE_URL}/api/auth/firebase-sync`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://custom-proxy.example.com',
        'X-Forwarded-Host': 'custom-proxy.example.com',
        'X-Forwarded-Proto': 'http',
      },
    });
    assert.equal(proxyHostCors.status, 204, 'Case 28a: Same-host reverse proxy CORS succeeds even when proxy hop terminates TLS');
    assert.equal(proxyHostCors.headers.get('access-control-allow-origin'), 'https://custom-proxy.example.com');

    const renderExternalCors = await fetch(`${BASE_URL}/api/bootstrap?country=GLOBAL`, {
      method: 'OPTIONS',
      headers: { Origin: 'https://pamz-music-library.onrender.com' },
    });
    assert.equal(renderExternalCors.status, 204, 'Case 28b: RENDER_EXTERNAL_URL is automatically allowlisted');

    const capacitorCors = await fetch(`${BASE_URL}/api/bootstrap?country=GLOBAL`, {
      method: 'OPTIONS',
      headers: { Origin: 'capacitor://localhost' },
    });
    assert.equal(capacitorCors.status, 204, 'Case 28c: Android/Windows native WebView origin allowed');

    const globalBootResp = await fetch(`${BASE_URL}/api/bootstrap?country=GLOBAL`);
    assert.equal(globalBootResp.status, 200, 'Case 28d: /api/bootstrap?country=GLOBAL returns 200');
    assert.equal(globalBootResp.headers.get('cache-control'), 'no-store', 'Case 28e: /api/bootstrap sets Cache-Control: no-store');

    const badFirebaseSyncResp = await fetch(`${BASE_URL}/api/auth/firebase-sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer invalid.jwt.token',
      },
    });
    assert.equal(badFirebaseSyncResp.status, 401, 'Case 28f: /api/auth/firebase-sync cleanly rejects invalid token with 401 JSON');
    console.log('✓ Case 28 passed: Proxy CORS parity, RENDER_EXTERNAL_URL, WebView origins, /api/bootstrap & /api/auth/firebase-sync verified');

    console.log('\nALL 28 DATABASE, RBAC, CLOUDINARY STORAGE, E2E WORKFLOW, HYBRID SYNC & CONNECTIVITY TESTS PASSED.');
  } finally {
    await stopApiServer(server);
    fs.rmSync(TEST_DIR, { recursive: true, force: true });
  }
}

runTests().catch((err) => {
  console.error('SECURITY TEST FAILED:', err);
  process.exit(1);
});
