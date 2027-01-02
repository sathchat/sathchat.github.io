-- Letterboxd Recs: saved uploads (Supabase / Postgres). Run once in the Supabase SQL editor.
-- Privacy model:
--   * The page (anon key) can only INSERT an upload and call the functions below. It can never SELECT rows.
--   * lookup_profile() returns the saved summary (counts, leaders, the 12 picks) for a username. Never the film list.
--   * delete_upload() needs the private delete code shown to the uploader once; only its hash is stored.
--   * public_profiles() / public_network() list and return film lists ONLY for people whose latest upload ticked
--     "Show my network publicly". Everyone else's film lists are readable only with the service-role key (site owner).

create extension if not exists pgcrypto;   -- for gen_random_uuid() on older Postgres

create table if not exists public.lb_uploads (
  id            uuid primary key default gen_random_uuid(),
  username      text not null check (username ~ '^[a-z0-9_]{2,40}$'),
  created_at    timestamptz not null default now(),
  consent       boolean not null,                 -- the "save my data" box, as submitted
  delete_hash   text not null,                    -- sha256 of the private delete code
  films         jsonb not null,                   -- [{name, year, qid, rating, liked}]
  summary       jsonb not null,                   -- what lookup shows
  client        text                              -- page version, for debugging
);
create index if not exists lb_uploads_username on public.lb_uploads (username, created_at desc);

alter table public.lb_uploads enable row level security;
drop policy if exists "anon can insert consented uploads" on public.lb_uploads;
create policy "anon can insert consented uploads" on public.lb_uploads
  for insert to anon with check (consent and jsonb_array_length(films) <= 20000 and pg_column_size(films) < 3000000);
-- No select/update/delete policies for anon: those go through the functions.

create or replace function public.lookup_profile(p_username text)
returns table (uploaded_at timestamptz, uploads bigint, summary jsonb)
language sql security definer set search_path = public as $$
  select u.created_at, (select count(*) from lb_uploads where username = lower(p_username)), u.summary
  from lb_uploads u where u.username = lower(p_username)
  order by u.created_at desc limit 1;
$$;

create or replace function public.delete_upload(p_id uuid, p_code text)
returns boolean
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  -- built-in sha256(): on Supabase, pgcrypto's digest() lives in the extensions schema, outside this search_path
  delete from lb_uploads where id = p_id and delete_hash = encode(sha256(convert_to(p_code, 'UTF8')), 'hex');
  get diagnostics n = row_count;
  return n > 0;
end $$;

revoke all on function public.lookup_profile(text) from public;
revoke all on function public.delete_upload(uuid, text) from public;
grant execute on function public.lookup_profile(text) to anon;
grant execute on function public.delete_upload(uuid, text) to anon;

-- Public networks (added Dec 2026). A second, separate box: "Show my network publicly". Only the latest upload
-- per username counts, so re-uploading with the box unticked hides that person again.
alter table public.lb_uploads add column if not exists show_public boolean not null default false;

create or replace function public.public_profiles()
returns table (username text, uploaded_at timestamptz, films int)
language sql security definer set search_path = public as $$
  select l.username, l.created_at, jsonb_array_length(l.films)
  from (select distinct on (u.username) u.username, u.created_at, u.films, u.show_public
        from lb_uploads u order by u.username, u.created_at desc) l
  where l.show_public
  order by l.created_at desc limit 500;
$$;

-- One public person's film list ({name, year, qid, rating, liked}); null unless their latest upload opted in.
create or replace function public.public_network(p_username text)
returns jsonb
language sql security definer set search_path = public as $$
  select l.films from (select films, show_public from lb_uploads
                       where username = lower(p_username) order by created_at desc limit 1) l
  where l.show_public;
$$;

revoke all on function public.public_profiles() from public;
revoke all on function public.public_network(text) from public;
grant execute on function public.public_profiles() to anon;
grant execute on function public.public_network(text) to anon;

-- Watchlists (added Dec 21 2026): uploads may include watchlist films as {name, year, qid, watchlist: true}.
-- They're private training data: public networks never show them.
create or replace function public.public_network(p_username text)
returns jsonb
language sql security definer set search_path = public as $$
  select coalesce(jsonb_agg(e), '[]'::jsonb) from (
    select l.films from (select films, show_public from lb_uploads
                         where username = lower(p_username) order by created_at desc limit 1) l
    where l.show_public) t, jsonb_array_elements(t.films) e
  where coalesce((e->>'watchlist')::boolean, false) = false;
$$;

-- Counting uploads (added Dec 24 2026): the same export uploaded twice counts once. file_key fingerprints what was
-- watched and how it was rated, so the same file gives the same key even when the page has since improved its film
-- matching, or a different mix of boxes was ticked. Existing rows get theirs when this runs. Every row is kept,
-- because each has its own private delete link.
create or replace function public.lb_file_key(films jsonb)
returns text language sql immutable set search_path = pg_catalog as $$
  select md5(coalesce(string_agg(x, '|' order by x collate "C"), '')) from (
    select concat(e->>'name', '~', e->>'year', '~', e->>'rating') as x from jsonb_array_elements(films) e
    where coalesce(e->>'watchlist', 'false') <> 'true') t;
$$;
alter table public.lb_uploads add column if not exists file_key text generated always as (public.lb_file_key(films)) stored;

create or replace function public.lookup_profile(p_username text)
returns table (uploaded_at timestamptz, uploads bigint, summary jsonb)
language sql security definer set search_path = public as $$
  select u.created_at, (select count(distinct file_key) from lb_uploads where username = lower(p_username)), u.summary
  from lb_uploads u where u.username = lower(p_username)
  order by u.created_at desc limit 1;
$$;

-- Watch months (added Jan 2 2027): [{name, year, month: "YYYY-MM"}], the month each film was first watched, from the
-- diary. Used to hide someone's later films and test whether the picks would have found them. Private: it's a separate
-- column so that public_network(), which returns films, can't expose it. Keep it out of every public function.
-- The check refuses anything more exact than a month.
alter table public.lb_uploads add column if not exists watch_months jsonb
  constraint lb_watch_months_ok check (watch_months is null or (
    jsonb_typeof(watch_months) = 'array' and pg_column_size(watch_months) < 3000000
    and not jsonb_path_exists(watch_months, '$[*] ? (!(@.month like_regex "^[0-9]{4}-(0[1-9]|1[0-2])$"))')));
