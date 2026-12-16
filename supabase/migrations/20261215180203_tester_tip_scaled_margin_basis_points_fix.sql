-- Ensure the upper scaled-margin band uses basis points for 1% (100 bps).
-- This correction is idempotent: it fixes an earlier 1000 bps value if present,
-- and verifies the intended 1% configuration on databases where the first
-- scaled-margin migration already contains the corrected value.
BEGIN;

UPDATE playtested_studios.tester_tip_fee_rules
SET fee_value = 100,
    description = '1% of the portion above £10.00'
WHERE active
  AND rule_order = 3
  AND from_pence = 1000
  AND to_pence IS NULL
  AND fee_type = 'percentage'
  AND fee_value = 1000;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM playtested_studios.tester_tip_fee_rules
    WHERE active
      AND rule_order = 3
      AND from_pence = 1000
      AND to_pence IS NULL
      AND fee_type = 'percentage'
      AND fee_value = 100
  ) THEN
    RAISE EXCEPTION 'Scaled tip fee top band is not configured as 1%%.';
  END IF;
END;
$$;

NOTIFY pgrst, 'reload schema';
COMMIT;
