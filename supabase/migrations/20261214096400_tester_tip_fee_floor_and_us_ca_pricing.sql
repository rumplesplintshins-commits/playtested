-- Target approximately £1 retained by Playtested on each successful tip.
-- Developer-funded allowance covers Stripe processing and expected FX; the
-- webhook can absorb only any small allowance overrun above this £1 floor.
BEGIN;

ALTER TABLE playtested_studios.tester_tips
  ADD COLUMN IF NOT EXISTS actual_processing_fee_settlement_minor integer
    CHECK (actual_processing_fee_settlement_minor IS NULL OR actual_processing_fee_settlement_minor >= 0),
  ADD COLUMN IF NOT EXISTS actual_fx_fee_settlement_minor integer
    CHECK (actual_fx_fee_settlement_minor IS NULL OR actual_fx_fee_settlement_minor >= 0),
  ADD COLUMN IF NOT EXISTS fee_settlement_currency char(3)
    CHECK (fee_settlement_currency IS NULL OR fee_settlement_currency ~ '^[a-z]{3}$'),
  ADD COLUMN IF NOT EXISTS fee_exchange_rate numeric(18,8)
    CHECK (fee_exchange_rate IS NULL OR fee_exchange_rate > 0),
  ADD COLUMN IF NOT EXISTS platform_fee_retained_pence integer NOT NULL DEFAULT 0
    CHECK (platform_fee_retained_pence >= 0);

COMMENT ON COLUMN playtested_studios.tester_tips.platform_fee_retained_pence IS
  'Playtested fee remaining after verified Stripe costs, with an intended minimum of 100 pence.';
COMMENT ON COLUMN playtested_studios.tester_tips.actual_processing_fee_settlement_minor IS
  'Raw Stripe card-processing fee in BalanceTransaction settlement currency minor units.';
COMMENT ON COLUMN playtested_studios.tester_tips.actual_fx_fee_settlement_minor IS
  'Raw Stripe FX/conversion fee in BalanceTransaction settlement currency minor units.';

-- Published Stripe pricing converted to conservative GBP allowance bands.
-- Actual card country is confirmed by Stripe after the payment. The checkout
-- selector is only an estimate input and must never overwrite Stripe evidence.
INSERT INTO playtested_studios.tester_tip_processing_allowance_rules (
  payout_country, charge_currency, card_origin,
  processing_rate_bps, processing_fixed_pence, fx_rate_bps, fx_fixed_pence,
  enabled, verification_reference, verification_notes
) VALUES
  ('US','gbp','domestic',290,30,100,0,true,
   'https://stripe.com/payments/pricing',
   'US domestic card: 2.9% + USD 0.30 processing; GBP to USD conversion allowance 1%. Fixed fee is an estimate in GBP pence.'),
  ('US','gbp','international',440,30,100,0,true,
   'https://stripe.com/payments/pricing',
   'US international card: 2.9% + 1.5% international-card surcharge + USD 0.30; GBP to USD conversion allowance 1%.'),
  ('CA','gbp','domestic',290,25,200,0,true,
   'https://stripe.com/en-ca/payments/pricing',
   'Canada domestic card: 2.9% + CAD 0.30 processing; GBP to CAD conversion allowance 2%. Fixed fee is an estimate in GBP pence.'),
  ('CA','gbp','international',370,25,200,0,true,
   'https://stripe.com/en-ca/payments/pricing',
   'Canada international card: 2.9% + 0.8% international-card surcharge + CAD 0.30; GBP to CAD conversion allowance 2%.')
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

NOTIFY pgrst, 'reload schema';
COMMIT;
