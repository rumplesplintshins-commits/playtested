begin;

-- Extend the shared notification helper as well as the table constraint.
-- The reservation worker uses this kind for reminders, expiries and pauses.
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
set search_path to ''
as $function$
declare
  v_id bigint;
begin
  if p_recipient is null or not exists (
    select 1 from public.profiles where id = p_recipient
  ) then
    raise exception 'Notification recipient is unavailable.';
  end if;

  if p_kind is null or p_kind not in (
    'admin_new_submission',
    'admin_feedback_moderation',
    'campaign_completed',
    'studio_invitation',
    'submission_needs_info',
    'submission_approved',
    'submission_rejected',
    'tester_playtest_available',
    'tester_feedback_accepted',
    'tester_feedback_useful',
    'tester_feedback_provisional_rejection',
    'tester_feedback_final_rejection',
    'admin_feedback_dispute',
    'tester_tips_available',
    'developer_feedback_received',
    'tester_tip_setup_required',
    'admin_tester_tip_setup_required',
    'developer_tester_tip_payout_ready',
    'tester_campaign_invitation',
    'tester_campaign_invitation_accepted',
    'tester_campaign_invitation_declined',
    'tester_campaign_invitation_expired',
    'tester_campaign_invitation_cancelled',
    'tester_tip_received',
    'featured_streamer_xp',
    'community_post_reply',
    'community_post_upvotes',
    'developer_tip_xp',
    'developer_first_tip_badge',
    'tester_reservation_update'
  ) then
    raise exception 'Unsupported notification type.';
  end if;

  if nullif(btrim(p_title), '') is null or char_length(btrim(p_title)) > 120 then
    raise exception 'Notification title is invalid.';
  end if;
  if nullif(btrim(p_message), '') is null or char_length(btrim(p_message)) > 500 then
    raise exception 'Notification message is invalid.';
  end if;
  if p_href is not null and (left(p_href, 1) <> '/' or left(p_href, 2) = '//') then
    raise exception 'Notification destination must be an internal path.';
  end if;
  if (p_entity_type is null) <> (p_entity_id is null) then
    raise exception 'Notification entity reference is incomplete.';
  end if;
  if p_entity_type is not null and p_entity_type not in ('submission','playtest','game') then
    raise exception 'Unsupported notification entity type.';
  end if;

  insert into public.notifications(
    recipient_id,kind,title,message,href,entity_type,entity_id,dedupe_key
  )
  values(
    p_recipient,p_kind,btrim(p_title),btrim(p_message),p_href,p_entity_type,p_entity_id,p_dedupe_key
  )
  on conflict(recipient_id,dedupe_key) where dedupe_key is not null do nothing
  returning id into v_id;

  if v_id is null and p_dedupe_key is not null then
    select id into v_id
    from public.notifications
    where recipient_id = p_recipient and dedupe_key = p_dedupe_key;
  end if;

  return v_id;
end;
$function$;

notify pgrst, 'reload schema';
commit;
