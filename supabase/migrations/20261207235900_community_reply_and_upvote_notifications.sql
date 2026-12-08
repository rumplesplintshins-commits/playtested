begin;
alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind = any(array[
'admin_new_submission','admin_feedback_moderation','campaign_completed','studio_invitation','submission_needs_info','submission_approved','submission_rejected','tester_playtest_available','tester_feedback_accepted','tester_feedback_useful','tester_feedback_provisional_rejection','tester_feedback_final_rejection','admin_feedback_dispute','tester_tips_available','developer_feedback_received','tester_tip_setup_required','admin_tester_tip_setup_required','developer_tester_tip_payout_ready','tester_campaign_invitation','tester_campaign_invitation_accepted','tester_campaign_invitation_declined','tester_campaign_invitation_expired','tester_campaign_invitation_cancelled','tester_tip_received','featured_streamer_xp','community_post_reply','community_post_upvotes']::text[]));

create or replace function public._create_notification(p_recipient uuid,p_kind text,p_title text,p_message text,p_href text default null,p_entity_type text default null,p_entity_id uuid default null,p_dedupe_key text default null)
returns bigint language plpgsql security definer set search_path='' as $$
declare v_id bigint;
begin
 if p_recipient is null or not exists(select 1 from public.profiles where id=p_recipient) then raise exception 'Notification recipient is unavailable.'; end if;
 if p_kind is null or p_kind not in ('admin_new_submission','admin_feedback_moderation','campaign_completed','studio_invitation','submission_needs_info','submission_approved','submission_rejected','tester_playtest_available','tester_feedback_accepted','tester_feedback_useful','tester_feedback_provisional_rejection','tester_feedback_final_rejection','admin_feedback_dispute','tester_tips_available','developer_feedback_received','tester_tip_setup_required','admin_tester_tip_setup_required','developer_tester_tip_payout_ready','tester_campaign_invitation','tester_campaign_invitation_accepted','tester_campaign_invitation_declined','tester_campaign_invitation_expired','tester_campaign_invitation_cancelled','tester_tip_received','featured_streamer_xp','community_post_reply','community_post_upvotes') then raise exception 'Unsupported notification type.'; end if;
 if nullif(btrim(p_title),'') is null or char_length(btrim(p_title))>120 then raise exception 'Notification title is invalid.'; end if;
 if nullif(btrim(p_message),'') is null or char_length(btrim(p_message))>500 then raise exception 'Notification message is invalid.'; end if;
 if p_href is not null and (left(p_href,1)<>'/' or left(p_href,2)='//') then raise exception 'Notification destination must be an internal path.'; end if;
 if (p_entity_type is null)<>(p_entity_id is null) then raise exception 'Notification entity reference is incomplete.'; end if;
 if p_entity_type is not null and p_entity_type not in ('submission','playtest','game') then raise exception 'Unsupported notification entity type.'; end if;
 insert into public.notifications(recipient_id,kind,title,message,href,entity_type,entity_id,dedupe_key)
 values(p_recipient,p_kind,btrim(p_title),btrim(p_message),p_href,p_entity_type,p_entity_id,p_dedupe_key)
 on conflict(recipient_id,dedupe_key) where dedupe_key is not null do nothing returning id into v_id;
 if v_id is null and p_dedupe_key is not null then select id into v_id from public.notifications where recipient_id=p_recipient and dedupe_key=p_dedupe_key; end if;
 return v_id;
end; $$;

create or replace function public.notify_community_post_reply() returns trigger language plpgsql security definer set search_path='' as $$
declare v_owner uuid; v_title text;
begin
 select user_id,coalesce(nullif(btrim(title),''),'your post') into v_owner,v_title from public.community_posts where id=new.post_id;
 if v_owner is not null and v_owner<>new.user_id then
  perform public._create_notification(v_owner,'community_post_reply','New reply to your post','Someone has commented on "'||left(v_title,100)||'".','/community/'||new.post_id::text,null,null,'community:reply:'||new.id::text);
 end if;
 return new;
end; $$;
drop trigger if exists notify_community_post_reply on public.community_comments;
create trigger notify_community_post_reply after insert on public.community_comments for each row execute function public.notify_community_post_reply();

create or replace function public.notify_community_post_upvote_milestone() returns trigger language plpgsql security definer set search_path='' as $$
declare v_post_id bigint; v_voter uuid; v_owner uuid; v_title text; v_count integer;
begin
 if tg_op='DELETE' then v_post_id:=old.post_id; v_voter:=old.user_id; else v_post_id:=new.post_id; v_voter:=new.user_id; end if;
 perform pg_advisory_xact_lock(741902,v_post_id::integer);
 select user_id,coalesce(nullif(btrim(title),''),'your post') into v_owner,v_title from public.community_posts where id=v_post_id;
 if v_owner is null or v_owner=v_voter then return coalesce(new,old); end if;
 select count(*)::integer into v_count from public.community_votes where post_id=v_post_id and value=1;
 if v_count in (10,50,100) then
  perform public._create_notification(v_owner,'community_post_upvotes','Your post reached '||v_count::text||' upvotes','"'||left(v_title,100)||'" has reached '||v_count::text||' upvotes.','/community/'||v_post_id::text,null,null,'community:upvotes:'||v_post_id::text||':'||v_count::text);
 end if;
 return coalesce(new,old);
end; $$;
drop trigger if exists notify_community_post_upvote_milestone on public.community_votes;
create trigger notify_community_post_upvote_milestone after insert or update of value or delete on public.community_votes for each row execute function public.notify_community_post_upvote_milestone();

revoke all on function public.notify_community_post_reply(),public.notify_community_post_upvote_milestone() from public,anon,authenticated;
revoke all on function public._create_notification(uuid,text,text,text,text,text,uuid,text) from public,anon,authenticated;
notify pgrst,'reload schema';
commit;