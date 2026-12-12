create schema if not exists private;

create table if not exists private.developer_reciprocity_test_accounts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  activated_at timestamptz not null default now(),
  enabled boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists private.developer_reciprocity_credits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  source_type text not null check (source_type in ('tester_tip','accepted_test','paid_unlock')),
  source_id uuid not null,
  created_at timestamptz not null default now(),
  consumed_campaign_id uuid,
  unique (user_id, source_type, source_id)
);

create index if not exists developer_reciprocity_credits_available_idx
  on private.developer_reciprocity_credits(user_id, created_at)
  where consumed_campaign_id is null;

create table if not exists private.developer_reciprocity_launches (
  campaign_id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  launched_at timestamptz not null default now(),
  first_free boolean not null default false,
  unlock_credit_id uuid,
  unique (user_id, campaign_id)
);

alter table private.developer_reciprocity_launches enable row level security;
revoke all on private.developer_reciprocity_launches from public, anon, authenticated;

alter table private.developer_reciprocity_test_accounts enable row level security;
alter table private.developer_reciprocity_credits enable row level security;
revoke all on schema private from public, anon, authenticated;
revoke all on all tables in schema private from public, anon, authenticated;

insert into private.developer_reciprocity_test_accounts(user_id, activated_at, enabled)
values ('1281af8d-0681-4f06-8cfa-9b045b39e883'::uuid, now(), true)
on conflict (user_id) do update set enabled = excluded.enabled;

create or replace function private.sync_developer_reciprocity_credits(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, playtested_studios, private
as $$
declare
  v_activated_at timestamptz;
begin
  select activated_at into v_activated_at
  from private.developer_reciprocity_test_accounts
  where user_id = p_user_id and enabled = true;

  if v_activated_at is null then
    return;
  end if;

  delete from private.developer_reciprocity_credits c
  where c.user_id = p_user_id
    and c.consumed_campaign_id is null
    and c.source_type = 'tester_tip'
    and not exists (
      select 1 from playtested_studios.tester_tips t
      where t.id = c.source_id
        and t.developer_id = p_user_id
        and t.status = 'paid'
        and t.paid_at >= v_activated_at
        and t.refunded_amount_pence = 0
    );

  delete from private.developer_reciprocity_credits c
  where c.user_id = p_user_id
    and c.consumed_campaign_id is null
    and c.source_type = 'accepted_test'
    and not exists (
      select 1
      from public.community_game_tests cgt
      join public.community_playtests cp on cp.id = cgt.playtest_id
      where cgt.id = c.source_id
        and cgt.tester_id = p_user_id
        and cp.developer_id <> p_user_id
        and cgt.status = 'reviewed'
        and cgt.review_outcome = 'accepted'
        and cgt.reviewed_at >= v_activated_at
        and cgt.replacement_at is null
    );

  insert into private.developer_reciprocity_credits(user_id, source_type, source_id, created_at)
  select t.developer_id, 'tester_tip', t.id, coalesce(t.paid_at, t.created_at)
  from playtested_studios.tester_tips t
  where t.developer_id = p_user_id
    and t.status = 'paid'
    and t.paid_at >= v_activated_at
    and t.refunded_amount_pence = 0
  on conflict (user_id, source_type, source_id) do nothing;

  insert into private.developer_reciprocity_credits(user_id, source_type, source_id, created_at)
  select cgt.tester_id, 'accepted_test', cgt.id, coalesce(cgt.reviewed_at, cgt.submitted_at, cgt.claimed_at)
  from public.community_game_tests cgt
  join public.community_playtests cp on cp.id = cgt.playtest_id
  where cgt.tester_id = p_user_id
    and cp.developer_id <> p_user_id
    and cgt.status = 'reviewed'
    and cgt.review_outcome = 'accepted'
    and cgt.reviewed_at >= v_activated_at
    and cgt.replacement_at is null
  on conflict (user_id, source_type, source_id) do nothing;
end;
$$;

create or replace function public.get_my_developer_reciprocity_status()
returns table (
  enabled boolean,
  published_campaigns_since_activation bigint,
  free_campaign_remaining boolean,
  available_unlock_count bigint,
  eligible_to_publish boolean,
  activation_at timestamptz
)
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $$
declare
  v_user_id uuid := auth.uid();
  v_activation timestamptz;
  v_enabled boolean := false;
  v_campaign_count bigint := 0;
  v_unlock_count bigint := 0;
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;

  select a.enabled, a.activated_at into v_enabled, v_activation
  from private.developer_reciprocity_test_accounts a
  where a.user_id = v_user_id;

  if not coalesce(v_enabled, false) then
    return query select false, 0::bigint, false, 0::bigint, true, null::timestamptz;
    return;
  end if;

  perform private.sync_developer_reciprocity_credits(v_user_id);

  select count(*) into v_campaign_count
  from private.developer_reciprocity_launches l
  where l.user_id = v_user_id
    and l.launched_at >= v_activation;

  select count(*) into v_unlock_count
  from private.developer_reciprocity_credits c
  where c.user_id = v_user_id and c.consumed_campaign_id is null;

  return query select true, v_campaign_count, v_campaign_count = 0,
    v_unlock_count, (v_campaign_count = 0 or v_unlock_count > 0), v_activation;
end;
$$;

create or replace function private.enforce_developer_reciprocity_publish()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $$
declare
  v_user_id uuid;
  v_activation timestamptz;
  v_campaign_count bigint;
  v_credit_id uuid;
begin
  if tg_op = 'INSERT' then
    if new.published_at is null then return new; end if;
    v_user_id := new.developer_id;
  else
    if old.published_at is not null or new.published_at is null then return new; end if;
    v_user_id := new.developer_id;
  end if;

  select activated_at into v_activation
  from private.developer_reciprocity_test_accounts
  where user_id = v_user_id and enabled = true
  for update;

  if v_activation is null then
    return new;
  end if;

  if exists (
    select 1 from private.developer_reciprocity_launches l
    where l.campaign_id = new.id
  ) then
    return new;
  end if;

  select count(*) into v_campaign_count
  from private.developer_reciprocity_launches l
  where l.user_id = v_user_id
    and l.launched_at >= v_activation;

  if v_campaign_count = 0 then
    insert into private.developer_reciprocity_launches(campaign_id, user_id, first_free)
    values (new.id, v_user_id, true);
    return new;
  end if;

  perform private.sync_developer_reciprocity_credits(v_user_id);

  select c.id into v_credit_id
  from private.developer_reciprocity_credits c
  where c.user_id = v_user_id and c.consumed_campaign_id is null
  order by c.created_at, c.id
  limit 1
  for update skip locked;

  if v_credit_id is null then
    raise exception 'Your first campaign is free. To publish another campaign, first tip a tester or complete a playtest for another developer and have your feedback accepted. A £6.99 one-time unlock will be available soon.'
      using errcode = 'P0001';
  end if;

  update private.developer_reciprocity_credits
  set consumed_campaign_id = new.id
  where id = v_credit_id;

  insert into private.developer_reciprocity_launches(campaign_id, user_id, first_free, unlock_credit_id)
  values (new.id, v_user_id, false, v_credit_id);

  return new;
end;
$$;

drop trigger if exists trg_developer_reciprocity_publish_insert on public.community_playtests;
create trigger trg_developer_reciprocity_publish_insert
before insert on public.community_playtests
for each row execute function private.enforce_developer_reciprocity_publish();

drop trigger if exists trg_developer_reciprocity_publish_update on public.community_playtests;
create trigger trg_developer_reciprocity_publish_update
before update of published_at on public.community_playtests
for each row execute function private.enforce_developer_reciprocity_publish();

revoke all on function private.sync_developer_reciprocity_credits(uuid) from public, anon, authenticated;
revoke all on function private.enforce_developer_reciprocity_publish() from public, anon, authenticated;
revoke all on function public.get_my_developer_reciprocity_status() from public, anon;
grant execute on function public.get_my_developer_reciprocity_status() to authenticated;
