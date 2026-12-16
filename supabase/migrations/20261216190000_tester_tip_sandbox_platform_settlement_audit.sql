-- Capture the platform-side application-fee settlement independently from the connected charge.
-- This is audit evidence only: non-GBP settlements remain manual review until an explicit,
-- verified GBP conversion and both refund legs can be reconciled.
BEGIN;

ALTER TABLE playtested_studios.tester_tip_sandbox_ledger
  ADD COLUMN IF NOT EXISTS platform_fee_balance_transaction_id text,
  ADD COLUMN IF NOT EXISTS platform_fee_settlement_currency text,
  ADD COLUMN IF NOT EXISTS platform_fee_settlement_amount_minor bigint,
  ADD COLUMN IF NOT EXISTS platform_fee_settlement_fee_minor bigint,
  ADD COLUMN IF NOT EXISTS platform_fee_settlement_net_minor bigint,
  ADD COLUMN IF NOT EXISTS platform_fee_settlement_exchange_rate numeric(24,12),
  ADD COLUMN IF NOT EXISTS platform_fee_settlement_fee_details jsonb,
  ADD COLUMN IF NOT EXISTS platform_fee_net_gbp_minor bigint;

COMMENT ON COLUMN playtested_studios.tester_tip_sandbox_ledger.platform_fee_settlement_currency IS
  'Currency reported by the platform account application-fee BalanceTransaction; not assumed to be GBP.';
COMMENT ON COLUMN playtested_studios.tester_tip_sandbox_ledger.platform_fee_settlement_net_minor IS
  'Actual net minor units credited to the platform account by the application-fee BalanceTransaction.';
COMMENT ON COLUMN playtested_studios.tester_tip_sandbox_ledger.platform_fee_net_gbp_minor IS
  'Actual GBP minor units retained from the application-fee BalanceTransaction; populated only when Stripe reports GBP settlement. NULL for other currencies and legacy rows.';

NOTIFY pgrst,'reload schema';
COMMIT;
