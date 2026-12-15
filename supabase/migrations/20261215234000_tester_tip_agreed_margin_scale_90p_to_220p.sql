-- Align Playtested net service margin with the agreed commercial targets.
-- £0.90 at £3–£5, £1.00 at £10, £1.30 at £15, £1.60 at £20,
-- £1.90 at £25 and £2.20 at £30. Stripe allowance is a separate pass-through.
BEGIN;
DO $$
DECLARE n integer;
BEGIN
 SELECT count(*) INTO n FROM playtested_studios.tester_tip_fee_rules WHERE active;
 IF n <> 4
 OR NOT EXISTS (SELECT 1 FROM playtested_studios.tester_tip_fee_rules WHERE active AND rule_order=1 AND from_pence=0 AND to_pence=1000 AND fee_type='fixed' AND fee_value=150)
 OR NOT EXISTS (SELECT 1 FROM playtested_studios.tester_tip_fee_rules WHERE active AND rule_order=2 AND from_pence=1000 AND to_pence=1500 AND fee_type='percentage' AND fee_value=2000)
 OR NOT EXISTS (SELECT 1 FROM playtested_studios.tester_tip_fee_rules WHERE active AND rule_order=3 AND from_pence=1500 AND to_pence=2500 AND fee_type='percentage' AND fee_value=500)
 OR NOT EXISTS (SELECT 1 FROM playtested_studios.tester_tip_fee_rules WHERE active AND rule_order=4 AND from_pence=2500 AND to_pence IS NULL AND fee_type='percentage' AND fee_value=1000)
 THEN RAISE EXCEPTION 'Unexpected active fee schedule; refusing to overwrite.';
 END IF;
END;
$$;
UPDATE playtested_studios.tester_tip_fee_rules SET active=false,rule_order=rule_order+30000 WHERE active;
INSERT INTO playtested_studios.tester_tip_fee_rules(rule_order,from_pence,to_pence,fee_type,fee_value,description,active) VALUES
 (1,0,500,'fixed',90,'90p Playtested margin through £5.00',true),
 (2,500,1000,'percentage',200,'2% of tip portion between £5.00 and £10.00',true),
 (3,1000,NULL,'percentage',600,'6% of tip portion above £10.00',true);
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
 IF v_fee<90 OR v_fee>220 THEN RAISE EXCEPTION 'Calculated Playtested service margin is outside the configured 90p to £2.20 range.'; END IF;
 RETURN v_fee;
END;
$function$;
REVOKE ALL ON FUNCTION playtested_studios.calculate_tester_tip_fee_pence(integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION playtested_studios.calculate_tester_tip_fee_pence(integer) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
