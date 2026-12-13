-- Extend the isolated sandbox ledger for refund and dispute reconciliation.
alter table playtested_studios.tester_tip_sandbox_ledger
  drop constraint if exists tester_tip_sandbox_ledger_status_check;
alter table playtested_studios.tester_tip_sandbox_ledger
  add constraint tester_tip_sandbox_ledger_status_check
  check (status in ('pending','checkout_created','paid','expired','failed','refunded','disputed'));
alter table playtested_studios.tester_tip_sandbox_ledger
  add column if not exists stripe_refund_amount_pence integer not null default 0 check (stripe_refund_amount_pence >= 0),
  add column if not exists stripe_dispute_id text,
  add column if not exists stripe_dispute_status text,
  add column if not exists stripe_dispute_amount_pence integer check (stripe_dispute_amount_pence is null or stripe_dispute_amount_pence >= 0),
  add column if not exists stripe_payout_id text,
  add column if not exists stripe_payout_status text;
