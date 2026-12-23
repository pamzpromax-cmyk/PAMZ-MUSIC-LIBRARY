-- PAMZ Music & Library: protected PostgreSQL snapshot store.
-- Apply manually in the Supabase SQL Editor after reviewing this migration.
-- The backend uses the service-role key only; browser clients receive no table access.

create table if not exists public.pamz_app_state (
  id text primary key check (id = 'primary'),
  payload jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.pamz_app_state enable row level security;

revoke all on table public.pamz_app_state from anon, authenticated;
grant all on table public.pamz_app_state to service_role;

comment on table public.pamz_app_state is
  'Private server-side snapshot for PAMZ Music & Library. Contains account/session and application data; never expose to browser clients.';
