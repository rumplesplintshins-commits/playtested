-- Keep public approved-game media reads narrowly scoped while avoiding RLS permission errors.
-- The boolean helper runs with owner privileges but returns no private record data.
CREATE OR REPLACE FUNCTION private.can_read_game_media(p_submission_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT COALESCE(
    p_submission_id IS NOT NULL
    AND (
      EXISTS (
        SELECT 1
        FROM public.approved_games ag
        WHERE ag.id = p_submission_id
      )
      OR (
        (SELECT auth.uid()) IS NOT NULL
        AND EXISTS (
          SELECT 1
          FROM public.game_submissions s
          WHERE s.id = p_submission_id
            AND s.developer_id = (SELECT auth.uid())
        )
      )
      OR (
        (SELECT auth.uid()) IS NOT NULL
        AND EXISTS (
          SELECT 1
          FROM public.profiles p
          WHERE p.id = (SELECT auth.uid())
            AND p.role = 'admin'
        )
      )
    ),
    false
  );
$function$;

REVOKE ALL ON FUNCTION private.can_read_game_media(uuid) FROM PUBLIC;
GRANT USAGE ON SCHEMA private TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.can_read_game_media(uuid) TO anon, authenticated, service_role;

DROP POLICY IF EXISTS "screenshot_visible_media" ON public.game_screenshots;
CREATE POLICY "screenshot_visible_media"
ON public.game_screenshots
FOR SELECT
TO anon, authenticated
USING (private.can_read_game_media(submission_id));

DROP POLICY IF EXISTS "Approved gameplay or private owner/admin read" ON public.gameplay_footage;
CREATE POLICY "Approved gameplay or private owner/admin read"
ON public.gameplay_footage
FOR SELECT
TO anon, authenticated
USING (private.can_read_game_media(submission_id));

-- The public screenshot route only reads these metadata columns; object_path
-- remains inaccessible to anon/authenticated and is fetched with the server key.
GRANT SELECT (submission_id, slot, revision)
ON public.game_screenshots
TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_public_approved_game_media(p_approved_game_id uuid)
RETURNS TABLE (
  steam_url text,
  video_url text,
  screenshots jsonb
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT
    (
      SELECT NULLIF(BTRIM(s.steam_url), '')::text
      FROM public.game_submissions s
      WHERE s.id = ag.id
        AND s.status = 'Approved'
      LIMIT 1
    ) AS steam_url,
    (
      SELECT f.video_url
      FROM public.gameplay_footage f
      WHERE f.submission_id = ag.id
      LIMIT 1
    ) AS video_url,
    COALESCE(
      (
        SELECT jsonb_agg(
          jsonb_build_object('slot', gs.slot, 'revision', gs.revision)
          ORDER BY gs.slot
        )
        FROM public.game_screenshots gs
        WHERE gs.submission_id = ag.id
      ),
      '[]'::jsonb
    ) AS screenshots
  FROM public.approved_games ag
  WHERE ag.id = p_approved_game_id;
$function$;

REVOKE ALL ON FUNCTION public.get_public_approved_game_media(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_approved_game_media(uuid)
TO anon, authenticated, service_role;
