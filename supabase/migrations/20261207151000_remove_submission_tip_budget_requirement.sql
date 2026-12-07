create or replace function public.create_game_with_pc_requirements(
  p_fields jsonb,
  p_minimum jsonb default '{}'::jsonb,
  p_recommended jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  payload jsonb;
  source uuid;
  existing public.game_submissions;
  columns text;
  result jsonb;
  k text;
  prior public.game_pc_requirements;
begin
  if not exists(select 1 from public.profiles where id=auth.uid() and 'developer'=any(roles)) then
    raise exception 'Developer sign-in required.';
  end if;

  if not public.pc_specs_valid(p_minimum,true) or not public.pc_specs_valid(p_recommended,true) then
    raise exception 'Invalid optional PC requirements.';
  end if;

  if p_fields is null or jsonb_typeof(p_fields)<>'object'
    or exists(
      select 1 from jsonb_object_keys(p_fields) f
      where f not in(
        'id','developer_id','status','title','developer_name','genre','description',
        'game_link','steam_url','steam_app_id','platform','image_url','release_status',
        'release_date','ai_type','ai_areas','ai_explanation','evidence_link','price',
        'tester_tip_budget_available'
      )
    ) then
    raise exception 'Unsupported submission fields.';
  end if;

  -- Keep accepting the legacy field for compatibility, but do not require it
  -- on game submissions. Tip budget is now a campaign-level setting.
  if p_fields?'tester_tip_budget_available'
    and jsonb_typeof(p_fields->'tester_tip_budget_available')<>'boolean' then
    raise exception 'Tester tip budget choice must be Yes or No.';
  end if;

  if p_fields?'developer_id' and p_fields->>'developer_id' is distinct from auth.uid()::text then
    raise exception 'Submission owner mismatch.';
  end if;

  if p_fields?'status' and p_fields->>'status' is distinct from 'Pending Review' then
    raise exception 'Initial review required.';
  end if;

  source:=coalesce((p_fields->>'id')::uuid,gen_random_uuid());
  perform pg_advisory_xact_lock(hashtextextended('playtested:submission:'||source,0));
  select * into existing from public.game_submissions where id=source;
  if found then
    if existing.developer_id is distinct from auth.uid() or not(to_jsonb(existing) @> (p_fields-'status')) then
      raise exception 'An earlier save exists. Open Game submissions instead of submitting a duplicate.';
    end if;
    k:=public._share_key('submission',source);
    select * into prior from public.game_pc_requirements where game_key=k;
    if coalesce(prior.minimum,'{}')<>p_minimum or coalesce(prior.recommended,'{}')<>p_recommended then
      raise exception 'An earlier save exists with different requirements. Open Game submissions to edit it.';
    end if;
    return to_jsonb(existing);
  end if;

  payload:=p_fields||jsonb_build_object('id',source,'developer_id',auth.uid(),'status','Pending Review');
  select string_agg(quote_ident(key),',' order by key) into columns from jsonb_object_keys(payload) key;
  execute format(
    'insert into public.game_submissions(%s) select %s from jsonb_populate_record(null::public.game_submissions,$1) r returning to_jsonb(game_submissions)',
    columns,columns
  ) into result using payload;
  perform public.save_game_pc_requirements('submission',source,p_minimum,p_recommended);
  return result;
end;
$function$;
