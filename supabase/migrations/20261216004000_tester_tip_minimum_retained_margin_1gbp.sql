-- Raise Playtested's minimum retained margin to £1.00, independently of the Stripe allowance.
-- The allowance is separately grossed up to cover estimated processing/FX costs and rounded up to 10p.
BEGIN;
DO $$
BEGIN
  IF (SELECT count(*) FROM playtested_studios.tester_tip_fee_rules WHERE active) = 3
     AND EXISTS (SELECT 1 FROM playtested_studios.tester_tip_fee_rules WHERE active AND rule_order=1 AND from_pence=0 AND to_pence=500 AND fee_type='fixed' AND fee_value=80)
     AND EXISTS (SELECT 1 FROM playtested_studios.tester_tip_fee_rules WHERE active AND rule_order=2 AND from_pence=500 AND to_pence=1000 AND fee_type='percentage' AND fee_value=200)
     AND EXISTS (SELECT 1 FROM playtested_studios.tester_tip_fee_rules WHERE active AND rule_order=3 AND from_pence=1000 AND to_pence IS NULL AND fee_type='percentage' AND fee_value=600)
  THEN
    -- rule_order is SMALLINT in production. Archive active rules below
    -- the current minimum rather than adding a large positive offset, which
    -- would overflow after the earlier 30,000-series history rows exist.
    DO $archive$
    DECLARE v_min_order integer;
    BEGIN
      SELECT coalesce(min(rule_order),0) INTO v_min_order
      FROM playtested_studios.tester_tip_fee_rules;
      IF v_min_order - (SELECT count(*) FROM playtested_studios.tester_tip_fee_rules WHERE active) < -32768 THEN
        RAISE EXCEPTION 'No safe SMALLINT rule_order values remain for archiving active rules.';
      END IF;
      WITH ranked AS (
        SELECT id, (v_min_order - row_number() OVER (ORDER BY rule_order))::smallint AS archived_order
        FROM playtested_studios.tester_tip_fee_rules
        WHERE active
      )
      UPDATE playtested_studios.tester_tip_fee_rules AS rules
      SET active=false, rule_order=ranked.archived_order
      FROM ranked
      WHERE rules.id=ranked.id;
    END;
    $archive$;
    INSERT INTO playtested_studios.tester_tip_fee_rules
      (rule_order,from_pence,to_pence,fee_type,fee_value,description,active)
    VALUES
      (1,0,500,'fixed',100,'£1.00 minimum retained Playtested margin through £5.00',true),
      (2,500,1000,'percentage',200,'2% of tip portion between £5.00 and £10.00',true),
      (3,1000,NULL,'percentage',600,'6% of tip portion above £10.00',true);
  ELSIF NOT (
    (SELECT count(*) FROM playtested_studios.tester_tip_fee_rules WHERE active) = 3
    AND EXISTS (SELECT 1 FROM playtested_studios.tester_tip_fee_rules WHERE active AND rule_order=1 AND from_pence=0 AND to_pence=500 AND fee_type='fixed' AND fee_value=100)
    AND EXISTS (SELECT 1 FROM playtested_studios.tester_tip_fee_rules WHERE active AND rule_order=2 AND from_pence=500 AND to_pence=1000 AND fee_type='percentage' AND fee_value=200)
    AND EXISTS (SELECT 1 FROM playtested_studios.tester_tip_fee_rules WHERE active AND rule_order=3 AND from_pence=1000 AND to_pence IS NULL AND fee_type='percentage' AND fee_value=600)
  ) THEN
    RAISE EXCEPTION 'Unexpected active tester-tip fee schedule; refusing to overwrite.';
  END IF;
END;
$$;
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
 IF v_fee<100 OR v_fee>230 THEN
   RAISE EXCEPTION 'Calculated Playtested retained margin is outside the configured £1.00 to £2.30 range.';
 END IF;
 RETURN v_fee;
END;
$function$;
REVOKE ALL ON FUNCTION playtested_studios.calculate_tester_tip_fee_pence(integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION playtested_studios.calculate_tester_tip_fee_pence(integer) TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
