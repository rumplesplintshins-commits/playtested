-- Record the actual platform-side Stripe balance impact of reimbursing a tester
-- from a non-GBP direct-charge application fee. This is evidence only; it does
-- not create refunds, enable corridors, or mark a sandbox payment reconciled.
BEGIN;

ALTER TABLE playtested_studios.tester_tip_sandbox_ledger
  ADD COLUMN IF NOT EXISTS platform_fee_refund_status text NOT NULL DEFAULT 'not_started'
    CHECK (platform_fee_refund_status IN ('not_started','pending','succeeded','manual_review')),
  ADD COLUMN IF NOT EXISTS platform_fee_refund_balance_transaction_id text,
  ADD COLUMN IF NOT EXISTS platform_fee_refund_settlement_currency text,
  ADD COLUMN IF NOT EXISTS platform_fee_refund_amount_minor bigint,
  ADD COLUMN IF NOT EXISTS platform_fee_refund_fee_minor bigint,
  ADD COLUMN IF NOT EXISTS platform_fee_refund_net_minor bigint,
  ADD COLUMN IF NOT EXISTS platform_fee_refund_exchange_rate numeric(24,12),
  ADD COLUMN IF NOT EXISTS platform_fee_refund_fee_details jsonb,
  ADD COLUMN IF NOT EXISTS platform_fee_refund_fx_balance_transactions jsonb,
  ADD COLUMN IF NOT EXISTS platform_fee_retained_after_tester_refund_gbp_minor bigint,
  ADD COLUMN IF NOT EXISTS platform_fee_refund_verified_at timestamptz;

COMMENT ON COLUMN playtested_studios.tester_tip_sandbox_ledger.platform_fee_refund_balance_transaction_id IS
  'Actual platform-side BalanceTransaction ID for the Stripe ApplicationFee refund that reimburses the tester.';
COMMENT ON COLUMN playtested_studios.tester_tip_sandbox_ledger.platform_fee_refund_net_minor IS
  'Signed net impact of the ApplicationFee refund on the platform Stripe balance, in the BalanceTransaction settlement currency.';
COMMENT ON COLUMN playtested_studios.tester_tip_sandbox_ledger.platform_fee_refund_fx_balance_transactions IS
  'Actual, charge/refund-scoped Stripe FX fee BalanceTransactions associated with the ApplicationFee refund.';
COMMENT ON COLUMN playtested_studios.tester_tip_sandbox_ledger.platform_fee_retained_after_tester_refund_gbp_minor IS
  'Platform application-fee net GBP remaining after the actual tester-reimbursement refund and its separate FX fee transactions. NULL unless every required balance transaction is verified in GBP.';

NOTIFY pgrst,'reload schema';
COMMIT;