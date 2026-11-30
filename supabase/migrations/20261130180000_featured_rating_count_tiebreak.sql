-- Featured catalogue ordering: when community scores tie, prefer games
-- supported by more accepted ratings. Preserve the existing stable fallbacks.
BEGIN;

DO $migration$
DECLARE
  v_definition text;
  v_old text := 'case when $8=''Featured'' and c.featured_tier in(0,2) then c.average_overall_score end desc nulls last,';
  v_new text := v_old || E'\n    case when $8=''Featured'' and c.featured_tier in(0,2) then c.rated_test_count end desc nulls last,';
BEGIN
  SELECT pg_get_functiondef(
    'public.get_public_catalogue(integer,integer,text,text,text,text,boolean,text,text)'::regprocedure
  )
  INTO v_definition;

  IF position(v_old IN v_definition) = 0 THEN
    RAISE EXCEPTION 'Expected Featured score ordering was not found; inspect get_public_catalogue before applying this migration';
  END IF;

  IF position(v_new IN v_definition) > 0 THEN
    RETURN;
  END IF;

  v_definition := replace(v_definition, v_old, v_new);
  EXECUTE v_definition;
END;
$migration$;

NOTIFY pgrst, 'reload schema';
COMMIT;
