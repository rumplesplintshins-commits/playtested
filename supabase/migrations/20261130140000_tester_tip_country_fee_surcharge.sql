-- Add a country-specific fee adjustment to the immutable tip ledger validation.
-- The application computes the adjustment only after retrieving the connected
-- Stripe account's country. This RPC remains service-role only.
BEGIN;

CREATE OR REPLACE FUNCTION public.tester_tip_create_ledger(
  p_test_id uuid,p_developer_id uuid,p_tip_amount_pence integer,
  p_platform_fee_pence integer,p_total_amount_pence integer,p_fee_rules_snapshot jsonb
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $$
DECLARE
  v_test public.community_game_tests%rowtype;
  v_campaign public.community_playtests%rowtype;
  v_id uuid;
  v_fee integer;
  v_country_surcharge integer := 0;
BEGIN
  IF p_tip_amount_pence NOT BETWEEN 500 AND 3000
     OR p_platform_fee_pence < 0
     OR p_total_amount_pence <> p_tip_amount_pence + p_platform_fee_pence THEN
    RAISE EXCEPTION 'Invalid tester tip amounts.';
  END IF;

  IF jsonb_typeof(p_fee_rules_snapshot) = 'array'
     AND jsonb_typeof(p_fee_rules_snapshot->0) = 'object'
     AND p_fee_rules_snapshot->0 ? 'country_surcharge_pence' THEN
    v_country_surcharge := (p_fee_rules_snapshot->0->>'country_surcharge_pence')::integer;
  END IF;
  IF v_country_surcharge NOT IN (0,20) THEN
    RAISE EXCEPTION 'Invalid payout-country fee adjustment.';
  END IF;

  SELECT * INTO v_test FROM public.community_game_tests
  WHERE id=p_test_id FOR UPDATE;
  IF NOT FOUND OR v_test.status IS DISTINCT FROM 'reviewed'
     OR v_test.review_outcome IS DISTINCT FROM 'accepted'
     OR v_test.replacement_at IS NOT NULL
     OR v_test.feedback_usefulness IS DISTINCT FROM 'useful' THEN
    RAISE EXCEPTION 'Tips are available only for accepted feedback marked Useful.';
  END IF;
  SELECT * INTO v_campaign FROM public.community_playtests WHERE id=v_test.playtest_id;
  IF NOT FOUND OR v_campaign.developer_id IS DISTINCT FROM p_developer_id
     OR v_test.tester_id=p_developer_id THEN
    RAISE EXCEPTION 'Only the playtest owner can tip this tester.';
  END IF;

  SELECT playtested_studios.calculate_tester_tip_fee_pence(p_tip_amount_pence) INTO v_fee;
  IF v_fee + v_country_surcharge IS DISTINCT FROM p_platform_fee_pence THEN
    RAISE EXCEPTION 'The fee quote changed. Please calculate the total again.';
  END IF;

  INSERT INTO playtested_studios.tester_tips(
    test_id,playtest_id,developer_id,tester_id,tip_amount_pence,
    platform_fee_pence,total_amount_pence,fee_rules_snapshot,status
  ) VALUES(
    v_test.id,v_test.playtest_id,p_developer_id,v_test.tester_id,p_tip_amount_pence,
    p_platform_fee_pence,p_total_amount_pence,coalesce(p_fee_rules_snapshot,'[]'::jsonb),'pending'
  ) RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.tester_tip_create_ledger(uuid,uuid,integer,integer,integer,jsonb)
FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.tester_tip_create_ledger(uuid,uuid,integer,integer,integer,jsonb)
TO service_role;

COMMIT;
