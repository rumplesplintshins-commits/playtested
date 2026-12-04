begin;

create or replace function public._enrol_returning_tester_invitation(p_invitation_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  i public.tester_campaign_invitations;
  r public.game_campaign_rounds;
  c public.community_playtests;
  v_participation uuid;
begin
  select * into i
  from public.tester_campaign_invitations
  where id = p_invitation_id;

  if not found or i.status <> 'accepted'
     or i.campaign_id is null or i.participation_id is not null then
    return null;
  end if;

  perform pg_advisory_xact_lock(
    hashtextextended('playtested:tester:' || i.tester_id::text, 0)
  );

  perform pg_advisory_xact_lock(
    hashtextextended(
      'playtested:campaign-sequence:' || i.developer_id::text || ':' || i.source_game_key, 0
    )
  );

  perform pg_advisory_xact_lock(
    hashtextextended('playtested:capacity:' || i.campaign_id::text, 0)
  );

  select * into r
  from public.game_campaign_rounds
  where id = i.campaign_round_id
  for update;

  if not found then return null; end if;

  select * into i
  from public.tester_campaign_invitations
  where id = p_invitation_id
  for update;

  if not found or i.status <> 'accepted'
     or i.campaign_id is null or i.participation_id is not null then
    return null;
  end if;

  select * into c
  from public.community_playtests
  where id = i.campaign_id;

  if not found or c.status <> 'open'
     or c.tester_hub_started_at is null
     or c.audience not in ('both', 'playtested_testers') then
    return null;
  end if;

  select t.id into v_participation
  from public.community_game_tests t
  where t.playtest_id = i.campaign_id
    and t.tester_id = i.tester_id
    and not (t.status = 'reviewed' and t.review_outcome = 'rejected')
  for update;

  if found then
    update public.tester_campaign_invitations
    set participation_id = v_participation
    where id = i.id and participation_id is null;
    return v_participation;
  end if;

  if exists (
    select 1
    from public.community_game_tests t
    where t.tester_id = i.tester_id
      and t.status in ('claimed', 'in_progress')
      and (t.reservation_expires_at is null
           or t.reservation_expires_at > clock_timestamp())
  ) then
    return null;
  end if;

  v_participation := gen_random_uuid();

  insert into public.community_game_tests
    (id, playtest_id, tester_id, status)
  values
    (v_participation, i.campaign_id, i.tester_id, 'claimed')
  on conflict do nothing;

  if not found then
    select t.id into v_participation
    from public.community_game_tests t
    where t.playtest_id = i.campaign_id
      and t.tester_id = i.tester_id
      and not (t.status = 'reviewed' and t.review_outcome = 'rejected')
    limit 1
    for update;

    if not found then
      raise exception 'Returning tester invitation % could not be enrolled.', i.id;
    end if;
  end if;

  update public.tester_campaign_invitations
  set participation_id = v_participation
  where id = i.id and participation_id is null;

  if not found then
    raise exception 'Returning tester invitation % lost its reservation during enrolment.', i.id;
  end if;

  return v_participation;
end;
$function$;

revoke all on function public._enrol_returning_tester_invitation(uuid)
from public, anon, authenticated;

create or replace function public._enrol_returning_testers_on_launch()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_invitation_id uuid;
begin
  if old.tester_hub_started_at is not null
     or new.tester_hub_started_at is null then
    return new;
  end if;

  for v_invitation_id in
    select i.id
    from public.tester_campaign_invitations i
    where i.campaign_id = new.id
      and i.status = 'accepted'
      and i.participation_id is null
    order by i.created_at, i.id
  loop
    perform public._enrol_returning_tester_invitation(v_invitation_id);
  end loop;

  return new;
end;
$function$;

drop trigger if exists enrol_returning_testers_on_launch
on public.community_playtests;

create trigger enrol_returning_testers_on_launch
after update on public.community_playtests
for each row
when (
  old.tester_hub_started_at is null
  and new.tester_hub_started_at is not null
)
execute function public._enrol_returning_testers_on_launch();

do $backfill$
declare
  v_invitation_id uuid;
begin
  for v_invitation_id in
    select i.id
    from public.tester_campaign_invitations i
    join public.community_playtests c on c.id = i.campaign_id
    where i.status = 'accepted'
      and i.participation_id is null
      and c.status = 'open'
      and c.tester_hub_started_at is not null
    order by i.created_at, i.id
  loop
    perform public._enrol_returning_tester_invitation(v_invitation_id);
  end loop;
end;
$backfill$;

commit;
