begin;

-- Separate outbox: completion-email behaviour and delivery records remain untouched.
create table public.developer_feedback_emails (
  test_id uuid primary key references public.community_game_tests(id) on delete restrict,
  campaign_id uuid not null references public.community_playtests(id) on delete restrict,
  developer_id uuid not null references public.profiles(id) on delete restrict,
  game_title text not null,
  review_href text not null,
  status text not null default 'pending' check (status in ('pending','sending','sent','test_sent','retry','failed','unknown')),
  attempt_count integer not null default 0 check (attempt_count >= 0),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  attempted_at timestamptz,
  sent_at timestamptz,
  next_attempt_at timestamptz,
  attempt_token uuid,
  provider_message_id text,
  last_error text
);
create index developer_feedback_emails_queue_idx
  on public.developer_feedback_emails(status,next_attempt_at,created_at)
  where status in ('pending','retry');
alter table public.developer_feedback_emails enable row level security;
revoke all on public.developer_feedback_emails from public,anon,authenticated;
grant select,insert,update on public.developer_feedback_emails to service_role;

create function public.enqueue_developer_feedback_email() returns trigger
language plpgsql security definer set search_path='' as $$
declare campaign public.community_playtests%rowtype; accepted integer; v_title text; v_game_id uuid; v_game_kind text;
begin
  if new.playtest_id is null or new.status is distinct from 'reviewed'
    or new.review_outcome is distinct from 'accepted' or new.replacement_at is not null then return new; end if;
  if tg_op='UPDATE' and old.status='reviewed' and old.review_outcome='accepted' and old.replacement_at is null then return new; end if;

  -- Match the campaign completion trigger's lock so the final response is never
  -- queued as a progress email, regardless of trigger execution order.
  perform pg_advisory_xact_lock(hashtextextended('playtested:capacity:'||new.playtest_id::text,0));
  select * into campaign from public.community_playtests where id=new.playtest_id for update;
  if not found or campaign.target_testers <= 1 or campaign.completed_at is not null
    or campaign.status not in ('open','paused') then return new; end if;
  select count(*)::int into accepted from public.community_game_tests t
    where t.playtest_id=campaign.id and t.replacement_at is null
      and t.status='reviewed' and t.review_outcome='accepted';
  if accepted >= campaign.target_testers then return new; end if;

  v_game_id:=coalesce(campaign.submission_id,campaign.approved_game_id,campaign.imported_game_id);
  v_game_kind:=case when campaign.imported_game_id is not null then 'imported' else 'submission' end;
  if v_game_kind='imported' then
    select title into v_title from public.imported_games where id=v_game_id;
  else
    select title into v_title from public.game_submissions where id=v_game_id;
  end if;
  v_title:=left(coalesce((select published->>'title' from public.listing_states
    where game_key=public._share_key(v_game_kind,v_game_id)),v_title,campaign.title,'your game'),100);

  insert into public.developer_feedback_emails(test_id,campaign_id,developer_id,game_title,review_href)
  values(new.id,campaign.id,campaign.developer_id,v_title,public._campaign_my_games_href(campaign.id))
  on conflict(test_id) do nothing;
  return new;
end;
$$;
revoke all on function public.enqueue_developer_feedback_email() from public,anon,authenticated;
create trigger ab_enqueue_developer_feedback_email
after insert or update on public.community_game_tests
for each row execute function public.enqueue_developer_feedback_email();

-- One-off test hook: queue an already accepted report for the fixed test
-- recipient without waiting for another tester. The worker's TEST mode is
-- hard-locked to the operator's address; this does not send to the developer.
create function public.queue_developer_feedback_email_test() returns uuid
language plpgsql security definer set search_path='' as $$
declare t public.community_game_tests%rowtype; campaign public.community_playtests%rowtype;
  v_title text; v_game_id uuid; v_game_kind text;
begin
  select gt.* into t from public.community_game_tests gt
    join public.community_playtests cp on cp.id=gt.playtest_id
    where cp.target_testers>1 and gt.status='reviewed' and gt.review_outcome='accepted'
      and gt.replacement_at is null
      and not exists(select 1 from public.developer_feedback_emails sent where sent.test_id=gt.id)
    order by gt.submitted_at desc nulls last,gt.created_at desc limit 1;
  if not found then return null; end if;
  select * into campaign from public.community_playtests where id=t.playtest_id;
  v_game_id:=coalesce(campaign.submission_id,campaign.approved_game_id,campaign.imported_game_id);
  v_game_kind:=case when campaign.imported_game_id is not null then 'imported' else 'submission' end;
  if v_game_kind='imported' then
    select title into v_title from public.imported_games where id=v_game_id;
  else
    select title into v_title from public.game_submissions where id=v_game_id;
  end if;
  v_title:=left(coalesce((select published->>'title' from public.listing_states
    where game_key=public._share_key(v_game_kind,v_game_id)),v_title,campaign.title,'your game'),100);
  insert into public.developer_feedback_emails(test_id,campaign_id,developer_id,game_title,review_href)
  values(t.id,campaign.id,campaign.developer_id,v_title,public._campaign_my_games_href(campaign.id))
  on conflict(test_id) do nothing;
  return t.id;
end;
$$;
revoke all on function public.queue_developer_feedback_email_test() from public,anon,authenticated;
grant execute on function public.queue_developer_feedback_email_test() to service_role;

create function public.claim_developer_feedback_email() returns table(
  test_id uuid,campaign_id uuid,developer_id uuid,game_title text,review_href text,
  attempt_token uuid,attempt_count integer
)
language plpgsql security invoker set search_path='' as $$
declare v_id uuid; v_token uuid;
begin
  update public.developer_feedback_emails e set status='unknown',updated_at=clock_timestamp(),
    last_error='Delivery outcome unknown after worker interruption; check Zoho before retrying.'
  where e.status='sending' and e.attempted_at < clock_timestamp()-interval '20 minutes';
  select e.test_id into v_id from public.developer_feedback_emails e
    where e.status in ('pending','retry') and coalesce(e.next_attempt_at,'-infinity'::timestamptz)<=clock_timestamp()
    order by e.created_at for update skip locked limit 1;
  if v_id is null then return; end if;
  v_token:=gen_random_uuid();
  update public.developer_feedback_emails e set status='sending',attempt_count=e.attempt_count+1,
    attempted_at=clock_timestamp(),updated_at=clock_timestamp(),attempt_token=v_token,
    next_attempt_at=null,last_error=null where e.test_id=v_id;
  return query select e.test_id,e.campaign_id,e.developer_id,e.game_title,e.review_href,v_token,e.attempt_count
    from public.developer_feedback_emails e where e.test_id=v_id;
end;
$$;
revoke all on function public.claim_developer_feedback_email() from public,anon,authenticated;
grant execute on function public.claim_developer_feedback_email() to service_role;

create function public.finish_developer_feedback_email(
  p_test_id uuid,p_attempt_token uuid,p_status text,p_error text default null,
  p_provider_message_id text default null,p_next_attempt_at timestamptz default null
) returns boolean language plpgsql security invoker set search_path='' as $$
declare v_rows integer;
begin
  if p_status not in ('sent','test_sent','retry','failed','unknown') then raise exception 'Invalid delivery result.'; end if;
  update public.developer_feedback_emails set status=p_status,
    sent_at=case when p_status in ('sent','test_sent') then clock_timestamp() else sent_at end,
    provider_message_id=left(p_provider_message_id,200),last_error=left(p_error,1000),
    next_attempt_at=case when p_status='retry' then p_next_attempt_at else null end,
    updated_at=clock_timestamp()
  where test_id=p_test_id and attempt_token=p_attempt_token and status='sending';
  get diagnostics v_rows=row_count;
  return v_rows=1;
end;
$$;
revoke all on function public.finish_developer_feedback_email(uuid,uuid,text,text,text,timestamptz) from public,anon,authenticated;
grant execute on function public.finish_developer_feedback_email(uuid,uuid,text,text,text,timestamptz) to service_role;

notify pgrst,'reload schema';
commit;
