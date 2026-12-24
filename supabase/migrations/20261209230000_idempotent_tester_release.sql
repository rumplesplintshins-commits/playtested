begin;

-- Release by the exact tester reservation UUID. Campaign/listing IDs are
-- ambiguous for imported games and drafts, so the UI must not resolve a
-- reservation through the displayed card's submission_id.
--
-- This operation is intentionally idempotent: a repeated request after the
-- reservation has already been deleted is treated as a successful release.
-- Expired reservations can also be released; they are not blocked by the
-- normal start/submit expiry guard.
create or replace function public.release_my_community_game_test(p_test_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_test public.community_game_tests;
begin
  if auth.uid() is null then
    raise exception 'Sign in required.' using errcode = '42501';
  end if;

  select * into v_test
  from public.community_game_tests
  where id = p_test_id
    and tester_id = auth.uid();

  -- Repeated clicks/retries after a successful release are harmless.
  if not found or v_test.status not in ('claimed','in_progress') then
    return;
  end if;

  -- Keep the same tester -> campaign capacity -> participation lock order as
  -- reservations, start, and submit.
  perform pg_advisory_xact_lock(
    hashtextextended('playtested:tester:' || v_test.tester_id::text, 0)
  );

  if v_test.playtest_id is not null then
    perform pg_advisory_xact_lock(
      hashtextextended('playtested:capacity:' || v_test.playtest_id::text, 0)
    );
  end if;

  select * into v_test
  from public.community_game_tests
  where id = p_test_id
    and tester_id = auth.uid()
  for update;

  if not found or v_test.status not in ('claimed','in_progress') then
    return;
  end if;

  delete from public.community_game_tests
  where id = p_test_id
    and tester_id = auth.uid()
    and status in ('claimed','in_progress');

  -- If this test had a Steam key, the FK on assigned_test_id sets that
  -- pointer to NULL while preserving assigned_tester_id and status='assigned'.
  -- start_community_game_test reattaches the same key if this tester reclaims.
end;
$$;

revoke all on function public.release_my_community_game_test(uuid) from public, anon;
grant execute on function public.release_my_community_game_test(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
