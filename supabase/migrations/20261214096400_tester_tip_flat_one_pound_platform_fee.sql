-- Keep the Playtested platform fee close to £1 per successful tip.
-- Stripe processing and FX are charged as a separate developer-funded allowance;
-- they must not be hidden inside or deducted from this retained platform fee.
BEGIN;

DO $$
DECLARE
  v_active_count integer;
BEGIN
  SELECT count(*) INTO v_active_count
  FROM playtested_studios.tester_tip_fee_rules
  WHERE active;

  IF v_active_count <> 6 OR NOT EXISTS (
    SELECT 1
    FROM playtested_studios.tester_tip_fee_rules
    WHERE active
      AND rule_order = 1
      AND from_pence = 0
      AND to_pence = 300
      AND fee_type = 'fixed'
      AND fee_value = 100
  ) THEN
    RAISE EXCEPTION 'Unexpected active tester tip fee schedule; refusing to replace it with the £1 flat fee.';
  END IF;
END;
$$;

-- Retain two contiguous rules because the fee calculation validates complete
-- tier coverage: £1.00 fixed on every eligible tip, then 0% above £30.
UPDATE playtested_studios.tester_tip_fee_rules
SET active = false,
    description = 'Retired progressive fee tier; processing is charged separately'
WHERE active AND rule_order NOT IN (1, 2);

UPDATE playtested_studios.tester_tip_fee_rules
SET rule_order = 1,
    from_pence = 0,
    to_pence = 3000,
    fee_type = 'fixed',
    fee_value = 100,
    description = '£1.00 fixed Playtested fee on tips from £3 to £30'
WHERE active AND rule_order = 1;

UPDATE playtested_studios.tester_tip_fee_rules
SET rule_order = 2,
    from_pence = 3000,
    to_pence = NULL,
    fee_type = 'percentage',
    fee_value = 0,
    description = 'No additional Playtested fee above £30'
WHERE active AND rule_order = 2;

NOTIFY pgrst, 'reload schema';
COMMIT;
