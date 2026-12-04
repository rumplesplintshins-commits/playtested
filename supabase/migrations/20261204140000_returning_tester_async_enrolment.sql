begin;

-- Campaign launch already holds the campaign-sequence, capacity, and round
-- locks in _assign_campaign_round(). Do not acquire a tester lock in that
-- transaction: invitation acceptance takes tester -> sequence -> capacity.
-- Queue launch work and let a separate worker use the same lock order as
-- acceptance after the launch transaction has committed.
create table if not exists public.returning_tester_enrolment_queue (
  invitation_id uuid primary key
    references public.tester_campaign_invitations(id) on delete cascade,
  queued_at timestamptz not null default clock_timestamp(),
  available_at timestamptz not null default clock_timestamp(),
  attempts integer not null default 0 check (attempts >= 0),
  last_error text,
  constraint returning_tester_enrolment_queue_error_length
    check (last_error is null or char_length(last_error) <= 1000)
);

create index if not exists returning_tester_enrolment_queue_available_idx
  on public.returning_tester_enrolment_queue(available_at, queued_at);

alter table public.returning_tester_enrolment_queue enable row level security;
revoke all on public.returning_tester_enrolment_queue
  from public, anon, authenticated, service_role;

-- This trigger must only enqueue. It must not call the enrolment function,
-- because the launch transaction holds sequence/capacity locks already.
create function public._enrol_returning_testers_on_launch()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if new.tester_hub_started_at is null
     or not coalesce(new.audience in ('both', 'playtested_testers'), false)
     or (
       tg_op = 'UPDATE'
       and old.tester_hub_started_at is not null
       and old.audience in ('both', 'playtested_testers')
     ) then
    return new;
  end if;

  insert into public.returning_tester_enrolment_queue(invitation_id)
  select i.id
  from public.tester_campaign_invitations i
  where i.campaign_id = new.id
    and i.campaign_round_id = new.campaign_round_id
    and i.status = 'accepted'
    and i.participation_id is null
  order by i.created_at, i.id
  on conflict (invitation_id) do nothing;

  return new;
end;
$function$;

revoke all on function public._enrol_returning_testers_on_launch()
  from public, anon, authenticated;

-- Also enqueue if a campaign's audience is changed to an eligible tester
-- audience after launch. The trigger remains queue-only and never takes a
-- tester advisory lock inside the campaign update transaction.
drop trigger if exists enrol_returning_testers_on_launch_insert
  on public.community_playtests;
drop trigger if exists enrol_returning_testers_on_launch
  on public.community_playtests;

-- Immediate publishing inserts an already-launched campaign. The round
-- association trigger sorts before this trigger, so accepted reservations
-- are attached to the campaign before they are copied into the queue.
create trigger enrol_returning_testers_on_launch_insert
after insert on public.community_playtests
for each row
when (
  new.tester_hub_started_at is not null
  and new.audience in ('both', 'playtested_testers')
)
execute function public._enrol_returning_testers_on_launch();

-- Scheduled launches and post-launch audience changes arrive as updates.
create trigger enrol_returning_testers_on_launch
after update on public.community_playtests
for each row
when (
  (
    old.tester_hub_started_at is null
    and new.tester_hub_started_at is not null
  )
  or (
    new.tester_hub_started_at is not null
    and old.audience is distinct from new.audience
    and new.audience in ('both', 'playtested_testers')
  )
)
execute function public._enrol_returning_testers_on_launch();

-- A worker owns the queue row, then follows the same tester -> sequence ->
-- capacity -> round -> invitation order used by the acceptance and claim RPCs.
-- Deferred rows are retried, for example when a tester is finishing another
-- active playtest at the moment the campaign launches.
create or replace function public.process_returning_tester_enrolment_queue(
  p_limit integer default 25
)
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  candidate record;
  v_participation_id uuid;
  v_status text;
  v_existing_participation uuid;
  v_processed integer := 0;
begin
  for candidate in
    select q.invitation_id
    from public.returning_tester_enrolment_queue q
    where q.available_at <= clock_timestamp()
    order by q.queued_at, q.invitation_id
    for update skip locked
    limit greatest(1, least(coalesce(p_limit, 25), 100))
  loop
    begin
      v_participation_id :=
        public._enrol_returning_tester_invitation(candidate.invitation_id);

      if v_participation_id is not null then
        delete from public.returning_tester_enrolment_queue
        where invitation_id = candidate.invitation_id;
        v_processed := v_processed + 1;
      else
        select i.status, i.participation_id
        into v_status, v_existing_participation
        from public.tester_campaign_invitations i
        where i.id = candidate.invitation_id;

        if not found
           or v_status <> 'accepted'
           or v_existing_participation is not null then
          delete from public.returning_tester_enrolment_queue
          where invitation_id = candidate.invitation_id;
          v_processed := v_processed + 1;
        else
          update public.returning_tester_enrolment_queue q
          set attempts = q.attempts + 1,
              available_at = clock_timestamp() + interval '1 minute',
              last_error = 'Enrolment deferred; retrying after the tester or campaign becomes available.'
          where q.invitation_id = candidate.invitation_id;
        end if;
      end if;
    exception when others then
      update public.returning_tester_enrolment_queue q
      set attempts = q.attempts + 1,
          available_at = clock_timestamp()
            + make_interval(mins => least(60, power(2, least(q.attempts + 1, 6))::integer)),
          last_error = left(sqlerrm, 1000)
      where q.invitation_id = candidate.invitation_id;
    end;
  end loop;

  return v_processed;
end;
$function$;

revoke all on function public.process_returning_tester_enrolment_queue(integer)
  from public, anon, authenticated;
grant execute on function public.process_returning_tester_enrolment_queue(integer)
  to service_role;

-- Recover invitations accepted before this asynchronous worker was installed.
insert into public.returning_tester_enrolment_queue(invitation_id)
select i.id
from public.tester_campaign_invitations i
join public.community_playtests c on c.id = i.campaign_id
where i.status = 'accepted'
  and i.participation_id is null
  and c.status = 'open'
  and c.tester_hub_started_at is not null
  and c.audience in ('both', 'playtested_testers')
on conflict (invitation_id) do nothing;

-- Keep exactly one named worker job, even if this migration is reapplied in a
-- development database.
do $schedule$
declare
  v_job_id bigint;
begin
  select j.jobid into v_job_id
  from cron.job j
  where j.jobname = 'playtested-enrol-returning-testers';

  if v_job_id is not null then
    perform cron.unschedule(v_job_id);
  end if;

  perform cron.schedule(
    'playtested-enrol-returning-testers',
    '* * * * *',
    'select public.process_returning_tester_enrolment_queue()'
  );
end;
$schedule$;

commit;
