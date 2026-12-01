-- =====================================================================
--  humm.. · DELETE ALL USER DATA (accounts, couples, songs, notes,
--  playlists, favourites, history, chat, notification subscriptions).
--  This cannot be undone.
--  1) Supabase → Storage → songs → select everything → Delete (song files)
--  2) Supabase → SQL Editor → paste this → Run
-- =====================================================================
do $$
declare t text;
begin
  foreach t in array array['auth_handoff','chat','plays','favorites','couple_state','playlist_songs','playlists','notes','songs','push_subscriptions','couples','profiles'] loop
    if to_regclass('public.' || t) is not null then execute format('truncate table public.%I cascade', t); end if;
  end loop;
  delete from auth.users;
end $$;
