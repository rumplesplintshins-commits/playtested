create table if not exists private.developer_reciprocity_unlock_payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  amount_pence integer not null default 699 check (amount_pence = 699),
  currency text not null default 'gbp' check (currency = 'gbp'),
  status text not null default 'pending' check (status in ('pending','checkout_created','paid','expired','failed')),
  stripe_checkout_session_id text unique,
  stripe_payment_intent_id text,
  created_at timestamptz not null default now(),
  paid_at timestamptz
);
alter table private.developer_reciprocity_unlock_payments enable row level security;
revoke all on private.developer_reciprocity_unlock_payments from public, anon, authenticated;

create or replace function public.create_developer_reciprocity_unlock_payment(p_user_id uuid)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $$
declare
  v_activation timestamptz;
  v_campaign_count bigint;
  v_unlock_count bigint;
  v_payment_id uuid;
begin
  if auth.role() <> 'service_role' then
    raise exception 'Service role required';
  end if;
  select activated_at into v_activation
  from private.developer_reciprocity_test_accounts
  where user_id = p_user_id and enabled = true
  for update;
  if v_activation is null then raise exception 'Paid campaign unlock is not enabled for this account'; end if;

  perform private.sync_developer_reciprocity_credits(p_user_id);
  select count(*) into v_campaign_count from private.developer_reciprocity_launches
    where user_id = p_user_id and launched_at >= v_activation;
  select count(*) into v_unlock_count from private.developer_reciprocity_credits
    where user_id = p_user_id and consumed_campaign_id is null;
  if v_campaign_count = 0 then raise exception 'Your first campaign after activation is free'; end if;
  if v_unlock_count > 0 then raise exception 'You already have an available campaign unlock'; end if;

  select id into v_payment_id from private.developer_reciprocity_unlock_payments
    where user_id = p_user_id and status in ('pending','checkout_created')
      and created_at > now() - interval '35 minutes'
    order by created_at desc limit 1 for update;
  if v_payment_id is not null then return v_payment_id; end if;

  insert into private.developer_reciprocity_unlock_payments(user_id)
  values (p_user_id) returning id into v_payment_id;
  return v_payment_id;
end;
$$;

create or replace function public.set_developer_reciprocity_unlock_session(
  p_unlock_id uuid, p_user_id uuid, p_session_id text
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, private
as $$
begin
  if auth.role() <> 'service_role' then raise exception 'Service role required'; end if;
  update private.developer_reciprocity_unlock_payments
  set stripe_checkout_session_id = p_session_id, status = 'checkout_created'
  where id = p_unlock_id and user_id = p_user_id and status in ('pending','checkout_created')
    and (stripe_checkout_session_id is null or stripe_checkout_session_id = p_session_id);
  return found;
end;
$$;

create or replace function public.complete_developer_reciprocity_unlock_payment(
  p_unlock_id uuid, p_session_id text, p_payment_intent_id text
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $$
declare
  v_user_id uuid;
  v_status text;
begin
  if auth.role() <> 'service_role' then raise exception 'Service role required'; end if;
  select user_id,status into v_user_id,v_status
  from private.developer_reciprocity_unlock_payments
  where id = p_unlock_id
    and (stripe_checkout_session_id is null or stripe_checkout_session_id = p_session_id)
  for update;
  if v_user_id is null then return false; end if;
  if v_status = 'paid' then return true; end if;
  if v_status not in ('pending','checkout_created') then return false; end if;

  update private.developer_reciprocity_unlock_payments
  set status='paid', stripe_checkout_session_id=p_session_id,
      stripe_payment_intent_id=p_payment_intent_id, paid_at=coalesce(paid_at,now())
  where id=p_unlock_id;

  insert into private.developer_reciprocity_credits(user_id,source_type,source_id,created_at)
  values (v_user_id,'paid_unlock',p_unlock_id,now())
  on conflict (user_id,source_type,source_id) do nothing;

  if not exists (
    select 1 from public.notifications
    where recipient_id=v_user_id and dedupe_key='developer-reciprocity-unlock:'||p_unlock_id::text
  ) then
    insert into public.notifications(recipient_id,kind,title,message,href,entity_type,entity_id,dedupe_key)
    values (v_user_id,'developer_reciprocity_unlock','Campaign unlock ready',
      'Your £6.99 payment was received. You can now publish one campaign.',
      '/my-submissions','developer_reciprocity_unlock',p_unlock_id,
      'developer-reciprocity-unlock:'||p_unlock_id::text);
  end if;
  return true;
end;
$$;

create or replace function public.expire_developer_reciprocity_unlock_payment(
  p_unlock_id uuid, p_session_id text, p_status text default 'expired'
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, private
as $$
begin
  if auth.role() <> 'service_role' then raise exception 'Service role required'; end if;
  if p_status not in ('expired','failed') then raise exception 'Invalid terminal status'; end if;
  update private.developer_reciprocity_unlock_payments
  set status=p_status
  where id=p_unlock_id and stripe_checkout_session_id=p_session_id
    and status in ('pending','checkout_created');
  return found;
end;
$$;

revoke all on function public.create_developer_reciprocity_unlock_payment(uuid) from public, anon, authenticated;
revoke all on function public.set_developer_reciprocity_unlock_session(uuid,uuid,text) from public, anon, authenticated;
revoke all on function public.complete_developer_reciprocity_unlock_payment(uuid,text,text) from public, anon, authenticated;
revoke all on function public.expire_developer_reciprocity_unlock_payment(uuid,text,text) from public, anon, authenticated;
grant execute on function public.create_developer_reciprocity_unlock_payment(uuid) to service_role;
grant execute on function public.set_developer_reciprocity_unlock_session(uuid,uuid,text) to service_role;
grant execute on function public.complete_developer_reciprocity_unlock_payment(uuid,text,text) to service_role;
grant execute on function public.expire_developer_reciprocity_unlock_payment(uuid,text,text) to service_role;
