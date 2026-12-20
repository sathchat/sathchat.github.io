-- Letterboxd Recs: saved uploads (Supabase / Postgres). Run once in the Supabase SQL editor.
-- Privacy model:
--   * The page (anon key) can only INSERT an upload and call the two functions below. It can never SELECT rows.
--   * lookup_profile() returns the saved summary (counts, leaders, the 12 picks) for a username. Never the film list.
--   * delete_upload() needs the private delete code shown to the uploader once; only its hash is stored.
--   * The full film lists (training data) are readable only with the service-role key, i.e. by the site owner.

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
