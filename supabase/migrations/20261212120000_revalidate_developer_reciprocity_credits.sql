create or replace function private.sync_developer_reciprocity_credits(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, playtested_studios, private
as $$
declare
  v_activated_at timestamptz;
begin
  select activated_at into v_activated_at
  from private.developer_reciprocity_test_accounts
  where user_id = p_user_id and enabled = true;

  if v_activated_at is null then
    return;
  end if;

  delete from private.developer_reciprocity_credits c
  where c.user_id = p_user_id
    and c.consumed_campaign_id is null
    and c.source_type = 'tester_tip'
    and not exists (
      select 1 from playtested_studios.tester_tips t
      where t.id = c.source_id
        and t.developer_id = p_user_id
        and t.status = 'paid'
        and t.paid_at >= v_activated_at
        and t.refunded_amount_pence = 0
    );

  delete from private.developer_reciprocity_credits c
  where c.user_id = p_user_id
    and c.consumed_campaign_id is null
    and c.source_type = 'accepted_test'
    and not exists (
      select 1
      from public.community_game_tests cgt
      join public.community_playtests cp on cp.id = cgt.playtest_id
      where cgt.id = c.source_id
        and cgt.tester_id = p_user_id
        and cp.developer_id <> p_user_id
        and cgt.status = 'reviewed'
        and cgt.review_outcome = 'accepted'
        and cgt.reviewed_at >= v_activated_at
        and cgt.replacement_at is null
    );

  insert into private.developer_reciprocity_credits(user_id, source_type, source_id, created_at)
  select t.developer_id, 'tester_tip', t.id, coalesce(t.paid_at, t.created_at)
  from playtested_studios.tester_tips t
  where t.developer_id = p_user_id
    and t.status = 'paid'
    and t.paid_at >= v_activated_at
    and t.refunded_amount_pence = 0
  on conflict (user_id, source_type, source_id) do nothing;

  insert into private.developer_reciprocity_credits(user_id, source_type, source_id, created_at)
  select cgt.tester_id, 'accepted_test', cgt.id, coalesce(cgt.reviewed_at, cgt.submitted_at, cgt.claimed_at)
  from public.community_game_tests cgt
  join public.community_playtests cp on cp.id = cgt.playtest_id
  where cgt.tester_id = p_user_id
    and cp.developer_id <> p_user_id
    and cgt.status = 'reviewed'
    and cgt.review_outcome = 'accepted'
    and cgt.reviewed_at >= v_activated_at
    and cgt.replacement_at is null
  on conflict (user_id, source_type, source_id) do nothing;
end;
$$;

revoke all on function private.sync_developer_reciprocity_credits(uuid) from public, anon, authenticated;