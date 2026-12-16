-- Persist Stripe's native settlement fee evidence separately from GBP ledger
-- amounts, and configure conservative country/card-origin estimates.
BEGIN;

ALTER TABLE playtested_studios.tester_tip_sandbox_ledger
  ADD COLUMN IF NOT EXISTS actual_processing_fee_settlement_minor integer
    CHECK (actual_processing_fee_settlement_minor IS NULL OR actual_processing_fee_settlement_minor >= 0),
  ADD COLUMN IF NOT EXISTS actual_fx_fee_settlement_minor integer
    CHECK (actual_fx_fee_settlement_minor IS NULL OR actual_fx_fee_settlement_minor >= 0),
  ADD COLUMN IF NOT EXISTS fee_settlement_currency char(3)
    CHECK (fee_settlement_currency IS NULL OR fee_settlement_currency ~ '^[a-z]{3}$'),
  ADD COLUMN IF NOT EXISTS fee_exchange_rate numeric(18,8)
    CHECK (fee_exchange_rate IS NULL OR fee_exchange_rate > 0),
  ADD COLUMN IF NOT EXISTS platform_fee_absorbed_pence integer NOT NULL DEFAULT 0
    CHECK (platform_fee_absorbed_pence >= 0),
  ADD COLUMN IF NOT EXISTS platform_fee_retained_pence integer NOT NULL DEFAULT 0
    CHECK (platform_fee_retained_pence >= 0);

COMMENT ON COLUMN playtested_studios.tester_tip_sandbox_ledger.actual_processing_fee_pence IS
  'Actual Stripe card-processing component converted up to GBP pence.';
COMMENT ON COLUMN playtested_studios.tester_tip_sandbox_ledger.actual_fx_fee_pence IS
  'Actual Stripe currency-conversion component converted up to GBP pence.';
COMMENT ON COLUMN playtested_studios.tester_tip_sandbox_ledger.actual_processing_fee_settlement_minor IS
  'Raw Stripe processing fee in the BalanceTransaction settlement currency minor units.';
COMMENT ON COLUMN playtested_studios.tester_tip_sandbox_ledger.actual_fx_fee_settlement_minor IS
  'Raw Stripe FX/conversion fee in the BalanceTransaction settlement currency minor units.';

-- Correct the first US discovery payment: Stripe returned 73 USD cents of
-- processing plus 15 USD cents of currency conversion, not 88 GBP pence.
-- Keep the existing manual-review state: no tester or developer refund is
-- issued by this migration.
UPDATE playtested_studios.tester_tip_sandbox_ledger
SET actual_processing_fee_pence = 57,
    actual_fx_fee_pence = 12,
    actual_processing_fee_settlement_minor = 73,
    actual_fx_fee_settlement_minor = 15,
    fee_settlement_currency = 'usd',
    fee_exchange_rate = 1.28508,
    platform_fee_absorbed_pence = 0,
    platform_fee_retained_pence = 150,
    updated_at = clock_timestamp()
WHERE id = '0b4c52f3-860d-4a43-9087-c56d18ea6381'
  AND stripe_livemode = false
  AND processing_reconciliation_status = 'manual_review';

-- Stripe US online cards: 2.9% + $0.30 domestic, +1.5% international,
-- with +1% when currency conversion is required. Fixed charges are expressed
-- as conservative GBP-pence estimates; excess allowance is returned after
-- Stripe's actual BalanceTransaction fee is confirmed.
INSERT INTO playtested_studios.tester_tip_processing_allowance_rules (
  payout_country, charge_currency, card_origin,
  processing_rate_bps, processing_fixed_pence,
  fx_rate_bps, fx_fixed_pence, enabled,
  verification_reference, verification_notes
) VALUES
  ('US','gbp','domestic',290,30,100,0,false,
   'SANDBOX_ONLY: https://stripe.com/payments/pricing',
   'US domestic card: 2.9% + $0.30; GBP charge to USD settlement adds 1% currency conversion. Fixed allowance uses a conservative GBP estimate.'),
  ('US','gbp','international',440,30,100,0,false,
   'SANDBOX_ONLY: https://stripe.com/payments/pricing',
   'US international card: 2.9% + 1.5% international-card surcharge + $0.30; GBP charge to USD settlement adds 1% currency conversion. Fixed allowance uses a conservative GBP estimate.'),
  ('CA','gbp','domestic',290,25,200,0,false,
   'SANDBOX_ONLY: https://stripe.com/en-ca/payments/pricing',
   'Canada domestic card: 2.9% + C$0.30; GBP charge to CAD settlement adds 2% currency conversion. Fixed allowance uses a conservative GBP estimate.'),
  ('CA','gbp','international',370,25,200,0,false,
   'SANDBOX_ONLY: https://stripe.com/en-ca/payments/pricing',
   'Canada international card: 2.9% + 0.8% international-card surcharge + C$0.30; GBP charge to CAD settlement adds 2% currency conversion. Fixed allowance uses a conservative GBP estimate.')
ON CONFLICT (payout_country, charge_currency, card_origin)
DO UPDATE SET
  processing_rate_bps = EXCLUDED.processing_rate_bps,
  processing_fixed_pence = EXCLUDED.processing_fixed_pence,
  fx_rate_bps = EXCLUDED.fx_rate_bps,
  fx_fixed_pence = EXCLUDED.fx_fixed_pence,
  enabled = EXCLUDED.enabled,
  verification_reference = EXCLUDED.verification_reference,
  verification_notes = EXCLUDED.verification_notes,
  updated_at = clock_timestamp();

NOTIFY pgrst,'reload schema';
COMMIT;
