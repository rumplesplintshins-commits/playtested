-- Enable only the domestic Canada-to-Canada private sandbox corridor.
-- Production tester tips remain GBP-only and are not changed by this migration.
BEGIN;

ALTER TABLE playtested_studios.tester_tip_sandbox_ledger
  DROP CONSTRAINT IF EXISTS tester_tip_sandbox_ledger_currency_check;

ALTER TABLE playtested_studios.tester_tip_sandbox_ledger
  ADD CONSTRAINT tester_tip_sandbox_ledger_currency_check
  CHECK (currency IN ('gbp','usd','cad'));

COMMENT ON COLUMN playtested_studios.tester_tip_sandbox_ledger.minimum_platform_retained_minor IS
  'Sandbox-only minimum retained platform fee in row-currency minor units. USD corridor uses 160 cents; CAD uses 200 cents; GBP uses 100 pence.';

INSERT INTO playtested_studios.tester_tip_processing_allowance_rules (
  payout_country, charge_currency, settlement_currency, card_origin,
  processing_rate_bps, processing_fixed_pence, fx_rate_bps, fx_fixed_pence,
  enabled, verification_reference, verification_notes
) VALUES (
  'CA','cad','cad','domestic',
  290,30,0,0,
  false,
  'SANDBOX_ONLY: https://stripe.com/en-ca/payments/pricing',
  'Private sandbox only: Canadian-issued domestic card on a CAD charge settling in CAD. Public Stripe Canada baseline 2.9% + C$0.30. No connected-account settlement FX is expected for this corridor. Disabled for all live checkout; actual Stripe BalanceTransaction fees remain authoritative.'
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
