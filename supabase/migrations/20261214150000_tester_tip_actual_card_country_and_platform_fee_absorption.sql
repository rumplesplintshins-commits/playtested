-- Record the actual issuing country and fee, and make small allowance overruns
-- visible when Playtested absorbs them from its platform fee.
BEGIN;

ALTER TABLE playtested_studios.tester_tips
  ADD COLUMN IF NOT EXISTS stripe_card_country char(2),
  ADD COLUMN IF NOT EXISTS processing_fee_actual_pence integer,
  ADD COLUMN IF NOT EXISTS processing_fee_platform_absorbed_pence integer NOT NULL DEFAULT 0;

ALTER TABLE playtested_studios.tester_tips
  DROP CONSTRAINT IF EXISTS tester_tips_stripe_card_country_check,
  DROP CONSTRAINT IF EXISTS tester_tips_processing_fee_actual_pence_check,
  DROP CONSTRAINT IF EXISTS tester_tips_processing_fee_platform_absorbed_pence_check;

ALTER TABLE playtested_studios.tester_tips
  ADD CONSTRAINT tester_tips_stripe_card_country_check
    CHECK (stripe_card_country IS NULL OR stripe_card_country ~ '^[A-Z]{2}$'),
  ADD CONSTRAINT tester_tips_processing_fee_actual_pence_check
    CHECK (processing_fee_actual_pence IS NULL OR processing_fee_actual_pence >= 0),
  ADD CONSTRAINT tester_tips_processing_fee_platform_absorbed_pence_check
    CHECK (processing_fee_platform_absorbed_pence >= 0);

COMMENT ON COLUMN playtested_studios.tester_tips.stripe_card_country IS
  'Actual card issuing country returned by Stripe Charge.payment_method_details.card.country.';
COMMENT ON COLUMN playtested_studios.tester_tips.processing_fee_actual_pence IS
  'Actual processing fee converted to the GBP charge currency from Stripe BalanceTransaction.';
COMMENT ON COLUMN playtested_studios.tester_tips.processing_fee_platform_absorbed_pence IS
  'Part of the actual Stripe processing fee above the developer allowance, reimbursed to the tester from Playtested platform fee.';

NOTIFY pgrst,'reload schema';
COMMIT;
