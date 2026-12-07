begin;

create table public.m27_streamer_partners (
  slug text primary key check (slug ~ '^[a-z0-9][a-z0-9_-]{0,63}$'),
  display_name text not null check (length(btrim(display_name)) between 1 and 100),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
insert into public.m27_streamer_partners(slug,display_name)
values ('dukeofspook','Duke of Spook')
on conflict (slug) do update set display_name=excluded.display_name,active=true;

create table public.m27_streamer_signups (
  user_id uuid primary key references auth.users(id) on delete cascade,
  streamer_slug text not null references public.m27_streamer_partners(slug) on update cascade on delete restrict,
  referred_at timestamptz not null default now()
);
create index m27_streamer_signups_slug_time on public.m27_streamer_signups(streamer_slug,referred_at desc);
alter table public.m27_streamer_partners enable row level security;
alter table public.m27_streamer_signups enable row level security;
revoke all on public.m27_streamer_partners,public.m27_streamer_signups from public,anon,authenticated;
grant select on public.m27_streamer_partners,public.m27_streamer_signups to service_role;
grant insert,select,update,delete on public.m27_streamer_partners,public.m27_streamer_signups to service_role;

create or replace function public.record_streamer_signup(p_slug text)
returns boolean
language plpgsql
security definer
set search_path=''
as $function$
declare
  inserted_count integer;
  normalized_slug text;
begin
  if auth.uid() is null then
    raise exception 'Sign-in required.';
  end if;
  normalized_slug:=lower(btrim(coalesce(p_slug,'')));
  if normalized_slug !~ '^[a-z0-9][a-z0-9_-]{0,63}$' then
    return false;
  end if;
  if not exists(select 1 from public.m27_streamer_partners where slug=normalized_slug and active) then
    return false;
  end if;
  insert into public.m27_streamer_signups(user_id,streamer_slug)
  values(auth.uid(),normalized_slug)
  on conflict(user_id) do nothing;
  get diagnostics inserted_count = row_count;
  return inserted_count=1;
end;
$function$;
revoke all on function public.record_streamer_signup(text) from public,anon;
grant execute on function public.record_streamer_signup(text) to authenticated;

create or replace function public.get_admin_streamer_referrals()
returns jsonb
language sql
stable
security definer
set search_path=''
as $function$
with referred as (
  select r.user_id,r.streamer_slug,r.referred_at,p.roles,
    exists(
      select 1 from public.community_game_tests t
      where t.tester_id=r.user_id
        and t.status='reviewed'
        and t.review_outcome='accepted'
        and t.replacement_at is null
    ) as has_accepted_test
  from public.m27_streamer_signups r
  left join public.profiles p on p.id=r.user_id
), per_streamer as (
  select s.slug,s.display_name,s.active,
    count(r.user_id)::integer as signups,
    count(r.user_id) filter(where r.referred_at>=now()-interval '7 days')::integer as signups_7d,
    count(r.user_id) filter(where r.referred_at>=now()-interval '30 days')::integer as signups_30d,
    count(r.user_id) filter(where coalesce(r.roles,'{}'::text[]) @> array['tester']::text[])::integer as testers,
    count(r.user_id) filter(where coalesce(r.roles,'{}'::text[]) @> array['tester']::text[] and r.has_accepted_test)::integer as active_testers,
    count(r.user_id) filter(where coalesce(r.roles,'{}'::text[]) @> array['developer']::text[])::integer as developers
  from public.m27_streamer_partners s
  left join referred r on r.streamer_slug=s.slug
  group by s.slug,s.display_name,s.active
)
select jsonb_build_object(
  'totals',jsonb_build_object(
    'signups',coalesce(sum(signups),0),
    'signups_7d',coalesce(sum(signups_7d),0),
    'signups_30d',coalesce(sum(signups_30d),0),
    'testers',coalesce(sum(testers),0),
    'active_testers',coalesce(sum(active_testers),0),
    'developers',coalesce(sum(developers),0)
  ),
  'streamers',coalesce(jsonb_agg(jsonb_build_object(
    'slug',slug,'display_name',display_name,'active',active,
    'signups',signups,'signups_7d',signups_7d,'signups_30d',signups_30d,
    'testers',testers,'active_testers',active_testers,'developers',developers
  ) order by signups desc,display_name),'[]'::jsonb)
)
from per_streamer;
$function$;
revoke all on function public.get_admin_streamer_referrals() from public,anon,authenticated;
grant execute on function public.get_admin_streamer_referrals() to service_role;

commit;
