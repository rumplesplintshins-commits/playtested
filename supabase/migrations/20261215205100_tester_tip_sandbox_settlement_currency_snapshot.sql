BEGIN;

ALTER TABLE playtested_studios.tester_tip_sandbox_ledger
  ADD COLUMN IF NOT EXISTS estimated_settlement_currency char(3);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'playtested_studios.tester_tip_sandbox_ledger'::regclass
      AND conname = 'tester_tip_sandbox_ledger_estimated_settlement_currency_check'
  ) THEN
    ALTER TABLE playtested_studios.tester_tip_sandbox_ledger
      ADD CONSTRAINT tester_tip_sandbox_ledger_estimated_settlement_currency_check
      CHECK (
        estimated_settlement_currency IS NULL OR
        estimated_settlement_currency ~ '^[a-z]{3}$'
      );
  END IF;
END;
$$;

COMMIT;
