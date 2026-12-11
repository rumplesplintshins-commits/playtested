begin;
create table public.game_approval_emails (
  submission_id uuid primary key references public.game_submissions(id) on delete restrict,
  developer_id uuid not null references public.profiles(id) on delete restrict,
  game_title text not null,
  review_href text not null default '/my-submissions',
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
create index game_approval_emails_queue_idx
  on public.game_approval_emails(status,next_attempt_at,created_at)
  where status in ('pending','retry');
alter table public.game_approval_emails enable row level security;
revoke all on public.game_approval_emails from public,anon,authenticated;
grant select,insert,update on public.game_approval_emails to service_role;

create function public.enqueue_game_approval_email() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.status is distinct from 'Approved' then return new; end if;
  if tg_op='UPDATE' and old.status is not distinct from 'Approved' then return new; end if;
  insert into public.game_approval_emails(submission_id,developer_id,game_title,review_href)
  values(new.id,new.developer_id,left(coalesce(nullif(btrim(new.title),''),'your game'),120),'/my-submissions')
  on conflict(submission_id) do nothing;
  return new;
end;
$$;
revoke all on function public.enqueue_game_approval_email() from public,anon,authenticated;
create trigger enqueue_game_approval_email
after insert or update of status on public.game_submissions
for each row execute function public.enqueue_game_approval_email();

create function public.claim_game_approval_email() returns table(
  submission_id uuid,developer_id uuid,game_title text,review_href text,
  attempt_token uuid,attempt_count integer
)
language plpgsql security invoker set search_path='' as $$
declare v_id uuid; v_token uuid;
begin
  update public.game_approval_emails e set status='unknown',updated_at=clock_timestamp(),
    last_error='Delivery outcome unknown after worker interruption; check Zoho before retrying.'
  where e.status='sending' and e.attempted_at < clock_timestamp()-interval '20 minutes';
  select e.submission_id into v_id from public.game_approval_emails e
    where e.status in ('pending','retry') and coalesce(e.next_attempt_at,'-infinity'::timestamptz)<=clock_timestamp()
    order by e.created_at for update skip locked limit 1;
  if v_id is null then return; end if;
  v_token:=gen_random_uuid();
  update public.game_approval_emails e set status='sending',attempt_count=e.attempt_count+1,
    attempted_at=clock_timestamp(),updated_at=clock_timestamp(),attempt_token=v_token,
    next_attempt_at=null,last_error=null where e.submission_id=v_id;
  return query select e.submission_id,e.developer_id,e.game_title,e.review_href,v_token,e.attempt_count
    from public.game_approval_emails e where e.submission_id=v_id;
end;
$$;
revoke all on function public.claim_game_approval_email() from public,anon,authenticated;
grant execute on function public.claim_game_approval_email() to service_role;

create function public.finish_game_approval_email(
  p_submission_id uuid,p_attempt_token uuid,p_status text,p_error text default null,
  p_provider_message_id text default null,p_next_attempt_at timestamptz default null
) returns boolean language plpgsql security invoker set search_path='' as $$
declare v_rows integer;
begin
  if p_status not in ('sent','test_sent','retry','failed','unknown') then raise exception 'Invalid delivery result.'; end if;
  update public.game_approval_emails set status=p_status,
    sent_at=case when p_status in ('sent','test_sent') then clock_timestamp() else sent_at end,
    provider_message_id=left(p_provider_message_id,200),last_error=left(p_error,1000),
    next_attempt_at=case when p_status='retry' then p_next_attempt_at else null end,
    updated_at=clock_timestamp()
  where submission_id=p_submission_id and attempt_token=p_attempt_token and status='sending';
  get diagnostics v_rows=row_count;
  return v_rows=1;
end;
$$;
revoke all on function public.finish_game_approval_email(uuid,uuid,text,text,text,timestamptz) from public,anon,authenticated;
grant execute on function public.finish_game_approval_email(uuid,uuid,text,text,text,timestamptz) to service_role;
notify pgrst,'reload schema';
commit;
