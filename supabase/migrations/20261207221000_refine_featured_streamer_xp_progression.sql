begin;

-- Progression thresholds: Level 2 starts at 25 XP, Level 3 at 125,
-- then 275, 475, 725 and +250 XP per level thereafter.
create or replace function public.admin_link_featured_streamer(p_slug text,p_email text)
returns boolean
language plpgsql security definer set search_path=''
as $function$
declare target_id uuid; normalized_email text; partner public.m27_streamer_partners%rowtype;
begin
  if auth.uid() is null or not exists(select 1 from public.profiles where id=auth.uid() and role='admin') then
    raise exception 'Only an admin can link a featured streamer.';
  end if;
  normalized_email:=lower(btrim(coalesce(p_email,'')));
  select id into target_id from auth.users where lower(email)=normalized_email;
  if target_id is null then raise exception 'No registered account matches that email.'; end if;
  select * into partner from public.m27_streamer_partners where slug=lower(btrim(p_slug)) and active for update;
  if not found then raise exception 'Featured streamer not found or inactive.'; end if;
  if partner.claimed_user_id is not null and partner.claimed_user_id<>target_id then
    raise exception 'This streamer profile is already linked to another account.';
  end if;
  update public.m27_streamer_partners set claimed_user_id=target_id where slug=partner.slug;
  update public.profiles set roles=array(select distinct unnest(coalesce(roles,'{}'::text[])||array['featured_streamer'])) where id=target_id;
  perform public._award_streamer_xp(partner.slug,target_id,50,'featured_welcome',target_id,'Featured Streamer welcome reward');
  return true;
end;
$function$;

create or replace function public._award_streamer_referral_signup()
returns trigger language plpgsql security definer set search_path=''
as $function$
declare partner public.m27_streamer_partners%rowtype;
begin
  select * into partner from public.m27_streamer_partners where slug=new.streamer_slug and active;
  if partner.claimed_user_id is not null and partner.claimed_user_id<>new.user_id then
    perform public._award_streamer_xp(partner.slug,partner.claimed_user_id,5,'referred_registration',new.user_id,
      'Tester recruited');
  end if;
  return new;
end;
$function$;
revoke all on function public._award_streamer_referral_signup() from public,anon,authenticated;

create or replace function public.get_my_featured_streamer_progress()
returns jsonb language plpgsql stable security definer set search_path=''
as $function$
declare result jsonb; total_xp integer;
begin
  if auth.uid() is null then raise exception 'Authentication required.'; end if;

  select coalesce(sum(a.xp_amount),0)::integer into total_xp
  from public.m27_streamer_partners s
  left join public.m27_streamer_xp_awards a on a.streamer_slug=s.slug and a.user_id=auth.uid()
  where s.claimed_user_id=auth.uid() and s.active;

  select jsonb_build_object(
    'display_name',s.display_name,
    'slug',s.slug,
    'xp',total_xp,
    'level',case
      when total_xp<25 then 1
      when total_xp<125 then 2
      when total_xp<275 then 3
      when total_xp<475 then 4
      when total_xp<725 then 5
      else 6+floor((total_xp-725)/250)::integer
    end,
    'next_level_xp',case
      when total_xp<25 then 25
      when total_xp<125 then 125
      when total_xp<275 then 275
      when total_xp<475 then 475
      when total_xp<725 then 725
      else (725+(floor((total_xp-725)/250)+1)*250)::integer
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

  if exists(select 1 from public.profiles where id=auth.uid() and role='admin') then
    return jsonb_build_object(
      'display_name','Admin preview',
      'slug','admin-preview',
      'xp',50,
      'level',2,
      'next_level_xp',125,
      'is_preview',true,
      'awards',jsonb_build_array(jsonb_build_object(
        'xp_amount',50,
        'description','Featured Streamer welcome reward',
        'created_at',clock_timestamp()
      ))
    );
  end if;

  return null;
end;
$function$;
revoke all on function public.get_my_featured_streamer_progress() from public,anon;
grant execute on function public.get_my_featured_streamer_progress() to authenticated;

commit;
