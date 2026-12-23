create or replace function public.get_verified_tester_directory_stats(p_tester_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $function$
  select jsonb_build_object(
    'free_tests',
    (
      select count(*)::integer
      from public.community_game_tests t
      left join public.community_playtests c on c.id = t.playtest_id
      where t.tester_id = p_tester_id
        and t.status = 'reviewed'
        and t.review_outcome = 'accepted'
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
    ),
    -- Paid test bookings are not enabled yet. Stripe tips are separate from
    -- paid playtest bookings and must never inflate this count.
    'paid_tests', 0
  )
  where exists (
    select 1
    from auth.users u
    where u.id = p_tester_id
      and not coalesce(u.is_anonymous, false)
      and u.deleted_at is null
      and not coalesce(u.raw_app_meta_data @> '{"is_synthetic":true}'::jsonb, false)
  );
$function$;

revoke all on function public.get_verified_tester_directory_stats(uuid)
from public, anon, authenticated;
grant execute on function public.get_verified_tester_directory_stats(uuid)
to service_role;
