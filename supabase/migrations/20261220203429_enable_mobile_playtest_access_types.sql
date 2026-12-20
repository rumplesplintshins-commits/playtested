-- Add explicit mobile build-access modes to developer campaigns.
-- Game listing platform metadata already distinguishes Android from iPhone/iPad;
-- this extends the separate tester-access action without changing discovery rules.

CREATE OR REPLACE FUNCTION public.create_community_playtest(
  p_imported_game_id uuid,
  p_approved_game_id uuid,
  p_submission_id uuid,
  p_access_link text,
  p_access_type text,
  p_instructions text,
  p_focus_areas text[],
  p_audience text,
  p_target_testers integer,
  p_estimated_minutes integer,
  p_release_label text,
  p_publish boolean,
  p_tester_tip_budget_available boolean,
  p_minimum_rank integer DEFAULT 0,
  p_testing_genre text DEFAULT NULL::text,
  p_genre_restricted boolean DEFAULT false
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
declare
  v_user_id uuid;
  v_playtest_id uuid;
  v_title text;
  v_game_count integer;
  v_has_active boolean;
begin
  if p_tester_tip_budget_available is null then
    raise exception 'Choose whether this campaign may have a budget to tip testers.';
  end if;
  if p_genre_restricted and (
    public.genre_key(p_testing_genre) is null
    or public.genre_key(p_testing_genre) in ('unknown','other','uncategorised','uncategorized')
  ) then
    raise exception 'Choose an explicit testing genre before restricting the audience.';
  end if;
  v_user_id := coalesce(
    playtested_studios.shared_owner(
      case when p_imported_game_id is not null then 'imported'
           when p_approved_game_id is not null then 'approved'
           else 'submission' end,
      coalesce(p_imported_game_id,p_approved_game_id,p_submission_id),
      true
    ),
    auth.uid()
  );
  if v_user_id is null then raise exception 'You must be signed in.'; end if;
  if not exists(select 1 from public.profiles p where p.id=v_user_id and 'developer'=any(p.roles)) then
    raise exception 'Developer access is required.';
  end if;
  if num_nonnulls(p_imported_game_id,p_approved_game_id,p_submission_id)<>1 then
    raise exception 'Select exactly one game.';
  end if;
  if p_access_link is null or trim(p_access_link)='' or trim(p_access_link) !~ '^https?://' then
    raise exception 'Enter a valid HTTP or HTTPS game access link.';
  end if;
  if p_access_type is null or p_access_type not in (
    'steam_demo','steam_game','browser_game','download_build',
    'android_game','ios_game','other'
  ) then
    raise exception 'Choose a valid game access type.';
  end if;
  if p_instructions is null or length(trim(p_instructions))<20 then
    raise exception 'Testing instructions must contain at least 20 characters.';
  end if;
  if p_focus_areas is null or cardinality(p_focus_areas)=0 then
    raise exception 'Select at least one testing focus area.';
  end if;
  if p_audience is null or p_audience not in ('playtested_testers','own_community','both') then
    raise exception 'Choose a valid testing audience.';
  end if;
  if p_target_testers is null or p_target_testers not between 1 and 100 then
    raise exception 'Target testers must be between 1 and 100.';
  end if;
  if p_estimated_minutes is not null and p_estimated_minutes not between 1 and 1440 then
    raise exception 'Estimated duration must be between 1 and 1440 minutes.';
  end if;
  v_user_id := coalesce(
    playtested_studios.shared_owner(
      case when p_imported_game_id is not null then 'imported'
           when p_approved_game_id is not null then 'approved'
           else 'submission' end,
      coalesce(p_imported_game_id,p_approved_game_id,p_submission_id),
      true
    ),
    v_user_id
  );
  select count(*) into v_game_count
  from public.game_developer_links l
  where l.developer_id=v_user_id
    and (
      (p_imported_game_id is not null and l.imported_game_id=p_imported_game_id)
      or (p_approved_game_id is not null and l.approved_game_id=p_approved_game_id)
      or (p_submission_id is not null and l.submission_id=p_submission_id)
    );
  if v_game_count=0 then
    raise exception 'You do not have an approved developer relationship with this game.';
  end if;
  select exists(
    select 1 from public.community_playtests cp
    where cp.status in ('draft','open','paused')
      and (
        (p_imported_game_id is not null and cp.imported_game_id=p_imported_game_id)
        or (p_approved_game_id is not null and cp.approved_game_id=p_approved_game_id)
        or (p_submission_id is not null and cp.submission_id=p_submission_id)
      )
  ) into v_has_active;
  if v_has_active then
    raise exception 'This game already has an active playtest. Close the current round before starting another.';
  end if;
  if p_imported_game_id is not null then
    select g.title into v_title from public.imported_games g where g.id=p_imported_game_id;
  elsif p_approved_game_id is not null then
    select g.title into v_title from public.approved_games g where g.id=p_approved_game_id;
  else
    select s.title into v_title from public.game_submissions s
    where s.id=p_submission_id and s.developer_id=v_user_id;
  end if;
  if v_title is null then raise exception 'The selected game could not be found.'; end if;
  insert into public.community_playtests(
    developer_id,imported_game_id,approved_game_id,submission_id,title,
    access_link,access_type,instructions,focus_areas,audience,target_testers,
    estimated_minutes,release_label,status,published_at,minimum_rank,
    testing_genre,genre_restricted,tester_tip_budget_available
  )
  values(
    v_user_id,p_imported_game_id,p_approved_game_id,p_submission_id,v_title,
    trim(p_access_link),p_access_type,trim(p_instructions),coalesce(p_focus_areas,'{}'),
    p_audience,p_target_testers,p_estimated_minutes,
    nullif(trim(coalesce(p_release_label,'')), ''),
    case when coalesce(p_publish,false) then 'open' else 'draft' end,
    case when coalesce(p_publish,false) then now() else null end,
    p_minimum_rank,nullif(btrim(p_testing_genre),''),p_genre_restricted,
    p_tester_tip_budget_available
  )
  returning id into v_playtest_id;
  return v_playtest_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.update_community_playtest(
  p_playtest_id uuid,
  p_access_link text,
  p_access_type text,
  p_instructions text,
  p_focus_areas text[],
  p_audience text,
  p_target_testers integer,
  p_estimated_minutes integer,
  p_release_label text,
  p_status text,
  p_tester_tip_budget_available boolean,
  p_minimum_rank integer DEFAULT 0,
  p_testing_genre text DEFAULT NULL::text,
  p_genre_restricted boolean DEFAULT false
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
declare
  v_user_id uuid;
  v_current_status text;
  v_current_access_link text;
  v_current_access_type text;
  v_current_release_label text;
  v_current_audience text;
  v_imported_game_id uuid;
  v_approved_game_id uuid;
  v_submission_id uuid;
  v_has_accepted_response boolean;
begin
  if p_tester_tip_budget_available is null then
    raise exception 'Choose whether this campaign may have a budget to tip testers.';
  end if;
  if p_genre_restricted and (
    public.genre_key(p_testing_genre) is null
    or public.genre_key(p_testing_genre) in ('unknown','other','uncategorised','uncategorized')
  ) then
    raise exception 'Choose an explicit testing genre before restricting the audience.';
  end if;
  v_user_id:=auth.uid();
  if v_user_id is null then raise exception 'You must be signed in.'; end if;
  select
    cp.status,cp.access_link,cp.access_type,cp.release_label,cp.audience,
    cp.imported_game_id,cp.approved_game_id,cp.submission_id
  into
    v_current_status,v_current_access_link,v_current_access_type,v_current_release_label,
    v_current_audience,v_imported_game_id,v_approved_game_id,v_submission_id
  from public.community_playtests cp
  where cp.id=p_playtest_id and playtested_studios.can_campaign(cp.id,true)
  for update;
  if not found then raise exception 'You do not have permission to manage this playtest.'; end if;
  if v_current_status='closed' then raise exception 'Closed playtests cannot be edited.'; end if;
  if p_access_link is null or btrim(p_access_link)=''
     or (p_access_link not like 'http://%' and p_access_link not like 'https://%') then
    raise exception 'Enter a valid game access link.';
  end if;
  if p_access_type is null or p_access_type not in (
    'steam_demo','steam_game','browser_game','download_build',
    'android_game','ios_game','other'
  ) then
    raise exception 'Choose a valid game access type.';
  end if;
  if p_instructions is null or length(btrim(p_instructions))<20 then
    raise exception 'Testing instructions must contain at least 20 characters.';
  end if;
  if p_focus_areas is null or cardinality(p_focus_areas)=0 then
    raise exception 'Select at least one testing focus area.';
  end if;
  if p_audience is null or p_audience not in ('playtested_testers','own_community','both') then
    raise exception 'Invalid testing audience.';
  end if;
  if p_target_testers is null or p_target_testers<1 or p_target_testers>100 then
    raise exception 'Target testers must be between 1 and 100.';
  end if;
  if p_estimated_minutes is not null and (p_estimated_minutes<1 or p_estimated_minutes>1440) then
    raise exception 'Estimated testing time must be between 1 and 1440 minutes.';
  end if;
  if p_status is null or p_status not in ('draft','open','paused','closed') then
    raise exception 'Invalid playtest status.';
  end if;
  select exists(
    select 1
    from public.community_game_tests cgt
    where cgt.playtest_id=p_playtest_id
      and (
        cgt.review_outcome='accepted'
        or exists(select 1 from public.campaign_build_locks l where l.playtest_id=cgt.playtest_id)
      )
  ) into v_has_accepted_response;
  if v_has_accepted_response then
    if btrim(p_access_link) is distinct from btrim(v_current_access_link) then
      raise exception 'The build access link is locked because accepted tester evidence has already been collected for this playtest.';
    end if;
    if p_access_type is distinct from v_current_access_type then
      raise exception 'The build access type is locked because accepted tester evidence has already been collected for this playtest.';
    end if;
    if nullif(btrim(coalesce(p_release_label,'')),'') is distinct from v_current_release_label then
      raise exception 'The release/build label is locked because accepted tester evidence has already been collected for this playtest.';
    end if;
  end if;
  update public.community_playtests
  set
    access_link=btrim(p_access_link),
    access_type=p_access_type,
    instructions=btrim(p_instructions),
    focus_areas=p_focus_areas,
    audience=p_audience,
    target_testers=p_target_testers,
    minimum_rank=p_minimum_rank,
    testing_genre=nullif(btrim(p_testing_genre),''),
    genre_restricted=p_genre_restricted,
    estimated_minutes=p_estimated_minutes,
    release_label=nullif(btrim(p_release_label),''),
    status=p_status,
    tester_tip_budget_available=p_tester_tip_budget_available,
    published_at=case when p_status='open' and published_at is null then now() else published_at end
  where id=p_playtest_id and playtested_studios.can_campaign(p_playtest_id,true);
end;
$function$;
