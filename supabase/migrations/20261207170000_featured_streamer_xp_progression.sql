begin;

alter table public.m27_streamer_partners
  add column if not exists claimed_user_id uuid unique references auth.users(id) on delete set null;

create table if not exists public.m27_streamer_xp_awards (
  id uuid primary key default gen_random_uuid(),
  streamer_slug text not null references public.m27_streamer_partners(slug) on delete restrict,
  user_id uuid not null references auth.users(id) on delete cascade,
  xp_amount integer not null check (xp_amount > 0),
  award_type text not null check (award_type in ('featured_welcome','referred_registration')),
  source_user_id uuid not null references auth.users(id) on delete cascade,
  description text not null,
  created_at timestamptz not null default now(),
  unique(streamer_slug,award_type,source_user_id)
);

alter table public.m27_streamer_xp_awards enable row level security;
revoke all on public.m27_streamer_xp_awards from public,anon,authenticated;
grant select on public.m27_streamer_xp_awards to authenticated;
create policy "streamers can read only their own xp awards"
  on public.m27_streamer_xp_awards for select to authenticated
  using (user_id = (select auth.uid()));

create or replace function public._award_streamer_xp(
  p_slug text,p_user_id uuid,p_amount integer,p_type text,p_source_user_id uuid,p_description text
) returns boolean
language plpgsql security definer set search_path=''
as $function$
declare inserted_id uuid;
begin
  if p_amount <= 0 or p_type not in ('featured_welcome','referred_registration') then
    raise exception 'Invalid streamer XP award.';
  end if;
  insert into public.m27_streamer_xp_awards(streamer_slug,user_id,xp_amount,award_type,source_user_id,description)
  values(p_slug,p_user_id,p_amount,p_type,p_source_user_id,p_description)
  on conflict(streamer_slug,award_type,source_user_id) do nothing
  returning id into inserted_id;
  if inserted_id is null then return false; end if;
  perform public._create_notification(
    p_user_id,'featured_streamer_xp','You earned Featured Streamer XP',
    p_description||' +'||p_amount::text||' XP.','/featured-streamers',null,null,
    'streamer-xp:'||p_slug||':'||p_type||':'||coalesce(p_source_user_id::text,'welcome')
  );
  return true;
end;
$function$;
revoke all on function public._award_streamer_xp(text,uuid,integer,text,uuid,text) from public,anon,authenticated;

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
  perform public._award_streamer_xp(partner.slug,target_id,50,'featured_welcome',target_id,'Welcome to Featured Streamers!');
  return true;
end;
$function$;
revoke all on function public.admin_link_featured_streamer(text,text) from public,anon;
grant execute on function public.admin_link_featured_streamer(text,text) to authenticated;

create or replace function public._award_streamer_referral_signup()
returns trigger language plpgsql security definer set search_path=''
as $function$
declare partner public.m27_streamer_partners%rowtype;
begin
  select * into partner from public.m27_streamer_partners where slug=new.streamer_slug and active;
  if partner.claimed_user_id is not null and partner.claimed_user_id<>new.user_id then
    perform public._award_streamer_xp(partner.slug,partner.claimed_user_id,50,'referred_registration',new.user_id,
      'A new member registered through your Featured Streamer link.');
  end if;
  return new;
end;
$function$;
revoke all on function public._award_streamer_referral_signup() from public,anon,authenticated;
drop trigger if exists m27_award_streamer_referral_signup on public.m27_streamer_signups;
create trigger m27_award_streamer_referral_signup
after insert on public.m27_streamer_signups
for each row execute function public._award_streamer_referral_signup();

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
    'awards',coalesce(jsonb_agg(jsonb_build_object('xp_amount',a.xp_amount,'description',a.description,'created_at',a.created_at) order by a.created_at desc) filter(where a.id is not null),'[]'::jsonb)
  ) into result
  from public.m27_streamer_partners s
  left join public.m27_streamer_xp_awards a on a.streamer_slug=s.slug and a.user_id=auth.uid()
  where s.claimed_user_id=auth.uid() and s.active
  group by s.slug,s.display_name;
  if result is null or not exists(select 1 from public.profiles where id=auth.uid() and coalesce(roles,'{}'::text[]) @> array['featured_streamer']::text[]) then
    return null;
  end if;
  return result;
end;
$function$;
revoke all on function public.get_my_featured_streamer_progress() from public,anon;
grant execute on function public.get_my_featured_streamer_progress() to authenticated;

commit;