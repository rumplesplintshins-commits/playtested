-- Preserve the exact server-selected FX evidence used to calculate the sandbox £1 retained-margin floor.
BEGIN;

ALTER TABLE playtested_studios.tester_tip_sandbox_ledger
  ADD COLUMN IF NOT EXISTS minimum_margin_fx_rate numeric(20,10),
  ADD COLUMN IF NOT EXISTS minimum_margin_fx_source text,
  ADD COLUMN IF NOT EXISTS minimum_margin_fx_reference_date date,
  ADD COLUMN IF NOT EXISTS minimum_margin_fx_verified_at timestamptz,
  ADD COLUMN IF NOT EXISTS minimum_margin_fx_buffer_bps integer NOT NULL DEFAULT 0
    CHECK (minimum_margin_fx_buffer_bps BETWEEN 0 AND 10000);

COMMENT ON COLUMN playtested_studios.tester_tip_sandbox_ledger.minimum_margin_fx_rate IS
  'Server-selected destination major currency per GBP major currency, including the documented safety uplift. NULL for legacy rows.';
COMMENT ON COLUMN playtested_studios.tester_tip_sandbox_ledger.minimum_margin_fx_source IS
  'Allowlisted application FX source identifier, or GBP_FIXED for GBP rows.';
COMMENT ON COLUMN playtested_studios.tester_tip_sandbox_ledger.minimum_margin_fx_reference_date IS
  'Date of the source FX observation used to convert the GBP retained-margin floor.';
COMMENT ON COLUMN playtested_studios.tester_tip_sandbox_ledger.minimum_margin_fx_verified_at IS
  'Timestamp when the application retrieved and validated the FX observation.';
COMMENT ON COLUMN playtested_studios.tester_tip_sandbox_ledger.minimum_margin_fx_buffer_bps IS
  'Safety uplift applied to the source rate in basis points. ECB sandbox quotes use 500 bps.';

NOTIFY pgrst,'reload schema';
COMMIT;
