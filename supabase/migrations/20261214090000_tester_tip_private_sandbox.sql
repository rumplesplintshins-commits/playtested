-- Isolated Stripe test-mode connected accounts and tip ledger.
-- No foreign keys or writes to production tester_tips / tester_stripe_accounts.
create table if not exists playtested_studios.tester_tip_sandbox_accounts (
  tester_id uuid primary key, stripe_account_id text not null unique, payout_country text not null,
  account_status text not null default 'onboarding', details_submitted boolean not null default false,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists playtested_studios.tester_tip_sandbox_ledger (
  id uuid primary key default gen_random_uuid(), feedback_id uuid not null, developer_id uuid not null,
  tester_id uuid not null, stripe_account_id text not null, stripe_checkout_session_id text unique,
  stripe_payment_intent_id text unique, tip_amount_pence integer not null check (tip_amount_pence between 300 and 3000),
  platform_fee_pence integer not null check (platform_fee_pence >= 0),
  processing_fee_allowance_pence integer not null check (processing_fee_allowance_pence >= 0),
  total_amount_pence integer not null check (total_amount_pence = tip_amount_pence + platform_fee_pence + processing_fee_allowance_pence),
  currency text not null default 'gbp' check (currency = 'gbp'),
  status text not null default 'pending' check (status in ('pending','checkout_created','paid','expired','failed','refunded')),
  stripe_livemode boolean not null default false check (stripe_livemode = false),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(), unique(feedback_id)
);
create table if not exists playtested_studios.tester_tip_sandbox_events (
  id uuid primary key default gen_random_uuid(), stripe_event_id text not null unique, event_type text not null,
  sandbox_ledger_id uuid references playtested_studios.tester_tip_sandbox_ledger(id) on delete restrict,
  payload jsonb not null default '{}'::jsonb, received_at timestamptz not null default now()
);
alter table playtested_studios.tester_tip_sandbox_accounts enable row level security;
alter table playtested_studios.tester_tip_sandbox_ledger enable row level security;
alter table playtested_studios.tester_tip_sandbox_events enable row level security;
revoke all on playtested_studios.tester_tip_sandbox_accounts from anon, authenticated;
revoke all on playtested_studios.tester_tip_sandbox_ledger from anon, authenticated;
revoke all on playtested_studios.tester_tip_sandbox_events from anon, authenticated;
grant all on playtested_studios.tester_tip_sandbox_accounts to service_role;
grant all on playtested_studios.tester_tip_sandbox_ledger to service_role;
grant all on playtested_studios.tester_tip_sandbox_events to service_role;
