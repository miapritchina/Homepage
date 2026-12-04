-- Calico: saved bodies and garments, without sign-in.
-- Run this once in the Supabase SQL editor of the project named in config.js.
--
-- There are no user accounts. Each browser makes a long random "library" key
-- (a UUID, 122 random bits) and passes it with every call. The table itself is
-- closed to the public API: row level security is on with no policies, so the
-- only way in is through the three functions below, and each of them only ever
-- touches rows of the library key it is given. Knowing the project's public
-- anon key is therefore not enough to read anyone's measurements; the library
-- key is the secret, and the app's "library link" is how it is shared.

create table if not exists public.toile_items (
  library    uuid not null,
  id         uuid not null,
  kind       text not null check (kind in ('mannequin', 'garment')),
  name       text not null check (char_length(name) between 1 and 80),
  data       jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (library, id)
);

alter table public.toile_items enable row level security;
revoke all on table public.toile_items from anon, authenticated;

create or replace function public.toile_list(p_library uuid)
returns table (id uuid, kind text, name text, data jsonb, updated_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  select i.id, i.kind, i.name, i.data, i.updated_at
  from public.toile_items i
  where i.library = p_library;
$$;

create or replace function public.toile_save(
  p_library uuid, p_id uuid, p_kind text, p_name text, p_data jsonb, p_updated_at timestamptz
) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if p_library is null or p_id is null then
    raise exception 'library and id are required';
  end if;
  if pg_column_size(p_data) > 1500000 then
    raise exception 'that item is too large to save';
  end if;
  if not exists (select 1 from public.toile_items where library = p_library and id = p_id)
     and (select count(*) from public.toile_items where library = p_library) >= 500 then
    raise exception 'this library is full (500 items)';
  end if;
  insert into public.toile_items (library, id, kind, name, data, updated_at)
  values (p_library, p_id, p_kind, p_name, p_data, least(coalesce(p_updated_at, now()), now()))
  on conflict (library, id) do update
    set kind = excluded.kind, name = excluded.name, data = excluded.data, updated_at = excluded.updated_at;
end;
$$;

create or replace function public.toile_delete(p_library uuid, p_id uuid)
returns void
language sql security definer set search_path = ''
as $$
  delete from public.toile_items where library = p_library and id = p_id;
$$;

revoke execute on function public.toile_list(uuid) from public;
revoke execute on function public.toile_save(uuid, uuid, text, text, jsonb, timestamptz) from public;
revoke execute on function public.toile_delete(uuid, uuid) from public;
grant execute on function public.toile_list(uuid) to anon;
grant execute on function public.toile_save(uuid, uuid, text, text, jsonb, timestamptz) to anon;
grant execute on function public.toile_delete(uuid, uuid) to anon;
