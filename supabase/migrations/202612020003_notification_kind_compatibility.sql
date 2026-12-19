begin;

-- Keep the database constraint as the canonical notification-kind allow-list.
-- Include every kind already present in this application, while retaining any
-- other kinds admitted by the current constraint on an existing installation.
do $$
declare
  current_check text;
  supported_kinds text[] := array[
    'admin_new_submission',
    'submission_needs_info',
    'submission_approved',
    'submission_rejected',
    'tester_playtest_available',
    'tester_feedback_useful',
    'developer_feedback_received',
    'campaign_completed',
    'admin_feedback_moderation',
    'studio_invitation',
    'tester_tip_received',
    'tester_feedback_accepted',
    'tester_feedback_provisional_rejection',
    'tester_feedback_final_rejection',
    'admin_feedback_dispute',
    'tester_campaign_invitation',
    'tester_campaign_invitation_accepted',
    'tester_campaign_invitation_declined',
    'tester_campaign_invitation_expired',
    'tester_campaign_invitation_cancelled'
  ];
begin
  select pg_get_expr(conbin, conrelid) into current_check
  from pg_constraint
  where conrelid = 'public.notifications'::regclass
    and conname = 'notifications_kind_check';

  if current_check is null then
    raise exception 'Expected notification kind constraint.';
  end if;

  alter table public.notifications drop constraint notifications_kind_check;
  execute format(
    'alter table public.notifications add constraint notifications_kind_check check ((%s) or kind = any (%L::text[]))',
    current_check,
    supported_kinds::text
  );
end
$$;

-- Validate null explicitly and rely on the constraint above for the allowed
-- types. This avoids a second, stale list in the security-definer helper.
create or replace function public._create_notification(
  p_recipient uuid,
  p_kind text,
  p_title text,
  p_message text,
  p_href text default null,
  p_entity_type text default null,
  p_entity_id uuid default null,
  p_dedupe_key text default null
) returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id bigint;
  v_reserved uuid;
begin
  if p_recipient is null or not exists(select 1 from public.profiles where id=p_recipient) then
    raise exception 'Notification recipient is unavailable.';
  end if;
  if p_kind is null then
    raise exception 'Notification type is required.';
  end if;
  if nullif(btrim(p_title),'') is null or char_length(btrim(p_title)) > 120 then
    raise exception 'Notification title is invalid.';
  end if;
  if nullif(btrim(p_message),'') is null or char_length(btrim(p_message)) > 500 then
    raise exception 'Notification message is invalid.';
  end if;
  if p_href is not null and (left(p_href,1) <> '/' or left(p_href,2) = '//') then
    raise exception 'Notification destination must be an internal path.';
  end if;
  if (p_entity_type is null) <> (p_entity_id is null) then
    raise exception 'Notification entity reference is incomplete.';
  end if;
  if p_entity_type is not null and p_entity_type not in ('submission','playtest','game') then
    raise exception 'Unsupported notification entity type.';
  end if;
  if p_dedupe_key is not null then
    insert into public.notification_delivery_keys(recipient_id,dedupe_key)
    values(p_recipient,p_dedupe_key)
    on conflict do nothing returning recipient_id into v_reserved;
    if v_reserved is null then
      return (select id from public.notifications where recipient_id=p_recipient and dedupe_key=p_dedupe_key);
    end if;
  end if;
  insert into public.notifications(recipient_id,kind,title,message,href,entity_type,entity_id,dedupe_key)
  values(p_recipient,p_kind,btrim(p_title),btrim(p_message),p_href,p_entity_type,p_entity_id,p_dedupe_key)
  on conflict(recipient_id,dedupe_key) where dedupe_key is not null
  do nothing returning id into v_id;
  if v_id is null and p_dedupe_key is not null then
    select id into v_id from public.notifications
    where recipient_id=p_recipient and dedupe_key=p_dedupe_key;
  end if;
  return v_id;
end;
$$;

revoke all on function public._create_notification(uuid,text,text,text,text,text,uuid,text)
  from public,anon,authenticated;
grant execute on function public._create_notification(uuid,text,text,text,text,text,uuid,text)
  to service_role;

notify pgrst,'reload schema';
commit;
