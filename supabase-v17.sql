-- =====================================================================
--  humm.. · update for v17 (favourites, play history, live chat,
--  saved "listen online" queue, storage meter, notifications)
--  Supabase → SQL Editor → New query → paste this whole file → Run.
--  Safe to run more than once.
-- =====================================================================

-- ---------- favourites: each of you can love a song (library songs and online songs) ----------
create table if not exists public.favorites (
  id         uuid primary key default gen_random_uuid(),
  couple_id  uuid not null references public.couples(id) on delete cascade,
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  ref        text not null check (char_length(ref) between 1 and 200),   -- 'song:<id>' or an online song id
  item       jsonb,                                                      -- title / artist / picture for online songs
  created_at timestamptz not null default now()
);
create unique index if not exists favorites_one_each on public.favorites(user_id, ref);
create index if not exists favorites_by_couple on public.favorites(couple_id, created_at desc);
alter table public.favorites enable row level security;
alter table public.favorites replica identity full;
drop policy if exists "favorites: read ours"   on public.favorites;
drop policy if exists "favorites: add mine"    on public.favorites;
drop policy if exists "favorites: change mine" on public.favorites;
drop policy if exists "favorites: remove mine" on public.favorites;
create policy "favorites: read ours"   on public.favorites for select to authenticated using (couple_id = public.my_couple());
create policy "favorites: add mine"    on public.favorites for insert to authenticated with check (couple_id = public.my_couple() and user_id = auth.uid());
create policy "favorites: change mine" on public.favorites for update to authenticated using (user_id = auth.uid()) with check (couple_id = public.my_couple() and user_id = auth.uid());
create policy "favorites: remove mine" on public.favorites for delete to authenticated using (user_id = auth.uid());

-- ---------- play history: what each of you played, and time spent together ----------
create table if not exists public.plays (
  id         uuid primary key default gen_random_uuid(),
  couple_id  uuid not null references public.couples(id) on delete cascade,
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  ref        text not null check (char_length(ref) between 1 and 200),
  item       jsonb,
  together   boolean not null default false,
  mins       integer check (mins between 0 and 1440),
  created_at timestamptz not null default now()
);
create index if not exists plays_by_couple on public.plays(couple_id, created_at desc);
alter table public.plays enable row level security;
drop policy if exists "plays: read ours"   on public.plays;
drop policy if exists "plays: add mine"    on public.plays;
drop policy if exists "plays: remove mine" on public.plays;
create policy "plays: read ours"   on public.plays for select to authenticated using (couple_id = public.my_couple());
create policy "plays: add mine"    on public.plays for insert to authenticated with check (couple_id = public.my_couple() and user_id = auth.uid());
create policy "plays: remove mine" on public.plays for delete to authenticated using (user_id = auth.uid());

-- ---------- chat while you listen online ----------
create table if not exists public.chat (
  id         uuid primary key default gen_random_uuid(),
  couple_id  uuid not null references public.couples(id) on delete cascade,
  author     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  body       text not null check (char_length(body) between 1 and 500),
  ref        text check (char_length(ref) <= 200),        -- the song that was playing
  created_at timestamptz not null default now()
);
create index if not exists chat_by_couple on public.chat(couple_id, created_at desc);
alter table public.chat enable row level security;
drop policy if exists "chat: read ours"   on public.chat;
drop policy if exists "chat: add mine"    on public.chat;
drop policy if exists "chat: remove mine" on public.chat;
create policy "chat: read ours"   on public.chat for select to authenticated using (couple_id = public.my_couple());
create policy "chat: add mine"    on public.chat for insert to authenticated with check (couple_id = public.my_couple() and author = auth.uid());
create policy "chat: remove mine" on public.chat for delete to authenticated using (author = auth.uid());

-- ---------- the shared "listen online" queue, kept so it's there next time ----------
create table if not exists public.couple_state (
  couple_id  uuid primary key references public.couples(id) on delete cascade,
  ytt        jsonb,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table public.couple_state enable row level security;
drop policy if exists "state: read ours"   on public.couple_state;
drop policy if exists "state: add ours"    on public.couple_state;
drop policy if exists "state: change ours" on public.couple_state;
create policy "state: read ours"   on public.couple_state for select to authenticated using (couple_id = public.my_couple());
create policy "state: add ours"    on public.couple_state for insert to authenticated with check (couple_id = public.my_couple());
create policy "state: change ours" on public.couple_state for update to authenticated using (couple_id = public.my_couple()) with check (couple_id = public.my_couple());

-- ---------- notifications: let the app find your person's phones without a secret server key ----------
create or replace function public.my_partner() returns uuid
language sql stable security definer set search_path = public as $$
  select case when a = auth.uid() then b else a end from public.couples where a = auth.uid() or b = auth.uid() limit 1
$$;
create or replace function public.get_partner_push() returns table(endpoint text, sub jsonb)
language sql stable security definer set search_path = public as $$
  select p.endpoint, p.sub from public.push_subscriptions p where p.owner = public.my_partner() and public.my_partner() is not null
$$;
create or replace function public.drop_partner_push(p_endpoint text) returns void
language sql security definer set search_path = public as $$
  delete from public.push_subscriptions where endpoint = p_endpoint and owner = public.my_partner()
$$;
revoke all on function public.my_partner()              from public, anon;
revoke all on function public.get_partner_push()        from public, anon;
revoke all on function public.drop_partner_push(text)   from public, anon;
grant execute on function public.my_partner()            to authenticated;
grant execute on function public.get_partner_push()      to authenticated;
grant execute on function public.drop_partner_push(text) to authenticated;

-- ---------- storage meter: how much of the free 1 GB the song files use ----------
create or replace function public.storage_used() returns bigint
language sql stable security definer set search_path = public, storage as $$
  select coalesce(sum((metadata->>'size')::bigint), 0)::bigint from storage.objects where bucket_id = 'songs'
$$;
revoke all on function public.storage_used() from public, anon;
grant execute on function public.storage_used() to authenticated;

-- ---------- live updates for the new tables ----------
do $$ begin
  begin alter publication supabase_realtime add table public.favorites; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.plays;     exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.chat;      exception when duplicate_object then null; end;
end $$;

notify pgrst, 'reload schema';
