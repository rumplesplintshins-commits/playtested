-- Run after the tester-tip foundation, progressive-minimum, flat-fee, scaled-margin, restored progressive-margin and agreed 90p–£2.20 margin migrations.
DO $$
DECLARE
  cases integer[][] := ARRAY[
    ARRAY[300,90],
    ARRAY[400,90],
    ARRAY[500,90],
    ARRAY[750,95],
    ARRAY[1000,100],
    ARRAY[1500,130],
    ARRAY[2000,160],
    ARRAY[2500,190],
    ARRAY[3000,220]
  ];
  item integer[];
  rejected boolean := false;
  actual integer;
BEGIN
  FOREACH item SLICE 1 IN ARRAY cases LOOP
    SELECT playtested_studios.calculate_tester_tip_fee_pence(item[1]) INTO actual;
    IF actual <> item[2] THEN
      RAISE EXCEPTION 'Tip fee test failed: tip % expected % but got %',
        item[1], item[2], actual;
    END IF;
  END LOOP;

  BEGIN
    PERFORM playtested_studios.calculate_tester_tip_fee_pence(299);
  EXCEPTION WHEN OTHERS THEN
    rejected := true;
  END;
  IF NOT rejected THEN
    RAISE EXCEPTION 'Tip fee test failed: £2.99 should be rejected.';
  END IF;

  rejected := false;
  BEGIN
    PERFORM playtested_studios.calculate_tester_tip_fee_pence(3001);
  EXCEPTION WHEN OTHERS THEN
    rejected := true;
  END;
  IF NOT rejected THEN
    RAISE EXCEPTION 'Tip fee test failed: £30.01 should be rejected.';
  END IF;
END;
$$;
