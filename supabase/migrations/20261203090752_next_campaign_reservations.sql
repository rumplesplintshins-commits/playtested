begin;

-- Campaign rounds are scoped to the developer and the canonical identity used
-- by the existing feedback workflow. This migration adds storage, safe legacy
-- RPC transition triggers, and database integrity/capacity guards. It does not
-- change historical migrations or directly write to any database here.

do $$
begin
  if to_regprocedure('public._feedback_campaign_game_key(uuid)') is null
     or to_regprocedure('public._feedback_report_game_key(uuid)') is null
     or to_regprocedure('public._feedback_report_holds_place(uuid,text,text,timestamptz,timestamptz)') is null
     or to_regprocedure('public._m261_game_identity(text,text,uuid)') is null then
    raise exception 'Cannot backfill campaign rounds: canonical campaign or feedback game identity helpers are missing.';
  end if;
  if to_regprocedure('public._create_notification(uuid,text,text,text,text,text,uuid,text)') is null
     or to_regprocedure('public.expire_tester_campaign_invitations(uuid)') is null
     or to_regclass('public.tester_campaign_invitation_policy') is null then
    raise exception 'Cannot install campaign reservations: notification or invitation-expiry dependencies are missing.';
  end if;
  if not exists (
    select 1 from information_schema.columns
    where table_schema='auth' and table_name='users' and column_name='deleted_at'
  ) or not exists (
    select 1 from information_schema.columns
    where table_schema='auth' and table_name='users' and column_name='is_anonymous'
  ) then
    raise exception 'Cannot archive developer identities: auth.users must expose deleted_at and is_anonymous.';
  end if;
  if exists (
    select 1 from public.community_playtests c
    where c.developer_id is null
       or num_nonnulls(c.imported_game_id,c.approved_game_id,c.submission_id) <> 1
       or public._feedback_campaign_game_key(c.id) is null
  ) then
    raise exception 'Cannot backfill campaign rounds: a campaign has a missing developer identity or ambiguous/missing game identity.';
  end if;
  -- A missing Auth row is intentionally not a failure: the durable identity
  -- table below archives these developer UUIDs without fabricating users.
  if exists (
    select 1 from public.tester_campaign_invitations i
    where i.developer_id is null or i.tester_id is null
  ) then
    raise exception 'Cannot preserve invitation history: an invitation is missing its owner or tester identity.';
  end if;
  if exists (
    select 1
    from public.tester_campaign_invitations i
    left join public.community_playtests target on target.id=i.campaign_id
    left join public.community_game_tests source_test on source_test.id=i.source_test_id
    left join public.community_playtests source_campaign on source_campaign.id=source_test.playtest_id
    where target.id is null
       or source_test.id is null
       or (source_test.playtest_id is not null and source_campaign.id is null)
       or i.developer_id is distinct from target.developer_id
       or i.tester_id is distinct from source_test.tester_id
       or source_test.status is distinct from 'reviewed'
       or source_test.review_outcome is distinct from 'accepted'
       or public._feedback_report_game_key(source_test.id)
            is distinct from public._feedback_campaign_game_key(target.id)
  ) then
    raise exception 'Cannot backfill campaign invitations: an invitation does not match its developer, accepted source tester, or canonical game identity.';
  end if;
  if exists (
    select 1 from public.tester_campaign_invitations i
    group by i.campaign_id,i.tester_id
    having count(*) filter (where i.status in ('pending','accepted')) > 1
  ) then
    raise exception 'Cannot enforce one active invitation per round: duplicate active invitations already exist.';
  end if;
end;
$$;

-- Archive the stable developer UUID independently from the Auth account.
-- Deleting an Auth row only detaches it; campaigns, rounds, sequence state,
-- invitations, and their response history continue to reference this identity.
create table public.campaign_developer_identities (
  developer_id uuid primary key,
  auth_user_id uuid unique references auth.users(id) on delete set null,
  created_at timestamptz not null default clock_timestamp(),
  check (auth_user_id is null or auth_user_id=developer_id)
);

insert into public.campaign_developer_identities(developer_id,auth_user_id)
select owners.developer_id,live_auth.id
from (
  select developer_id from public.community_playtests
  union
  select developer_id from public.tester_campaign_invitations
) owners
left join auth.users live_auth
  on live_auth.id=owners.developer_id
 and live_auth.deleted_at is null
 and not coalesce(live_auth.is_anonymous,false);

do $$
begin
  if exists (
    select 1 from public.community_playtests c
    left join public.campaign_developer_identities identity on identity.developer_id=c.developer_id
    where identity.developer_id is null
  ) or exists (
    select 1 from public.tester_campaign_invitations i
    left join public.campaign_developer_identities identity on identity.developer_id=i.developer_id
    where identity.developer_id is null
  ) then
    raise exception 'Cannot preserve campaign history: one or more developer UUIDs were not archived.';
  end if;
end;
$$;

create table public.game_campaign_rounds (
  id uuid primary key default gen_random_uuid(),
  developer_id uuid not null references public.campaign_developer_identities(developer_id) on delete restrict,
  game_key text not null check (length(btrim(game_key)) > 0),
  sequence_number integer not null check (sequence_number > 0),
  state text not null check (state in ('reserved','campaign_created','completed','cancelled','closed_unclassified')),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  cancelled_at timestamptz,
  unique (developer_id,game_key,sequence_number),
  check ((state='cancelled') = (cancelled_at is not null))
);

create table public.game_campaign_sequence_state (
  developer_id uuid not null references public.campaign_developer_identities(developer_id) on delete restrict,
  game_key text not null check (length(btrim(game_key)) > 0),
  next_sequence_number integer not null check (next_sequence_number > 0),
  updated_at timestamptz not null default clock_timestamp(),
  primary key (developer_id,game_key)
);

alter table public.community_playtests
  add column campaign_round_id uuid;

alter table public.tester_campaign_invitations
  add column campaign_round_id uuid,
  add column source_test_id_snapshot uuid,
  add column source_campaign_id_snapshot uuid,
  add column source_game_key text;

-- Backfill every extant campaign. Creation time, then id, defines a stable
-- historical sequence. Closed rows without completed_at remain unclassified;
-- the migration does not guess whether they completed or were cancelled.
create temporary table _campaign_round_backfill on commit drop as
select c.id as campaign_id,
       gen_random_uuid() as round_id,
       c.developer_id,
       public._feedback_campaign_game_key(c.id) as game_key,
       row_number() over (
         partition by c.developer_id,public._feedback_campaign_game_key(c.id)
         order by c.created_at,c.id
       )::integer as sequence_number,
       case
         when c.status='closed' and c.completed_at is not null then 'completed'
         when c.status='closed' and c.completed_at is null then 'closed_unclassified'
         else 'campaign_created'
       end as round_state
from public.community_playtests c;

insert into public.game_campaign_rounds
  (id,developer_id,game_key,sequence_number,state)
select round_id,developer_id,game_key,sequence_number,round_state
from _campaign_round_backfill;

-- Existing campaign guards intentionally reject every edit to a closed
-- playtest. The backfill only attaches its immutable sequence identity, so
-- temporarily suspend that one guard while preserving its original mode.
-- This leaves every other campaign trigger active and the surrounding
-- transaction restores the guard automatically if this migration fails.
do $$
declare launch_guard_mode "char";
begin
  select t.tgenabled into launch_guard_mode
  from pg_catalog.pg_trigger t
  where t.tgrelid='public.community_playtests'::regclass
    and t.tgname='playtested_guard_launch'
    and not t.tgisinternal;

  if launch_guard_mode is not null and launch_guard_mode<>'D' then
    execute 'alter table public.community_playtests disable trigger playtested_guard_launch';
  end if;

  update public.community_playtests c
  set campaign_round_id=b.round_id
  from _campaign_round_backfill b
  where b.campaign_id=c.id;

  if launch_guard_mode='O' then
    execute 'alter table public.community_playtests enable trigger playtested_guard_launch';
  elsif launch_guard_mode='R' then
    execute 'alter table public.community_playtests enable replica trigger playtested_guard_launch';
  elsif launch_guard_mode='A' then
    execute 'alter table public.community_playtests enable always trigger playtested_guard_launch';
  end if;
end;
$$;

update public.tester_campaign_invitations i
set campaign_round_id=target_round.round_id,
    source_test_id_snapshot=source_test.id,
    source_campaign_id_snapshot=source_test.playtest_id,
    source_game_key=public._feedback_report_game_key(source_test.id)
from _campaign_round_backfill target_round,
     public.community_game_tests source_test
where target_round.campaign_id=i.campaign_id
  and source_test.id=i.source_test_id;

-- Reconcile invitations whose target campaign is already terminal. Preserve
-- each row and its response history, but do not leave it reserving a place.
do $$
declare i record; campaign_title text;
begin
  for i in
    update public.tester_campaign_invitations invitation
    set status='cancelled',responded_at=coalesce(invitation.responded_at,clock_timestamp())
    from public.community_playtests campaign
    where campaign.id=invitation.campaign_id and campaign.status='closed'
      and invitation.status in ('pending','accepted')
    returning invitation.id,invitation.tester_id,campaign.id campaign_id
  loop
    select c.title into campaign_title from public.community_playtests c where c.id=i.campaign_id;
    perform public._create_notification(i.tester_id,'tester_campaign_invitation_cancelled',
      'Campaign invitation closed',
      coalesce(campaign_title,'The campaign')||' is already closed. This invitation and its reserved place are no longer active.',
      '/tester/invitations','playtest',i.campaign_id,'tester-invite-cancelled:'||i.id::text);
  end loop;
end;
$$;

-- Reconstruct launch-relative deadlines for every pending invitation. Clear any
-- creation-time deadline for campaigns that have not launched yet.
update public.tester_campaign_invitations i
set expires_at=case when c.tester_hub_started_at is not null
  then c.tester_hub_started_at+p.expiry_window else null end
from public.community_playtests c,public.tester_campaign_invitation_policy p
where c.id=i.campaign_id and p.singleton and i.status='pending';
select public.expire_tester_campaign_invitations(null);

insert into public.game_campaign_sequence_state
  (developer_id,game_key,next_sequence_number)
select developer_id,game_key,max(sequence_number)+1
from _campaign_round_backfill
group by developer_id,game_key;

alter table public.community_playtests
  add constraint community_playtests_campaign_round_fk
  foreign key (campaign_round_id) references public.game_campaign_rounds(id) on delete restrict,
  alter column campaign_round_id set not null;

alter table public.tester_campaign_invitations
  drop constraint tester_campaign_invitations_campaign_id_fkey,
  add constraint tester_campaign_invitations_campaign_id_fkey
    foreign key (campaign_id) references public.community_playtests(id) on delete set null,
  drop constraint tester_campaign_invitations_developer_id_fkey,
  add constraint tester_campaign_invitations_developer_identity_fkey
    foreign key (developer_id) references public.campaign_developer_identities(developer_id) on delete restrict,
  drop constraint tester_campaign_invitations_source_test_id_fkey,
  alter column campaign_id drop not null,
  alter column source_test_id drop not null,
  alter column campaign_round_id set not null,
  alter column source_test_id_snapshot set not null,
  alter column source_game_key set not null,
  add constraint tester_campaign_invitations_campaign_round_fk
    foreign key (campaign_round_id) references public.game_campaign_rounds(id) on delete restrict,
  add constraint tester_campaign_invitations_source_test_id_fkey
    foreign key (source_test_id) references public.community_game_tests(id) on delete set null,
  add constraint tester_campaign_invitations_campaign_target_check
    check (campaign_id is not null or campaign_round_id is not null);

create unique index community_playtests_campaign_round_uidx
  on public.community_playtests(campaign_round_id);
create unique index tester_campaign_invitation_one_active_per_round
  on public.tester_campaign_invitations(campaign_round_id,tester_id)
  where status in ('pending','accepted');
create index game_campaign_rounds_next_idx
  on public.game_campaign_rounds(developer_id,game_key,sequence_number,state);
create index tester_campaign_invitation_round_status_idx
  on public.tester_campaign_invitations(campaign_round_id,status,created_at desc);

alter table public.game_campaign_rounds enable row level security;
alter table public.game_campaign_sequence_state enable row level security;
alter table public.campaign_developer_identities enable row level security;
revoke all on public.game_campaign_rounds from public,anon,authenticated;
revoke all on public.game_campaign_sequence_state from public,anon,authenticated;
revoke all on public.campaign_developer_identities from public,anon,authenticated,service_role;

create function public._guard_campaign_developer_identity()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
  if new.developer_id is distinct from old.developer_id then
    raise exception 'Archived campaign developer identity is immutable.';
  end if;
  return new;
end;
$$;
revoke all on function public._guard_campaign_developer_identity() from public,anon,authenticated;
create trigger guard_campaign_developer_identity
before update on public.campaign_developer_identities
for each row execute function public._guard_campaign_developer_identity();

create function public._ensure_campaign_developer_identity(p_developer_id uuid)
returns void language plpgsql security definer set search_path=''
as $$
declare live_auth_id uuid;
begin
  select u.id into live_auth_id
  from auth.users u
  where u.id=p_developer_id
    and u.deleted_at is null
    and not coalesce(u.is_anonymous,false);
  if not found then
    raise exception 'An active Auth account is required to create a campaign or invitation.';
  end if;
  insert into public.campaign_developer_identities(developer_id,auth_user_id)
  values(p_developer_id,live_auth_id)
  on conflict (developer_id) do update
    set auth_user_id=excluded.auth_user_id
    where public.campaign_developer_identities.auth_user_id is distinct from excluded.auth_user_id;
end;
$$;
revoke all on function public._ensure_campaign_developer_identity(uuid) from public,anon,authenticated,service_role;

create function public._campaign_round_key(p_imported uuid,p_approved uuid,p_submission uuid)
returns text language sql stable security definer set search_path=''
as $$
  select public._m261_game_identity(
    coalesce(i.steam_app_id::text,a.steam_app_id::text,s.steam_app_id::text),
    case when p_imported is not null then 'imported' else 'submission' end,
    coalesce(p_imported,p_approved,p_submission))
  from (select 1) seed
  left join public.imported_games i on i.id=p_imported
  left join public.approved_games a on a.id=p_approved
  left join public.game_submissions s on s.id=p_submission;
$$;
revoke all on function public._campaign_round_key(uuid,uuid,uuid) from public,anon,authenticated;

create function public._campaign_round_reserved_count(p_round uuid,p_exclude uuid default null)
returns integer language sql volatile security definer set search_path=''
as $$
  select count(*)::integer
  from public.tester_campaign_invitations i
  where i.campaign_round_id=p_round
    and i.id is distinct from p_exclude
    and ((i.status='pending' and (i.expires_at is null or i.expires_at>clock_timestamp()))
      or (i.status='accepted' and i.participation_id is null))
    and not exists (
      select 1 from public.community_game_tests t
      where t.playtest_id=i.campaign_id and t.tester_id=i.tester_id
        and public._feedback_report_holds_place(t.id,t.status,t.review_outcome,t.reservation_expires_at,t.replacement_at)
    );
$$;
revoke all on function public._campaign_round_reserved_count(uuid,uuid) from public,anon,authenticated;

create function public._campaign_round_occupied(p_campaign uuid,p_round uuid,p_exclude uuid default null)
returns integer language sql volatile security definer set search_path=''
as $$
  select
    (select count(*)::integer from public.community_game_tests t
     where t.playtest_id=p_campaign
       and public._feedback_report_holds_place(t.id,t.status,t.review_outcome,t.reservation_expires_at,t.replacement_at))
    + public._campaign_round_reserved_count(p_round,p_exclude);
$$;
revoke all on function public._campaign_round_occupied(uuid,uuid,uuid) from public,anon,authenticated;

-- Compatibility guard: legacy create_community_playtest inserts still receive
-- a round. It serializes sequence allocation and capacity checks in the database.
create function public._assign_campaign_round()
returns trigger language plpgsql security definer set search_path=''
as $$
declare k text; seq integer; rid uuid; occupied integer; round_key text; round_dev uuid;
begin
  if tg_op='UPDATE' then
    if new.campaign_round_id is distinct from old.campaign_round_id then
      raise exception 'Campaign sequence assignment is immutable.';
    end if;
    if new.developer_id is distinct from old.developer_id
       or public._campaign_round_key(new.imported_game_id,new.approved_game_id,new.submission_id)
          is distinct from public._campaign_round_key(old.imported_game_id,old.approved_game_id,old.submission_id) then
      raise exception 'A campaign cannot change developer or canonical game after sequence assignment.';
    end if;
    if new.tester_hub_started_at is distinct from old.tester_hub_started_at
       or (new.status='closed'
           and (old.status is distinct from 'closed'
                or old.completed_at is distinct from new.completed_at)) then
      k:=public._campaign_round_key(new.imported_game_id,new.approved_game_id,new.submission_id);
      perform pg_advisory_xact_lock(hashtextextended('playtested:campaign-sequence:'||new.developer_id::text||':'||k,0));
    end if;
    perform pg_advisory_xact_lock(hashtextextended('playtested:capacity:'||old.id::text,0));
    select r.id,r.game_key,r.developer_id,r.sequence_number into rid,round_key,round_dev,seq
      from public.game_campaign_rounds r where r.id=new.campaign_round_id for update;
    if not found or round_key is distinct from public._campaign_round_key(new.imported_game_id,new.approved_game_id,new.submission_id)
       or round_dev is distinct from new.developer_id then
      raise exception 'Campaign round does not match this developer and canonical game.';
    end if;
    if old.status='closed' and old.completed_at is null and new.completed_at is not null
       and (select state from public.game_campaign_rounds where id=rid)='cancelled' then
      raise exception 'A cancelled campaign cannot later be marked completed.';
    end if;
    if new.status<>'closed' and (select state from public.game_campaign_rounds where id=rid)
         in ('completed','cancelled','closed_unclassified') then
      raise exception 'A completed or cancelled campaign round cannot be reopened.';
    end if;
    if new.status<>'closed' and (new.target_testers < public._campaign_round_occupied(old.id,new.campaign_round_id)) then
      raise exception 'Capacity cannot be lower than occupied places and active reservations.';
    end if;
    return new;
  end if;

  if num_nonnulls(new.imported_game_id,new.approved_game_id,new.submission_id)<>1 then
    raise exception 'A campaign must identify exactly one game source.';
  end if;
  k:=public._campaign_round_key(new.imported_game_id,new.approved_game_id,new.submission_id);
  if k is null then raise exception 'Campaign canonical game identity is unavailable.';end if;
  perform pg_advisory_xact_lock(hashtextextended('playtested:campaign-sequence:'||new.developer_id::text||':'||k,0));
  perform public._ensure_campaign_developer_identity(new.developer_id);
  perform pg_advisory_xact_lock(hashtextextended('playtested:capacity:'||new.id::text,0));
  insert into public.game_campaign_sequence_state(developer_id,game_key,next_sequence_number)
    select new.developer_id,k,coalesce(max(r.sequence_number),0)+1
    from public.game_campaign_rounds r where r.developer_id=new.developer_id and r.game_key=k
    on conflict(developer_id,game_key) do nothing;
  select next_sequence_number into seq from public.game_campaign_sequence_state
    where developer_id=new.developer_id and game_key=k for update;
  -- Repair a stale counter from every allocated round, including cancelled
  -- sequence numbers, before choosing a new sequence.
  update public.game_campaign_sequence_state s
  set next_sequence_number=greatest(s.next_sequence_number,coalesce((
        select max(r.sequence_number)+1
        from public.game_campaign_rounds r
        where r.developer_id=new.developer_id and r.game_key=k
      ),1)),
      updated_at=clock_timestamp()
  where s.developer_id=new.developer_id and s.game_key=k
  returning s.next_sequence_number into seq;
  select id,sequence_number into rid,seq from public.game_campaign_rounds
    where developer_id=new.developer_id and game_key=k and state='reserved'
    order by sequence_number limit 1 for update;
  if rid is null then
    select next_sequence_number into seq from public.game_campaign_sequence_state
      where developer_id=new.developer_id and game_key=k for update;
    insert into public.game_campaign_rounds(developer_id,game_key,sequence_number,state)
      values(new.developer_id,k,seq,'reserved') returning id into rid;
  end if;
  occupied:=public._campaign_round_reserved_count(rid);
  if new.target_testers < occupied then
    raise exception 'Campaign capacity (%) is below the % already reserved places for this sequence.',new.target_testers,occupied;
  end if;
  update public.game_campaign_rounds set state='campaign_created',updated_at=clock_timestamp() where id=rid;
  update public.game_campaign_sequence_state
  set next_sequence_number=greatest(next_sequence_number,seq+1),updated_at=clock_timestamp()
    where developer_id=new.developer_id and game_key=k;
  new.campaign_round_id:=rid;
  return new;
end;
$$;
revoke all on function public._assign_campaign_round() from public,anon,authenticated;
create trigger zzzz_assign_campaign_round
before insert or update on public.community_playtests
for each row execute function public._assign_campaign_round();

create function public._associate_round_invitations()
returns trigger language plpgsql security definer set search_path=''
as $$
declare expiry_window interval;
begin
  select p.expiry_window into expiry_window
  from public.tester_campaign_invitation_policy p where p.singleton;
  update public.tester_campaign_invitations
  set campaign_id=new.id,
      expires_at=case when status='pending' and new.tester_hub_started_at is not null
        then new.tester_hub_started_at+expiry_window else expires_at end
  where campaign_round_id=new.campaign_round_id and campaign_id is null;
  return new;
end;
$$;
revoke all on function public._associate_round_invitations() from public,anon,authenticated;
create trigger associate_campaign_round_invitations
after insert on public.community_playtests
for each row execute function public._associate_round_invitations();

create function public._validate_campaign_invitation_round()
returns trigger language plpgsql security definer set search_path=''
as $$
declare r public.game_campaign_rounds; c public.community_playtests; source_t public.community_game_tests;
        check_capacity boolean:=false;
begin
  if new.campaign_round_id is null and new.campaign_id is not null then
    select * into c from public.community_playtests where id=new.campaign_id;
    if not found then raise exception 'Invitation campaign is unavailable.';end if;
    new.campaign_round_id:=c.campaign_round_id;
  end if;
  if new.campaign_round_id is null then raise exception 'Every invitation requires a campaign round.';end if;
  select * into r from public.game_campaign_rounds where id=new.campaign_round_id;
  if not found then raise exception 'Invitation campaign round is unavailable.';end if;
  if tg_op='UPDATE' and new.status in ('pending','accepted') then
    if new.campaign_round_id is distinct from old.campaign_round_id
       or (new.campaign_id is distinct from old.campaign_id
           and not (old.campaign_id is null and new.campaign_id is not null)) then
      raise exception 'An active invitation cannot be reassigned to another campaign round.';
    end if;
  end if;
  if new.status in ('pending','accepted') then
    if new.campaign_id is null then
      perform pg_advisory_xact_lock(hashtextextended('playtested:campaign-sequence:'||r.developer_id::text||':'||r.game_key,0));
    else
      perform pg_advisory_xact_lock(hashtextextended('playtested:capacity:'||new.campaign_id::text,0));
    end if;
    select * into r from public.game_campaign_rounds where id=new.campaign_round_id for update;
    if not found then raise exception 'Invitation campaign round is unavailable.';end if;
    if tg_op='INSERT' then
      perform public._ensure_campaign_developer_identity(new.developer_id);
    end if;
  end if;
  if new.developer_id is distinct from r.developer_id then raise exception 'Invitation developer does not own its campaign round.';end if;
  if tg_op='UPDATE' and (new.source_test_id_snapshot is distinct from old.source_test_id_snapshot
      or new.source_campaign_id_snapshot is distinct from old.source_campaign_id_snapshot
      or new.source_game_key is distinct from old.source_game_key) then
    raise exception 'Invitation source provenance is immutable.';
  end if;
  if new.source_test_id is not null then
    select * into source_t from public.community_game_tests where id=new.source_test_id;
    if not found or source_t.tester_id is distinct from new.tester_id
       or source_t.status is distinct from 'reviewed' or source_t.review_outcome is distinct from 'accepted'
       or public._feedback_report_game_key(source_t.id) is distinct from r.game_key then
      raise exception 'Invitation source must be this tester’s accepted feedback for the same canonical game.';
    end if;
    if new.source_test_id_snapshot is not null and new.source_test_id_snapshot is distinct from source_t.id then
      raise exception 'Invitation source snapshot is immutable.';
    end if;
    new.source_test_id_snapshot:=source_t.id;
    new.source_campaign_id_snapshot:=source_t.playtest_id;
    new.source_game_key:=r.game_key;
  elsif new.source_test_id_snapshot is null
        or new.source_game_key is distinct from r.game_key then
    raise exception 'Deleted source feedback requires its preserved provenance snapshot.';
  end if;
  if new.source_game_key is distinct from r.game_key then raise exception 'Invitation source and target games differ.';end if;

  if new.campaign_id is not null then
    select * into c from public.community_playtests where id=new.campaign_id;
    if not found or c.campaign_round_id is distinct from r.id or c.developer_id is distinct from r.developer_id
       or public._feedback_campaign_game_key(c.id) is distinct from r.game_key then
      raise exception 'Invitation campaign does not match its developer, game, and sequence round.';
    end if;
    if new.status in ('pending','accepted') and c.status='closed' then
      raise exception 'Cannot keep an active invitation on a closed campaign.';
    end if;
  elsif r.state<>'reserved' and not (r.state='cancelled' and new.status='cancelled') then
    raise exception 'An unassociated invitation must target a reserved, uncreated campaign round.';
  end if;

  -- Revalidate every write that makes or keeps an invitation active. Exclude
  -- this invitation because its existing reservation (or linked participation)
  -- is already represented in occupied capacity.
  if new.status in ('pending','accepted') then check_capacity:=true;end if;
  if check_capacity then
    if new.campaign_id is null then
      if r.state<>'reserved' then raise exception 'This future campaign round is no longer available.';end if;
      if public._campaign_round_reserved_count(r.id,new.id)>=100 then raise exception 'A campaign cannot reserve more than 100 tester places.';end if;
    else
      if public._campaign_round_occupied(new.campaign_id,r.id,new.id)>=c.target_testers then
        raise exception 'This campaign is full.';
      end if;
    end if;
  end if;
  if tg_op='UPDATE' and new.status in ('pending','accepted')
     and old.status not in ('pending','accepted') then
    raise exception 'Create a new invitation to restore a released reservation.';
  end if;
  return new;
end;
$$;
revoke all on function public._validate_campaign_invitation_round() from public,anon,authenticated;
create trigger validate_campaign_invitation_round
before insert or update on public.tester_campaign_invitations
for each row execute function public._validate_campaign_invitation_round();

-- The existing tester inbox must include reservations whose campaign row does
-- not exist yet; campaign metadata is nullable until the round is claimed.
create or replace function public.get_my_tester_campaign_invitations()
returns setof jsonb language plpgsql security definer set search_path=''
as $$
begin
  if auth.uid() is null or not exists(
    select 1 from public.profiles where id=auth.uid() and 'tester'=any(roles)
  ) then raise exception 'Tester sign-in required.';end if;
  perform public.expire_tester_campaign_invitations(null);
  return query
  select jsonb_build_object(
    'id',i.id,'status',i.status,'campaign_id',i.campaign_id,
    'created_at',i.created_at,'expires_at',i.expires_at,'decline_reason',i.decline_reason,
    'campaign_title',coalesce(c.title,'Campaign #'||r.sequence_number||' (not created yet)'),
    'game_title',coalesce(ig.title,ag.title,gs.title,source_ig.title,source_ag.title,source_gs.title,source_campaign.title,'Playtested game'),
    'campaign_status',c.status,'scheduled_start_at',c.scheduled_start_at,
    'participation_id',i.participation_id
  )
  from public.tester_campaign_invitations i
  join public.game_campaign_rounds r on r.id=i.campaign_round_id
  left join public.community_playtests c on c.id=i.campaign_id
  left join public.imported_games ig on ig.id=c.imported_game_id
  left join public.approved_games ag on ag.id=c.approved_game_id
  left join public.game_submissions gs on gs.id=c.submission_id
  left join public.community_game_tests source_test
    on source_test.id=coalesce(i.source_test_id,i.source_test_id_snapshot)
  left join public.community_playtests source_campaign on source_campaign.id=source_test.playtest_id
  left join public.imported_games source_ig on source_ig.id=source_campaign.imported_game_id
  left join public.approved_games source_ag on source_ag.id=source_campaign.approved_game_id
  left join public.game_submissions source_gs on source_gs.id=source_campaign.submission_id
  where i.tester_id=auth.uid()
  order by i.created_at desc;
end;
$$;
revoke all on function public.get_my_tester_campaign_invitations() from public,anon;
grant execute on function public.get_my_tester_campaign_invitations() to authenticated;

-- The developer can reserve the next sequence before a campaign row exists.
-- If that sequence already has a draft/open campaign, the reservation binds to
-- it; otherwise this function allocates the next never-reused sequence.
create function public.invite_previous_tester_for_next_campaign(p_source_test_id uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare source_test public.community_game_tests; source_campaign public.community_playtests;
        source_round public.game_campaign_rounds; target_round public.game_campaign_rounds;
        target_campaign public.community_playtests; v_game_key text; next_seq integer;
        invitation uuid; expiry_window interval; deadline timestamptz; game_name text;
begin
  if auth.uid() is null or not exists(
    select 1 from public.profiles where id=auth.uid() and 'developer'=any(roles)
  ) then raise exception 'Developer sign-in required.';end if;
  if current_setting('transaction_isolation')<>'read committed' then
    raise exception 'Retry using read committed.';
  end if;
  select t.* into source_test
  from public.community_game_tests t
  where t.id=p_source_test_id and t.status='reviewed' and t.review_outcome='accepted';
  if not found then raise exception 'Accepted feedback from one of your campaigns is required.';end if;
  select c.* into source_campaign
  from public.community_playtests c
  where c.id=source_test.playtest_id and c.developer_id=auth.uid();
  if not found then raise exception 'Accepted feedback from one of your campaigns is required.';end if;
  select r.* into source_round
  from public.game_campaign_rounds r
  where r.id=source_campaign.campaign_round_id;
  if not found then raise exception 'Accepted feedback from one of your campaigns is required.';end if;
  if source_test.tester_id=auth.uid() then raise exception 'A developer cannot invite themselves.';end if;
  v_game_key:=source_round.game_key;
  perform pg_advisory_xact_lock(hashtextextended(
    'playtested:campaign-sequence:'||auth.uid()::text||':'||v_game_key,0));
  -- Re-read provenance after serializing sequence allocation.
  select t.* into source_test
  from public.community_game_tests t
  where t.id=p_source_test_id and t.status='reviewed' and t.review_outcome='accepted';
  if not found then raise exception 'Source campaign changed; reload and try again.';end if;
  select c.* into source_campaign
  from public.community_playtests c
  where c.id=source_test.playtest_id and c.developer_id=auth.uid();
  if not found then raise exception 'Source campaign changed; reload and try again.';end if;
  select r.* into source_round
  from public.game_campaign_rounds r
  where r.id=source_campaign.campaign_round_id;
  if not found or source_round.game_key is distinct from v_game_key then
    raise exception 'Source campaign changed; reload and try again.';
  end if;
  perform public._ensure_campaign_developer_identity(auth.uid());

  select r.* into target_round
  from public.game_campaign_rounds r
  where r.developer_id=auth.uid() and r.game_key=v_game_key
    and r.sequence_number>source_round.sequence_number
    and r.state in ('reserved','campaign_created')
  order by r.sequence_number limit 1;
  if not found then
    insert into public.game_campaign_sequence_state(developer_id,game_key,next_sequence_number)
    select auth.uid(),v_game_key,coalesce(max(r.sequence_number),0)+1
    from public.game_campaign_rounds r
    where r.developer_id=auth.uid() and r.game_key=v_game_key
    on conflict(developer_id,game_key) do nothing;
    select next_sequence_number into next_seq
    from public.game_campaign_sequence_state
    where developer_id=auth.uid() and game_key=v_game_key for update;
    select greatest(next_seq,source_round.sequence_number+1,
      coalesce((select max(r.sequence_number)+1 from public.game_campaign_rounds r
        where r.developer_id=auth.uid() and r.game_key=v_game_key),1)) into next_seq;
    insert into public.game_campaign_rounds(developer_id,game_key,sequence_number,state)
    values(auth.uid(),v_game_key,next_seq,'reserved') returning * into target_round;
    update public.game_campaign_sequence_state
    set next_sequence_number=greatest(next_sequence_number,next_seq+1),updated_at=clock_timestamp()
    where developer_id=auth.uid() and game_key=v_game_key;
  end if;

  select c.* into target_campaign from public.community_playtests c
  where c.campaign_round_id=target_round.id;
  if found then
    perform pg_advisory_xact_lock(hashtextextended('playtested:capacity:'||target_campaign.id::text,0));
  end if;
  select * into target_round from public.game_campaign_rounds
  where id=target_round.id for update;
  if not found or target_round.state not in ('reserved','campaign_created') then
    raise exception 'The next campaign sequence is no longer available.';
  end if;
  if target_campaign.id is not null and (target_campaign.status='closed' or target_campaign.completed_at is not null) then
    raise exception 'The next campaign is closed.';
  end if;
  if target_campaign.id is not null and target_campaign.status not in ('draft','open') then
    raise exception 'The next campaign is not available for reservations.';
  end if;
  if exists(select 1 from public.tester_campaign_invitations i
    where i.campaign_round_id=target_round.id and i.tester_id=source_test.tester_id
      and i.status in ('pending','accepted')) then
    raise exception 'This tester already has an active or accepted invitation for the next campaign.';
  end if;
  if target_campaign.id is not null then
    if exists(select 1 from public.community_game_tests t where t.playtest_id=target_campaign.id
      and t.tester_id=source_test.tester_id
      and public._feedback_report_holds_place(t.id,t.status,t.review_outcome,t.reservation_expires_at,t.replacement_at)) then
      raise exception 'This tester already has a place in the next campaign.';
    end if;
    if public._campaign_round_occupied(target_campaign.id,target_round.id)>=target_campaign.target_testers then
      raise exception 'The next campaign is full.';
    end if;
  elsif public._campaign_round_reserved_count(target_round.id)>=100 then
    raise exception 'The next campaign has reached its reservation limit.';
  end if;

  select p.expiry_window into expiry_window from public.tester_campaign_invitation_policy p where p.singleton;
  deadline:=case when target_campaign.tester_hub_started_at is not null
    then target_campaign.tester_hub_started_at+expiry_window else null end;
  if target_campaign.status='open' and target_campaign.tester_hub_started_at is null then
    raise exception 'The campaign launch timestamp is unavailable.';
  end if;
  if deadline is not null and deadline<=clock_timestamp() then
    raise exception 'The campaign invitation response window has ended.';
  end if;
  select coalesce(gs.title,ig.title,ag.title,source_campaign.title) into game_name
  from public.community_playtests c
  left join public.game_submissions gs on gs.id=c.submission_id
  left join public.imported_games ig on ig.id=c.imported_game_id
  left join public.approved_games ag on ag.id=c.approved_game_id
  where c.id=source_campaign.id;
  insert into public.tester_campaign_invitations(
    campaign_id,campaign_round_id,tester_id,developer_id,source_test_id,expires_at
  ) values(target_campaign.id,target_round.id,source_test.tester_id,auth.uid(),source_test.id,deadline)
  returning id into invitation;
  perform public._create_notification(source_test.tester_id,'tester_campaign_invitation',
    'A place has been reserved for you',
    coalesce(game_name,'This game')||' wants you back for Campaign #'||target_round.sequence_number||'. A place has been reserved for you.'||
      case when deadline is null then ' You can accept before the campaign starts.'
      else ' You have '||ceil(extract(epoch from expiry_window)/3600)::integer||' hours to respond.' end,
    '/tester/invitations',case when target_campaign.id is null then null else 'playtest' end,
    target_campaign.id,'tester-invite:'||invitation::text);
  return jsonb_build_object('id',invitation,'status','pending','expires_at',deadline,
    'campaign_id',target_campaign.id,'campaign_title',coalesce(target_campaign.title,'Campaign #'||target_round.sequence_number||' (not created yet)'),
    'sequence_number',target_round.sequence_number);
end;
$$;
revoke all on function public.invite_previous_tester_for_next_campaign(uuid) from public,anon;
grant execute on function public.invite_previous_tester_for_next_campaign(uuid) to authenticated;

create function public.get_developer_tester_invitation_statuses(p_source_test_ids uuid[])
returns jsonb language plpgsql security definer set search_path=''
as $$
declare result jsonb; source_campaign_id uuid;
begin
  if auth.uid() is null or coalesce(cardinality(p_source_test_ids),0)=0 then
    return '{}'::jsonb;
  end if;
  if exists(select 1 from unnest(p_source_test_ids) requested(id)
    where not exists(select 1 from public.community_game_tests t
      join public.community_playtests c on c.id=t.playtest_id
      where t.id=requested.id and c.developer_id=auth.uid())) then
    raise exception 'A feedback report was not found or not owned.';
  end if;
  for source_campaign_id in
    select distinct t.playtest_id from public.community_game_tests t
    where t.id=any(p_source_test_ids) and t.playtest_id is not null
  loop
    perform public.expire_tester_campaign_invitations(source_campaign_id);
  end loop;
  select coalesce(jsonb_object_agg(grouped.source_test_id::text,grouped.status_rows),'{}'::jsonb) into result
  from (
    select coalesce(i.source_test_id,i.source_test_id_snapshot) source_test_id,
      jsonb_agg(jsonb_build_object('id',i.id,'status',i.status,'expires_at',i.expires_at,
        'campaign_id',i.campaign_id,'campaign_title',coalesce(c.title,'Campaign #'||r.sequence_number||' (not created yet)'),
        'sequence_number',r.sequence_number) order by i.created_at desc) status_rows
    from public.tester_campaign_invitations i
    join public.game_campaign_rounds r on r.id=i.campaign_round_id
    left join public.community_playtests c on c.id=i.campaign_id
    where i.developer_id=auth.uid()
      and coalesce(i.source_test_id,i.source_test_id_snapshot)=any(p_source_test_ids)
    group by coalesce(i.source_test_id,i.source_test_id_snapshot)
  ) grouped;
  return result;
end;
$$;
revoke all on function public.get_developer_tester_invitation_statuses(uuid[]) from public,anon;
grant execute on function public.get_developer_tester_invitation_statuses(uuid[]) to authenticated;

-- Responders acquire tester, capacity/sequence, round, and invitation locks in
-- that order. This keeps the existing response workflow from locking an
-- invitation before a cancellation or launch owns its campaign locks.
create or replace function public.respond_to_tester_campaign_invitation(
  p_invitation_id uuid,p_accept boolean,p_decline_reason text default null
)
returns uuid language plpgsql security definer set search_path=''
as $$
declare i public.tester_campaign_invitations; current_i public.tester_campaign_invitations;
        r public.game_campaign_rounds;
        c public.community_playtests; participation uuid:=gen_random_uuid(); has_participation boolean:=false;
begin
  if auth.uid() is null or not exists(
    select 1 from public.profiles where id=auth.uid() and 'tester'=any(roles)
  ) then raise exception 'Tester sign-in required.';end if;
  if current_setting('transaction_isolation')<>'read committed' then
    raise exception 'Retry using read committed.';
  end if;
  select * into i from public.tester_campaign_invitations
  where id=p_invitation_id and tester_id=auth.uid();
  if not found then raise exception 'Invitation not found or not owned.';end if;

  if p_accept then
    perform pg_advisory_xact_lock(hashtextextended('playtested:tester:'||auth.uid()::text,0));
  end if;
  -- Association/cancellation uses this sequence lock. Re-read the invitation
  -- after taking it, then choose the capacity lock from current state.
  perform pg_advisory_xact_lock(hashtextextended(
    'playtested:campaign-sequence:'||i.developer_id::text||':'||i.source_game_key,0));
  select * into current_i from public.tester_campaign_invitations
  where id=p_invitation_id and tester_id=auth.uid();
  if not found or current_i.status<>'pending'
     or current_i.campaign_round_id is distinct from i.campaign_round_id
     or current_i.developer_id is distinct from i.developer_id
     or current_i.source_game_key is distinct from i.source_game_key then
    raise exception 'Invitation state changed; reload and try again.';
  end if;
  if current_i.campaign_id is not null then
    perform pg_advisory_xact_lock(hashtextextended('playtested:capacity:'||current_i.campaign_id::text,0));
  end if;
  select * into r from public.game_campaign_rounds where id=current_i.campaign_round_id for update;
  if not found then raise exception 'Campaign round is unavailable.';end if;
  select * into i from public.tester_campaign_invitations
  where id=p_invitation_id and tester_id=auth.uid() for update;
  if not found or i.status<>'pending'
     or i.campaign_id is distinct from current_i.campaign_id
     or i.campaign_round_id is distinct from current_i.campaign_round_id
     or i.developer_id is distinct from current_i.developer_id
     or i.source_game_key is distinct from current_i.source_game_key then
    raise exception 'Invitation state changed; reload and try again.';
  end if;
  if i.expires_at is not null and i.expires_at<=clock_timestamp() then
    update public.tester_campaign_invitations
    set status='expired',responded_at=clock_timestamp() where id=i.id;
    perform public._create_notification(i.developer_id,'tester_campaign_invitation_expired',
      'Tester invitation expired','The tester invitation expired and the reserved place is available again.',
      '/my-submissions',case when i.campaign_id is null then null else 'playtest' end,
      i.campaign_id,'tester-invite-expired:'||i.id::text);
    return null;
  end if;

  if i.campaign_id is not null then
    select * into c from public.community_playtests where id=i.campaign_id;
    if not found or c.status='closed' then raise exception 'This campaign is no longer available.';end if;
  end if;
  if p_accept then
    if i.campaign_id is not null and c.status='open' and c.tester_hub_started_at is not null then
      select t.id into participation from public.community_game_tests t
      where t.playtest_id=i.campaign_id and t.tester_id=auth.uid()
        and not(t.status='reviewed' and t.review_outcome='rejected') for update;
      has_participation:=found;
      if exists(select 1 from public.community_game_tests t
        where t.tester_id=auth.uid() and t.id is distinct from participation
          and t.status in ('claimed','in_progress')
          and (t.reservation_expires_at is null or t.reservation_expires_at>clock_timestamp())) then
        raise exception 'Finish or release your current test before accepting this invitation.';
      end if;
      if not has_participation then
        participation:=gen_random_uuid();
        update public.tester_campaign_invitations
        set status='accepted',responded_at=clock_timestamp(),participation_id=participation
        where id=i.id;
        insert into public.community_game_tests(id,playtest_id,tester_id,status)
        values(participation,i.campaign_id,auth.uid(),'claimed');
      else
        update public.tester_campaign_invitations
        set status='accepted',responded_at=clock_timestamp(),participation_id=participation
        where id=i.id;
      end if;
    else
      update public.tester_campaign_invitations
      set status='accepted',responded_at=clock_timestamp() where id=i.id;
    end if;
    perform public._create_notification(i.developer_id,'tester_campaign_invitation_accepted',
      'Tester accepted your invitation',
      'A tester accepted the reserved place'||case when c.title is null then '.' else ' for '||c.title||'.' end,
      '/my-submissions',case when i.campaign_id is null then null else 'playtest' end,
      i.campaign_id,'tester-invite-accepted:'||i.id::text);
    return case when c.status='open' and c.tester_hub_started_at is not null then participation else null end;
  end if;

  update public.tester_campaign_invitations
  set status='declined',responded_at=clock_timestamp(),
      decline_reason=nullif(btrim(p_decline_reason),'')
  where id=i.id;
  perform public._create_notification(i.developer_id,'tester_campaign_invitation_declined',
    'Tester declined your invitation',
    'A tester declined the invitation'||case when c.title is null then '.' else ' for '||c.title||'.' end,
    '/my-submissions',case when i.campaign_id is null then null else 'playtest' end,
    i.campaign_id,'tester-invite-declined:'||i.id::text);
  return null;
end;
$$;
revoke all on function public.respond_to_tester_campaign_invitation(uuid,boolean,text) from public,anon;
grant execute on function public.respond_to_tester_campaign_invitation(uuid,boolean,text) to authenticated;

-- Expiry workers use the same capacity -> round -> invitation order as testers.
create or replace function public.expire_tester_campaign_invitations(p_campaign_id uuid default null)
returns integer language plpgsql security definer set search_path=''
as $$
declare candidate record; r public.game_campaign_rounds;
        i public.tester_campaign_invitations; current_i public.tester_campaign_invitations;
        changed integer:=0;
begin
  for candidate in
    select invitation.id,invitation.campaign_round_id,round.developer_id,round.game_key
    from public.tester_campaign_invitations invitation
    join public.game_campaign_rounds round on round.id=invitation.campaign_round_id
    where invitation.status='pending' and invitation.expires_at is not null
      and invitation.expires_at<=clock_timestamp()
      and invitation.campaign_id is not null
      and (p_campaign_id is null or invitation.campaign_id=p_campaign_id)
    order by round.developer_id,round.game_key,invitation.campaign_round_id,invitation.id
  loop
    -- Association and cancellation serialize on sequence before campaign
    -- capacity. Re-read campaign_id only after owning that sequence lock.
    perform pg_advisory_xact_lock(hashtextextended(
      'playtested:campaign-sequence:'||candidate.developer_id::text||':'||candidate.game_key,0));
    select * into current_i from public.tester_campaign_invitations
    where id=candidate.id;
    if not found or current_i.status<>'pending' or current_i.campaign_id is null
       or current_i.expires_at is null or current_i.expires_at>clock_timestamp()
       or current_i.campaign_round_id is distinct from candidate.campaign_round_id then
      continue;
    end if;
    perform pg_advisory_xact_lock(hashtextextended('playtested:capacity:'||current_i.campaign_id::text,0));
    select * into r from public.game_campaign_rounds
    where id=current_i.campaign_round_id for update;
    if not found then continue;end if;
    select * into i from public.tester_campaign_invitations
    where id=candidate.id for update;
    if not found or i.status<>'pending' or i.expires_at is null
       or i.expires_at>clock_timestamp()
       or i.campaign_id is distinct from current_i.campaign_id
       or i.campaign_round_id is distinct from current_i.campaign_round_id then continue;end if;
    update public.tester_campaign_invitations
    set status='expired',responded_at=clock_timestamp() where id=i.id;
    insert into public.notifications(recipient_id,kind,title,message,href,entity_type,entity_id,dedupe_key)
    select i.developer_id,'tester_campaign_invitation_expired','Tester invitation expired',
      coalesce(c.title,'Your campaign')||': the tester invitation expired and the reserved place is available again.',
      '/my-submissions','playtest',i.campaign_id,'tester-invite-expired:'||i.id::text
    from public.community_playtests c where c.id=i.campaign_id
    on conflict (recipient_id,dedupe_key) where dedupe_key is not null do nothing;
    changed:=changed+1;
  end loop;
  return changed;
end;
$$;
revoke all on function public.expire_tester_campaign_invitations(uuid) from public,anon,authenticated;
grant execute on function public.expire_tester_campaign_invitations(uuid) to service_role;

-- Claiming an accepted place follows capacity -> round -> invitation ordering.
-- The reservation is converted to participation under the same capacity lock.
create or replace function public.claim_accepted_tester_campaign_invitation(p_invitation_id uuid)
returns uuid language plpgsql security definer set search_path=''
as $$
declare i public.tester_campaign_invitations; current_i public.tester_campaign_invitations;
        r public.game_campaign_rounds;
        c public.community_playtests; participation uuid:=gen_random_uuid(); has_participation boolean:=false;
begin
  if auth.uid() is null then raise exception 'Tester sign-in required.';end if;
  select * into i from public.tester_campaign_invitations
  where id=p_invitation_id and tester_id=auth.uid();
  if not found or i.status<>'accepted' then
    raise exception 'Accepted invitation not found or not owned.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('playtested:tester:'||auth.uid()::text,0));
  perform pg_advisory_xact_lock(hashtextextended(
    'playtested:campaign-sequence:'||i.developer_id::text||':'||i.source_game_key,0));
  select * into current_i from public.tester_campaign_invitations
  where id=p_invitation_id and tester_id=auth.uid();
  if not found or current_i.status<>'accepted'
     or current_i.campaign_round_id is distinct from i.campaign_round_id
     or current_i.developer_id is distinct from i.developer_id
     or current_i.source_game_key is distinct from i.source_game_key then
    raise exception 'Invitation state changed; reload and try again.';
  end if;
  if current_i.campaign_id is null then raise exception 'This campaign has not been created yet.';end if;
  perform pg_advisory_xact_lock(hashtextextended('playtested:capacity:'||current_i.campaign_id::text,0));
  select * into r from public.game_campaign_rounds where id=current_i.campaign_round_id for update;
  if not found then raise exception 'Campaign round is unavailable.';end if;
  select * into i from public.tester_campaign_invitations
  where id=p_invitation_id and tester_id=auth.uid() for update;
  if not found or i.status<>'accepted' or i.campaign_id is null
     or i.campaign_id is distinct from current_i.campaign_id
     or i.campaign_round_id is distinct from current_i.campaign_round_id
     or i.developer_id is distinct from current_i.developer_id
     or i.source_game_key is distinct from current_i.source_game_key then
    raise exception 'Accepted invitation not found or not owned.';
  end if;
  if i.participation_id is not null then return i.participation_id;end if;
  select * into c from public.community_playtests where id=i.campaign_id;
  if c.status<>'open' or c.tester_hub_started_at is null then
    raise exception 'This campaign has not started yet.';
  end if;
  select t.id into participation from public.community_game_tests t
  where t.playtest_id=i.campaign_id and t.tester_id=auth.uid()
    and not(t.status='reviewed' and t.review_outcome='rejected')
  for update;
  has_participation:=found;
  if exists(select 1 from public.community_game_tests t
    where t.tester_id=auth.uid() and t.id is distinct from participation
      and t.status in ('claimed','in_progress')
      and (t.reservation_expires_at is null or t.reservation_expires_at>clock_timestamp())) then
    raise exception 'Finish or release your current test before claiming this invitation.';
  end if;
  if has_participation then
    update public.tester_campaign_invitations set participation_id=participation
    where id=i.id and participation_id is null;
    return participation;
  end if;
  participation:=gen_random_uuid();
  update public.tester_campaign_invitations set participation_id=participation
  where id=i.id and participation_id is null;
  insert into public.community_game_tests(id,playtest_id,tester_id,status)
  values(participation,i.campaign_id,auth.uid(),'claimed');
  return participation;
end;
$$;
revoke all on function public.claim_accepted_tester_campaign_invitation(uuid) from public,anon;
grant execute on function public.claim_accepted_tester_campaign_invitation(uuid) to authenticated;

create function public._cancel_campaign_round_reservations()
returns trigger language plpgsql security definer set search_path=''
as $$
declare rid uuid; round_row public.game_campaign_rounds; i record; completed boolean:=false; campaign_title text; entity_id uuid;
begin
  if tg_op='UPDATE' then
    if new.status is distinct from 'closed' then return new;end if;
    if old.status='closed' and old.completed_at is not distinct from new.completed_at then return new;end if;
    rid:=new.campaign_round_id;completed:=new.completed_at is not null;campaign_title:=new.title;entity_id:=new.id;
  else
    if old.completed_at is not null then
      raise exception 'Completed campaigns are retained for tester history and cannot be deleted.';
    end if;
    if exists(select 1 from public.community_game_tests t where t.playtest_id=old.id) then
      raise exception 'Campaigns with tester participation or feedback cannot be deleted. Close the campaign to preserve its records.';
    end if;
    rid:=old.campaign_round_id;completed:=old.completed_at is not null;campaign_title:=old.title;entity_id:=old.id;
  end if;
  -- Campaign cancellation uses the same sequence -> capacity -> round order
  -- as campaign creation and invitation acceptance.
  select * into round_row from public.game_campaign_rounds where id=rid;
  if found then
    perform pg_advisory_xact_lock(hashtextextended('playtested:campaign-sequence:'||round_row.developer_id::text||':'||round_row.game_key,0));
  end if;
  if entity_id is not null then
    perform pg_advisory_xact_lock(hashtextextended('playtested:capacity:'||entity_id::text,0));
  end if;
  select * into round_row from public.game_campaign_rounds where id=rid for update;
  if not found then
    if tg_op='DELETE' then return old;else return new;end if;
  end if;
  if tg_op='UPDATE' and old.status='closed' and old.completed_at is null
     and new.completed_at is not null and round_row.state='cancelled' then
    raise exception 'A cancelled campaign cannot later be marked completed.';
  end if;
  for i in
    update public.tester_campaign_invitations
    set status='cancelled',responded_at=coalesce(responded_at,clock_timestamp())
    where campaign_round_id=rid and status in ('pending','accepted')
    returning id,tester_id
  loop
    perform public._create_notification(i.tester_id,'tester_campaign_invitation_cancelled',
      case when completed then 'Campaign ended' else 'Campaign cancelled' end,
      coalesce(campaign_title,'The campaign')||case when completed
        then ' has ended. Your reserved place is no longer active.'
        else ' was cancelled. Your reserved place is no longer available.' end,
      '/tester/invitations','playtest',entity_id,
      'tester-invite-cancelled:'||i.id::text);
  end loop;
  if tg_op='DELETE' then
    perform set_config('playtested.cancel_round_authorized','on',true);
    return old;
  end if;
  if not completed then
    perform set_config('playtested.cancel_round_authorized','on',true);
  end if;
  update public.game_campaign_rounds
  set state=case when completed then 'completed' else 'cancelled' end,
      cancelled_at=case when completed then null else coalesce(cancelled_at,clock_timestamp()) end,
      updated_at=clock_timestamp()
  where id=rid and state not in ('completed','cancelled');
  return new;
end;
$$;
revoke all on function public._cancel_campaign_round_reservations() from public,anon,authenticated;

-- Replace the earlier campaign-only trigger so closure and hard deletion both
-- cancel active reservations, retain round history, and notify testers once.
drop trigger if exists cancel_campaign_invitations on public.community_playtests;
create trigger cancel_campaign_round_reservations
after update of status,completed_at on public.community_playtests
for each row execute function public._cancel_campaign_round_reservations();
create trigger delete_campaign_round_reservations
before delete on public.community_playtests
for each row execute function public._cancel_campaign_round_reservations();

create function public._retire_deleted_campaign_round()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
  update public.game_campaign_rounds
  set state='cancelled',cancelled_at=coalesce(cancelled_at,clock_timestamp()),updated_at=clock_timestamp()
  where id=old.campaign_round_id and state not in ('completed','cancelled');
  return old;
end;
$$;
revoke all on function public._retire_deleted_campaign_round() from public,anon,authenticated;
create trigger retire_deleted_campaign_round
after delete on public.community_playtests
for each row execute function public._retire_deleted_campaign_round();

create function public.cancel_game_campaign_round(p_round_id uuid)
returns void language plpgsql security definer set search_path=''
as $$
declare r public.game_campaign_rounds; i record;
begin
  if auth.uid() is null then raise exception 'Developer sign-in required.';end if;
  select * into r from public.game_campaign_rounds where id=p_round_id;
  if not found or r.developer_id is distinct from auth.uid() then
    raise exception 'Campaign round not found or not owned.';
  end if;
  if r.state<>'reserved' or exists(select 1 from public.community_playtests c where c.campaign_round_id=r.id) then
    raise exception 'Only an uncreated reserved campaign round can be cancelled directly.';
  end if;

  -- Acquire invitation-row locks only after the sequence lock and round lock.
  perform pg_advisory_xact_lock(hashtextextended('playtested:campaign-sequence:'||r.developer_id::text||':'||r.game_key,0));
  select * into r from public.game_campaign_rounds where id=p_round_id for update;
  if not found or r.state<>'reserved' then raise exception 'Campaign round is no longer available.';end if;
  for i in
    update public.tester_campaign_invitations
    set status='cancelled',responded_at=coalesce(responded_at,clock_timestamp())
    where campaign_round_id=r.id and status in ('pending','accepted')
    returning id,tester_id
  loop
    perform public._create_notification(i.tester_id,'tester_campaign_invitation_cancelled',
      'Campaign reservation cancelled',
      'The developer cancelled the reserved campaign round. Your place is no longer reserved.',
      '/tester/invitations',null,null,'tester-invite-cancelled:'||i.id::text);
  end loop;
  perform set_config('playtested.cancel_round_authorized','on',true);
  update public.game_campaign_rounds
  set state='cancelled',cancelled_at=clock_timestamp(),updated_at=clock_timestamp()
  where id=r.id;
end;
$$;
revoke all on function public.cancel_game_campaign_round(uuid) from public,anon;
grant execute on function public.cancel_game_campaign_round(uuid) to authenticated;

create function public._guard_campaign_round_identity()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
  if new.id is distinct from old.id
     or new.developer_id is distinct from old.developer_id
     or new.game_key is distinct from old.game_key
     or new.sequence_number is distinct from old.sequence_number then
    raise exception 'Campaign round identity and sequence are immutable.';
  end if;
  if old.state in ('completed','cancelled') and new.state is distinct from old.state then
    raise exception 'Completed and cancelled campaign rounds are terminal.';
  end if;
  if old.state='reserved' and new.state not in ('reserved','campaign_created','cancelled') then
    raise exception 'Invalid reserved campaign-round transition.';
  end if;
  if old.state='campaign_created' and new.state not in ('campaign_created','completed','cancelled') then
    raise exception 'Invalid campaign-round transition.';
  end if;
  if old.state='closed_unclassified' and new.state not in ('closed_unclassified','completed','cancelled') then
    raise exception 'Invalid unclassified campaign-round transition.';
  end if;
  if new.state='cancelled' then
    if current_setting('playtested.cancel_round_authorized',true) is distinct from 'on' then
      raise exception 'Cancel a campaign round through its transactional cancellation path.';
    end if;
    new.cancelled_at:=coalesce(new.cancelled_at,clock_timestamp());
  else
    new.cancelled_at:=null;
  end if;
  if new.state='cancelled' and exists (
    select 1 from public.community_playtests c
    where c.campaign_round_id=new.id and c.status<>'closed'
  ) then
    raise exception 'Close or delete the associated campaign before cancelling its round.';
  end if;
  return new;
end;
$$;
revoke all on function public._guard_campaign_round_identity() from public,anon,authenticated;
create trigger guard_campaign_round_identity
before update on public.game_campaign_rounds
for each row execute function public._guard_campaign_round_identity();

-- Deferred cross-table validation permits campaign insertion to reserve its
-- round in the BEFORE trigger and finish the association in the same transaction.
create function public._assert_campaign_round_integrity()
returns trigger language plpgsql security definer set search_path=''
as $$
declare rid uuid; r public.game_campaign_rounds; c public.community_playtests; has_campaign boolean;
begin
  if tg_table_name='game_campaign_rounds' then
    if tg_op='DELETE' then rid:=old.id;else rid:=new.id;end if;
  else
    if tg_op='DELETE' then rid:=old.campaign_round_id;else rid:=new.campaign_round_id;end if;
  end if;
  if rid is null then return null;end if;
  select * into r from public.game_campaign_rounds where id=rid;
  if not found then return null;end if;
  select * into c from public.community_playtests where campaign_round_id=rid;
  has_campaign:=found;
  if has_campaign then
    if c.developer_id is distinct from r.developer_id
       or public._feedback_campaign_game_key(c.id) is distinct from r.game_key then
      raise exception 'Campaign and round developer/game identities do not agree.';
    end if;
  end if;
  if (r.state='reserved' and has_campaign)
     or (r.state in ('campaign_created','completed','closed_unclassified') and not has_campaign)
     or (r.state='campaign_created' and c.status='closed')
     or (r.state='completed' and (c.status is distinct from 'closed' or c.completed_at is null))
     or (r.state='closed_unclassified' and (c.status is distinct from 'closed' or c.completed_at is not null))
     or (r.state='cancelled' and has_campaign
         and (c.status<>'closed' or c.completed_at is not null)) then
    raise exception 'Campaign and campaign-round lifecycle states do not agree.';
  end if;
  if exists (
    select 1 from public.tester_campaign_invitations i
    where i.campaign_round_id=rid and (
      (i.campaign_id is not null and (not has_campaign or i.campaign_id is distinct from c.id))
      or (i.campaign_id is null and i.status in ('pending','accepted') and r.state<>'reserved')
      or (i.status in ('pending','accepted') and r.state='cancelled')
    )
  ) then
    raise exception 'Invitation campaign, round, and lifecycle state do not agree.';
  end if;
  return null;
end;
$$;
revoke all on function public._assert_campaign_round_integrity() from public,anon,authenticated;
create constraint trigger assert_campaign_round_from_campaign
after insert or update or delete on public.community_playtests
deferrable initially deferred for each row
execute function public._assert_campaign_round_integrity();
create constraint trigger assert_campaign_round_from_round
after insert or update or delete on public.game_campaign_rounds
deferrable initially deferred for each row
execute function public._assert_campaign_round_integrity();
create constraint trigger assert_campaign_round_from_invitation
after insert or update or delete on public.tester_campaign_invitations
deferrable initially deferred for each row
execute function public._assert_campaign_round_integrity();

-- Keep the existing launch trigger, but ensure its deadline is based only on
-- tester_hub_started_at. A launch delayed beyond the window expires immediately.
create or replace function public._activate_campaign_invitation_deadlines()
returns trigger language plpgsql security definer set search_path=''
as $$
declare expiry_window interval;
begin
  if new.tester_hub_started_at is not null
     and old.tester_hub_started_at is distinct from new.tester_hub_started_at then
    select p.expiry_window into expiry_window
    from public.tester_campaign_invitation_policy p where p.singleton;
    update public.tester_campaign_invitations
    set expires_at=new.tester_hub_started_at+expiry_window
    where campaign_round_id=new.campaign_round_id and status='pending';
    perform public.expire_tester_campaign_invitations(new.id);
  end if;
  return new;
end;
$$;
revoke all on function public._activate_campaign_invitation_deadlines() from public,anon,authenticated;
-- Re-establish the trigger explicitly. The earlier migration creates this
-- trigger, but drop/recreate makes this migration self-contained and safe
-- whether that trigger is already present or not.
drop trigger if exists activate_campaign_invitation_deadlines on public.community_playtests;
create trigger activate_campaign_invitation_deadlines
after update on public.community_playtests
for each row
when (new.tester_hub_started_at is not null
  and old.tester_hub_started_at is distinct from new.tester_hub_started_at)
execute function public._activate_campaign_invitation_deadlines();

comment on table public.game_campaign_rounds is
  'Stable per-developer, canonical-game campaign sequence. Reserved rounds can exist before a campaign; cancelled sequence numbers are retained and never reused.';
comment on table public.game_campaign_sequence_state is
  'Transactionally maintained next sequence number per developer and canonical game identity.';
comment on column public.community_playtests.campaign_round_id is
  'Stable sequence row assigned to this campaign; legacy create RPC inserts are assigned by a database trigger.';
comment on column public.tester_campaign_invitations.campaign_round_id is
  'Required sequence reservation target; legacy campaign-bound RPC inserts derive it from the campaign.';
comment on column public.tester_campaign_invitations.source_test_id_snapshot is
  'Immutable source feedback id retained as provenance if the source feedback row is later deleted.';
comment on column public.tester_campaign_invitations.source_campaign_id_snapshot is
  'Immutable source campaign id retained as provenance without blocking source campaign deletion.';
comment on column public.tester_campaign_invitations.source_game_key is
  'Canonical source game identity captured when the accepted tester feedback is validated.';

notify pgrst,'reload schema';
commit;
