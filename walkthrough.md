# PAMZ MUSIC & LIBRARY — Final Production Readiness & Security Audit Walkthrough

# Security Summary

Across the Express backend, Cloudinary storage integration, Firestore security rules, and React PWA frontend, we completed a production readiness and security hardening pass covering authentication, media delivery, role-based access control, and user privacy:

- **Authentication, Two-Factor Code Secrecy & Lockout**: Dispatches 6-digit two-factor verification and password-recovery codes via `RESEND_API_KEY` when configured, withholds `preview2faCode` whenever `NODE_ENV === 'production'` or email delivery is active (`server.ts`), never exposes recovery tokens on `/api/auth/recover`, and enforces 5-attempt brute-force lockouts on `/api/auth/reset` and `/api/auth/verify-2fa`.
- **Upload Allowlisting, Media URL Validation & Server Metric Integrity**: Restricts `/api/admin/upload`, `/api/admin/upload-binary`, `/api/admin/upload-jobs`, `/api/admin/storage/sign-upload`, and `/api/user/avatar` to safe image, audio, video, document (`pdf`, `epub`, `txt`), and caption (`vtt`) formats—blocking `.html`, `.svg`, and active payloads. Validates media URLs across CMS collections, UI Designer, playlists, albums, avatars, and `SafeImage.tsx`, and preserves verified server-side analytics counters (`playCount`, `viewCount`, `impressions`, `clicks`, `monthlyListeners`) across CMS edits.
- **Role-Based Access Control & Unpublished Media Isolation**: Enforces backend role verification (`admin`, `editor`, `moderator`, `user`) across all CMS, user administration, backup, and storage endpoints, and blocks public streaming of draft/pending/private assets, captions, and unreferenced `/uploads/` files.
- **Cloudinary Credential Boundary**: Keeps `CLOUDINARY_API_SECRET` strictly server-side in `server/cloudinaryStorage.ts` and `server.ts`, issuing short-lived signed upload signatures and authenticated delivery/download URLs without embedding secrets in client bundles.
- **Cascade Account Deletion & Consent Controls**: Extended `DELETE /api/auth/account` (`server.ts`) and `handleDeleteAccount` (`src/App.tsx`, `src/services/offlineStorage.ts`) to purge user accounts, sessions, avatar files, owned albums, watch/listening/reading history, playlists, notifications, sync queues, encrypted admin vaults, and offline media caches; added persistent GDPR/CCPA personalized-ad opt-out and in-app Privacy Policy, Terms of Service, and Copyright/Takedown notices.
- **Browser Security Headers & Database Rules Parity**: Sets `X-Content-Type-Options: nosniff` and `Referrer-Policy: strict-origin-when-cross-origin` across API responses while keeping iframe preview functional, and maintains `firestore.rules` schema validation and owner/staff boundaries.

## PoC Verification

All security and persistence controls were verified against the live API endpoints, Firestore rule linter, and automated regression suite (`tests/database-security.test.ts` — Cases 1–24):

1. **Disallowed Upload Rejection (`server.ts` -> `/api/admin/upload`, `/api/admin/upload-binary`, `/api/admin/storage/sign-upload`)**:
   - Submitting `.html` (`text/html`) or `.svg` (`image/svg+xml`) returns HTTP `400`, preventing active browser payloads from entering `/uploads` or Cloudinary.
2. **Unsafe Media URL Rejection (`server.ts` + `src/components/SafeImage.tsx`)**:
   - Submitting `javascript:alert(1)` in `streamUrl` on `/api/admin/content/songs` or `coverUrl` on `/api/user/playlists` returns HTTP `400`.
3. **2FA Secret Withholding & Recovery Lockout (`server.ts` -> `/api/auth/login`, `/api/auth/recover`, `/api/auth/reset`)**:
   - In `NODE_ENV=production`, `/api/auth/login` with 2FA enabled returns `{ requires2fa: true, challengeToken }` with no `preview2faCode`.
   - `/api/auth/recover` omits reset codes from responses, and 5 failed `/api/auth/reset` attempts lock the challenge with HTTP `429`.
4. **CMS Counter Preservation & Cascade Deletion (`server.ts`, `src/App.tsx`, `src/services/offlineStorage.ts`)**:
   - Updating song metadata via `POST /api/admin/content/songs` preserves verified `playCount` (`1`) even if a modified `playCount` is submitted.
   - `DELETE /api/auth/account` removes user records, owned albums, watch/listening/reading history, notifications, sync operations, and avatars, returning HTTP `401` on subsequent sign-in attempts.
5. **Unpublished Asset & Signed Download Controls (`server.ts`)**:
   - Anonymous/user requests to draft audio, draft `.vtt` captions, or unreferenced `/uploads/` files return `401`/`403`.
   - Expired HMAC `dlToken` requests return `401` `{ code: 'DOWNLOAD_LINK_EXPIRED' }` and recover cleanly via `POST /api/user/downloads/:id/refresh`.
6. **Cloudinary Signed Helper & Local Fallback Verification (`server/cloudinaryStorage.ts`)**:
   - When Cloudinary env vars are unset in preview, `/api/admin/storage/status` reports `provider: 'local'` and uploads succeed locally; with test Cloudinary credentials set in-process, signed upload parameters and delivery URLs generate cleanly without exposing `CLOUDINARY_API_SECRET`.
