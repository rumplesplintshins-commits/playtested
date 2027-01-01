CREATE OR REPLACE FUNCTION public._feedback_campaign_game_key(p_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT public._m261_game_identity(
    COALESCE(i.steam_app_id::text, a.steam_app_id::text, s.steam_app_id::text),
    CASE WHEN c.imported_game_id IS NOT NULL THEN 'imported' ELSE 'submission' END,
    COALESCE(c.imported_game_id, c.approved_game_id, c.submission_id)
  )
  FROM public.community_playtests c
  LEFT JOIN public.imported_games i ON i.id = c.imported_game_id
  -- approved_games is a view over game_submissions and applies visibility
  -- guards. Read the base row here to avoid re-entering that visibility
  -- stack from campaign eligibility checks.
  LEFT JOIN public.game_submissions a ON a.id = c.approved_game_id
  LEFT JOIN public.game_submissions s ON s.id = c.submission_id
  WHERE c.id = p_id;
$function$;
