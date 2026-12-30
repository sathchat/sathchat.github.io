-- AI Music Software: libraries DJs choose to save (Supabase / Postgres). Run once in the Supabase SQL editor,
-- in the same project as Letterboxd Recs. It only adds things named mu_*; it doesn't touch the lb_* tables.
-- The page notices by itself that this has been run and switches saving on. To pause saving:
--   update mu_settings set open = false;
-- Privacy model:
--   * The page (public key) can't read or write any table. It can only call the functions below.
--   * Adding songs to, finishing or deleting an upload needs its private code. Only the code's hash is stored.
--   * No function returns anyone's songs. Only the site owner (service key or this editor) can read them.
-- One row of mu_songs is one song. "rows" is gzip; unpacked, it's 53 bytes per measure:
--   0-15 low, 16-31 mid, 32-47 high (16 slots each, 0-127), 48 vocals x 50 (255 = unknown),
--   49 phrase number (0 = unknown), 50-51 measure length in ms (big-endian),
--   52 energy (0-255, share of the song's peak; ignore it when meta.energy_from is null).
-- meta.odd = measures without 4 beats; meta.mid_phrases = phrases after the first that start mid-measure.

create table if not exists public.mu_settings (
  one boolean primary key default true check (one),
  open boolean not null default true,
  max_mb int not null default 350          -- stop saving here: the free plan's 500 MB is shared with Letterboxd Recs
);
insert into public.mu_settings default values on conflict do nothing;

create table if not exists public.mu_uploads (
  id           uuid primary key,
  dj           bigint generated always as identity,   -- each DJ is a number, never a name
  created_at   timestamptz not null default now(),
  consent      boolean not null check (consent),
  delete_hash  text not null check (delete_hash ~ '^[0-9a-f]{64}$'),
  library_key  text not null check (length(library_key) = 64),   -- same library uploaded twice gives the same key
  about        jsonb not null check (length(about::text) < 4000),
  finished     boolean not null default false         -- train only on finished uploads
);
create table if not exists public.mu_songs (
  upload_id uuid not null references public.mu_uploads(id) on delete cascade,
  n         int  not null check (n between 0 and 19999),
  meta      jsonb not null check (length(meta::text) < 12000),
  rows      bytea check (length(rows) < 80000),
  primary key (upload_id, n)
);
create table if not exists public.mu_sets (
  upload_id uuid not null references public.mu_uploads(id) on delete cascade,
  n         int  not null check (n between 0 and 999),
  dated     boolean not null default false,           -- the playlist's name had a date in it, so it's probably a real set
  songs     int[] not null check (cardinality(songs) between 2 and 5000),   -- mu_songs.n, in playlist order
  primary key (upload_id, n)
);
alter table public.mu_settings enable row level security;   -- no policies: the public key gets nothing directly
alter table public.mu_uploads  enable row level security;
alter table public.mu_songs    enable row level security;
alter table public.mu_sets     enable row level security;
revoke all on public.mu_settings, public.mu_uploads, public.mu_songs, public.mu_sets from anon, authenticated;

create or replace function public.mu_open() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select open and pg_total_relation_size('public.mu_songs') < max_mb * 1048576::bigint from mu_settings), false);
$$;

create or replace function public.mu_start(p_id uuid, p_delete_hash text, p_library_key text, p_about jsonb, p_consent boolean)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if p_consent is not true then raise exception 'no consent'; end if;
  if not mu_open() then raise exception 'saving is closed'; end if;
  delete from mu_uploads where not finished and created_at < now() - interval '1 day';   -- half-sent uploads
  if (select count(*) from mu_uploads where created_at > now() - interval '1 hour') >= 60 then raise exception 'busy, try later'; end if;
  insert into mu_uploads (id, consent, delete_hash, library_key, about) values (p_id, true, p_delete_hash, p_library_key, p_about);
end $$;

-- True if the code belongs to an upload that's still being sent.
create or replace function public.mu_check(p_id uuid, p_code text) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from mu_uploads where id = p_id and not finished
    and delete_hash = encode(sha256(convert_to(p_code, 'UTF8')), 'hex'));
$$;

-- Sending the same batch again is safe.
create or replace function public.mu_add(p_id uuid, p_code text, p_songs jsonb)
returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare k int;
begin
  if not mu_check(p_id, p_code) then raise exception 'unknown upload'; end if;
  if not mu_open() then raise exception 'saving is closed'; end if;
  if jsonb_typeof(p_songs) <> 'array' or jsonb_array_length(p_songs) > 100 then raise exception 'bad batch'; end if;
  insert into mu_songs (upload_id, n, meta, rows)
    select p_id, (e->>'n')::int, e - 'n' - 'rows', decode(e->>'rows', 'base64') from jsonb_array_elements(p_songs) e
    on conflict (upload_id, n) do nothing;
  get diagnostics k = row_count; return k;
end $$;

create or replace function public.mu_finish(p_id uuid, p_code text, p_sets jsonb)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not mu_check(p_id, p_code) then raise exception 'unknown upload'; end if;
  if jsonb_typeof(p_sets) <> 'array' or jsonb_array_length(p_sets) > 1000 then raise exception 'bad sets'; end if;
  insert into mu_sets (upload_id, n, dated, songs)
    select p_id, i - 1, coalesce((e->>'dated')::boolean, false), array(select x::int from jsonb_array_elements_text(e->'songs') with ordinality t(x, o) order by o)
    from jsonb_array_elements(p_sets) with ordinality s(e, i);
  update mu_uploads set finished = true where id = p_id;
end $$;

create or replace function public.mu_delete(p_id uuid, p_code text)
returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare k int;
begin
  delete from mu_uploads where id = p_id and delete_hash = encode(sha256(convert_to(p_code, 'UTF8')), 'hex');
  get diagnostics k = row_count; return k > 0;
end $$;

revoke all on function public.mu_open(), public.mu_check(uuid, text), public.mu_start(uuid, text, text, jsonb, boolean),
  public.mu_add(uuid, text, jsonb), public.mu_finish(uuid, text, jsonb), public.mu_delete(uuid, text) from public, anon, authenticated;
grant execute on function public.mu_open(), public.mu_start(uuid, text, text, jsonb, boolean),
  public.mu_add(uuid, text, jsonb), public.mu_finish(uuid, text, jsonb), public.mu_delete(uuid, text) to anon;

-- What's been saved so far (run this line any time):
--   select dj, created_at, about, (select count(*) from mu_songs s where s.upload_id = u.id) songs from mu_uploads u where finished order by dj;
