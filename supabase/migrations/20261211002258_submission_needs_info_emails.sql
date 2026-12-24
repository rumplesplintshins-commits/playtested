begin;

create table public.submission_needs_info_emails (
  submission_id uuid not null references public.game_submissions(id) on delete restrict,
  submission_revision integer not null check (submission_revision >= 0),
  developer_id uuid not null references public.profiles(id) on delete restrict,
  game_title text not null,
  review_reason text not null default '',
  missing_fields jsonb not null default '[]'::jsonb,
  completeness_message text not null default '',
  review_href text not null default '/my-submissions',
  status text not null default 'pending'
    check (status in ('pending','sending','sent','test_sent','retry','failed','unknown')),
  attempt_count integer not null default 0 check (attempt_count >= 0),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  attempted_at timestamptz,
  sent_at timestamptz,
  next_attempt_at timestamptz,
  attempt_token uuid,
  provider_message_id text,
  last_error text,
  primary key (submission_id, submission_revision)
);

create index submission_needs_info_emails_queue_idx
  on public.submission_needs_info_emails(status,next_attempt_at,created_at)
  where status in ('pending','retry');

alter table public.submission_needs_info_emails enable row level security;
revoke all on public.submission_needs_info_emails from public,anon,authenticated;
grant select,insert,update on public.submission_needs_info_emails to service_role;

create function public.enqueue_submission_needs_info_email() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.status is distinct from 'Needs More Information' then
    return new;
  end if;
  if tg_op='UPDATE' and old.status is not distinct from new.status then
    return new;
  end if;

  insert into public.submission_needs_info_emails(
    submission_id,submission_revision,developer_id,game_title,
    review_reason,missing_fields,completeness_message,review_href
  )
  values(
    new.id,new.submission_revision,new.developer_id,
    left(coalesce(nullif(btrim(new.title),''),'your game'),120),
    coalesce(new.review_reason,''),
    coalesce(new.completeness_issues,'[]'::jsonb),
    coalesce(new.completeness_message,''),
    '/my-submissions'
  )
  on conflict(submission_id,submission_revision) do nothing;

  return new;
end;
$$;
revoke all on function public.enqueue_submission_needs_info_email() from public,anon,authenticated;

create trigger enqueue_submission_needs_info_email
after insert or update of status on public.game_submissions
for each row execute function public.enqueue_submission_needs_info_email();

create function public.claim_submission_needs_info_email() returns table(
  submission_id uuid,submission_revision integer,developer_id uuid,game_title text,
  review_reason text,missing_fields jsonb,completeness_message text,review_href text,
  attempt_token uuid,attempt_count integer
)
language plpgsql security invoker set search_path='' as $$
declare v_submission_id uuid; v_revision integer; v_token uuid;
begin
  update public.submission_needs_info_emails e
    set status='unknown',updated_at=clock_timestamp(),
      last_error='Delivery outcome unknown after worker interruption; check Zoho before retrying.'
    where e.status='sending' and e.attempted_at < clock_timestamp()-interval '20 minutes';

  select e.submission_id,e.submission_revision into v_submission_id,v_revision
    from public.submission_needs_info_emails e
    where e.status in ('pending','retry')
      and coalesce(e.next_attempt_at,'-infinity'::timestamptz)<=clock_timestamp()
    order by e.created_at
    for update skip locked
    limit 1;
  if v_submission_id is null then return; end if;

  v_token:=gen_random_uuid();
  update public.submission_needs_info_emails e
    set status='sending',attempt_count=e.attempt_count+1,
      attempted_at=clock_timestamp(),updated_at=clock_timestamp(),
      attempt_token=v_token,next_attempt_at=null,last_error=null
    where e.submission_id=v_submission_id and e.submission_revision=v_revision;

  return query
    select e.submission_id,e.submission_revision,e.developer_id,e.game_title,
      e.review_reason,e.missing_fields,e.completeness_message,e.review_href,
      v_token,e.attempt_count
    from public.submission_needs_info_emails e
    where e.submission_id=v_submission_id and e.submission_revision=v_revision;
end;
$$;
revoke all on function public.claim_submission_needs_info_email() from public,anon,authenticated;
grant execute on function public.claim_submission_needs_info_email() to service_role;

create function public.finish_submission_needs_info_email(
  p_submission_id uuid,p_submission_revision integer,p_attempt_token uuid,
  p_status text,p_error text default null,p_provider_message_id text default null,
  p_next_attempt_at timestamptz default null
) returns boolean
language plpgsql security invoker set search_path='' as $$
declare v_rows integer;
begin
  if p_status not in ('sent','test_sent','retry','failed','unknown') then
    raise exception 'Invalid delivery result.';
  end if;

  update public.submission_needs_info_emails
    set status=p_status,
      sent_at=case when p_status in ('sent','test_sent') then clock_timestamp() else sent_at end,
      provider_message_id=left(p_provider_message_id,200),
      last_error=left(p_error,1000),
      next_attempt_at=case when p_status='retry' then p_next_attempt_at else null end,
      updated_at=clock_timestamp()
    where submission_id=p_submission_id
      and submission_revision=p_submission_revision
      and attempt_token=p_attempt_token
      and status='sending';

  get diagnostics v_rows=row_count;
  return v_rows=1;
end;
$$;
revoke all on function public.finish_submission_needs_info_email(uuid,integer,uuid,text,text,text,timestamptz) from public,anon,authenticated;
grant execute on function public.finish_submission_needs_info_email(uuid,integer,uuid,text,text,text,timestamptz) to service_role;

notify pgrst,'reload schema';
commit;
