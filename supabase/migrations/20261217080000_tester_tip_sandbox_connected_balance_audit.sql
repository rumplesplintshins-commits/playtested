-- Capture connected-account BalanceTransaction evidence for an already-reconciled
-- USD sandbox tip. This supplements the platform-side ApplicationFee audit.
-- No Stripe API calls, refunds or status transitions occur in this migration.
BEGIN;

ALTER TABLE playtested_studios.tester_tip_sandbox_ledger
  ADD COLUMN IF NOT EXISTS connected_charge_balance_transaction_id text,
  ADD COLUMN IF NOT EXISTS connected_charge_balance_currency text,
  ADD COLUMN IF NOT EXISTS connected_charge_balance_amount_minor bigint,
  ADD COLUMN IF NOT EXISTS connected_charge_balance_fee_minor bigint,
  ADD COLUMN IF NOT EXISTS connected_charge_balance_net_minor bigint,
  ADD COLUMN IF NOT EXISTS connected_charge_balance_fee_details jsonb,
  ADD COLUMN IF NOT EXISTS connected_developer_refund_balance_transaction_id text,
  ADD COLUMN IF NOT EXISTS connected_developer_refund_balance_currency text,
  ADD COLUMN IF NOT EXISTS connected_developer_refund_balance_amount_minor bigint,
  ADD COLUMN IF NOT EXISTS connected_developer_refund_balance_fee_minor bigint,
  ADD COLUMN IF NOT EXISTS connected_developer_refund_balance_net_minor bigint,
  ADD COLUMN IF NOT EXISTS connected_tester_net_after_reconciliation_minor bigint;

COMMENT ON COLUMN playtested_studios.tester_tip_sandbox_ledger.connected_tester_net_after_reconciliation_minor IS
  'Verified connected-account charge net + ApplicationFee refund credit + developer unused-allowance refund net; populated only when the result exactly matches the tester reward.';

NOTIFY pgrst,'reload schema';
COMMIT;