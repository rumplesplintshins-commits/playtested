begin;

-- Use the established rolling developer launch allowance at dispatch time.
-- The underlying helper is intentionally private, so only service_role can
-- request this derived eligibility value for completion emails.
create function public.get_campaign_completion_next_launch_at(p_developer_id uuid)
returns timestamptz
language plpgsql volatile security definer set search_path = '' as $$
declare v_next timestamptz;
begin
  if p_developer_id is null then
    raise exception 'Developer id is required.';
  end if;
  if not exists (
    select 1 from public.profiles as profile
    where profile.id = p_developer_id and 'developer' = any(profile.roles)
  ) then
    raise exception 'Developer account is unavailable.';
  end if;

  select w.next_at into v_next
  from public._playtested_developer_launch_window_at(p_developer_id, clock_timestamp()) as w;

  return v_next;
end;
$$;

revoke all on function public.get_campaign_completion_next_launch_at(uuid)
  from public, anon, authenticated;
grant execute on function public.get_campaign_completion_next_launch_at(uuid)
  to service_role;

notify pgrst, 'reload schema';
commit;
