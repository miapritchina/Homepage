-- Toile: saved bodies and garments.
-- Run this once in the Supabase SQL editor of the project named in config.js.
-- Every row belongs to the signed-in user who wrote it, and row level security
-- keeps it readable and writable by that user only. Body measurements are
-- personal data, so there is deliberately no public or shared access.

create table if not exists public.mannequins (
  id         uuid primary key,
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name       text not null,
  data       jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.garments (
  id         uuid primary key,
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name       text not null,
  data       jsonb not null,
  updated_at timestamptz not null default now()
);

create index if not exists mannequins_user_idx on public.mannequins (user_id);
create index if not exists garments_user_idx on public.garments (user_id);

alter table public.mannequins enable row level security;
alter table public.garments enable row level security;

drop policy if exists "own mannequins" on public.mannequins;
create policy "own mannequins" on public.mannequins
  for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "own garments" on public.garments;
create policy "own garments" on public.garments
  for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
