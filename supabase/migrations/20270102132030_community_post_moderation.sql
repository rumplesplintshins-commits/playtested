begin;
alter table public.community_posts
  add column if not exists moderation_status text not null default 'visible',
  add column if not exists moderation_reason text,
  add column if not exists moderated_at timestamptz,
  add column if not exists moderated_by uuid references public.profiles(id);
alter table public.community_posts drop constraint if exists community_posts_moderation_status_check;
alter table public.community_posts add constraint community_posts_moderation_status_check check (moderation_status in ('visible','removed'));

create table if not exists public.community_post_moderation_messages (
  id bigint generated always as identity primary key,
  post_id bigint not null references public.community_posts(id) on delete cascade,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  message text not null check (char_length(message) between 1 and 1000),
  created_at timestamptz not null default clock_timestamp(),
  unique(post_id, recipient_id)
);
alter table public.community_post_moderation_messages enable row level security;
revoke all on public.community_post_moderation_messages from public, anon, authenticated;
grant select on public.community_post_moderation_messages to authenticated;
drop policy if exists "Post moderation message recipient or admin can read" on public.community_post_moderation_messages;
create policy "Post moderation message recipient or admin can read" on public.community_post_moderation_messages for select to authenticated
using (recipient_id = (select auth.uid()) or exists (select 1 from public.profiles p where p.id=(select auth.uid()) and p.role='admin'));

drop policy if exists "Anyone can read community posts" on public.community_posts;
create policy "Visible community posts, author access or admin review" on public.community_posts for select to anon, authenticated
using (moderation_status='visible' or user_id=(select auth.uid()) or exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.role='admin'));

alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind = any(array[
'admin_new_submission','admin_feedback_moderation','campaign_completed','studio_invitation','submission_needs_info','submission_approved','submission_rejected','tester_playtest_available','tester_feedback_accepted','tester_feedback_useful','tester_feedback_provisional_rejection','tester_feedback_final_rejection','admin_feedback_dispute','tester_tips_available','developer_feedback_received','tester_tip_setup_required','admin_tester_tip_setup_required','developer_tester_tip_payout_ready','tester_campaign_invitation','tester_campaign_invitation_accepted','tester_campaign_invitation_declined','tester_campaign_invitation_expired','tester_campaign_invitation_cancelled','tester_tip_received','featured_streamer_xp','community_post_reply','community_post_upvotes','developer_tip_xp','developer_first_tip_badge','tester_reservation_update','tester_tip_standard_account_required','community_post_moderation'
]::text[]));

create or replace function public.moderate_community_post(p_post_id bigint,p_reason text,p_message text)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_admin uuid:=auth.uid(); v_owner uuid;
begin
 if v_admin is null or not exists(select 1 from public.profiles where id=v_admin and role='admin') then raise exception using errcode='42501',message='Admin access required.'; end if;
 if nullif(btrim(p_reason),'') is null or char_length(btrim(p_reason))>300 then raise exception using errcode='22023',message='A moderation reason is required.'; end if;
 if nullif(btrim(p_message),'') is null or char_length(btrim(p_message))>1000 then raise exception using errcode='22023',message='A private moderation message is required.'; end if;
 select user_id into v_owner from public.community_posts where id=p_post_id for update;
 if not found then raise exception using errcode='P0002',message='Community post not found.'; end if;
 update public.community_posts set moderation_status='removed',moderation_reason=btrim(p_reason),moderated_at=clock_timestamp(),moderated_by=v_admin where id=p_post_id;
 insert into public.community_post_moderation_messages(post_id,recipient_id,message) values(p_post_id,v_owner,btrim(p_message))
 on conflict(post_id,recipient_id) do update set message=excluded.message,created_at=clock_timestamp();
 perform public._create_notification(v_owner,'community_post_moderation','Community post removed',left(btrim(p_message),500),'/community/'||p_post_id::text,null,null,'community:moderation:'||p_post_id::text);
 return jsonb_build_object('post_id',p_post_id,'moderation_status','removed');
end;
$$;
revoke all on function public.moderate_community_post(bigint,text,text) from public,anon,authenticated;
grant execute on function public.moderate_community_post(bigint,text,text) to authenticated;
commit;
