begin;

create or replace function public._award_streamer_xp(
  p_slug text,p_user_id uuid,p_amount integer,p_type text,p_source_user_id uuid,p_description text
) returns boolean
language plpgsql security definer set search_path=''
as $function$
declare
  inserted_id uuid;
  previous_xp integer;
  updated_xp integer;
  previous_level integer;
  updated_level integer;
begin
  if p_amount <= 0 or p_type not in ('featured_welcome','referred_registration') then
    raise exception 'Invalid streamer XP award.';
  end if;

  select coalesce(sum(xp_amount),0)::integer into previous_xp
  from public.m27_streamer_xp_awards
  where streamer_slug=p_slug and user_id=p_user_id;

  insert into public.m27_streamer_xp_awards(streamer_slug,user_id,xp_amount,award_type,source_user_id,description)
  values(p_slug,p_user_id,p_amount,p_type,p_source_user_id,p_description)
  on conflict(streamer_slug,award_type,source_user_id) do nothing
  returning id into inserted_id;

  if inserted_id is null then return false; end if;

  select coalesce(sum(xp_amount),0)::integer into updated_xp
  from public.m27_streamer_xp_awards
  where streamer_slug=p_slug and user_id=p_user_id;

  previous_level := case
    when previous_xp<25 then 1
    when previous_xp<125 then 2
    when previous_xp<275 then 3
    when previous_xp<475 then 4
    when previous_xp<725 then 5
    else 6+floor((previous_xp-725)/250)::integer
  end;
  updated_level := case
    when updated_xp<25 then 1
    when updated_xp<125 then 2
    when updated_xp<275 then 3
    when updated_xp<475 then 4
    when updated_xp<725 then 5
    else 6+floor((updated_xp-725)/250)::integer
  end;

  perform public._create_notification(
    p_user_id,'featured_streamer_xp','You earned Featured Streamer XP',
    p_description||' +'||p_amount::text||' XP.','/featured-streamers',null,null,
    'streamer-xp:'||p_slug||':'||p_type||':'||p_source_user_id::text
  );

  if updated_level>previous_level then
    perform public._create_notification(
      p_user_id,
      'featured_streamer_xp',
      'You reached Featured Streamer Level '||updated_level::text,
      'Your Featured Streamer progress has reached Level '||updated_level::text||'. You now have '||updated_xp::text||' XP.',
      '/featured-streamers',
      null,
      null,
      'streamer-level:'||p_slug||':'||updated_level::text
    );
  end if;

  return true;
end;
$function$;

revoke all on function public._award_streamer_xp(text,uuid,integer,text,uuid,text) from public,anon,authenticated;

commit;
