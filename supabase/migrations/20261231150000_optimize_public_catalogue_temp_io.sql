-- Reduce temporary disk I/O for the public catalogue by carrying only narrow sort/filter rows through the full scan.
-- Fetch larger display fields only after the requested page has been selected.
CREATE OR REPLACE FUNCTION public.get_public_catalogue_fallback(p_page integer DEFAULT 1, p_page_size integer DEFAULT 12, p_search text DEFAULT ''::text, p_genre text DEFAULT 'All genres'::text, p_verification text DEFAULT 'All verification statuses'::text, p_ai_type text DEFAULT 'All AI types'::text, p_include_nsfw boolean DEFAULT false, p_sort text DEFAULT 'Featured'::text, p_platform text DEFAULT 'all'::text)
 RETURNS TABLE(source_type text, game_id uuid, steam_app_id text, title text, developer_name text, genre text, description text, image_url text, game_link text, ai_type text, verification_status text, quality_score numeric, submitted_at timestamp with time zone, is_nsfw boolean, has_playtested_profile boolean, total_count bigint, platform text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
WITH
approved_steam_ids AS MATERIALIZED (
  SELECT DISTINCT NULLIF(BTRIM(ag.steam_app_id::text), '') AS steam_app_id
  FROM public.approved_games ag
  WHERE NULLIF(BTRIM(ag.steam_app_id::text), '') IS NOT NULL
),
developer_profiles AS MATERIALIZED (
  SELECT imported_game_id FROM public.m26_public_imported_profiles()
),
community_reception AS MATERIALIZED (
  SELECT * FROM public.get_game_community_reception()
),
catalogue AS (
  SELECT
    'approved'::text AS source_type,
    ag.id AS game_id,
    NULLIF(BTRIM(ag.steam_app_id::text), '') AS steam_app_id,
    COALESCE(ag.title, 'Untitled game')::text AS title,
    COALESCE(ag.developer_name, 'Unknown developer')::text AS developer_name,
    COALESCE(ag.genre, 'Uncategorised')::text AS genre,
    COALESCE(ag.description, '')::text AS description,
    COALESCE(ag.ai_type, 'AI use unknown')::text AS ai_type,
    COALESCE(pgv.verification_status::text, 'Not yet verified') AS verification_status,
    COALESCE(pgv.quality_score, 0)::numeric AS quality_score,
    ag.submitted_at AS submitted_at,
    false AS is_nsfw,
    true AS has_playtested_profile,
    public.normalize_platform(ag.platform) AS platform,
    cr.accepted_test_count,
    cr.rated_test_count,
    cr.average_overall_score,
    cr.recommend_positive_percent,
    cr.reception_status
  FROM public.approved_games ag
  LEFT JOIN public.published_game_verifications pgv ON pgv.game_id = ag.id
  LEFT JOIN community_reception cr ON cr.submission_id = ag.id OR cr.approved_game_id = ag.id

  UNION ALL

  SELECT
    'steam'::text AS source_type,
    ig.id AS game_id,
    NULLIF(BTRIM(ig.steam_app_id), '') AS steam_app_id,
    COALESCE(ig.title, 'Untitled Steam game')::text AS title,
    COALESCE(ig.developer_name, 'Unknown developer')::text AS developer_name,
    COALESCE(ig.genre, 'Uncategorised')::text AS genre,
    COALESCE(ig.description, '')::text AS description,
    'AI use unknown'::text AS ai_type,
    'Not yet verified'::text AS verification_status,
    0::numeric AS quality_score,
    ig.imported_at AS submitted_at,
    COALESCE(ig.is_nsfw, false) AS is_nsfw,
    EXISTS (SELECT 1 FROM developer_profiles dp WHERE dp.imported_game_id = ig.id) AS has_playtested_profile,
    public.normalize_platform(ig.platform) AS platform,
    cr.accepted_test_count,
    cr.rated_test_count,
    cr.average_overall_score,
    cr.recommend_positive_percent,
    cr.reception_status
  FROM public.imported_games ig
  LEFT JOIN community_reception cr ON cr.imported_game_id = ig.id
  WHERE ig.catalogue_eligible = true
    AND ig.metadata_backfill_status = 'complete'
    AND ig.title IS NOT NULL
    AND ig.developer_name IS NOT NULL
    AND ig.genre IS NOT NULL
    AND ig.image_url IS NOT NULL
    AND NOT public._m26_legacy_fixture_hidden(ig.id)
    AND NOT EXISTS (
      SELECT 1 FROM public.listing_controls lc
      WHERE (lc.archived OR lc.is_admin_test)
        AND (
          lc.source_id = ig.id
          OR (NULLIF(BTRIM(ig.steam_app_id), '') IS NOT NULL AND lc.steam_app_id = NULLIF(BTRIM(ig.steam_app_id), ''))
        )
    )
    AND NOT EXISTS (
      SELECT 1 FROM approved_steam_ids ag
      WHERE ag.steam_app_id = NULLIF(BTRIM(ig.steam_app_id), '')
    )
),
ranked AS (
  SELECT
    c.source_type, c.game_id, c.steam_app_id, c.title, c.developer_name,
    c.genre, c.ai_type, c.verification_status, c.quality_score, c.submitted_at,
    c.is_nsfw, c.has_playtested_profile, c.platform, c.accepted_test_count,
    c.rated_test_count, c.average_overall_score, c.recommend_positive_percent,
    c.reception_status,
    (
      COALESCE(TRIM(p_search), '') = ''
      OR c.title ILIKE '%' || TRIM(p_search) || '%'
      OR c.developer_name ILIKE '%' || TRIM(p_search) || '%'
      OR c.genre ILIKE '%' || TRIM(p_search) || '%'
      OR c.description ILIKE '%' || TRIM(p_search) || '%'
    ) AS matches_search,
    CASE c.reception_status
      WHEN 'Excellent reception' THEN 0
      WHEN 'Positive reception' THEN 1
      WHEN 'Early results' THEN 2
      WHEN 'Mixed reception' THEN 3
      WHEN 'Poor reception' THEN 4
      ELSE 5
    END AS reception_tier,
    CASE
      WHEN COALESCE(c.rated_test_count, 0) > 0 AND c.average_overall_score IS NOT NULL
      THEN ((c.average_overall_score * c.rated_test_count) + (6.0 * 5)) / (c.rated_test_count + 5)
      ELSE NULL
    END::numeric AS confidence_rating,
    CASE
      WHEN LOWER(c.title) = LOWER(TRIM(COALESCE(p_search, ''))) THEN 100
      WHEN LOWER(c.title) LIKE LOWER(TRIM(COALESCE(p_search, ''))) || '%' THEN 90
      WHEN LOWER(c.title) LIKE '%' || LOWER(TRIM(COALESCE(p_search, ''))) || '%' THEN 80
      WHEN LOWER(c.developer_name) = LOWER(TRIM(COALESCE(p_search, ''))) THEN 70
      WHEN LOWER(c.developer_name) LIKE LOWER(TRIM(COALESCE(p_search, ''))) || '%' THEN 60
      WHEN LOWER(c.developer_name) LIKE '%' || LOWER(TRIM(COALESCE(p_search, ''))) || '%' THEN 50
      WHEN LOWER(c.genre) LIKE '%' || LOWER(TRIM(COALESCE(p_search, ''))) || '%' THEN 30
      WHEN LOWER(c.description) LIKE '%' || LOWER(TRIM(COALESCE(p_search, ''))) || '%' THEN 10
      ELSE 0
    END AS search_relevance
  FROM catalogue c
),
filtered AS MATERIALIZED (
  SELECT r.*,
    CASE
      WHEN NOT r.has_playtested_profile THEN 3
      WHEN COALESCE(r.rated_test_count, 0) > 0 AND r.average_overall_score >= 6 THEN 0
      WHEN COALESCE(r.rated_test_count, 0) > 0 THEN 1
      ELSE 2
    END AS featured_tier
  FROM ranked r
  WHERE
    r.matches_search
    AND (COALESCE(p_genre, 'All genres') = 'All genres' OR EXISTS (SELECT 1 FROM UNNEST(STRING_TO_ARRAY(r.genre, ',')) AS genre_part WHERE LOWER(TRIM(genre_part)) = LOWER(TRIM(p_genre))))
    AND (COALESCE(p_verification, 'All verification statuses') = 'All verification statuses'
      OR (p_verification = 'Steam listings' AND r.source_type = 'steam')
      OR (p_verification = 'Verified' AND r.verification_status = 'Verified')
      OR (p_verification = 'Assessed' AND r.verification_status = 'Assessed')
      OR (p_verification = 'Not yet verified' AND r.verification_status = 'Not yet verified'))
    AND (COALESCE(p_ai_type, 'All AI types') = 'All AI types' OR r.ai_type = p_ai_type)
    AND (COALESCE(p_include_nsfw, false) OR r.is_nsfw = false)
    AND (COALESCE(LOWER(TRIM(p_platform)), 'all') IN ('all', 'all platforms') OR r.platform = public.normalize_platform(p_platform))
),
counted AS (
  SELECT f.*, COUNT(*) OVER () AS total_count FROM filtered f
),
page AS MATERIALIZED (
  SELECT c.* FROM counted c
  ORDER BY
    CASE WHEN COALESCE(TRIM(p_search), '') <> '' THEN c.search_relevance END DESC NULLS LAST,
    CASE WHEN p_sort = 'Featured' THEN c.featured_tier END ASC NULLS LAST,
    CASE WHEN p_sort = 'Featured' AND c.featured_tier IN (0, 1) THEN c.average_overall_score END DESC NULLS LAST,
    CASE WHEN p_sort = 'Featured' AND c.featured_tier IN (0, 1) THEN c.rated_test_count END DESC NULLS LAST,
    CASE WHEN p_sort = 'Featured' AND c.featured_tier = 2 THEN c.submitted_at END DESC NULLS LAST,
    CASE WHEN p_sort = 'Recently added' THEN c.submitted_at END DESC NULLS LAST,
    CASE WHEN p_sort = 'Highest rated' AND COALESCE(c.rated_test_count, 0) > 0 THEN 0
         WHEN p_sort = 'Highest rated' THEN 1 END ASC NULLS LAST,
    CASE WHEN p_sort = 'Highest rated' THEN c.confidence_rating END DESC NULLS LAST,
    CASE WHEN p_sort = 'Highest rated' THEN c.rated_test_count END DESC NULLS LAST,
    CASE WHEN p_sort = 'Highest rated' THEN c.average_overall_score END DESC NULLS LAST,
    CASE WHEN p_sort = 'Title A-Z' THEN LOWER(c.title) END ASC NULLS LAST,
    c.featured_tier ASC, c.submitted_at DESC NULLS LAST, LOWER(c.title) ASC, c.game_id ASC
  LIMIT GREATEST(1, LEAST(COALESCE(p_page_size, 12), 100))
  OFFSET ((GREATEST(COALESCE(p_page, 1), 1) - 1) * GREATEST(1, LEAST(COALESCE(p_page_size, 12), 100)))
)
SELECT
  p.source_type,p.game_id,p.steam_app_id,p.title,p.developer_name,p.genre,
  CASE WHEN p.source_type='approved' THEN COALESCE(ag.description,'') ELSE COALESCE(ig.description,'') END::text AS description,
  CASE WHEN p.source_type='approved' THEN COALESCE(ag.image_url,'') ELSE COALESCE(ig.image_url,'') END::text AS image_url,
  CASE WHEN p.source_type='approved' THEN COALESCE(ag.game_link,'') ELSE COALESCE(ig.steam_url,'https://store.steampowered.com/app/'||BTRIM(ig.steam_app_id)||'/') END::text AS game_link,
  p.ai_type,p.verification_status,p.quality_score,p.submitted_at,p.is_nsfw,p.has_playtested_profile,p.total_count,p.platform
FROM page p
LEFT JOIN public.approved_games ag ON p.source_type='approved' AND ag.id=p.game_id
LEFT JOIN public.imported_games ig ON p.source_type='steam' AND ig.id=p.game_id
ORDER BY
  CASE WHEN COALESCE(TRIM(p_search),'')<>'' THEN p.search_relevance END DESC NULLS LAST,
  CASE WHEN p_sort='Featured' THEN p.featured_tier END ASC NULLS LAST,
  CASE WHEN p_sort='Featured' AND p.featured_tier IN (0,1) THEN p.average_overall_score END DESC NULLS LAST,
  CASE WHEN p_sort='Featured' AND p.featured_tier IN (0,1) THEN p.rated_test_count END DESC NULLS LAST,
  CASE WHEN p_sort='Featured' AND p.featured_tier=2 THEN p.submitted_at END DESC NULLS LAST,
  CASE WHEN p_sort='Recently added' THEN p.submitted_at END DESC NULLS LAST,
  CASE WHEN p_sort='Highest rated' AND COALESCE(p.rated_test_count,0)>0 THEN 0 WHEN p_sort='Highest rated' THEN 1 END ASC NULLS LAST,
  CASE WHEN p_sort='Highest rated' THEN p.confidence_rating END DESC NULLS LAST,
  CASE WHEN p_sort='Highest rated' THEN p.rated_test_count END DESC NULLS LAST,
  CASE WHEN p_sort='Highest rated' THEN p.average_overall_score END DESC NULLS LAST,
  CASE WHEN p_sort='Title A-Z' THEN LOWER(p.title) END ASC NULLS LAST,
  p.featured_tier ASC,p.submitted_at DESC NULLS LAST,LOWER(p.title) ASC,p.game_id ASC;
$function$
