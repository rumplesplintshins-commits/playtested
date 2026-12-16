-- Set a modest retained margin on smaller tips, then scale progressively.
-- £0.80 at £3–£5, £0.90 at £10, £1.20 at £15, £1.50 at £20,
-- £1.80 at £25 and £2.10 at £30. Stripe allowance remains separate.
BEGIN;
DO $$
DECLARE n integer;
BEGIN
 SELECT count(*) INTO n FROM playtested_studios.tester_tip_fee_rules WHERE active;
 IF n <> 3
 OR NOT EXISTS (SELECT 1 FROM playtested_studios.tester_tip_fee_rules WHERE active AND rule_order=1 AND from_pence=0 AND to_pence=500 AND fee_type='fixed' AND fee_value=90)
 OR NOT EXISTS (SELECT 1 FROM playtested_studios.tester_tip_fee_rules WHERE active AND rule_order=2 AND from_pence=500 AND to_pence=1000 AND fee_type='percentage' AND fee_value=200)
 OR NOT EXISTS (SELECT 1 FROM playtested_studios.tester_tip_fee_rules WHERE active AND rule_order=3 AND from_pence=1000 AND to_pence IS NULL AND fee_type='percentage' AND fee_value=600)
 THEN RAISE EXCEPTION 'Unexpected active fee schedule; refusing to overwrite.';
 END IF;
END;
$$;
-- Move current rules to unused negative identifiers before inserting the
-- new positive rule orders. rule_order is SMALLINT; large archival offsets
-- would overflow. No existing migration uses negative rule orders.
DO $guard$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM playtested_studios.tester_tip_fee_rules
    WHERE rule_order < 0
  ) THEN
    RAISE EXCEPTION 'Negative tester-tip rule orders already exist; refusing to archive.';
  END IF;
END;
$guard$;
UPDATE playtested_studios.tester_tip_fee_rules SET active=false,rule_order=-rule_order WHERE active;
INSERT INTO playtested_studios.tester_tip_fee_rules(rule_order,from_pence,to_pence,fee_type,fee_value,description,active) VALUES
 (1,0,500,'fixed',80,'80p Playtested margin through £5.00',true),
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
 IF v_fee<80 OR v_fee>210 THEN RAISE EXCEPTION 'Calculated Playtested service margin is outside the configured 80p to £2.10 range.'; END IF;
 RETURN v_fee;
END;
$function$;
REVOKE ALL ON FUNCTION playtested_studios.calculate_tester_tip_fee_pence(integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION playtested_studios.calculate_tester_tip_fee_pence(integer) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
