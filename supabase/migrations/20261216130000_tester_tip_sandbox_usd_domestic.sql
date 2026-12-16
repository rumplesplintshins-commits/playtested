-- Enable only the domestic US-to-US private sandbox corridor.
-- Production tester tips remain GBP-only and are not changed by this migration.
BEGIN;

ALTER TABLE playtested_studios.tester_tip_sandbox_ledger
  DROP CONSTRAINT IF EXISTS tester_tip_sandbox_ledger_currency_check;

ALTER TABLE playtested_studios.tester_tip_sandbox_ledger
  ADD CONSTRAINT tester_tip_sandbox_ledger_currency_check
  CHECK (currency IN ('gbp','usd'));

ALTER TABLE playtested_studios.tester_tip_sandbox_ledger
  ADD COLUMN IF NOT EXISTS minimum_platform_retained_minor integer NOT NULL DEFAULT 100
    CHECK (minimum_platform_retained_minor >= 0);

COMMENT ON COLUMN playtested_studios.tester_tip_sandbox_ledger.currency IS
  'Charge and ledger currency. Legacy *_pence amount columns hold minor units in this currency; historical GBP rows remain pence.';
COMMENT ON COLUMN playtested_studios.tester_tip_sandbox_ledger.minimum_platform_retained_minor IS
  'Sandbox-only minimum retained platform fee in the ledger currency minor unit. USD corridor uses 160 cents; GBP uses 100 pence.';

COMMENT ON COLUMN playtested_studios.tester_tip_sandbox_ledger.tip_amount_pence IS
  'Legacy column name; amount is integer minor units in the row currency.';
COMMENT ON COLUMN playtested_studios.tester_tip_sandbox_ledger.platform_fee_pence IS
  'Legacy column name; amount is integer minor units in the row currency.';
COMMENT ON COLUMN playtested_studios.tester_tip_sandbox_ledger.processing_fee_allowance_pence IS
  'Legacy column name; amount is integer minor units in the row currency.';
COMMENT ON COLUMN playtested_studios.tester_tip_sandbox_ledger.total_amount_pence IS
  'Legacy column name; amount is integer minor units in the row currency.';
COMMENT ON COLUMN playtested_studios.tester_tip_sandbox_ledger.actual_processing_fee_pence IS
  'Legacy column name; actual Stripe processing fee converted to charge-currency minor units.';
COMMENT ON COLUMN playtested_studios.tester_tip_sandbox_ledger.actual_fx_fee_pence IS
  'Legacy column name; actual Stripe FX fee converted to charge-currency minor units.';
COMMENT ON COLUMN playtested_studios.tester_tip_sandbox_ledger.application_fee_refund_pence IS
  'Legacy column name; application-fee refund in charge-currency minor units.';
COMMENT ON COLUMN playtested_studios.tester_tip_sandbox_ledger.developer_allowance_refund_pence IS
  'Legacy column name; unused allowance refund in charge-currency minor units.';
COMMENT ON COLUMN playtested_studios.tester_tip_sandbox_ledger.platform_fee_retained_pence IS
  'Legacy column name; retained Playtested fee in charge-currency minor units.';

INSERT INTO playtested_studios.tester_tip_processing_allowance_rules (
  payout_country, charge_currency, settlement_currency, card_origin,
  processing_rate_bps, processing_fixed_pence, fx_rate_bps, fx_fixed_pence,
  enabled, verification_reference, verification_notes
) VALUES (
  'US','usd','usd','domestic',
  290,30,0,0,
  false,
  'SANDBOX_ONLY: https://stripe.com/payments/pricing',
  'Private sandbox only: US-issued domestic card on a USD charge settling in USD. Public pricing baseline 2.9% + $0.30. No connected-account settlement FX is expected for this corridor. Disabled for all live checkout.'
)
ON CONFLICT (payout_country, charge_currency, settlement_currency, card_origin)
DO UPDATE SET
  processing_rate_bps = EXCLUDED.processing_rate_bps,
  processing_fixed_pence = EXCLUDED.processing_fixed_pence,
  fx_rate_bps = EXCLUDED.fx_rate_bps,
  fx_fixed_pence = EXCLUDED.fx_fixed_pence,
  enabled = false,
  verification_reference = EXCLUDED.verification_reference,
  verification_notes = EXCLUDED.verification_notes,
  updated_at = clock_timestamp();

NOTIFY pgrst,'reload schema';
COMMIT;
