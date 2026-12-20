-- Allow the two mobile access types for developer playtest campaigns.
-- The RPC allowlists and this table check must remain in sync.

alter table public.community_playtests
  drop constraint if exists community_playtests_access_type_check;

alter table public.community_playtests
  add constraint community_playtests_access_type_check
  check (access_type = any (array[
    'steam_demo'::text,
    'steam_game'::text,
    'browser_game'::text,
    'download_build'::text,
    'android_game'::text,
    'ios_game'::text,
    'other'::text
  ]));
