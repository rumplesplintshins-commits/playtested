create or replace function public.get_my_featured_streamer_progress()
returns jsonb language plpgsql stable security definer set search_path=''
as $function$
declare result jsonb;
begin
  if auth.uid() is null then raise exception 'Authentication required.'; end if;

  select jsonb_build_object(
    'display_name',s.display_name,
    'slug',s.slug,
    'xp',coalesce(sum(a.xp_amount),0)::integer,
    'level',case
      when coalesce(sum(a.xp_amount),0)<50 then 1
      when coalesce(sum(a.xp_amount),0)<150 then 2
      when coalesce(sum(a.xp_amount),0)<300 then 3
      when coalesce(sum(a.xp_amount),0)<500 then 4
      else 5+floor((coalesce(sum(a.xp_amount),0)-500)/250)::integer
    end,
    'next_level_xp',case
      when coalesce(sum(a.xp_amount),0)<50 then 50
      when coalesce(sum(a.xp_amount),0)<150 then 150
      when coalesce(sum(a.xp_amount),0)<300 then 300
      when coalesce(sum(a.xp_amount),0)<500 then 500
      else (500+(floor((coalesce(sum(a.xp_amount),0)-500)/250)+1)*250)::integer
    end,
    'is_preview',false,
    'awards',coalesce(jsonb_agg(jsonb_build_object('xp_amount',a.xp_amount,'description',a.description,'created_at',a.created_at) order by a.created_at desc) filter(where a.id is not null),'[]'::jsonb)
  ) into result
  from public.m27_streamer_partners s
  left join public.m27_streamer_xp_awards a on a.streamer_slug=s.slug and a.user_id=auth.uid()
  where s.claimed_user_id=auth.uid() and s.active
  group by s.slug,s.display_name;

  if result is not null and exists(
    select 1 from public.profiles
    where id=auth.uid() and coalesce(roles,'{}'::text[]) @> array['featured_streamer']::text[]
  ) then
    return result;
  end if;

  -- Admins receive a clearly labelled preview only. This is synthetic data,
  -- not a streamer claim, XP award, public role, or persisted progression.
  if exists(select 1 from public.profiles where id=auth.uid() and role='admin') then
    return jsonb_build_object(
      'display_name','Admin preview',
      'slug','admin-preview',
      'xp',50,
      'level',2,
      'next_level_xp',150,
      'is_preview',true,
      'awards',jsonb_build_array(jsonb_build_object(
        'xp_amount',50,
        'description','Example: Featured Streamer welcome reward',
        'created_at',clock_timestamp()
      ))
    );
  end if;

  return null;
end;
$function$;
revoke all on function public.get_my_featured_streamer_progress() from public,anon;
grant execute on function public.get_my_featured_streamer_progress() to authenticated;