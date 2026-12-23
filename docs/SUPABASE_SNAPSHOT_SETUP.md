# Supabase snapshot persistence (staged)

This branch adds an optional server-only Supabase PostgreSQL snapshot store. It does not change Firebase Authentication or Cloudinary media storage.

## Required server environment variables

- `SUPABASE_URL`: the Supabase project URL.
- `SUPABASE_SERVICE_ROLE_KEY`: the service-role secret for that same project. Store it only in the backend host's secret environment settings. Never use a publishable/anon key here and never expose this value as a Vite variable.

## Current setup status

The protected `public.pamz_app_state` table has been created in the connected PAMZ Supabase project and Row Level Security is enabled. No application snapshot data has been copied into it yet.

## Enable the backend

1. Add both server environment variables to the Render service: `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`.
2. Keep the service-role key as a secret. Do not place it in frontend/Vite variables or GitHub files.
3. Deploy this feature branch to a staging service first, or wait until the pull request is reviewed and merged.
4. Check `/api/health` for `persistence.supabaseDbSync: true` and a non-null `lastSupabaseSyncAt`.
5. Confirm a successful restore/write cycle before treating Supabase as the active snapshot store.

The server attempts Supabase restore first only when its local JSON database file is absent. If no Supabase snapshot exists, it falls back to the existing Cloudinary snapshot restore. Writes continue to the local JSON file and are asynchronously mirrored to configured Supabase and Cloudinary stores.

## Important architecture note

This is a safe persistence bridge, not a normalized relational migration of each application collection. The complete application snapshot is stored in one protected JSONB row. A future migration can split high-volume collections into relational tables after the live data model and traffic patterns are reviewed.

The migration has not been applied to any Supabase project by this branch.
