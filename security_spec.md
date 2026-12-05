# PAMZ MUSIC & LIBRARY — Security Specification

## 1. Data Invariants
1. **Zero Self-Promotion**: Users cannot assign `role: 'admin'` or create documents in `admin_users`, `user_roles`, or `permissions`. Only a verified bootstrapped admin or existing active admin can manage RBAC records.
2. **PII Isolation**: User emails and private account metadata in `users`, `user_profiles`, and `admin_users` are readable only by the document owner (`request.auth.uid == userId`) or a verified admin. No blanket `isSignedIn()` reads are allowed.
3. **Immutable Ownership & Timestamps**: Every user-owned document (`playlists`, `playlist_items`, `downloads`, `favorites`, `watch_history`, `listening_history`, `reading_progress`, `notifications`, `reports`) enforces `userId == request.auth.uid` on creation, locks `userId` and `createdAt` against mutation on update, and validates server timestamps via `request.time`.
4. **Parent Verification**: `playlist_items` creation verifies that the parent `/playlists/{playlistId}` exists and belongs to `request.auth.uid`.
5. **Terminal State Locking**: `reports` reaching `'resolved'` or `'dismissed'` and `audit_logs` cannot be modified by standard users.
6. **Strict Catalog & Media Object Access**: Public catalog collections (`songs`, `albums`, `artists`, `movies`, `series`, `seasons`, `episodes`, `books`, `audiobooks`, `podcasts`, `podcast_episodes`, `banners`, `app_pages`, `ui_configuration`, `app_settings`, `advertisements`, `movie_categories`, `content_rights`) expose only `status == 'published'` to non-admins (keeping `draft`, `pending`, `unpublished`, `scheduled`, and `archived` private to staff) and restrict all mutations to verified admins/editors; `media_assets` and object storage metadata (`storageProvider`, `storageKey`, `fileFormat`, `bucketName`) are restricted to authorized editors/admins.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Self-Admin Escalation**: `POST /users/uid123` with `{ role: 'admin', status: 'active' }`. Expected: `PERMISSION_DENIED`.
2. **Admin Registry Injection**: `POST /admin_users/uid123` by non-admin user. Expected: `PERMISSION_DENIED`.
3. **Cross-User PII Read**: `GET /users/victimUid` by `attackerUid`. Expected: `PERMISSION_DENIED`.
4. **Unverified Email Spoof**: Request with `email: 'pamzpromax@gmail.com'`, `email_verified: false`. Expected: `PERMISSION_DENIED`.
5. **Shadow Field Injection on Profile**: `PATCH /user_profiles/uid123` adding `{ isVerifiedAdmin: true }`. Expected: `PERMISSION_DENIED`.
6. **Orphan Playlist Item**: `POST /playlist_items/item1` referencing a non-existent or foreign `playlistId`. Expected: `PERMISSION_DENIED`.
7. **Owner Hijack on Update**: `PATCH /playlists/pl1` changing `userId` to another UID. Expected: `PERMISSION_DENIED`.
8. **Timestamp Forgery**: `POST /downloads/dl1` with `createdAt` set to a past client timestamp instead of server `request.time`. Expected: `PERMISSION_DENIED`.
9. **Path ID Poisoning**: `GET /songs/<1500-char-junk-id>`. Expected: `PERMISSION_DENIED`.
10. **Denial-of-Wallet Oversized String**: `POST /playlists/pl1` with 50KB `title` string. Expected: `PERMISSION_DENIED`.
11. **Terminal Report Tampering**: User updating `/reports/rep1` after `status == 'resolved'`. Expected: `PERMISSION_DENIED`.
12. **Blanket List Scraping**: Unfiltered `LIST /user_profiles` or `LIST /downloads` by non-admin. Expected: `PERMISSION_DENIED`.
