begin;

create table public.campaign_completion_emails (
  campaign_id uuid primary key references public.community_playtests(id) on delete restrict,
  developer_id uuid not null references public.profiles(id) on delete restrict,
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

create index campaign_completion_emails_queue_idx
  on public.campaign_completion_emails(status,next_attempt_at,created_at)
  where status in ('pending','retry');

alter table public.campaign_completion_emails enable row level security;
revoke all on public.campaign_completion_emails from public,anon,authenticated;
grant select,insert,update on public.campaign_completion_emails to service_role;

create function public.enqueue_campaign_completion_email() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if old.completed_at is null and new.completed_at is not null and new.status='closed'
    and new.target_testers > 0
    and (select count(*) from public.community_game_tests t where t.playtest_id=new.id
      and t.replacement_at is null and t.status='reviewed' and t.review_outcome='accepted') >= new.target_testers then
    insert into public.campaign_completion_emails(campaign_id,developer_id)
    values(new.id,new.developer_id)
    on conflict(campaign_id) do nothing;
  end if;
  return new;
end;
$$;
revoke all on function public.enqueue_campaign_completion_email() from public,anon,authenticated;
create trigger enqueue_campaign_completion_email
after update of completed_at on public.community_playtests
for each row execute function public.enqueue_campaign_completion_email();

create function public.claim_campaign_completion_email() returns table(
  campaign_id uuid, developer_id uuid, campaign_title text,
  review_href text, attempt_token uuid, attempt_count integer
)
language plpgsql security invoker set search_path='' as $$
declare v_id uuid; v_token uuid;
begin
  -- A process that disappeared during delivery may have reached Zoho. Never resend
  -- an ambiguous attempt; surface it for manual reconciliation instead.
  update public.campaign_completion_emails e
    set status='unknown',updated_at=clock_timestamp(),last_error='Delivery outcome unknown after worker interruption; check Zoho before retrying.'
    where e.status='sending' and e.attempted_at < clock_timestamp()-interval '20 minutes';

  select e.campaign_id into v_id from public.campaign_completion_emails e
    where e.status in ('pending','retry') and coalesce(e.next_attempt_at,'-infinity'::timestamptz)<=clock_timestamp()
    order by e.created_at for update skip locked limit 1;
  if v_id is null then return; end if;
  v_token:=gen_random_uuid();
  update public.campaign_completion_emails e set status='sending',attempt_count=e.attempt_count+1,
    attempted_at=clock_timestamp(),updated_at=clock_timestamp(),attempt_token=v_token,
    next_attempt_at=null,last_error=null where e.campaign_id=v_id;
  return query select e.campaign_id,e.developer_id,c.title,public._campaign_my_games_href(c.id),v_token,e.attempt_count
    from public.campaign_completion_emails e
    join public.community_playtests c on c.id=e.campaign_id
    where e.campaign_id=v_id;
end;
$$;
revoke all on function public.claim_campaign_completion_email() from public,anon,authenticated;
grant execute on function public.claim_campaign_completion_email() to service_role;

create function public.finish_campaign_completion_email(
  p_campaign_id uuid,p_attempt_token uuid,p_status text,p_error text default null,
  p_provider_message_id text default null,p_next_attempt_at timestamptz default null
) returns boolean language plpgsql security invoker set search_path='' as $$
declare v_rows integer;
begin
  if p_status not in ('sent','test_sent','retry','failed','unknown') then raise exception 'Invalid delivery result.'; end if;
  update public.campaign_completion_emails set status=p_status,
    sent_at=case when p_status in ('sent','test_sent') then clock_timestamp() else sent_at end,
    provider_message_id=left(p_provider_message_id,200),last_error=left(p_error,1000),
    next_attempt_at=case when p_status='retry' then p_next_attempt_at else null end,
    updated_at=clock_timestamp()
  where campaign_id=p_campaign_id and attempt_token=p_attempt_token and status='sending';
  get diagnostics v_rows=row_count;
  return v_rows=1;
end;
$$;
revoke all on function public.finish_campaign_completion_email(uuid,uuid,text,text,text,timestamptz) from public,anon,authenticated;
grant execute on function public.finish_campaign_completion_email(uuid,uuid,text,text,text,timestamptz) to service_role;

create function public.get_campaign_completion_email_status() returns table(
  campaign_id uuid,campaign_title text,developer_id uuid,status text,attempt_count integer,
  created_at timestamptz,attempted_at timestamptz,sent_at timestamptz,last_error text
)
language plpgsql security definer set search_path='' as $$
begin
  if not exists(select 1 from public.profiles p where p.id=auth.uid() and p.role='admin') then
    raise exception 'Administrator access required.' using errcode='42501';
  end if;
  return query select e.campaign_id,c.title,e.developer_id,e.status,e.attempt_count,
    e.created_at,e.attempted_at,e.sent_at,e.last_error
    from public.campaign_completion_emails e join public.community_playtests c on c.id=e.campaign_id
    order by case e.status when 'failed' then 0 when 'unknown' then 1 when 'pending' then 2 when 'retry' then 3 when 'sending' then 4 else 5 end,e.created_at desc;
end;
$$;
revoke all on function public.get_campaign_completion_email_status() from public,anon;
grant execute on function public.get_campaign_completion_email_status() to authenticated;

notify pgrst,'reload schema';
commit;
