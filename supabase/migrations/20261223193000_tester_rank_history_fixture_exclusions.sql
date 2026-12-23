create or replace function public.tester_rank(p_user uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $function$
  with history as (
    select
      count(*) filter (
        where t.review_outcome = 'accepted' and t.xp_awarded
      ) as accepted,
      count(*) filter (where t.quality_reviewed) as assessed,
      count(*) filter (
        where t.quality_reviewed and t.review_outcome = 'accepted'
      ) as passed
    from playtested_studios.independent_game_tests t
    left join public.community_playtests c on c.id = t.playtest_id
    where t.tester_id = p_user
      and t.status in ('submitted', 'reviewed')
      and not public._m26_legacy_fixture_hidden(coalesce(c.id, t.submission_id))
      and not public.m26_test_listing(t.submission_id)
      and not public.m26_test_listing(c.submission_id)
      and not public.m26_test_listing(c.approved_game_id)
      and not public.m26_test_listing(c.imported_game_id)
      and exists (
        select 1
        from auth.users u
        where u.id = t.tester_id
          and not coalesce(u.is_anonymous, false)
          and u.deleted_at is null
          and not coalesce(u.raw_app_meta_data @> '{"is_synthetic":true}'::jsonb, false)
      )
  )
  select coalesce(
    (select o.rank from playtested_studios.tester_rank_overrides o where o.user_id = p_user),
    case
      when p.tester_xp >= 5000 and h.accepted >= 50 and (h.assessed < 5 or h.passed::numeric / h.assessed >= .8) then 3
      when p.tester_xp >= 2000 and h.accepted >= 20 and (h.assessed < 5 or h.passed::numeric / h.assessed >= .8) then 2
      when p.tester_xp >= 500 and h.accepted >= 5 and (h.assessed < 5 or h.passed::numeric / h.assessed >= .8) then 1
      else 0
    end
  )
  from public.profiles p
  cross join history h
  where p.id = p_user;
$function$;

create or replace function public.get_my_testing_progress()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $function$
  with me as (
    select p.id, p.tester_xp, p.preferred_genres
    from public.profiles p
    where p.id = auth.uid()
  ),
  history as (
    select
      count(*) filter (
        where t.xp_awarded and t.review_outcome = 'accepted'
      ) as accepted,
      count(*) filter (where t.quality_reviewed) as reviewed,
      count(*) filter (
        where t.quality_reviewed and t.review_outcome = 'accepted'
      ) as passed
    from playtested_studios.independent_game_tests t
    left join public.community_playtests c on c.id = t.playtest_id
    where t.tester_id = auth.uid()
      and t.status in ('submitted', 'reviewed')
      and not public._m26_legacy_fixture_hidden(coalesce(c.id, t.submission_id))
      and not public.m26_test_listing(t.submission_id)
      and not public.m26_test_listing(c.submission_id)
      and not public.m26_test_listing(c.approved_game_id)
      and not public.m26_test_listing(c.imported_game_id)
      and exists (
        select 1
        from auth.users u
        where u.id = t.tester_id
          and not coalesce(u.is_anonymous, false)
          and u.deleted_at is null
          and not coalesce(u.raw_app_meta_data @> '{"is_synthetic":true}'::jsonb, false)
      )
  )
  select jsonb_build_object(
    'rank', public.tester_rank(me.id),
    'xp', me.tester_xp,
    'accepted', coalesce(history.accepted, 0),
    'reviewed', coalesce(history.reviewed, 0),
    'passed', coalesce(history.passed, 0),
    'genres', me.preferred_genres
  )
  from me
  cross join history;
$function$;

revoke all on function public.tester_rank(uuid) from public, anon, authenticated;
grant execute on function public.tester_rank(uuid) to service_role;

revoke all on function public.get_my_testing_progress() from public, anon;
grant execute on function public.get_my_testing_progress() to authenticated, service_role;
