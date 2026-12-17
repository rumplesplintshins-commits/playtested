begin;

-- The campaign row's ownership trigger must see its one-use audit grant before
-- the draft is inserted. Defer only this grant's campaign FK until transaction
-- end; the function inserts the matching campaign later in the same transaction.
alter table playtested_studios.admin_campaign_continuation_grants
  drop constraint admin_campaign_continuation_grants_campaign_id_fkey;
alter table playtested_studios.admin_campaign_continuation_grants
  add constraint admin_campaign_continuation_grants_campaign_id_fkey
  foreign key (campaign_id) references public.community_playtests(id)
  on delete restrict deferrable initially deferred;

create or replace function playtested_studios.check_active_game()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  k text;
  studio uuid;
  rightful uuid;
  authorized_continuation boolean:=false;
begin
  if new.status not in ('draft','open','paused') then return new;end if;

  k:=playtested_studios.identity(new.imported_game_id,new.approved_game_id,new.submission_id);

  perform pg_advisory_xact_lock(hashtextextended('playtested:developer:'||new.developer_id,0));
  perform pg_advisory_xact_lock(hashtextextended('playtested:canonical:'||k,0));

  studio:=playtested_studios.workspace_for(k);
  if studio is not null then
    if not exists(select 1 from playtested_studios.studios where id=studio and owner_id=new.developer_id)
      or (auth.uid() is not null and coalesce(playtested_studios.my_role(studio),'') not in ('owner','editor')) then
      raise exception 'Manage this campaign from its authorised studio.' using errcode='42501';
    end if;
  else
    rightful:=playtested_studios.personal_owner(k);
    if rightful is not null and rightful<>new.developer_id then
      raise exception 'Canonical game ownership requires admin review.' using errcode='42501';
    end if;

    if auth.uid() is not null and auth.uid()<>new.developer_id then
      select exists(
        select 1
        from playtested_studios.admin_campaign_continuation_grants g
        join public.profiles actor on actor.id=g.actor_id and actor.role='admin'
        join public.community_playtests source_campaign on source_campaign.id=g.source_campaign_id
        join public.game_campaign_rounds source_round on source_round.id=source_campaign.campaign_round_id
        where g.campaign_id=new.id
          and g.actor_id=auth.uid()
          and g.developer_id=new.developer_id
          and g.submission_id=new.submission_id
          and g.game_key=k
          and (g.consumed_at is not null or g.expires_at>clock_timestamp())
          and source_campaign.status='closed'
          and source_campaign.completed_at is not null
          and source_campaign.developer_id=new.developer_id
          and source_campaign.submission_id=new.submission_id
          and source_round.state='completed'
          and source_round.developer_id=new.developer_id
          and source_round.game_key=public._feedback_campaign_game_key(source_campaign.id)
          and new.audience in ('both','playtested_testers')
      ) into authorized_continuation;

      if not authorized_continuation then
        raise exception 'Personal campaign ownership required.' using errcode='42501';
      end if;
    end if;
  end if;

  if tg_op='INSERT' or old.status='closed' then
    if exists(
      select 1
      from public.community_playtests c
      where c.id<>new.id
        and c.status in ('draft','open','paused')
        and playtested_studios.identity(c.imported_game_id,c.approved_game_id,c.submission_id)=k
    ) then
      raise exception 'This canonical game already has an active campaign.';
    end if;
  end if;

  return new;
end
$function$;


create or replace function public.admin_create_campaign_continuation(
  p_source_campaign_id uuid,
  p_reason text
) returns jsonb
language plpgsql security definer set search_path='' as $function$
declare
  source_campaign public.community_playtests%rowtype;
  source_round public.game_campaign_rounds%rowtype;
  submission public.game_submissions%rowtype;
  new_campaign_id uuid:=gen_random_uuid();
  new_round_id uuid;
  v_round_game_key text;
  v_launch_game_key text;
  scope_key text;
  latest_sequence integer;
  grant_expiry timestamptz;
  result_campaign public.community_playtests%rowtype;
begin
  if auth.uid() is null or not exists (
    select 1 from public.profiles p where p.id=auth.uid() and p.role='admin'
  ) then
    raise exception 'Admin access required.' using errcode='42501';
  end if;

  if nullif(btrim(p_reason),'') is null or length(btrim(p_reason))<12 then
    raise exception 'Provide an audit reason of at least 12 characters.';
  end if;

  select * into source_campaign
  from public.community_playtests
  where id=p_source_campaign_id;

  if not found then
    raise exception 'Source campaign not found.';
  end if;

  scope_key:='playtested:submission:'||source_campaign.submission_id::text;

  -- Keep the same lock order used by ordinary campaign publication.
  perform pg_advisory_xact_lock(hashtextextended('playtested:developer:'||source_campaign.developer_id::text,0));
  perform pg_advisory_xact_lock(hashtextextended(scope_key,0));

  select * into source_campaign
  from public.community_playtests
  where id=p_source_campaign_id
  for update;

  if source_campaign.status<>'closed' or source_campaign.completed_at is null
     or source_campaign.submission_id is null
     or num_nonnulls(source_campaign.imported_game_id,source_campaign.approved_game_id,source_campaign.submission_id)<>1
     or source_campaign.audience not in ('both','playtested_testers') then
    raise exception 'Only a completed Tester Hub campaign for a submitted game can receive a follow-up round.';
  end if;

  v_round_game_key:=public._feedback_campaign_game_key(source_campaign.id);
  v_launch_game_key:=playtested_studios.identity(source_campaign.imported_game_id,source_campaign.approved_game_id,source_campaign.submission_id);
  if v_round_game_key is null or v_launch_game_key is null then
    raise exception 'The source campaign has no canonical game identity.';
  end if;

  -- Match normal launch lock order: developer -> scope -> canonical game -> sequence.
  perform pg_advisory_xact_lock(hashtextextended('playtested:canonical:'||v_launch_game_key,0));

  perform pg_advisory_xact_lock(hashtextextended(
    'playtested:campaign-sequence:'||source_campaign.developer_id::text||':'||v_round_game_key,0
  ));

  select * into source_round
  from public.game_campaign_rounds
  where id=source_campaign.campaign_round_id
  for update;

  if not found or source_round.state<>'completed'
     or source_round.developer_id is distinct from source_campaign.developer_id
     or source_round.game_key is distinct from v_round_game_key then
    raise exception 'The source campaign round is not a completed matching round.';
  end if;

  select max(r.sequence_number) into latest_sequence
  from public.game_campaign_rounds r
  where r.developer_id=source_campaign.developer_id and r.game_key=v_round_game_key;

  if latest_sequence is distinct from source_round.sequence_number then
    raise exception 'A newer campaign round already exists for this game.';
  end if;

  select * into submission
  from public.game_submissions s
  where s.id=source_campaign.submission_id
    and s.developer_id=source_campaign.developer_id
    and s.status='Approved';

  if not found then
    raise exception 'The source game must remain approved and linked to its original developer account.';
  end if;

  if not exists (
    select 1 from public.profiles p
    join auth.users u on u.id=p.id
    where p.id=source_campaign.developer_id
      and 'developer'=any(p.roles)
      and u.deleted_at is null
      and not coalesce(u.is_anonymous,false)
  ) then
    raise exception 'The original developer account is not active.';
  end if;

  if not exists (
    select 1 from public.game_developer_links l
    where l.developer_id=source_campaign.developer_id
      and l.submission_id=source_campaign.submission_id
  ) then
    raise exception 'The original developer relationship is missing; resolve ownership before continuing.';
  end if;

  if playtested_studios.workspace_for(v_launch_game_key) is not null then
    raise exception 'This game belongs to a studio workspace; use the studio continuation process.';
  end if;

  if exists (
    select 1 from public.community_playtests c
    where c.developer_id=source_campaign.developer_id
      and c.submission_id=source_campaign.submission_id
      and c.status in ('draft','open','paused')
  ) then
    raise exception 'An active campaign already exists for this game.';
  end if;

  if exists (
    select 1 from playtested_studios.admin_campaign_continuation_grants g
    where g.source_campaign_id=source_campaign.id
  ) then
    raise exception 'This completed campaign has already received its one permitted administrator follow-up.';
  end if;

  if exists (
    select 1 from playtested_studios.identity_reviews r
    where r.source_kind='submission'
      and r.source_id=source_campaign.submission_id
      and r.resolved_at is null
  ) then
    raise exception 'Resolve the outstanding game identity review before publishing a follow-up.';
  end if;

  grant_expiry:=clock_timestamp()+interval '5 minutes';

  insert into playtested_studios.admin_campaign_continuation_grants(
    source_campaign_id,campaign_id,developer_id,submission_id,game_key,
    actor_id,reason,expires_at
  ) values (
    source_campaign.id,new_campaign_id,source_campaign.developer_id,
    source_campaign.submission_id,v_launch_game_key,auth.uid(),btrim(p_reason),grant_expiry
  );

  insert into public.community_playtests(
    id,developer_id,imported_game_id,approved_game_id,submission_id,title,
    access_link,access_type,instructions,focus_areas,audience,target_testers,
    estimated_minutes,release_label,status,published_at,minimum_rank,
    testing_genre,genre_restricted,scheduled_start_at,completed_at,
    tester_tip_budget_available
  ) values (
    new_campaign_id,source_campaign.developer_id,source_campaign.imported_game_id,
    source_campaign.approved_game_id,source_campaign.submission_id,source_campaign.title,
    source_campaign.access_link,source_campaign.access_type,source_campaign.instructions,
    source_campaign.focus_areas,source_campaign.audience,2,
    source_campaign.estimated_minutes,'Follow-up','draft',null,source_campaign.minimum_rank,
    source_campaign.testing_genre,source_campaign.genre_restricted,null,null,false
  )
  returning campaign_round_id into new_round_id;

  insert into playtested_studios.campaign_place_grants(
    campaign_id,place_cap,expires_at,reason
  ) values (
    new_campaign_id,2,clock_timestamp()+interval '30 days',
    'Administrator-authorised two-place follow-up: '||btrim(p_reason)
  );

  update public.community_playtests
  set status='open'
  where id=new_campaign_id
  returning * into result_campaign;

  if not found or result_campaign.status<>'open'
     or result_campaign.target_testers<>2
     or result_campaign.tester_hub_started_at is null
     or result_campaign.completed_at is not null then
    raise exception 'The follow-up campaign did not publish with exactly two Tester Hub places.';
  end if;

  return jsonb_build_object(
    'campaign_id',result_campaign.id,
    'source_campaign_id',source_campaign.id,
    'campaign_round_id',new_round_id,
    'sequence_number',(select r.sequence_number from public.game_campaign_rounds r where r.id=new_round_id),
    'developer_id',result_campaign.developer_id,
    'title',result_campaign.title,
    'status',result_campaign.status,
    'target_testers',result_campaign.target_testers,
    'tester_hub_started_at',result_campaign.tester_hub_started_at,
    'launch_entitlement_consumed',false,
    'audit_reason',btrim(p_reason)
  );
end
$function$;



revoke all on function public.admin_create_campaign_continuation(uuid,text)
  from public,anon;
grant execute on function public.admin_create_campaign_continuation(uuid,text)
  to authenticated;

notify pgrst,'reload schema';
commit;
