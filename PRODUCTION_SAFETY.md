# PAMZ MUSIC & LIBRARY — production safety notes

## Existing features and catalogue

The application continues to use its existing music, lyrics, video, movie, series, books, CMS, downloads, player, Firebase and Cloudinary features. The checked-in `data/pamz_db.seed.json` is a privacy-safe catalogue seed: it keeps catalogue and app configuration records but contains no user accounts, personal profiles, sessions, password-reset tokens, two-factor challenges or personal activity records.

At first startup, the server creates `data/pamz_db.json` from this seed. The runtime database is ignored by Git and must live on persistent storage in production.

## Required production environment

Configure these values in the hosting provider's private environment/secret settings. Do not commit a real `.env` file or paste secrets into source code.

- `SESSION_SECRET`: a stable, high-entropy random secret. Keep the same value across deployments and restarts. Changing it invalidates existing signed sessions and download links.
- `PAMZ_DB_PATH`: absolute path to `pamz_db.json` on a persistent mounted disk/volume.
- `PAMZ_UPLOADS_DIR`: persistent upload path if local uploads are used.
- `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`: server-side Cloudinary credentials only. Never expose the API secret to browser code.

Example paths are shown in `.env.example`; the host must actually provide a persistent volume at those paths. A path alone does not create persistence.

## Important data migration note

The previous checked-in runtime database contained personal account/profile information and has been removed from this repair branch. Existing users should sign in again through the configured authentication provider. Before deploying this branch over a live installation, preserve the live runtime database and upload storage in a secure backup, then configure `PAMZ_DB_PATH` to point to that persistent database. Do not overwrite a live database with the catalogue seed.

## Offline storage

IndexedDB write and delete failures are now surfaced to callers and logged instead of being silently treated as success. Browser storage can still be unavailable or quota-limited; the UI should present the resulting error and allow the user to retry or free space.
