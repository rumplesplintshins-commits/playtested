begin;

-- A bounded, non-billable trial policy for one studio workspace.
insert into public.developer_plan_policy(plan,launch_limit,launch_window,launch_gap,rank_targeting,genre_targeting)
values('trial',2,interval '30 days',interval '0',false,false)
on conflict(plan) do update set launch_limit=excluded.launch_limit,launch_window=excluded.launch_window,
 launch_gap=excluded.launch_gap,rank_targeting=excluded.rank_targeting,genre_targeting=excluded.genre_targeting;

alter table playtested_studios.entitlements
 add column if not exists expires_at timestamptz;

alter table public.developer_plan_policy drop constraint if exists developer_plan_policy_plan_check;
alter table public.developer_plan_policy add constraint developer_plan_policy_plan_check check(plan in('free','pro','trial'));

alter table playtested_studios.launches drop constraint if exists launches_plan_check;
alter table playtested_studios.launches add constraint launches_plan_check check(plan in('free','pro','trial'));

create or replace function playtested_studios.studio_policy(p_studio uuid)
returns public.developer_plan_policy
language sql stable set search_path='' as $$
 select p from public.developer_plan_policy p
 where p.plan=coalesce((
  select e.plan from playtested_studios.entitlements e
  where e.studio_id=p_studio and (e.expires_at is null or e.expires_at>statement_timestamp())
 ),'free')
$$;

-- A campaign-specific grant applies to both Free and trial/paid workspaces,
-- while the campaign's saved target remains the authoritative capacity.
create or replace function public.fix_free_target()
returns trigger language plpgsql security definer set search_path='' as $$
declare
 v_policy_places integer;
 v_free_cap integer;
 v_bonus_cap integer;
 v_plan text;
begin
 select places into v_policy_places from public.testing_policy where singleton;
 select plan into v_plan from playtested_studios.campaign_policy(
  new.imported_game_id,new.approved_game_id,new.submission_id,new.developer_id
 );
 select g.place_cap into v_bonus_cap
 from playtested_studios.campaign_place_grants g
 where g.campaign_id=new.id and g.expires_at>clock_timestamp()
  and (new.published_at is null or new.published_at<=g.expires_at);
 if v_bonus_cap is not null then
  new.target_testers:=least(v_policy_places,v_bonus_cap);
 elsif v_plan='free' then
  select place_cap into v_free_cap from public._playtested_free_allowance_at(
   new.developer_id,coalesce(new.published_at,clock_timestamp())
  );
  new.target_testers:=least(v_policy_places,coalesce(v_free_cap,1));
 else
  new.target_testers:=v_policy_places;
 end if;
 new.testing_genre:=coalesce(
  nullif(btrim(new.testing_genre),''),
  (select genre from public.imported_games where id=new.imported_game_id),
  (select genre from public.approved_games where id=new.approved_game_id),
  (select genre from public.game_submissions where id=new.submission_id),
  'Other'
 );
 return new;
end $$;

-- Server-only, audited provisioning. No public/browser role can create trial access.
create or replace function public.get_studio_developer_plan(p_studio uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare s playtested_studios.studios%rowtype; p public.developer_plan_policy; w record; checked timestamptz:=clock_timestamp(); role text; enabled boolean; expiry timestamptz;
begin
 role:=playtested_studios.my_role(p_studio);
 if role is null then raise exception 'Studio membership required.' using errcode='42501';end if;
 select * into strict s from playtested_studios.studios where id=p_studio;
 p:=playtested_studios.studio_policy(p_studio);
 enabled:=playtested_studios.studio_enabled(p_studio);
 select e.expires_at into expiry from playtested_studios.entitlements e where e.studio_id=p_studio;
 select * into w from playtested_studios.usage_at('studio:'||s.id,p,checked);
 return to_jsonb(p)||to_jsonb(w)||jsonb_build_object('studio_name',s.name,'studio_role',role,'studio_enabled',enabled,
  'available_launches',case when enabled and w.next_at is null then greatest(p.launch_limit-w.rounds_used,0) else 0 end,
  'free_campaigns_used',case when p.plan='free' then w.rounds_used end,
  'free_campaigns_remaining',case when p.plan='free' then case when enabled then greatest(1-w.rounds_used,0) else 0 end end,
  'free_campaigns_limit',1,'free_place_cap',1,'free_next_at',w.next_at,'free_window_hours',720,
  'server_now',checked,'can_assign',false,'window_hours',extract(epoch from p.launch_window)/3600,'gap_hours',extract(epoch from p.launch_gap)/3600,
  'trial_expires_at',expiry);
end $$;

create or replace function public.admin_create_studio_trial(
 p_actor_id uuid,
 p_owner_id uuid,
 p_studio_name text,
 p_game_link_ids uuid[],
 p_campaign_ids uuid[],
 p_expires_at timestamptz,
 p_reason text
) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
 v_studio uuid;
 v_campaign_count integer;
 v_link_count integer;
 v_name text;
begin
 if not exists(select 1 from public.profiles where id=p_actor_id and role='admin') then
  raise exception 'Admin authority required.' using errcode='42501';
 end if;
 if not exists(select 1 from public.profiles where id=p_owner_id and 'developer'=any(roles)) then
  raise exception 'A registered developer account is required.';
 end if;
 if cardinality(p_game_link_ids)<>2 or cardinality(p_campaign_ids)<>2 then
  raise exception 'The Adaptive Margin trial must contain exactly two approved games and their two campaigns.';
 end if;
 if p_expires_at<=clock_timestamp() or p_expires_at>clock_timestamp()+interval '31 days' then
  raise exception 'Trial expiry must be within the next 30 days.';
 end if;
 if nullif(btrim(p_reason),'') is null then raise exception 'An audit reason is required.';end if;
 v_name:=playtested_studios.normalize_name(p_studio_name);
 if v_name<>'Adaptive Margin Games' then raise exception 'This trial is restricted to Adaptive Margin Games.';end if;

 perform pg_advisory_xact_lock(hashtextextended('playtested:developer:'||p_owner_id,0));
 if exists(select 1 from playtested_studios.studios where owner_id=p_owner_id) then
  raise exception 'This developer already has a studio workspace. Review it before provisioning a second one.';
 end if;
 select count(*) into v_link_count from public.game_developer_links l
 join public.game_submissions g on g.id=l.submission_id and g.developer_id=p_owner_id and g.status='Approved'
 where l.id=any(p_game_link_ids) and l.developer_id=p_owner_id;
 if v_link_count<>2 then raise exception 'Both game relationships must be approved and owned by this developer.';end if;

 select count(*) into v_campaign_count from public.community_playtests c
 where c.id=any(p_campaign_ids) and c.developer_id=p_owner_id
  and c.submission_id in(select l.submission_id from public.game_developer_links l where l.id=any(p_game_link_ids));
 if v_campaign_count<>2 then raise exception 'Both existing campaigns must belong to the selected approved games.';end if;

 insert into playtested_studios.studios(owner_id,name) values(p_owner_id,v_name) returning id into v_studio;
 insert into playtested_studios.games(studio_id,link_id)
 select v_studio,l.id from public.game_developer_links l where l.id=any(p_game_link_ids);
 update playtested_studios.game_ownership_audit set actor_id=p_actor_id
 where studio_id=v_studio and actor_id is null and action='assign';

 insert into playtested_studios.entitlements(studio_id,plan,expires_at)
 values(v_studio,'trial',p_expires_at);
 insert into playtested_studios.entitlement_audit(studio_id,actor_id,plan,reason)
 values(v_studio,p_actor_id,'trial',btrim(p_reason));

 -- Move only the two approved campaign launch records into the new studio's
 -- accounting scope. This preserves the existing Hopbot launch in the quota.
 update playtested_studios.launches
 set scope='studio:'||v_studio,plan='trial'
 where campaign_id=any(p_campaign_ids) and scope='personal:'||p_owner_id;

 insert into playtested_studios.campaign_place_grants(campaign_id,place_cap,expires_at,reason)
 select c.id,2,p_expires_at,btrim(p_reason)
 from public.community_playtests c where c.id=any(p_campaign_ids)
 on conflict(campaign_id) do update set place_cap=2,expires_at=excluded.expires_at,reason=excluded.reason;

 update public.community_playtests set target_testers=2 where id=any(p_campaign_ids);

 return jsonb_build_object('studio_id',v_studio,'studio_name',v_name,'plan','trial',
  'launch_limit',2,'launch_window_hours',720,'launch_gap_hours',0,
  'place_cap_per_campaign',2,'expires_at',p_expires_at,
  'games',2,'campaigns',2);
end $$;

revoke all on function public.admin_create_studio_trial(uuid,uuid,text,uuid[],uuid[],timestamptz,text) from public,anon,authenticated;
grant execute on function public.admin_create_studio_trial(uuid,uuid,text,uuid[],uuid[],timestamptz,text) to service_role;

notify pgrst,'reload schema';
commit;
