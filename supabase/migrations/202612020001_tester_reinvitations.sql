begin;

-- Scheduled launches and expiry are required behavior, so never silently install
-- the feature without its database scheduler.
do $$begin
 if to_regprocedure('cron.schedule(text,text,text)') is null then
   execute 'create extension if not exists pg_cron with schema pg_catalog';
 end if;
 if to_regprocedure('cron.schedule(text,text,text)') is null then
   raise exception 'pg_cron is required for scheduled campaign launches and invitation expiry.';
 end if;
end$$;

-- A scheduled campaign remains a draft until its start instant. Its reservations
-- count immediately, while invitation response time begins only at launch.
alter table public.community_playtests add column scheduled_start_at timestamptz;

create table public.tester_campaign_invitation_policy (
  singleton boolean primary key default true check(singleton),
  expiry_window interval not null default interval '72 hours'
    check(expiry_window>interval '0 seconds' and expiry_window<=interval '720 hours'),
  updated_at timestamptz not null default clock_timestamp()
);
insert into public.tester_campaign_invitation_policy(singleton) values(true);
alter table public.tester_campaign_invitation_policy enable row level security;
revoke all on public.tester_campaign_invitation_policy from public,anon,authenticated;

create table public.tester_campaign_invitations (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.community_playtests(id) on delete cascade,
  tester_id uuid not null references public.profiles(id) on delete cascade,
  developer_id uuid not null references auth.users(id) on delete cascade,
  source_test_id uuid not null references public.community_game_tests(id) on delete restrict,
  status text not null default 'pending' check(status in ('pending','accepted','declined','expired','cancelled')),
  decline_reason text check(decline_reason is null or char_length(btrim(decline_reason))<=500),
  created_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz,
  responded_at timestamptz,
  participation_id uuid references public.community_game_tests(id) on delete set null,
  constraint tester_campaign_invitation_response_state check (
    (status='pending' and responded_at is null and participation_id is null)
    or (status='accepted' and responded_at is not null)
    or (status in ('declined','expired','cancelled') and responded_at is not null)
  )
);
alter table public.tester_campaign_invitations drop constraint tester_campaign_invitations_participation_id_fkey;
alter table public.tester_campaign_invitations add constraint tester_campaign_invitation_participation_fk
  foreign key(participation_id) references public.community_game_tests(id) on delete set null deferrable initially deferred;

create unique index tester_campaign_invitation_one_pending
  on public.tester_campaign_invitations(campaign_id,tester_id) where status='pending';
create index tester_campaign_invitation_tester_idx
  on public.tester_campaign_invitations(tester_id,status,created_at desc);
create index tester_campaign_invitation_developer_idx
  on public.tester_campaign_invitations(developer_id,campaign_id,created_at desc);

alter table public.tester_campaign_invitations enable row level security;
revoke all on public.tester_campaign_invitations from public,anon,authenticated;

-- Pending and accepted prelaunch invitations reserve capacity. Once a participation
-- row exists it represents the place, so the invitation is no longer counted too.
create or replace function public.campaign_places(p_id uuid)
returns table(submitted integer,testing integer,available integer)
language sql volatile security definer set search_path=''
as $$
 with occupied as materialized (
   select t.*,public._feedback_report_holds_place(t.id,t.status,t.review_outcome,t.reservation_expires_at,t.replacement_at) holds
   from public.community_game_tests t where t.playtest_id=p_id
 ), counts as (
   select count(*) filter(where holds and status in('submitted','reviewed'))::integer submitted,
          count(*) filter(where holds and status in('claimed','in_progress'))::integer testing,
          count(*) filter(where holds)::integer total
   from occupied
 ), invites as (
   select count(*)::integer total from public.tester_campaign_invitations i
   where i.campaign_id=p_id and (
     (i.status='pending' and (i.expires_at is null or i.expires_at>clock_timestamp()))
     or (i.status='accepted' and i.participation_id is null)
   )
     and not exists(
       select 1 from public.community_game_tests t
       where t.playtest_id=i.campaign_id and t.tester_id=i.tester_id
         and public._feedback_report_holds_place(t.id,t.status,t.review_outcome,t.reservation_expires_at,t.replacement_at)
     )
 )
 select counts.submitted,counts.testing,
   greatest(0,coalesce((select target_testers from public.community_playtests where id=p_id),0)-counts.total-invites.total)
 from counts cross join invites;
$$;

create or replace function public.expire_tester_campaign_invitations(p_campaign_id uuid default null)
returns integer language plpgsql security definer set search_path=''
as $$
declare changed integer;
begin
 with expired as (
   update public.tester_campaign_invitations i
   set status='expired',responded_at=clock_timestamp()
   where i.status='pending' and i.expires_at is not null and i.expires_at<=clock_timestamp()
     and (p_campaign_id is null or i.campaign_id=p_campaign_id)
   returning i.id,i.developer_id,i.tester_id,i.campaign_id
 )
 insert into public.notifications(recipient_id,kind,title,message,href,entity_type,entity_id,dedupe_key)
 select e.developer_id,'tester_campaign_invitation_expired','Tester invitation expired',
   coalesce(c.title,'Your campaign')||': the tester invitation expired and the reserved place is available again.',
   '/my-submissions','playtest',e.campaign_id,'tester-invite-expired:'||e.id::text
 from expired e join public.community_playtests c on c.id=e.campaign_id
 on conflict (recipient_id,dedupe_key) where dedupe_key is not null do nothing;
 get diagnostics changed=row_count;
 return changed;
end;
$$;

create function public.get_developer_tester_invitations(p_campaign_id uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare result jsonb;
begin
 if not exists(select 1 from public.community_playtests where id=p_campaign_id and developer_id=auth.uid()) then
   raise exception 'Campaign not found or not owned.';
 end if;
 perform public.expire_tester_campaign_invitations(p_campaign_id);
 select coalesce(jsonb_object_agg(grouped.source_test_id::text,grouped.statuses),'{}'::jsonb) into result
 from (
   select i.source_test_id,jsonb_agg(jsonb_build_object(
     'id',i.id,'status',i.status,'campaign_id',i.campaign_id,'campaign_title',c.title,
     'expires_at',i.expires_at,'responded_at',i.responded_at,'decline_reason',i.decline_reason
   ) order by i.created_at desc) statuses
   from public.tester_campaign_invitations i join public.community_playtests c on c.id=i.campaign_id
   where i.campaign_id=p_campaign_id and i.developer_id=auth.uid()
   group by i.source_test_id
 ) grouped;
 return result;
end;
$$;

create function public.get_developer_tester_invitations_for_campaigns(p_campaign_ids uuid[])
returns jsonb language plpgsql security definer set search_path=''
as $$declare result jsonb;campaign uuid;begin
 if auth.uid() is null or coalesce(cardinality(p_campaign_ids),0)=0 then raise exception 'Campaigns are required.';end if;
 if exists(select 1 from unnest(p_campaign_ids) ids(id) where not exists(select 1 from public.community_playtests c where c.id=ids.id and c.developer_id=auth.uid())) then
   raise exception 'A campaign was not found or not owned.';
 end if;
 for campaign in select distinct unnest(p_campaign_ids) loop perform public.expire_tester_campaign_invitations(campaign);end loop;
 select coalesce(jsonb_object_agg(grouped.source_test_id::text,grouped.statuses),'{}'::jsonb) into result
 from (
   select i.source_test_id,jsonb_agg(jsonb_build_object(
     'id',i.id,'status',i.status,'campaign_id',i.campaign_id,'campaign_title',c.title,
     'expires_at',i.expires_at,'responded_at',i.responded_at,'decline_reason',i.decline_reason
   ) order by i.created_at desc) statuses
   from public.tester_campaign_invitations i join public.community_playtests c on c.id=i.campaign_id
   where i.campaign_id=any(p_campaign_ids) and i.developer_id=auth.uid()
   group by i.source_test_id
 ) grouped;
 return result;
end;$$;

create function public.invite_previous_tester(p_campaign_id uuid,p_source_test_id uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare c public.community_playtests; prior public.community_game_tests; invitation uuid; deadline timestamptz; game_name text; expiry_window interval;
begin
 if auth.uid() is null then raise exception 'Developer sign-in required.'; end if;
 if current_setting('transaction_isolation')<>'read committed' then raise exception 'Retry using read committed.'; end if;
 perform public.expire_tester_campaign_invitations(p_campaign_id);
 select * into c from public.community_playtests where id=p_campaign_id and developer_id=auth.uid() for update;
 if not found then raise exception 'Campaign not found or not owned.'; end if;
 if not (c.status='open' or (c.status='draft' and c.scheduled_start_at>clock_timestamp())) or c.completed_at is not null then raise exception 'Choose an open or scheduled campaign.'; end if;
 select coalesce(ig.title,ag.title,gs.title,c.title) into game_name
 from public.community_playtests cp left join public.imported_games ig on ig.id=cp.imported_game_id
 left join public.approved_games ag on ag.id=cp.approved_game_id left join public.game_submissions gs on gs.id=cp.submission_id
 where cp.id=p_campaign_id;
 perform pg_advisory_xact_lock(hashtextextended('playtested:capacity:'||p_campaign_id::text,0));
 select * into prior from public.community_game_tests where id=p_source_test_id and status='reviewed' and review_outcome='accepted';
 if not found then raise exception 'An accepted previous tester report is required.'; end if;
 if prior.tester_id=auth.uid() then raise exception 'A tester cannot invite themselves.'; end if;
 if public._feedback_report_game_key(prior.id) is distinct from public._feedback_campaign_game_key(p_campaign_id) then
   raise exception 'Tester has not previously tested this game.';
 end if;
 if (select available from public.campaign_places(p_campaign_id))<=0 then raise exception 'This campaign is full.'; end if;
 if exists(select 1 from public.community_game_tests t where t.playtest_id=p_campaign_id and t.tester_id=prior.tester_id
   and public._feedback_report_holds_place(t.id,t.status,t.review_outcome,t.reservation_expires_at,t.replacement_at)) then
   raise exception 'This tester already has a place in the campaign.';
 end if;
 if exists(select 1 from public.tester_campaign_invitations where campaign_id=p_campaign_id and tester_id=prior.tester_id and status in('pending','accepted')) then
   raise exception 'This tester already has an active or accepted invitation.';
 end if;
 select p.expiry_window into expiry_window from public.tester_campaign_invitation_policy p where p.singleton;
 deadline:=case when c.status='open' then clock_timestamp()+expiry_window else null end;
 insert into public.tester_campaign_invitations(campaign_id,tester_id,developer_id,source_test_id,expires_at)
 values(p_campaign_id,prior.tester_id,auth.uid(),prior.id,deadline) returning id into invitation;
 perform public._create_notification(prior.tester_id,'tester_campaign_invitation','A place has been reserved for you',
   coalesce(game_name,c.title,'This game')||' wants you back for '||c.title||'. A place has been reserved for you.'||case when deadline is null then ' You can accept before the campaign starts.' else ' You have '||ceil(extract(epoch from expiry_window)/3600)::integer||' hours to respond.' end,
   '/tester/invitations','playtest',p_campaign_id,'tester-invite:'||invitation::text);
 return jsonb_build_object('id',invitation,'expires_at',deadline);
end;
$$;

create function public.get_my_tester_campaign_invitations()
returns setof jsonb language plpgsql security definer set search_path=''
as $$
begin
 perform public.expire_tester_campaign_invitations(null);
 return query select jsonb_build_object('id',i.id,'status',i.status,'campaign_id',i.campaign_id,
   'created_at',i.created_at,'expires_at',i.expires_at,'decline_reason',i.decline_reason,
   'campaign_title',c.title,'game_title',coalesce(ig.title,ag.title,gs.title,c.title),
   'campaign_status',c.status,'scheduled_start_at',c.scheduled_start_at,'participation_id',i.participation_id)
 from public.tester_campaign_invitations i join public.community_playtests c on c.id=i.campaign_id
 left join public.imported_games ig on ig.id=c.imported_game_id
 left join public.approved_games ag on ag.id=c.approved_game_id
 left join public.game_submissions gs on gs.id=c.submission_id
 where i.tester_id=auth.uid() order by i.created_at desc;
end;
$$;

create function public.respond_to_tester_campaign_invitation(p_invitation_id uuid,p_accept boolean,p_decline_reason text default null)
returns uuid language plpgsql security definer set search_path=''
as $$
declare i public.tester_campaign_invitations; participation uuid:=gen_random_uuid(); c public.community_playtests;
begin
 if auth.uid() is null then raise exception 'Tester sign-in required.'; end if;
 if not exists(select 1 from public.profiles where id=auth.uid() and 'tester'=any(roles)) then raise exception 'Tester sign-in required.'; end if;
 select * into i from public.tester_campaign_invitations where id=p_invitation_id and tester_id=auth.uid() for update;
 if not found then raise exception 'Invitation not found or not owned.'; end if;
 if i.status<>'pending' then raise exception 'This invitation has already been answered.'; end if;
 if i.expires_at is not null and i.expires_at<=clock_timestamp() then
   update public.tester_campaign_invitations set status='expired',responded_at=clock_timestamp() where id=i.id;
   perform public._create_notification(i.developer_id,'tester_campaign_invitation_expired','Tester invitation expired',
     'The tester invitation expired and the reserved place is available again.','/my-submissions','playtest',i.campaign_id,'tester-invite-expired:'||i.id::text);
   return null;
 end if;
 if p_accept then
   perform pg_advisory_xact_lock(hashtextextended('playtested:tester:'||auth.uid()::text,0));
   perform pg_advisory_xact_lock(hashtextextended('playtested:capacity:'||i.campaign_id::text,0));
   if exists(select 1 from public.community_playtests campaign where campaign.id=i.campaign_id and campaign.status='open' and campaign.tester_hub_started_at is not null)
      and exists(select 1 from public.community_game_tests where tester_id=auth.uid() and status in('claimed','in_progress') and (reservation_expires_at is null or reservation_expires_at>clock_timestamp())) then
     raise exception 'Finish or release your current test before accepting this invitation.';
   end if;
   select * into c from public.community_playtests where id=i.campaign_id;
   if c.status='open' and c.tester_hub_started_at is not null then
     select t.id into participation from public.community_game_tests t
     where t.playtest_id=i.campaign_id and t.tester_id=auth.uid()
       and not(t.status='reviewed' and t.review_outcome='rejected')
     for update;
     if not found then
       participation:=gen_random_uuid();
       update public.tester_campaign_invitations set status='accepted',responded_at=clock_timestamp(),participation_id=participation where id=i.id;
       insert into public.community_game_tests(id,playtest_id,tester_id,status)
         values(participation,i.campaign_id,auth.uid(),'claimed');
     else
       update public.tester_campaign_invitations set status='accepted',responded_at=clock_timestamp(),participation_id=participation where id=i.id;
     end if;
   else
     update public.tester_campaign_invitations set status='accepted',responded_at=clock_timestamp() where id=i.id;
   end if;
   perform public._create_notification(i.developer_id,'tester_campaign_invitation_accepted','Tester accepted your invitation',
     'A tester accepted the reserved place for '||coalesce(c.title,'your campaign')||'.','/my-submissions','playtest',i.campaign_id,'tester-invite-accepted:'||i.id::text);
   return case when c.status='open' and c.tester_hub_started_at is not null then participation else null end;
 else
   update public.tester_campaign_invitations set status='declined',responded_at=clock_timestamp(),decline_reason=nullif(btrim(p_decline_reason),'') where id=i.id;
   select * into c from public.community_playtests where id=i.campaign_id;
   perform public._create_notification(i.developer_id,'tester_campaign_invitation_declined','Tester declined your invitation',
     'A tester declined the invitation for '||coalesce(c.title,'your campaign')||'.','/my-submissions','playtest',i.campaign_id,'tester-invite-declined:'||i.id::text);
   return null;
 end if;
end;
$$;

-- Campaigns remain unpublished drafts until their scheduled instant. The campaign
-- launch trigger stamps tester_hub_started_at, which starts the invitation clock.
create function public.set_community_playtest_schedule(p_playtest_id uuid,p_scheduled_start_at timestamptz)
returns timestamptz language plpgsql security definer set search_path=''
as $schedule$
declare c public.community_playtests;v_owner_id uuid;
begin
 select * into c from public.community_playtests where id=p_playtest_id for update;
 if not found then raise exception 'Campaign not found or not owned.';end if;
 v_owner_id:=coalesce(playtested_studios.shared_owner(
   case when c.imported_game_id is not null then 'imported' when c.approved_game_id is not null then 'approved' else 'submission' end,
   coalesce(c.imported_game_id,c.approved_game_id,c.submission_id),true
 ),auth.uid());
 if v_owner_id is distinct from c.developer_id then raise exception 'Campaign not found or not owned.';end if;
 if c.status<>'draft' or c.tester_hub_started_at is not null then raise exception 'Only an unpublished campaign can be scheduled or postponed.';end if;
 if p_scheduled_start_at is not null and p_scheduled_start_at<=clock_timestamp() then raise exception 'Choose a future start date.';end if;
 update public.community_playtests set scheduled_start_at=p_scheduled_start_at where id=p_playtest_id;
 return p_scheduled_start_at;
end;
$schedule$;

create function public.process_scheduled_community_playtests()
returns integer language plpgsql security definer set search_path=''
as $$declare changed integer;begin
 update public.community_playtests set status='open'
 where status='draft' and scheduled_start_at is not null and scheduled_start_at<=clock_timestamp() and completed_at is null;
 get diagnostics changed=row_count;return changed;
end;$$;

create function public._activate_campaign_invitation_deadlines()
returns trigger language plpgsql security definer set search_path=''
as $$declare expiry_policy interval;begin
 if new.tester_hub_started_at is not null and old.tester_hub_started_at is distinct from new.tester_hub_started_at then
   select expiry_window into expiry_policy from public.tester_campaign_invitation_policy where singleton;
   update public.tester_campaign_invitations set expires_at=new.tester_hub_started_at+expiry_policy
   where campaign_id=new.id and status='pending';
 end if;
 return new;
end;$$;
create trigger activate_campaign_invitation_deadlines after update on public.community_playtests
for each row when (new.tester_hub_started_at is not null and old.tester_hub_started_at is distinct from new.tester_hub_started_at)
execute function public._activate_campaign_invitation_deadlines();

create function public._cancel_campaign_invitations()
returns trigger language plpgsql security definer set search_path=''
as $$begin
 if new.status='closed' and old.status is distinct from new.status then
   with cancelled as(
     update public.tester_campaign_invitations set status='cancelled',responded_at=clock_timestamp()
     where campaign_id=new.id and status in('pending','accepted') returning id,tester_id
   )
   insert into public.notifications(recipient_id,kind,title,message,href,entity_type,entity_id,dedupe_key)
   select x.tester_id,'tester_campaign_invitation_cancelled','Campaign cancelled',
     coalesce(new.title,'The campaign')||' was cancelled. Your reserved place is no longer needed.',
     '/tester/invitations','playtest',new.id,'tester-invite-cancelled:'||x.id::text
   from cancelled x on conflict(recipient_id,dedupe_key) where dedupe_key is not null do nothing;
 end if;
 return new;
end;$$;
create trigger cancel_campaign_invitations after update of status on public.community_playtests
for each row execute function public._cancel_campaign_invitations();

create function public.claim_accepted_tester_campaign_invitation(p_invitation_id uuid)
returns uuid language plpgsql security definer set search_path=''
as $$declare i public.tester_campaign_invitations;c public.community_playtests;participation uuid:=gen_random_uuid();begin
 select * into i from public.tester_campaign_invitations where id=p_invitation_id and tester_id=auth.uid() for update;
 if not found or i.status<>'accepted' then raise exception 'Accepted invitation not found or not owned.';end if;
 if i.participation_id is not null then return i.participation_id;end if;
 select * into c from public.community_playtests where id=i.campaign_id;
 if c.status<>'open' or c.tester_hub_started_at is null then raise exception 'This campaign has not started yet.';end if;
 perform pg_advisory_xact_lock(hashtextextended('playtested:capacity:'||i.campaign_id::text,0));
 select t.id into participation from public.community_game_tests t
 where t.playtest_id=i.campaign_id and t.tester_id=auth.uid()
   and not(t.status='reviewed' and t.review_outcome='rejected')
 for update;
 if found then
   update public.tester_campaign_invitations set participation_id=participation where id=i.id and participation_id is null;
   return participation;
 end if;
 participation:=gen_random_uuid();
 update public.tester_campaign_invitations set participation_id=participation where id=i.id and participation_id is null;
 insert into public.community_game_tests(id,playtest_id,tester_id,status) values(participation,i.campaign_id,auth.uid(),'claimed');
 return participation;
end;$$;

do $$declare current_check text;begin
 select pg_get_expr(conbin,conrelid) into current_check from pg_constraint
 where conrelid='public.notifications'::regclass and conname='notifications_kind_check';
 if current_check is null then raise exception 'Expected notification kind constraint.'; end if;
 alter table public.notifications drop constraint notifications_kind_check;
 execute format('alter table public.notifications add constraint notifications_kind_check check ((%s) or kind in (%L,%L,%L,%L,%L))',
   current_check,'tester_campaign_invitation','tester_campaign_invitation_accepted','tester_campaign_invitation_declined','tester_campaign_invitation_expired','tester_campaign_invitation_cancelled');
end$$;

create or replace function public._create_notification(
  p_recipient uuid,p_kind text,p_title text,p_message text,p_href text default null,
  p_entity_type text default null,p_entity_id uuid default null,p_dedupe_key text default null
) returns bigint language plpgsql security definer set search_path='' as $$
declare v_id bigint;v_reserved uuid;
begin
 if p_recipient is null or not exists(select 1 from public.profiles where id=p_recipient) then raise exception 'Notification recipient is unavailable.';end if;
 if p_kind is null then raise exception 'Notification type is required.';end if;
 if nullif(btrim(p_title),'') is null or char_length(btrim(p_title))>120 then raise exception 'Notification title is invalid.';end if;
 if nullif(btrim(p_message),'') is null or char_length(btrim(p_message))>500 then raise exception 'Notification message is invalid.';end if;
 if p_href is not null and (left(p_href,1)<>'/' or left(p_href,2)='//') then raise exception 'Notification destination must be an internal path.';end if;
 if (p_entity_type is null)<>(p_entity_id is null) then raise exception 'Notification entity reference is incomplete.';end if;
 if p_entity_type is not null and p_entity_type not in('submission','playtest','game') then raise exception 'Unsupported notification entity type.';end if;
 if p_dedupe_key is not null then
   insert into public.notification_delivery_keys(recipient_id,dedupe_key) values(p_recipient,p_dedupe_key) on conflict do nothing returning recipient_id into v_reserved;
   if v_reserved is null then return (select id from public.notifications where recipient_id=p_recipient and dedupe_key=p_dedupe_key);end if;
 end if;
 insert into public.notifications(recipient_id,kind,title,message,href,entity_type,entity_id,dedupe_key)
 values(p_recipient,p_kind,btrim(p_title),btrim(p_message),p_href,p_entity_type,p_entity_id,p_dedupe_key)
 on conflict(recipient_id,dedupe_key) where dedupe_key is not null do nothing returning id into v_id;
 if v_id is null and p_dedupe_key is not null then select id into v_id from public.notifications where recipient_id=p_recipient and dedupe_key=p_dedupe_key;end if;
 return v_id;
end;$$;

revoke all on function public._create_notification(uuid,text,text,text,text,text,uuid,text) from public,anon,authenticated;
grant execute on function public._create_notification(uuid,text,text,text,text,text,uuid,text) to service_role;

-- The invitation table is never directly writable by clients. RPCs enforce ownership
-- and tester identity; expiry frees capacity from expires_at even before this worker runs.
do $$declare f regprocedure;begin
 for f in select oid::regprocedure from pg_proc where pronamespace='public'::regnamespace and proname in('expire_tester_campaign_invitations','get_developer_tester_invitations','get_developer_tester_invitations_for_campaigns','invite_previous_tester','get_my_tester_campaign_invitations','respond_to_tester_campaign_invitation') loop
   execute format('revoke all on function %s from public,anon',f);
 end loop;
end$$;
grant execute on function public.get_developer_tester_invitations(uuid),public.get_developer_tester_invitations_for_campaigns(uuid[]),public.invite_previous_tester(uuid,uuid),public.get_my_tester_campaign_invitations(),public.respond_to_tester_campaign_invitation(uuid,boolean,text) to authenticated;
revoke all on function public.set_community_playtest_schedule(uuid,timestamptz),public.process_scheduled_community_playtests(),public.claim_accepted_tester_campaign_invitation(uuid) from public,anon;
grant execute on function public.set_community_playtest_schedule(uuid,timestamptz),public.claim_accepted_tester_campaign_invitation(uuid) to authenticated;
grant execute on function public.process_scheduled_community_playtests() to service_role;
grant execute on function public.expire_tester_campaign_invitations(uuid) to service_role;

-- Supabase Cron runs these as database jobs; scheduled campaigns do not depend on
-- a developer session or a tester visiting the site.
select cron.schedule('playtested-expire-tester-invitations','*/5 * * * *','select public.expire_tester_campaign_invitations(null)');
select cron.schedule('playtested-launch-scheduled-campaigns','* * * * *','select public.process_scheduled_community_playtests()');

commit;
