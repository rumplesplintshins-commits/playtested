-- Set Playtested's fee so fee minus actual Stripe processing cost targets
-- approximately 90p to £1.20 retained per transaction across £3-£30 tips.
-- Stripe's estimated cost remains a separate disclosed checkout line item.
BEGIN;

DO $$
BEGIN
  IF (SELECT count(*) FROM playtested_studios.tester_tip_fee_rules WHERE active) <> 3
     OR NOT EXISTS (
       SELECT 1 FROM playtested_studios.tester_tip_fee_rules
       WHERE active AND rule_order=1 AND from_pence=0 AND to_pence=500
         AND fee_type='fixed' AND fee_value=100
     )
     OR NOT EXISTS (
       SELECT 1 FROM playtested_studios.tester_tip_fee_rules
       WHERE active AND rule_order=2 AND from_pence=500 AND to_pence=1000
         AND fee_type='percentage' AND fee_value=200
     )
     OR NOT EXISTS (
       SELECT 1 FROM playtested_studios.tester_tip_fee_rules
       WHERE active AND rule_order=3 AND from_pence=1000 AND to_pence IS NULL
         AND fee_type='percentage' AND fee_value=600
     ) THEN
    RAISE EXCEPTION 'Unexpected active tester-tip fee schedule; refusing to overwrite.';
  END IF;
END;
$$;

UPDATE playtested_studios.tester_tip_fee_rules
SET fee_value=140,
    description='£1.40 Playtested fee through £5.00, targeting about £1.00 after Stripe costs'
WHERE active AND rule_order=1;

UPDATE playtested_studios.tester_tip_fee_rules
SET fee_value=200,
    description='2% of tip portion between £5.00 and £10.00'
WHERE active AND rule_order=2;

UPDATE playtested_studios.tester_tip_fee_rules
SET fee_value=400,
    description='4% of tip portion above £10.00, targeting about £1.00 after Stripe costs'
WHERE active AND rule_order=3;

CREATE OR REPLACE FUNCTION playtested_studios.calculate_tester_tip_fee_pence(p_tip_amount_pence integer)
RETURNS integer LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE v_rule record; v_fee integer:=0; v_portion integer;
BEGIN
 IF p_tip_amount_pence IS NULL OR p_tip_amount_pence NOT BETWEEN 300 AND 3000 THEN
   RAISE EXCEPTION 'Tip must be between £3 and £30.';
 END IF;
 FOR v_rule IN
   SELECT rule_order,from_pence,to_pence,fee_type,fee_value
   FROM playtested_studios.tester_tip_fee_rules WHERE active ORDER BY rule_order
 LOOP
  IF v_rule.fee_type='fixed' THEN
   IF p_tip_amount_pence>v_rule.from_pence THEN v_fee:=v_fee+v_rule.fee_value; END IF;
  ELSE
   v_portion:=greatest(0,least(p_tip_amount_pence,coalesce(v_rule.to_pence,p_tip_amount_pence))-v_rule.from_pence);
   IF v_portion>0 THEN v_fee:=v_fee+((v_portion*v_rule.fee_value+5000)/10000); END IF;
  END IF;
 END LOOP;
 IF v_fee<140 OR v_fee>230 THEN
   RAISE EXCEPTION 'Calculated Playtested fee is outside the configured £1.40 to £2.30 range.';
 END IF;
 RETURN v_fee;
END;
$function$;

NOTIFY pgrst,'reload schema';
COMMIT;