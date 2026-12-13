-- Extend the progressive Playtested fee schedule to the £3 minimum.
-- £3 = £1.00; £4 = £1.25; £5-£10 = £1.50.
-- Preserve the previously approved higher bands.
BEGIN;

DO $$
DECLARE
  v_active_count integer;
BEGIN
  SELECT count(*) INTO v_active_count
  FROM playtested_studios.tester_tip_fee_rules
  WHERE active;

  IF v_active_count <> 4 OR NOT EXISTS (
    SELECT 1
    FROM playtested_studios.tester_tip_fee_rules
    WHERE active
      AND rule_order = 1
      AND from_pence = 0
      AND to_pence = 1000
      AND fee_type = 'fixed'
      AND fee_value = 150
  ) THEN
    RAISE EXCEPTION 'Unexpected active tester tip fee schedule; refusing to overwrite it.';
  END IF;
END;
$$;

-- Move existing rows out of the way to preserve the unique rule_order constraint.
UPDATE playtested_studios.tester_tip_fee_rules
SET rule_order = rule_order + 100
WHERE active;

UPDATE playtested_studios.tester_tip_fee_rules
SET rule_order = 1,
    from_pence = 0,
    to_pence = 300,
    fee_type = 'fixed',
    fee_value = 100,
    description = '£1.00 fixed fee for tips from £3.00'
WHERE active AND rule_order = 101;

UPDATE playtested_studios.tester_tip_fee_rules
SET rule_order = 4
WHERE active AND rule_order = 102;

UPDATE playtested_studios.tester_tip_fee_rules
SET rule_order = 5
WHERE active AND rule_order = 103;

UPDATE playtested_studios.tester_tip_fee_rules
SET rule_order = 6
WHERE active AND rule_order = 104;

INSERT INTO playtested_studios.tester_tip_fee_rules
  (rule_order, from_pence, to_pence, fee_type, fee_value, description, active)
VALUES
  (2, 300, 500, 'percentage', 2500, '25% of the portion between £3.00 and £5.00', true),
  (3, 500, 1000, 'percentage', 0, 'No additional fee between £5.00 and £10.00', true);

NOTIFY pgrst, 'reload schema';
COMMIT;
