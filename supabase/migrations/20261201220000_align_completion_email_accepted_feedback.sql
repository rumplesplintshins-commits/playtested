begin;

-- Keep email queue eligibility aligned with the same accepted-feedback view
-- used by process_campaign_completion(). The view excludes tests that have
-- been superseded by an independence correction.
create or replace function public.enqueue_campaign_completion_email() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if old.completed_at is null and new.completed_at is not null and new.status='closed'
    and new.target_testers > 0
    and (
      select count(*)
      from playtested_studios.independent_game_tests t
      where t.playtest_id=new.id
        and t.replacement_at is null
        and t.status='reviewed'
        and t.review_outcome='accepted'
    ) >= new.target_testers then
    insert into public.campaign_completion_emails(campaign_id,developer_id)
    values(new.id,new.developer_id)
    on conflict(campaign_id) do nothing;
  end if;
  return new;
end;
$$;

notify pgrst, 'reload schema';
commit;
