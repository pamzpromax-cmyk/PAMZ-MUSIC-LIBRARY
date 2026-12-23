# Supabase snapshot persistence (staged)

This branch adds an optional server-only Supabase PostgreSQL snapshot store. It does not change Firebase Authentication or Cloudinary media storage.

## Required server environment variables

- `SUPABASE_URL`: the Supabase project URL.
- `SUPABASE_SERVICE_ROLE_KEY`: the service-role secret for that same project. Store it only in the backend host's secret environment settings. Never use a publishable/anon key here and never expose this value as a Vite variable.

## Enable only after migration review

1. Review `supabase/migrations/202612230001_pamz_app_state.sql`.
2. Apply it manually in the intended Supabase project's SQL Editor.
3. Add both server environment variables to the backend host.
4. Redeploy this branch and check `/api/health` for `persistence.supabaseDbSync: true`.
5. Confirm a successful sync timestamp before treating Supabase as the primary persistent snapshot.

The server attempts Supabase restore first only when its local JSON database file is absent. If no Supabase snapshot exists, it falls back to the existing Cloudinary snapshot restore. Writes continue to the local JSON file and are asynchronously mirrored to configured Supabase and Cloudinary stores.

## Important architecture note

This is a safe persistence bridge, not a normalized relational migration of each application collection. The complete application snapshot is stored in one protected JSONB row. A future migration can split high-volume collections into relational tables after the live data model and traffic patterns are reviewed.

The migration has not been applied to any Supabase project by this branch.
