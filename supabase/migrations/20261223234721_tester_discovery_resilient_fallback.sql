CREATE OR REPLACE FUNCTION private.tester_discovery_catalogue_fallback()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF (SELECT auth.uid()) IS NULL OR NOT EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE id = (SELECT auth.uid())
      AND 'tester' = ANY(roles)
  ) THEN
    RAISE EXCEPTION 'Tester access required.';
  END IF;

  RETURN (
    SELECT COALESCE(
      jsonb_agg(
        to_jsonb(g) || jsonb_build_object(
          'published_at', COALESCE(reopened.reopened_at, c.published_at, c.created_at, s.submitted_at),
          'platform', COALESCE(ig.platform, ag.platform, s.platform, to_jsonb(g)->>'platform'),
          'can_claim', true,
          'restriction_reason', NULL,
          'tester_tip_budget_available', c.tester_tip_budget_available,
          'estimated_minutes', c.estimated_minutes
        )
        ORDER BY
          COALESCE(reopened.reopened_at, c.published_at, c.created_at, s.submitted_at) NULLS LAST,
          g.submission_id
      ),
      '[]'::jsonb
    )
    FROM public.get_available_community_test_games() AS g
    LEFT JOIN public.community_playtests AS c
      ON c.id = g.submission_id
    LEFT JOIN playtested_studios.admin_campaign_reopen_audits AS reopened
      ON reopened.campaign_id = c.id
    LEFT JOIN public.game_submissions AS s
      ON s.id = COALESCE(c.submission_id, g.submission_id)
    LEFT JOIN public.imported_games AS ig
      ON ig.id = c.imported_game_id
    LEFT JOIN public.approved_games AS ag
      ON ag.id = c.approved_game_id
  );
END;
$function$;

REVOKE ALL ON FUNCTION private.tester_discovery_catalogue_fallback() FROM PUBLIC, anon, service_role;
GRANT USAGE ON SCHEMA private TO authenticated;
GRANT EXECUTE ON FUNCTION private.tester_discovery_catalogue_fallback() TO authenticated;

CREATE OR REPLACE FUNCTION public.get_discoverable_community_test_games_fallback()
RETURNS jsonb
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT private.tester_discovery_catalogue_fallback();
$function$;

REVOKE ALL ON FUNCTION public.get_discoverable_community_test_games_fallback() FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.get_discoverable_community_test_games_fallback() TO authenticated;
