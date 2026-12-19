begin;

-- Persist reminder deliveries and missed reservation history by reservation
-- round. A reclaimed reservation reuses its test row ID but increments the
-- round, so each genuine expiry is counted exactly once.
create table public.tester_reservation_events (
  id bigint generated always as identity primary key,
  tester_id uuid not null references public.profiles(id) on delete cascade,
  test_id uuid not null,
  reservation_round integer not null check (reservation_round > 0),
  event_kind text not null check (event_kind in ('reminder_24h','reminder_6h','expired','expired_before_activation')),
  event_at timestamptz not null default clock_timestamp(),
  unique (test_id, reservation_round, event_kind)
);

-- The feature's activation instant is persisted once. Reservations whose
-- deadlines were already reached at cutover are grandfathered, never strikes.
create table public.tester_reservation_reliability_config (
  singleton boolean primary key default true check (singleton),
  activated_at timestamptz not null default clock_timestamp()
);
insert into public.tester_reservation_reliability_config(singleton)
values (true)
on conflict (singleton) do nothing;

alter table public.tester_reservation_reliability_config enable row level security;
revoke all on public.tester_reservation_reliability_config from public, anon, authenticated;
grant all on public.tester_reservation_reliability_config to service_role;

create index tester_reservation_events_recent_misses_idx
  on public.tester_reservation_events(tester_id, event_at desc)
  where event_kind = 'expired';

alter table public.tester_reservation_events enable row level security;
revoke all on public.tester_reservation_events from public, anon, authenticated;
grant all on public.tester_reservation_events to service_role;

create table public.tester_reservation_suspensions (
  tester_id uuid primary key references public.profiles(id) on delete cascade,
  suspended_until timestamptz not null,
  last_missed_at timestamptz not null,
  updated_at timestamptz not null default clock_timestamp()
);

alter table public.tester_reservation_suspensions enable row level security;
revoke all on public.tester_reservation_suspensions from public, anon, authenticated;
grant all on public.tester_reservation_suspensions to service_role;

-- Extend the canonical allow-list without removing kinds introduced by other
-- notification migrations already present on the installation.
do $$
declare
  current_check text;
  new_kinds text[] := array['tester_reservation_update'];
begin
  select pg_get_expr(conbin, conrelid) into current_check
  from pg_constraint
  where conrelid = 'public.notifications'::regclass
    and conname = 'notifications_kind_check';

  if current_check is null then
    raise exception 'Expected the notifications_kind_check constraint.';
  end if;

  alter table public.notifications drop constraint notifications_kind_check;
  execute format(
    'alter table public.notifications add constraint notifications_kind_check check ((%s) or kind = any (%L::text[]))',
    current_check,
    new_kinds::text
  );
end;
$$;

-- Record an expiry once, warn after the first miss, and pause new reservations
-- for 72 hours after a second miss in a rolling 30-day window.
create function public._record_tester_reservation_miss(
  p_tester_id uuid,
  p_test_id uuid,
  p_reservation_round integer,
  p_playtest_id uuid,
  p_game_title text,
  p_missed_at timestamptz default clock_timestamp()
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event_id bigint;
  v_misses integer;
  v_suspended_until timestamptz;
  v_activated_at timestamptz;
  v_title text := coalesce(nullif(btrim(p_game_title), ''), 'Your playtest');
begin
  if p_tester_id is null or p_test_id is null or p_reservation_round is null or p_reservation_round < 1 then
    raise exception 'A complete reservation identity is required.';
  end if;

  -- Account deletion/cascades must not be converted into a tester strike.
  if not exists (select 1 from public.profiles where id = p_tester_id) then
    return false;
  end if;

  select c.activated_at into v_activated_at
  from public.tester_reservation_reliability_config c
  where c.singleton;

  if v_activated_at is null then
    raise exception 'Tester reservation reliability activation time is unavailable.';
  end if;

  -- Expiries at or before cutover are only marked processed. They do not
  -- notify the tester, enter the rolling strike count, or trigger a pause.
  if p_missed_at <= v_activated_at then
    insert into public.tester_reservation_events(
      tester_id, test_id, reservation_round, event_kind, event_at
    ) values (
      p_tester_id, p_test_id, p_reservation_round, 'expired_before_activation', p_missed_at
    )
    on conflict (test_id, reservation_round, event_kind) do nothing;
    return false;
  end if;

  insert into public.tester_reservation_events(
    tester_id, test_id, reservation_round, event_kind, event_at
  ) values (
    p_tester_id, p_test_id, p_reservation_round, 'expired', p_missed_at
  )
  on conflict (test_id, reservation_round, event_kind) do nothing
  returning id into v_event_id;

  if v_event_id is null then
    return false;
  end if;

  select count(*)::integer into v_misses
  from public.tester_reservation_events
  where tester_id = p_tester_id
    and event_kind = 'expired'
    and event_at > p_missed_at - interval '30 days'
    and event_at <= p_missed_at;

  if v_misses >= 2 then
    insert into public.tester_reservation_suspensions(
      tester_id, suspended_until, last_missed_at, updated_at
    ) values (
      p_tester_id, clock_timestamp() + interval '72 hours', p_missed_at, clock_timestamp()
    )
    on conflict (tester_id) do update
    set suspended_until = greatest(
          public.tester_reservation_suspensions.suspended_until,
          clock_timestamp() + interval '72 hours'
        ),
        last_missed_at = excluded.last_missed_at,
        updated_at = clock_timestamp()
    returning suspended_until into v_suspended_until;

    perform public._create_notification(
      p_tester_id,
      'tester_reservation_update',
      'Playtest claims paused for 72 hours',
      'You have missed at least two playtest reservations within 30 days. New claims are paused until '
        || to_char(v_suspended_until at time zone 'UTC', 'DD Mon YYYY HH24:MI') || ' UTC. '
        || 'Your saved feedback draft is preserved, and you can still finish existing work.',
      '/tester',
      case when p_playtest_id is null then null else 'playtest' end,
      p_playtest_id,
      'tester-reservation:' || p_test_id::text || ':' || p_reservation_round::text || ':suspended'
    );
  else
    perform public._create_notification(
      p_tester_id,
      'tester_reservation_update',
      'Playtest reservation expired',
      v_title || ' expired before feedback was submitted. Your saved draft is preserved. '
        || 'This is your first missed reservation in 30 days. A second missed reservation '
        || 'within 30 days will pause new claims for 72 hours.',
      '/tester',
      case when p_playtest_id is null then null else 'playtest' end,
      p_playtest_id,
      'tester-reservation:' || p_test_id::text || ':' || p_reservation_round::text || ':expired'
    );
  end if;

  return true;
end;
$$;

revoke all on function public._record_tester_reservation_miss(uuid,uuid,integer,uuid,text,timestamptz)
  from public, anon, authenticated;

-- If a tester manually releases after the deadline but before the five-minute
-- processor runs, the expired reservation still counts as missed. A release
-- before its deadline is voluntary and does not create a strike.
create function public._capture_expired_tester_reservation_delete()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_title text;
begin
  if old.status in ('claimed','in_progress')
     and old.submitted_at is null
     and old.reservation_expires_at is not null
     and old.reservation_expires_at <= clock_timestamp()
     and not exists (
       select 1 from public.community_playtests c
       where c.status = 'closed'
         and (
           c.id = old.playtest_id
           or (
             old.playtest_id is null
             and (
               c.submission_id in (old.submission_id, old.legacy_submission_id)
               or c.approved_game_id in (old.submission_id, old.legacy_submission_id)
             )
           )
         )
     ) then
    select c.title into v_title
    from public.community_playtests c
    where c.id = old.playtest_id;

    perform public._record_tester_reservation_miss(
      old.tester_id,
      old.id,
      greatest(coalesce(old.reservation_round,1),1),
      old.playtest_id,
      v_title,
      old.reservation_expires_at
    );
  end if;

  return old;
end;
$$;

revoke all on function public._capture_expired_tester_reservation_delete()
  from public, anon, authenticated;

drop trigger if exists zzzz_capture_expired_tester_reservation_delete on public.community_game_tests;
create trigger zzzz_capture_expired_tester_reservation_delete
before delete on public.community_game_tests
for each row execute function public._capture_expired_tester_reservation_delete();

-- Reclaiming an expired reservation must not erase a missed round just
-- because the periodic processor has not reached it yet.
create function public.capture_expired_tester_reservation_reclaim()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_title text;
begin
  if old.status in ('claimed','in_progress')
     and new.status = 'claimed'
     and old.submitted_at is null
     and old.reservation_expires_at is not null
     and old.reservation_expires_at <= clock_timestamp()
     and new.reservation_round > old.reservation_round
     and not exists (
       select 1 from public.community_playtests c
       where c.status = 'closed'
         and (
           c.id = old.playtest_id
           or (
             old.playtest_id is null
             and (
               c.submission_id in (old.submission_id, old.legacy_submission_id)
               or c.approved_game_id in (old.submission_id, old.legacy_submission_id)
             )
           )
         )
     ) then
    select c.title into v_title
    from public.community_playtests c
    where c.id = old.playtest_id;

    perform public._record_tester_reservation_miss(
      old.tester_id,
      old.id,
      greatest(coalesce(old.reservation_round,1),1),
      old.playtest_id,
      v_title,
      old.reservation_expires_at
    );
  end if;

  return new;
end;
$$;

revoke all on function public.capture_expired_tester_reservation_reclaim()
  from public, anon, authenticated;

drop trigger if exists ab_capture_expired_tester_reservation_reclaim on public.community_game_tests;
create trigger ab_capture_expired_tester_reservation_reclaim
before update on public.community_game_tests
for each row execute function public.capture_expired_tester_reservation_reclaim();

-- Runs after the existing reservation and independent-testing guards. This
-- covers new claims, same-ID reclaims, and accepted invitations that create a
-- community_game_tests row, while leaving active work and submissions alone.
create function public.guard_tester_reservation_suspension()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_is_new_reservation boolean := false;
  v_suspended_until timestamptz;
  v_recent_misses integer := 0;
begin
  if new.status not in ('claimed','in_progress') then
    return new;
  end if;

  if tg_op = 'INSERT' then
    v_is_new_reservation := true;
  else
    v_is_new_reservation :=
      new.reservation_round > old.reservation_round
      or (
        old.reservation_expires_at is not null
        and old.reservation_expires_at <= clock_timestamp()
        and new.reservation_expires_at > old.reservation_expires_at
      );
  end if;

  if not v_is_new_reservation then
    return new;
  end if;

  select s.suspended_until into v_suspended_until
  from public.tester_reservation_suspensions s
  where s.tester_id = new.tester_id;

  if v_suspended_until is not null and v_suspended_until > clock_timestamp() then
    raise exception 'New playtest claims are paused until % because two reservations expired without feedback within 30 days.',
      to_char(v_suspended_until at time zone 'UTC', 'DD Mon YYYY HH24:MI') || ' UTC'
      using errcode = '42501';
  end if;

  -- Fail closed during the brief interval before the scheduled processor
  -- persists a second expiry. Count recorded misses plus due, unrecorded rows.
  select
    (select count(*)::integer
     from public.tester_reservation_events e
     where e.tester_id = new.tester_id
       and e.event_kind = 'expired'
       and e.event_at > clock_timestamp() - interval '30 days')
    +
    (select count(*)::integer
     from public.community_game_tests t
     where t.tester_id = new.tester_id
       and t.status in ('claimed','in_progress')
       and t.submitted_at is null
       and t.reservation_expires_at > clock_timestamp() - interval '30 days'
       and t.reservation_expires_at > (
         select c.activated_at
         from public.tester_reservation_reliability_config c
         where c.singleton
       )
       and t.reservation_expires_at <= clock_timestamp()
       and not exists (
         select 1 from public.tester_reservation_events e
         where e.test_id = t.id
           and e.reservation_round = t.reservation_round
           and e.event_kind = 'expired'
       )
       and not exists (
         select 1 from public.community_playtests c
         where c.status = 'closed'
           and (
             c.id = t.playtest_id
             or (
               t.playtest_id is null
               and (
                 c.submission_id in (t.submission_id, t.legacy_submission_id)
                 or c.approved_game_id in (t.submission_id, t.legacy_submission_id)
               )
             )
           )
       ))
  into v_recent_misses;

  if v_recent_misses >= 2 then
    raise exception 'New playtest claims are paused because at least two reservations expired without feedback within 30 days. Check your Tester Hub notifications for the 72-hour pause.'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

revoke all on function public.guard_tester_reservation_suspension()
  from public, anon, authenticated;

drop trigger if exists zzzz_guard_tester_reservation_suspension on public.community_game_tests;
create trigger zzzz_guard_tester_reservation_suspension
before insert or update on public.community_game_tests
for each row execute function public.guard_tester_reservation_suspension();

-- Authenticated testers can see only their own reliability status. Suspension
-- remains enforced by the database trigger, not by this display RPC.
create function public.get_my_reservation_reliability()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_missed integer;
  v_suspended_until timestamptz;
  v_now timestamptz := clock_timestamp();
begin
  if auth.uid() is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  select count(*)::integer into v_missed
  from public.tester_reservation_events e
  where e.tester_id = auth.uid()
    and e.event_kind = 'expired'
    and e.event_at > v_now - interval '30 days';

  select s.suspended_until into v_suspended_until
  from public.tester_reservation_suspensions s
  where s.tester_id = auth.uid();

  return jsonb_build_object(
    'missed_reservations_30d', coalesce(v_missed,0),
    'suspended_until', v_suspended_until,
    'server_now', v_now
  );
end;
$$;

revoke all on function public.get_my_reservation_reliability() from public, anon;
grant execute on function public.get_my_reservation_reliability() to authenticated;

-- A single service-side processor sends 24h/6h reminders, records expiries and
-- creates repeat-miss suspensions. The job is globally serialised and safe to
-- run repeatedly; each reminder/miss has a unique reservation-round event key.
create function public.process_tester_reservation_reliability()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  candidate record;
  v_test public.community_game_tests;
  v_now timestamptz;
  v_title text;
  v_event_kind text;
  v_event_id bigint;
  v_processed integer := 0;
begin
  if not pg_try_advisory_xact_lock(hashtextextended('playtested:tester-reservation-reliability-worker',0)) then
    return 0;
  end if;

  for candidate in
    select t.id, t.tester_id, t.playtest_id
    from public.community_game_tests t
    where t.status in ('claimed','in_progress')
      and t.submitted_at is null
      and t.reservation_expires_at is not null
      and t.reservation_expires_at <= clock_timestamp() + interval '24 hours'
      and (
        (
          t.reservation_expires_at <= clock_timestamp()
          and not exists (
            select 1 from public.tester_reservation_events e
            where e.test_id = t.id
              and e.reservation_round = t.reservation_round
              and e.event_kind in ('expired','expired_before_activation')
          )
        )
        or (
          t.reservation_expires_at > clock_timestamp()
          and t.reservation_expires_at <= clock_timestamp() + interval '6 hours'
          and not exists (
            select 1 from public.tester_reservation_events e
            where e.test_id = t.id
              and e.reservation_round = t.reservation_round
              and e.event_kind = 'reminder_6h'
          )
        )
        or (
          t.reservation_expires_at > clock_timestamp() + interval '6 hours'
          and not exists (
            select 1 from public.tester_reservation_events e
            where e.test_id = t.id
              and e.reservation_round = t.reservation_round
              and e.event_kind = 'reminder_24h'
          )
        )
      )
      and not exists (
        select 1 from public.community_playtests c
        where c.status = 'closed'
          and (
            c.id = t.playtest_id
            or (
              t.playtest_id is null
              and (
                c.submission_id in (t.submission_id, t.legacy_submission_id)
                or c.approved_game_id in (t.submission_id, t.legacy_submission_id)
              )
            )
          )
      )
    order by t.reservation_expires_at, t.id
  loop
    perform pg_advisory_xact_lock(
      hashtextextended('playtested:tester:' || candidate.tester_id::text,0)
    );

    if candidate.playtest_id is not null then
      perform pg_advisory_xact_lock(
        hashtextextended('playtested:capacity:' || candidate.playtest_id::text,0)
      );
    end if;

    select t.* into v_test
    from public.community_game_tests t
    where t.id = candidate.id
      and t.tester_id = candidate.tester_id
    for update;

    if not found
       or v_test.status not in ('claimed','in_progress')
       or v_test.submitted_at is not null
       or v_test.reservation_expires_at is null then
      continue;
    end if;

    -- Re-check cancellation after acquiring the reservation/capacity locks.
    if exists (
      select 1 from public.community_playtests c
      where c.status = 'closed'
        and (
          c.id = v_test.playtest_id
          or (
            v_test.playtest_id is null
            and (
              c.submission_id in (v_test.submission_id, v_test.legacy_submission_id)
              or c.approved_game_id in (v_test.submission_id, v_test.legacy_submission_id)
            )
          )
        )
    ) then
      continue;
    end if;

    v_now := clock_timestamp();

    select c.title into v_title
    from public.community_playtests c
    where c.id = v_test.playtest_id;

    if v_test.reservation_expires_at <= v_now then
      if public._record_tester_reservation_miss(
        v_test.tester_id,
        v_test.id,
        greatest(coalesce(v_test.reservation_round,1),1),
        v_test.playtest_id,
        v_title,
        v_test.reservation_expires_at
      ) then
        v_processed := v_processed + 1;
      end if;
      continue;
    end if;

    -- Send only the most relevant outstanding reminder if the worker resumes
    -- late: a 6-hour reminder replaces an unsent 24-hour reminder.
    if v_test.reservation_expires_at <= v_now + interval '6 hours' then
      v_event_kind := 'reminder_6h';
    elsif v_test.reservation_expires_at <= v_now + interval '24 hours' then
      v_event_kind := 'reminder_24h';
    else
      continue;
    end if;

    insert into public.tester_reservation_events(
      tester_id,test_id,reservation_round,event_kind,event_at
    ) values (
      v_test.tester_id,v_test.id,greatest(coalesce(v_test.reservation_round,1),1),v_event_kind,v_now
    )
    on conflict (test_id,reservation_round,event_kind) do nothing
    returning id into v_event_id;

    if v_event_id is null then
      continue;
    end if;

    if v_event_kind = 'reminder_6h' then
      perform public._create_notification(
        v_test.tester_id,
        'tester_reservation_update',
        'Final playtest reminder',
        coalesce(nullif(btrim(v_title),''),'Your playtest')
          || ' expires within 6 hours. Submit your feedback before the deadline to keep the place.',
        '/tester',
        case when v_test.playtest_id is null then null else 'playtest' end,
        v_test.playtest_id,
        'tester-reservation:' || v_test.id::text || ':' || greatest(coalesce(v_test.reservation_round,1),1)::text || ':6h'
      );
    else
      perform public._create_notification(
        v_test.tester_id,
        'tester_reservation_update',
        'Playtest reminder',
        coalesce(nullif(btrim(v_title),''),'Your playtest')
          || ' expires within 24 hours. Please submit your feedback or release the place before the deadline.',
        '/tester',
        case when v_test.playtest_id is null then null else 'playtest' end,
        v_test.playtest_id,
        'tester-reservation:' || v_test.id::text || ':' || greatest(coalesce(v_test.reservation_round,1),1)::text || ':24h'
      );
    end if;

    v_processed := v_processed + 1;
  end loop;

  return v_processed;
end;
$$;

revoke all on function public.process_tester_reservation_reliability() from public, anon, authenticated;
grant execute on function public.process_tester_reservation_reliability() to service_role;

-- Reservations are 48 hours; run every five minutes so reminder and expiry
-- notifications do not depend on a tester opening the site.
do $$
declare
  v_job_id bigint;
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    create extension pg_cron;
  end if;

  if to_regclass('cron.job') is null then
    raise exception 'pg_cron is enabled but cron.job is unavailable; configure the Supabase Cron extension before deploying reservation reminders.';
  end if;

  for v_job_id in
    select jobid from cron.job
    where jobname = 'playtested-tester-reservation-reliability'
  loop
    perform cron.unschedule(v_job_id);
  end loop;

  perform cron.schedule(
    'playtested-tester-reservation-reliability',
    '*/5 * * * *',
    'select public.process_tester_reservation_reliability();'
  );
end;
$$;

notify pgrst, 'reload schema';
commit;
