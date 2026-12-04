begin;

create table public.campaign_completion_email_outbox (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null unique
    references public.community_playtests(id) on delete cascade,
  developer_id uuid not null references auth.users(id) on delete restrict,
  status text not null default 'pending'
    check (status in ('pending', 'processing', 'sent', 'failed')),
  attempts integer not null default 0 check (attempts >= 0),
  max_attempts integer not null default 8 check (max_attempts between 1 and 20),
  available_at timestamptz not null default clock_timestamp(),
  claim_token uuid,
  claim_expires_at timestamptz,
  sent_at timestamptz,
  last_error text,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  constraint campaign_completion_email_claim_state check (
    (status = 'processing' and claim_token is not null and claim_expires_at is not null)
    or
    (status <> 'processing' and claim_token is null and claim_expires_at is null)
  )
);

create index campaign_completion_email_dispatch_idx
  on public.campaign_completion_email_outbox(status, available_at, created_at)
  where status in ('pending', 'processing');

alter table public.campaign_completion_email_outbox enable row level security;

revoke all on public.campaign_completion_email_outbox
  from public, anon, authenticated;

-- Queue exactly once when a campaign first receives its completion timestamp.
create function public.queue_campaign_completion_email()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.completed_at is null and new.completed_at is not null then
    insert into public.campaign_completion_email_outbox (
      campaign_id,
      developer_id
    )
    values (
      new.id,
      new.developer_id
    )
    on conflict (campaign_id) do nothing;
  end if;

  return new;
end;
$$;

revoke all on function public.queue_campaign_completion_email()
  from public, anon, authenticated;

create trigger campaign_completion_email_queue
after update of completed_at on public.community_playtests
for each row
when (old.completed_at is null and new.completed_at is not null)
execute function public.queue_campaign_completion_email();

-- Atomically claim available jobs. Expired processing leases can be reclaimed.
-- The current registered email is resolved from auth.users at dispatch time.
create function public.claim_campaign_completion_emails(p_limit integer default 10)
returns table (
  outbox_id uuid,
  campaign_id uuid,
  developer_id uuid,
  campaign_title text,
  completed_at timestamptz,
  recipient_email text,
  claim_token uuid,
  attempt_number integer
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  return query
  with candidates as (
    select o.id
    from public.campaign_completion_email_outbox as o
    where o.attempts < o.max_attempts
      and (
        (o.status = 'pending' and o.available_at <= clock_timestamp())
        or
        (o.status = 'processing' and o.claim_expires_at <= clock_timestamp())
      )
    order by o.available_at, o.created_at
    for update skip locked
    limit greatest(1, least(coalesce(p_limit, 10), 50))
  ),
  claimed as (
    update public.campaign_completion_email_outbox as o
    set
      status = 'processing',
      attempts = o.attempts + 1,
      claim_token = gen_random_uuid(),
      claim_expires_at = clock_timestamp() + interval '5 minutes',
      updated_at = clock_timestamp()
    from candidates as c
    where o.id = c.id
    returning
      o.id,
      o.campaign_id,
      o.developer_id,
      o.claim_token,
      o.attempts
  )
  select
    cl.id,
    cl.campaign_id,
    cl.developer_id,
    cp.title,
    cp.completed_at,
    u.email::text,
    cl.claim_token,
    cl.attempts
  from claimed as cl
  join public.community_playtests as cp on cp.id = cl.campaign_id
  left join auth.users as u on u.id = cl.developer_id;
end;
$$;

-- A claim token prevents an expired worker from overwriting a newer claim.
create function public.mark_campaign_completion_email_sent(
  p_outbox_id uuid,
  p_claim_token uuid
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_updated integer;
begin
  update public.campaign_completion_email_outbox
  set
    status = 'sent',
    sent_at = clock_timestamp(),
    claim_token = null,
    claim_expires_at = null,
    last_error = null,
    updated_at = clock_timestamp()
  where id = p_outbox_id
    and status = 'processing'
    and claim_token = p_claim_token;

  get diagnostics v_updated = row_count;
  return v_updated = 1;
end;
$$;

-- Retry failures with capped exponential backoff. Exhausted jobs become failed.
create function public.mark_campaign_completion_email_failed(
  p_outbox_id uuid,
  p_claim_token uuid,
  p_error text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_updated integer;
begin
  update public.campaign_completion_email_outbox
  set
    status = case
      when attempts >= max_attempts then 'failed'
      else 'pending'
    end,
    available_at = case
      when attempts >= max_attempts then available_at
      else clock_timestamp()
        + make_interval(mins => least(60, power(2, least(attempts, 6))::integer))
    end,
    claim_token = null,
    claim_expires_at = null,
    last_error = left(
      coalesce(nullif(btrim(p_error), ''), 'Unknown dispatch error'),
      1000
    ),
    updated_at = clock_timestamp()
  where id = p_outbox_id
    and status = 'processing'
    and claim_token = p_claim_token;

  get diagnostics v_updated = row_count;
  return v_updated = 1;
end;
$$;

revoke all on function public.claim_campaign_completion_emails(integer)
  from public, anon, authenticated;
revoke all on function public.mark_campaign_completion_email_sent(uuid, uuid)
  from public, anon, authenticated;
revoke all on function public.mark_campaign_completion_email_failed(uuid, uuid, text)
  from public, anon, authenticated;

grant execute on function public.claim_campaign_completion_emails(integer)
  to service_role;
grant execute on function public.mark_campaign_completion_email_sent(uuid, uuid)
  to service_role;
grant execute on function public.mark_campaign_completion_email_failed(uuid, uuid, text)
  to service_role;

commit;
