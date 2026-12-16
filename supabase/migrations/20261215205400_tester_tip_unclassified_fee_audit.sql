-- Preserve Stripe fee components that are real but not yet classified as
-- ordinary card processing or FX. They count toward actual Stripe costs and
-- force manual review until their pricing/refund treatment is verified.
BEGIN;

ALTER TABLE playtested_studios.tester_tips
  ADD COLUMN IF NOT EXISTS actual_unclassified_fee_pence integer NOT NULL DEFAULT 0
    CHECK (actual_unclassified_fee_pence >= 0),
  ADD COLUMN IF NOT EXISTS actual_unclassified_fee_settlement_minor integer NOT NULL DEFAULT 0
    CHECK (actual_unclassified_fee_settlement_minor >= 0);

ALTER TABLE playtested_studios.tester_tip_sandbox_ledger
  ADD COLUMN IF NOT EXISTS actual_unclassified_fee_pence integer NOT NULL DEFAULT 0
    CHECK (actual_unclassified_fee_pence >= 0),
  ADD COLUMN IF NOT EXISTS actual_unclassified_fee_settlement_minor integer NOT NULL DEFAULT 0
    CHECK (actual_unclassified_fee_settlement_minor >= 0);

COMMENT ON COLUMN playtested_studios.tester_tips.actual_unclassified_fee_pence IS
  'Unclassified Stripe fee components converted to GBP charge minor units. Included in total actual cost and held for manual review.';
COMMENT ON COLUMN playtested_studios.tester_tips.actual_unclassified_fee_settlement_minor IS
  'Raw unclassified Stripe fee components in the BalanceTransaction settlement currency minor units.';
COMMENT ON COLUMN playtested_studios.tester_tip_sandbox_ledger.actual_unclassified_fee_pence IS
  'Sandbox unclassified Stripe fee components converted to GBP charge minor units. Included in total actual cost and held for manual review.';
COMMENT ON COLUMN playtested_studios.tester_tip_sandbox_ledger.actual_unclassified_fee_settlement_minor IS
  'Sandbox raw unclassified Stripe fee components in the BalanceTransaction settlement currency minor units.';

COMMIT;
