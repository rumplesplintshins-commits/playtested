-- Restore the previously approved progressive Playtested service-margin schedule.
-- Keep a £1.00 retained-margin floor so small Stripe fee overruns can be absorbed
-- without reducing the amount retained by Playtested below £1.00.
BEGIN;
DO $$
DECLARE v_active_count integer;
BEGIN
 SELECT count(*) INTO v_active_count FROM playtested_studios.tester_tip_fee_rules WHERE active;
 IF NOT (
  (
   v_active_count = 3
   AND EXISTS (SELECT 1 FROM playtested_studios.tester_tip_fee_rules WHERE active AND rule_order=1 AND from_pence=0 AND to_pence=500 AND fee_type='fixed' AND fee_value=90)
   AND EXISTS (SELECT 1 FROM playtested_studios.tester_tip_fee_rules WHERE active AND rule_order=2 AND from_pence=500 AND to_pence=1000 AND fee_type='percentage' AND fee_value=200)
   AND EXISTS (SELECT 1 FROM playtested_studios.tester_tip_fee_rules WHERE active AND rule_order=3 AND from_pence=1000 AND to_pence IS NULL AND fee_type='percentage' AND fee_value=100)
  )
  OR
  (
   v_active_count = 4
   AND EXISTS (SELECT 1 FROM playtested_studios.tester_tip_fee_rules WHERE active AND rule_order=1 AND from_pence=0 AND to_pence=1000 AND fee_type='fixed' AND fee_value=150)
   AND EXISTS (SELECT 1 FROM playtested_studios.tester_tip_fee_rules WHERE active AND rule_order=2 AND from_pence=1000 AND to_pence=1500 AND fee_type='percentage' AND fee_value=2000)
   AND EXISTS (SELECT 1 FROM playtested_studios.tester_tip_fee_rules WHERE active AND rule_order=3 AND from_pence=1500 AND to_pence=2500 AND fee_type='percentage' AND fee_value=500)
   AND EXISTS (SELECT 1 FROM playtested_studios.tester_tip_fee_rules WHERE active AND rule_order=4 AND from_pence=2500 AND to_pence IS NULL AND fee_type='percentage' AND fee_value=1000)
  )
 ) THEN RAISE EXCEPTION 'Unexpected active tester-tip fee schedule; refusing to overwrite it.';
 END IF;
END;
$$;
UPDATE playtested_studios.tester_tip_fee_rules SET active=false,rule_order=rule_order+1000 WHERE active;
INSERT INTO playtested_studios.tester_tip_fee_rules(rule_order,from_pence,to_pence,fee_type,fee_value,description,active) VALUES
 (1,0,1000,'fixed',150,'£1.50 Playtested service margin for tips from £3.00 to £10.00',true),
 (2,1000,1500,'percentage',2000,'20% of the portion between £10.00 and £15.00',true),
 (3,1500,2500,'percentage',500,'5% of the portion between £15.00 and £25.00',true),
 (4,2500,NULL,'percentage',1000,'10% of the portion above £25.00',true);
CREATE OR REPLACE FUNCTION playtested_studios.calculate_tester_tip_fee_pence(p_tip_amount_pence integer)
RETURNS integer LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE v_rule record; v_fee integer:=0; v_portion integer;
BEGIN
 IF p_tip_amount_pence IS NULL OR p_tip_amount_pence NOT BETWEEN 300 AND 3000 THEN RAISE EXCEPTION 'Tip must be between £3 and £30.'; END IF;
 FOR v_rule IN SELECT rule_order,from_pence,to_pence,fee_type,fee_value FROM playtested_studios.tester_tip_fee_rules WHERE active ORDER BY rule_order LOOP
  IF v_rule.fee_type='fixed' THEN
   IF p_tip_amount_pence>v_rule.from_pence THEN v_fee:=v_fee+v_rule.fee_value; END IF;
  ELSE
   v_portion:=greatest(0,least(p_tip_amount_pence,coalesce(v_rule.to_pence,p_tip_amount_pence))-v_rule.from_pence);
   IF v_portion>0 THEN v_fee:=v_fee+((v_portion*v_rule.fee_value+5000)/10000); END IF;
  END IF;
 END LOOP;
 IF v_fee<150 OR v_fee>350 THEN RAISE EXCEPTION 'Calculated Playtested service margin is outside the configured £1.50 to £3.50 range.'; END IF;
 RETURN v_fee;
END;
$function$;
REVOKE ALL ON FUNCTION playtested_studios.calculate_tester_tip_fee_pence(integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION playtested_studios.calculate_tester_tip_fee_pence(integer) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;