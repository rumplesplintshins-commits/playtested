-- Optimize tester discovery visibility checks by caching Steam identity
-- on the small listing_controls table.

alter table public.listing_controls add column if not exists steam_app_id text;

create or replace function public.sync_listing_control_steam_app_id()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  new.steam_app_id := case
    when new.game_kind = 'submission' then (select nullif(btrim(s.steam_app_id), '') from public.game_submissions s where s.id = new.source_id)
    when new.game_kind = 'imported' then (select nullif(btrim(i.steam_app_id), '') from public.imported_games i where i.id = new.source_id)
    else null
  end;
  return new;
end;
$$;

drop trigger if exists listing_controls_sync_steam_app_id on public.listing_controls;
create trigger listing_controls_sync_steam_app_id
before insert or update of game_kind, source_id on public.listing_controls
for each row execute function public.sync_listing_control_steam_app_id();

update public.listing_controls l
set steam_app_id = case
  when l.game_kind = 'submission' then (select nullif(btrim(s.steam_app_id), '') from public.game_submissions s where s.id = l.source_id)
  when l.game_kind = 'imported' then (select nullif(btrim(i.steam_app_id), '') from public.imported_games i where i.id = l.source_id)
  else null
end
where l.steam_app_id is distinct from case
  when l.game_kind = 'submission' then (select nullif(btrim(s.steam_app_id), '') from public.game_submissions s where s.id = l.source_id)
  when l.game_kind = 'imported' then (select nullif(btrim(i.steam_app_id), '') from public.imported_games i where i.id = l.source_id)
  else null
end;

create index if not exists listing_controls_active_source_idx on public.listing_controls (source_id, game_kind) where archived or is_admin_test;
create index if not exists listing_controls_active_steam_app_idx on public.listing_controls (steam_app_id) where archived or is_admin_test;

create or replace function public.m26_listing_hidden(p_id uuid, p_include_tests boolean default true)
returns boolean language sql stable security definer set search_path = ''
as $function$
with targets as (
  select p_id as id
  union select c.submission_id from public.community_playtests c where c.id = p_id
  union select c.approved_game_id from public.community_playtests c where c.id = p_id
  union select c.imported_game_id from public.community_playtests c where c.id = p_id
),
target_steam as (
  select nullif(btrim(s.steam_app_id), '') as steam_app_id from public.game_submissions s where s.id in (select id from targets)
  union
  select nullif(btrim(i.steam_app_id), '') from public.imported_games i where i.id in (select id from targets)
)
select exists (
  select 1 from public.listing_controls l
  where (l.archived or (p_include_tests and l.is_admin_test))
    and (l.source_id in (select id from targets)
      or (l.steam_app_id is not null and l.steam_app_id in (select steam_app_id from target_steam)))
);
$function$;


-- Avoid a full-table existence scan on every approved-game visibility check.
-- m26_listing_hidden already handles the empty-controls case and uses the
-- targeted visibility indexes, so the global NOT EXISTS guard was redundant.
create or replace function public.beta_fixture_hidden(p_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select coalesce(
    p_id is not null
    and (
      public._m26_legacy_fixture_hidden(p_id)
      or public.m26_listing_hidden(p_id)
    ),
    false
  );
$function$;
