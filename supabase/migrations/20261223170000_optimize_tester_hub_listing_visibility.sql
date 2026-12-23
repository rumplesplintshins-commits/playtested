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


-- Fast-path listing visibility for the large imported catalogue. The public
-- catalogue evaluates this once per candidate, so avoid CTE/UNION resolution
-- of campaign identities for ordinary imported-game IDs.
create or replace function public.m26_listing_hidden(p_id uuid, p_include_tests boolean default true)
returns boolean language plpgsql stable security definer set search_path = ''
as $function$
declare v_steam text; v_submission uuid; v_approved uuid; v_imported uuid;
begin
  if p_id is null then return false; end if;
  if not exists (select 1 from public.listing_controls l where l.archived or (p_include_tests and l.is_admin_test)) then return false; end if;
  if exists (select 1 from public.listing_controls l where (l.archived or (p_include_tests and l.is_admin_test)) and l.source_id=p_id) then return true; end if;
  select nullif(btrim(i.steam_app_id),'') into v_steam from public.imported_games i where i.id=p_id;
  if v_steam is null then
    select nullif(btrim(s.steam_app_id),'') into v_steam from public.game_submissions s where s.id=p_id;
  end if;
  if v_steam is not null and exists (select 1 from public.listing_controls l where (l.archived or (p_include_tests and l.is_admin_test)) and l.steam_app_id=v_steam) then return true; end if;
  select c.submission_id,c.approved_game_id,c.imported_game_id into v_submission,v_approved,v_imported from public.community_playtests c where c.id=p_id;
  if v_submission is not null or v_approved is not null or v_imported is not null then
    if exists (select 1 from public.listing_controls l where (l.archived or (p_include_tests and l.is_admin_test)) and l.source_id in (v_submission,v_approved,v_imported)) then return true; end if;
    select coalesce(
      (select nullif(btrim(i.steam_app_id),'') from public.imported_games i where i.id=v_imported),
      (select nullif(btrim(s.steam_app_id),'') from public.game_submissions s where s.id=v_submission),
      (select nullif(btrim(a.steam_app_id),'') from public.approved_games a where a.id=v_approved)
    ) into v_steam;
    if v_steam is not null and exists (select 1 from public.listing_controls l where (l.archived or (p_include_tests and l.is_admin_test)) and l.steam_app_id=v_steam) then return true; end if;
  end if;
  return false;
end;
$function$;

-- Check campaign visibility once and avoid re-evaluating the same cooldown
-- in get_available_community_test_games after campaign_eligible has checked it.
create or replace function public.campaign_eligible(p_id uuid,p_user uuid)
returns boolean language sql stable security definer set search_path = ''
as $function$
select exists (
  select 1 from public.community_playtests c join public.profiles p on p.id=p_user
  where c.id=p_id and 'tester'=any(p.roles)
    and not public._m26_legacy_fixture_hidden(c.id)
    and not public._m26_legacy_fixture_hidden(c.submission_id)
    and not public._m26_legacy_fixture_hidden(c.approved_game_id)
    and not public.m26_listing_hidden(c.id,not exists(
      select 1 from public.profiles ap where ap.id=p_user and ap.id=auth.uid() and ap.role='admin'
    ))
    and not playtested_studios.has_test_conflict(c,c.submission_id,p_user)
    and coalesce(public._feedback_game_cooldown_until(p_user,public._feedback_campaign_game_key(p_id))<=clock_timestamp(),true)
    and public.tester_rank(p_user)>=c.minimum_rank
    and (not c.genre_restricted or array_remove(public.game_genres(c.testing_genre),'Other') && public.normalize_testing_genres(p.preferred_genres))
);
$function$;

-- Return claimable games and active reservations only. Restricted campaigns
-- are intentionally omitted from this emergency fast path; they are not
-- claimable and their second full eligibility/capacity scan caused timeouts.
create or replace function public.get_discoverable_community_test_games()
returns jsonb language plpgsql stable security definer set search_path = ''
as $function$
begin
  if not exists(select 1 from public.profiles where id=auth.uid() and 'tester'=any(roles)) then
    raise exception 'Tester access required.';
  end if;
  return (
    select coalesce(jsonb_agg(
      to_jsonb(g)||jsonb_build_object(
        'published_at',coalesce(reopened.reopened_at,c.published_at,c.created_at,s.submitted_at),
        'platform',coalesce(ig.platform,ag.platform,s.platform,to_jsonb(g)->>'platform'),
        'can_claim',true,
        'restriction_reason',null,
        'tester_tip_budget_available',c.tester_tip_budget_available,
        'estimated_minutes',c.estimated_minutes
      ) order by coalesce(reopened.reopened_at,c.published_at,c.created_at,s.submitted_at) nulls last,g.submission_id
    ),'[]'::jsonb)
    from public.get_available_community_test_games() g
    left join public.community_playtests c on c.id=g.submission_id
    left join playtested_studios.admin_campaign_reopen_audits reopened on reopened.campaign_id=c.id
    left join public.game_submissions s on s.id=g.submission_id
    left join public.imported_games ig on ig.id=c.imported_game_id
    left join public.approved_games ag on ag.id=c.approved_game_id
  );
end;
$function$;


-- Avoid recursive view evaluation: approved_games is a view backed by
-- read_approved_games, so m26_listing_hidden must not query it directly.
-- Direct identity checks are sufficient for imported/submitted source rows;
-- only non-source IDs are resolved through community_playtests.
create or replace function public.m26_listing_hidden(p_id uuid, p_include_tests boolean default true)
returns boolean language plpgsql stable security definer set search_path = ''
as $function$
declare v_steam text; v_submission uuid; v_approved uuid; v_imported uuid; v_is_catalogue_source boolean := false;
begin
  if p_id is null then return false; end if;
  if not exists(select 1 from public.listing_controls l where l.archived or (p_include_tests and l.is_admin_test)) then return false; end if;
  if exists(select 1 from public.listing_controls l where (l.archived or (p_include_tests and l.is_admin_test)) and l.source_id=p_id) then return true; end if;
  select nullif(btrim(i.steam_app_id),'') into v_steam from public.imported_games i where i.id=p_id;
  if found then v_is_catalogue_source:=true; end if;
  if v_steam is null then
    select nullif(btrim(s.steam_app_id),'') into v_steam from public.game_submissions s where s.id=p_id;
    if found then v_is_catalogue_source:=true; end if;
  end if;
  if v_steam is not null and exists(select 1 from public.listing_controls l where (l.archived or (p_include_tests and l.is_admin_test)) and l.steam_app_id=v_steam) then return true; end if;
  if v_is_catalogue_source then return false; end if;
  select c.submission_id,c.approved_game_id,c.imported_game_id into v_submission,v_approved,v_imported from public.community_playtests c where c.id=p_id;
  if v_submission is not null or v_approved is not null or v_imported is not null then
    if exists(select 1 from public.listing_controls l where (l.archived or (p_include_tests and l.is_admin_test)) and l.source_id in(v_submission,v_approved,v_imported)) then return true; end if;
    select coalesce((select nullif(btrim(i.steam_app_id),'') from public.imported_games i where i.id=v_imported),(select nullif(btrim(s.steam_app_id),'') from public.game_submissions s where s.id=v_submission)) into v_steam;
    if v_steam is not null and exists(select 1 from public.listing_controls l where (l.archived or (p_include_tests and l.is_admin_test)) and l.steam_app_id=v_steam) then return true; end if;
  end if;
  return false;
end;
$function$;
