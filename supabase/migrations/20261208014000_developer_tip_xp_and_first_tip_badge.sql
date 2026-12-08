begin;

alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind = any(array[
  'admin_new_submission','admin_feedback_moderation','campaign_completed','studio_invitation',
  'submission_needs_info','submission_approved','submission_rejected','tester_playtest_available',
  'tester_feedback_accepted','tester_feedback_useful','tester_feedback_provisional_rejection',
  'tester_feedback_final_rejection','admin_feedback_dispute','tester_tips_available',
  'developer_feedback_received','tester_tip_setup_required','admin_tester_tip_setup_required',
  'developer_tester_tip_payout_ready','tester_campaign_invitation','tester_campaign_invitation_accepted',
  'tester_campaign_invitation_declined','tester_campaign_invitation_expired',
  'tester_campaign_invitation_cancelled','tester_tip_received','featured_streamer_xp',
  'community_post_reply','community_post_upvotes','developer_tip_xp','developer_first_tip_badge'
]::text[]));

create table if not exists public.developer_badges (
  id uuid primary key default gen_random_uuid(),
  developer_id uuid not null references public.profiles(id) on delete cascade,
  badge_key text not null,
  source_tip_id uuid not null,
  awarded_at timestamptz not null default clock_timestamp(),
  constraint developer_badges_key_check check (badge_key in ('first_tester_tip')),
  constraint developer_badges_developer_key_unique unique (developer_id,badge_key),
  constraint developer_badges_source_tip_unique unique (source_tip_id)
);
alter table public.developer_badges enable row level security;
drop policy if exists "Public can view developer badges" on public.developer_badges;
create policy "Public can view developer badges" on public.developer_badges
  for select to anon, authenticated using (true);
grant select on public.developer_badges to anon, authenticated;

-- Keep the notification helper's allowlist in sync with the table constraint.
create or replace function public._create_notification(
  p_recipient uuid,
  p_kind text,
  p_title text,
  p_message text,
  p_href text default null,
  p_entity_type text default null,
  p_entity_id uuid default null,
  p_dedupe_key text default null
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $function$
declare v_id bigint;
begin
  if p_recipient is null or not exists(select 1 from public.profiles where id=p_recipient) then
    raise exception 'Notification recipient is unavailable.';
  end if;
  if p_kind is null or p_kind not in (
    'admin_new_submission','admin_feedback_moderation','campaign_completed','studio_invitation',
    'submission_needs_info','submission_approved','submission_rejected','tester_playtest_available',
    'tester_feedback_accepted','tester_feedback_useful','tester_feedback_provisional_rejection',
    'tester_feedback_final_rejection','admin_feedback_dispute','tester_tips_available',
    'developer_feedback_received','tester_tip_setup_required','admin_tester_tip_setup_required',
    'developer_tester_tip_payout_ready','tester_campaign_invitation','tester_campaign_invitation_accepted',
    'tester_campaign_invitation_declined','tester_campaign_invitation_expired',
    'tester_campaign_invitation_cancelled','tester_tip_received','featured_streamer_xp',
    'community_post_reply','community_post_upvotes','developer_tip_xp','developer_first_tip_badge'
  ) then
    raise exception 'Unsupported notification type.';
  end if;
  if nullif(btrim(p_title),'') is null or char_length(btrim(p_title))>120 then
    raise exception 'Notification title is invalid.';
  end if;
  if nullif(btrim(p_message),'') is null or char_length(btrim(p_message))>500 then
    raise exception 'Notification message is invalid.';
  end if;
  if p_href is not null and (left(p_href,1)<>'/' or left(p_href,2)='//') then
    raise exception 'Notification destination must be an internal path.';
  end if;
  if (p_entity_type is null)<>(p_entity_id is null) then
    raise exception 'Notification entity reference is incomplete.';
  end if;
  if p_entity_type is not null and p_entity_type not in ('submission','playtest','game') then
    raise exception 'Unsupported notification entity type.';
  end if;
  insert into public.notifications(recipient_id,kind,title,message,href,entity_type,entity_id,dedupe_key)
  values(p_recipient,p_kind,btrim(p_title),btrim(p_message),p_href,p_entity_type,p_entity_id,p_dedupe_key)
  on conflict(recipient_id,dedupe_key) where dedupe_key is not null do nothing
  returning id into v_id;
  if v_id is null and p_dedupe_key is not null then
    select id into v_id from public.notifications where recipient_id=p_recipient and dedupe_key=p_dedupe_key;
  end if;
  return v_id;
end;
$function$;

create or replace function public.award_developer_tip_rewards(p_tip_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_tip playtested_studios.tester_tips%rowtype;
  v_xp integer;
  v_badge_id uuid;
  v_xp_inserted uuid;
begin
  select * into v_tip
  from playtested_studios.tester_tips
  where id = p_tip_id and status = 'paid'
  for update;

  if not found or v_tip.developer_id is null or v_tip.tip_amount_pence < 300 then
    return;
  end if;

  -- 10 Developer XP per £1 tipped: £5 = 50 XP, £10 = 100 XP.
  v_xp := greatest(10, (v_tip.tip_amount_pence / 100) * 10);

  insert into public.developer_xp_awards
    (developer_id,xp_amount,award_type,source_type,source_id,description)
  values
    (v_tip.developer_id,v_xp,'tester_tip','tester_tip',v_tip.id,
     'Supported a Playtested tester with a £'||to_char(v_tip.tip_amount_pence / 100.0,'FM999990.00')||' tip')
  on conflict (developer_id,award_type,source_type,source_id) do nothing
  returning id into v_xp_inserted;

  if v_xp_inserted is not null then
    update public.profiles
    set developer_xp = coalesce(developer_xp,0) + v_xp
    where id = v_tip.developer_id;

    perform public._create_notification(
      v_tip.developer_id,'developer_tip_xp','Developer XP rewarded',
      'You earned +'||v_xp::text||' Developer XP for tipping a tester. Thank you for supporting the community.',
      '/my-submissions#developer-experience',null,null,
      'developer-tip:xp:'||v_tip.id::text
    );
  end if;

  insert into public.developer_badges(developer_id,badge_key,source_tip_id)
  values(v_tip.developer_id,'first_tester_tip',v_tip.id)
  on conflict (developer_id,badge_key) do nothing
  returning id into v_badge_id;

  if v_badge_id is not null then
    perform public._create_notification(
      v_tip.developer_id,'developer_first_tip_badge','New badge: First Tester Tip',
      'You have earned the First Tester Tip badge. You can now see it in your Developer Progression panel.',
      '/my-submissions#developer-experience','submission',v_tip.test_id,
      'developer-tip:badge:first:'||v_tip.developer_id::text
    );
  end if;
end;
$function$;

create or replace function public.handle_developer_tip_rewards()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if new.status = 'paid' and old.status is distinct from 'paid' then
    perform public.award_developer_tip_rewards(new.id);
  end if;
  return new;
end;
$function$;

drop trigger if exists developer_tip_rewards_after_paid on playtested_studios.tester_tips;
create trigger developer_tip_rewards_after_paid
after update of status on playtested_studios.tester_tips
for each row execute function public.handle_developer_tip_rewards();

-- Backfill paid tips so the existing successful £5 test payment receives its reward.
select public.award_developer_tip_rewards(id)
from playtested_studios.tester_tips
where status = 'paid' and refunded_amount_pence = 0;

revoke all on function public.award_developer_tip_rewards(uuid) from public,anon,authenticated;
revoke all on function public.handle_developer_tip_rewards() from public,anon,authenticated;

notify pgrst,'reload schema';
commit;


-- Public, read-only badge lookup for a claimed Steam game profile.
create or replace function public.get_public_game_developer_badges(p_imported_game_id uuid)
returns table(badge_key text, awarded_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $function$
  select b.badge_key, b.awarded_at
  from public.game_developer_links l
  join public.imported_games g on g.id = l.imported_game_id and g.catalogue_eligible
  join public.developer_badges b on b.developer_id = l.developer_id
  where l.imported_game_id = p_imported_game_id
    and not public.beta_fixture_hidden(g.id)
  order by b.awarded_at
$function$;
revoke all on function public.get_public_game_developer_badges(uuid) from public;
grant execute on function public.get_public_game_developer_badges(uuid) to anon, authenticated;


-- Public badge lookup for an approved game detail page.
create or replace function public.get_public_approved_game_developer_badges(p_approved_game_id uuid)
returns table(badge_key text, awarded_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $function$
  select b.badge_key, b.awarded_at
  from public.game_developer_links l
  join public.approved_games g on g.id = l.approved_game_id
  join public.developer_badges b on b.developer_id = l.developer_id
  where l.approved_game_id = p_approved_game_id
  order by b.awarded_at
$function$;
revoke all on function public.get_public_approved_game_developer_badges(uuid) from public;
grant execute on function public.get_public_approved_game_developer_badges(uuid) to anon, authenticated;
