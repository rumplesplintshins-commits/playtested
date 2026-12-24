CREATE OR REPLACE FUNCTION public.sync_listing_control_steam_app_id()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  NEW.steam_app_id := CASE
    WHEN NEW.game_kind = 'submission' THEN (
      SELECT NULLIF(BTRIM(s.steam_app_id), '')
      FROM public.game_submissions s
      WHERE s.id = NEW.source_id
    )
    WHEN NEW.game_kind = 'imported' THEN (
      SELECT NULLIF(BTRIM(i.steam_app_id), '')
      FROM public.imported_games i
      WHERE i.id = NEW.source_id
    )
    ELSE NULL
  END;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS listing_controls_sync_steam_app_id ON public.listing_controls;

CREATE TRIGGER listing_controls_sync_steam_app_id
BEFORE INSERT OR UPDATE OF game_kind, source_id
ON public.listing_controls
FOR EACH ROW
EXECUTE FUNCTION public.sync_listing_control_steam_app_id();