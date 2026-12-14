-- Store the card issuing country reported by Stripe for each tester tip.
-- The checkout UI's test-country selection is never treated as payment evidence.
BEGIN;

ALTER TABLE playtested_studios.tester_tips
  ADD COLUMN IF NOT EXISTS card_issuing_country text,
  ADD COLUMN IF NOT EXISTS card_issuing_country_recorded_at timestamptz;

ALTER TABLE playtested_studios.tester_tips
  DROP CONSTRAINT IF EXISTS tester_tips_card_issuing_country_check;
ALTER TABLE playtested_studios.tester_tips
  ADD CONSTRAINT tester_tips_card_issuing_country_check
  CHECK (card_issuing_country IS NULL OR card_issuing_country ~ '^[A-Z]{2}$');

CREATE OR REPLACE FUNCTION public.tester_tip_record_card_issuing_country(
  p_tip_id uuid,
  p_card_issuing_country text
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $fn$
BEGIN
  IF p_tip_id IS NULL OR p_card_issuing_country IS NULL
     OR p_card_issuing_country !~ '^[A-Z]{2}$' THEN
    RAISE EXCEPTION 'Invalid Stripe card issuing country.';
  END IF;

  UPDATE playtested_studios.tester_tips
  SET card_issuing_country = coalesce(card_issuing_country, p_card_issuing_country),
      card_issuing_country_recorded_at = coalesce(card_issuing_country_recorded_at, clock_timestamp()),
      updated_at = clock_timestamp()
  WHERE id = p_tip_id
    AND (card_issuing_country IS NULL OR card_issuing_country = p_card_issuing_country);

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Tester tip not found or Stripe card issuing country conflicts with its previous record.';
  END IF;
END;
$fn$;

REVOKE ALL ON FUNCTION public.tester_tip_record_card_issuing_country(uuid,text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.tester_tip_record_card_issuing_country(uuid,text)
TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
