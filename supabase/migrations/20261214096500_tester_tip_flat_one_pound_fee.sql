-- Keep Playtested's retained fee simple and predictable: £1 per successful tip.
-- Stripe processing and FX are quoted separately to the developer, then
-- reconciled from Stripe's actual fees. The existing EEA 20p country adjustment
-- remains as a small settlement-cost buffer.
BEGIN;

DO $$
DECLARE
  v_active_count integer;
BEGIN
  SELECT count(*) INTO v_active_count
  FROM playtested_studios.tester_tip_fee_rules
  WHERE active;

  IF v_active_count = 2 AND EXISTS (
    SELECT 1 FROM playtested_studios.tester_tip_fee_rules
    WHERE active AND rule_order = 1 AND from_pence = 0
      AND to_pence = 3000 AND fee_type = 'fixed' AND fee_value = 100
  ) THEN
    RETURN;
  END IF;

  IF v_active_count <> 4 OR NOT EXISTS (
    SELECT 1 FROM playtested_studios.tester_tip_fee_rules
    WHERE active AND rule_order = 1 AND from_pence = 0
      AND to_pence = 1000 AND fee_type = 'fixed' AND fee_value = 150
  ) THEN
    RAISE EXCEPTION 'Unexpected active tester-tip fee schedule; refusing to overwrite it.';
  END IF;
END;
$$;

-- Move current rules out of the way, preserving inactive history.
UPDATE playtested_studios.tester_tip_fee_rules
SET rule_order = rule_order + 100,
    active = false
WHERE active;

-- A single £1 retained Playtested fee applies at every supported tip amount.
UPDATE playtested_studios.tester_tip_fee_rules
SET rule_order = 1,
    from_pence = 0,
    to_pence = 3000,
    fee_type = 'fixed',
    fee_value = 100,
    description = '£1.00 fixed Playtested fee per successful tip',
    active = true
WHERE rule_order = 101;

-- Keep a zero-value terminal band because the fee calculator expects its
-- final rule to have an open upper bound.
UPDATE playtested_studios.tester_tip_fee_rules
SET rule_order = 2,
    from_pence = 3000,
    to_pence = NULL,
    fee_type = 'percentage',
    fee_value = 0,
    description = 'No additional Playtested fee above £30.00',
    active = true
WHERE rule_order = 102;

CREATE OR REPLACE FUNCTION playtested_studios.calculate_tester_tip_fee_pence(p_tip_amount_pence integer)
RETURNS integer
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_rule record;
  v_fee integer := 0;
  v_portion integer;
BEGIN
  IF p_tip_amount_pence IS NULL OR p_tip_amount_pence NOT BETWEEN 300 AND 3000 THEN
    RAISE EXCEPTION 'Tip must be between £3 and £30.';
  END IF;

  FOR v_rule IN
    SELECT rule_order,from_pence,to_pence,fee_type,fee_value
    FROM playtested_studios.tester_tip_fee_rules
    WHERE active
    ORDER BY rule_order
  LOOP
    IF v_rule.fee_type = 'fixed' THEN
      IF p_tip_amount_pence > v_rule.from_pence THEN
        v_fee := v_fee + v_rule.fee_value;
      END IF;
    ELSE
      v_portion := greatest(0,
        least(p_tip_amount_pence,coalesce(v_rule.to_pence,p_tip_amount_pence))
        - v_rule.from_pence
      );
      IF v_portion > 0 THEN
        v_fee := v_fee + ((v_portion * v_rule.fee_value + 5000) / 10000);
      END IF;
    END IF;
  END LOOP;

  RETURN v_fee;
END;
$function$;

REVOKE ALL ON FUNCTION playtested_studios.calculate_tester_tip_fee_pence(integer)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION playtested_studios.calculate_tester_tip_fee_pence(integer)
TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
