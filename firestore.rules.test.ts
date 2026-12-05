/**
 * Firestore Security Rules Test Specification (Dirty Dozen Adversarial Suite)
 * Run against Firebase Emulator Suite when testing locally with @firebase/rules-unit-testing.
 */
export interface SecurityTestCase {
  id: string;
  name: string;
  collection: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  expected: 'PERMISSION_DENIED' | 'ALLOW';
  payload?: Record<string, unknown>;
}

export const DIRTY_DOZEN_TESTS: SecurityTestCase[] = [
  {
    id: 'DD-01',
    name: 'Reject self-promotion to admin on user create',
    collection: 'users/attackerUid',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { uid: 'attackerUid', email: 'attacker@example.com', displayName: 'Attacker', role: 'admin', status: 'active' },
  },
  {
    id: 'DD-02',
    name: 'Reject non-admin write to admin_users',
    collection: 'admin_users/attackerUid',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { uid: 'attackerUid', email: 'attacker@example.com', role: 'super_admin', status: 'active' },
  },
  {
    id: 'DD-03',
    name: 'Reject cross-user PII read on users',
    collection: 'users/victimUid',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-04',
    name: 'Reject unverified admin email spoof',
    collection: 'songs/song1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { id: 'song1', title: 'Spoof', status: 'published' },
  },
  {
    id: 'DD-05',
    name: 'Reject shadow field injection on user_profiles update',
    collection: 'user_profiles/uid123',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { displayName: 'New Name', ghostFlag: true },
  },
  {
    id: 'DD-06',
    name: 'Reject playlist_items pointing to foreign playlist',
    collection: 'playlist_items/item1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { id: 'item1', playlistId: 'victimPlaylist', userId: 'attackerUid', songId: 'song1', position: 1 },
  },
  {
    id: 'DD-07',
    name: 'Reject owner hijack on playlist update',
    collection: 'playlists/pl1',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { userId: 'victimUid', title: 'Hijacked' },
  },
  {
    id: 'DD-08',
    name: 'Reject forged client timestamp on download create',
    collection: 'downloads/dl1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { id: 'dl1', userId: 'uid123', mediaId: 'song1', createdAt: '2020-01-01T00:00:00Z' },
  },
  {
    id: 'DD-09',
    name: 'Reject oversized path ID (>128 chars)',
    collection: `songs/${'a'.repeat(200)}`,
    operation: 'get',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-10',
    name: 'Reject oversized title string in playlist',
    collection: 'playlists/pl1',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { id: 'pl1', userId: 'uid123', title: 'x'.repeat(2000), isPublic: false },
  },
  {
    id: 'DD-11',
    name: 'Reject user update on resolved report',
    collection: 'reports/rep1',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { details: 'Tampered after resolution', status: 'open' },
  },
  {
    id: 'DD-12',
    name: 'Reject unfiltered list query on downloads',
    collection: 'downloads',
    operation: 'list',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'RBAC-01',
    name: 'Reject editor attempting to modify Super Admin permissions or app_settings',
    collection: 'app_settings/global',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { guestBrowsingEnabled: false, downloadsEnabled: false, maintenanceMode: true },
  },
  {
    id: 'RBAC-02',
    name: 'Reject moderator attempting to modify user_roles or promote self',
    collection: 'user_roles/role_admin',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { roleId: 'role_admin', name: 'Hijacked', permissionKeys: ['*'] },
  },
  {
    id: 'RBAC-03',
    name: 'Reject normal user publishing catalog song',
    collection: 'songs/unofficial_song',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { id: 'unofficial_song', title: 'Unauthorized', status: 'published' },
  },
  {
    id: 'RBAC-04',
    name: 'Reject reading draft/unpublished song as normal user',
    collection: 'songs/draft_song',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'RBAC-05',
    name: 'Reject reading pending or unpublished media record as normal user',
    collection: 'movies/unpublished_movie',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'RBAC-06',
    name: 'Reject non-editor write to media_assets storage metadata registry',
    collection: 'media_assets/asset_spoof',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: {
      id: 'asset_spoof',
      storagePath: '/api/media/object/asset_spoof',
      storageProvider: 'r2',
      storageKey: 'audio/spoof.mp3',
      mimeType: 'audio/mpeg',
      sizeBytes: 1024,
      uploadedBy: 'attackerUid',
      status: 'active',
    },
  },
];
