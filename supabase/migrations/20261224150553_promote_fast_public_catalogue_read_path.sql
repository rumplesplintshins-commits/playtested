CREATE OR REPLACE FUNCTION public.get_public_catalogue(
  p_page integer DEFAULT 1,
  p_page_size integer DEFAULT 12,
  p_search text DEFAULT ''::text,
  p_genre text DEFAULT 'All genres'::text,
  p_verification text DEFAULT 'All verification statuses'::text,
  p_ai_type text DEFAULT 'All AI types'::text,
  p_include_nsfw boolean DEFAULT false,
  p_sort text DEFAULT 'Featured'::text,
  p_platform text DEFAULT 'all'::text
)
RETURNS TABLE(
  source_type text,
  game_id uuid,
  steam_app_id text,
  title text,
  developer_name text,
  genre text,
  description text,
  image_url text,
  game_link text,
  ai_type text,
  verification_status text,
  quality_score numeric,
  submitted_at timestamptz,
  is_nsfw boolean,
  has_playtested_profile boolean,
  total_count bigint,
  platform text
)
LANGUAGE sql
STABLE
SET search_path = ''
AS $function$
  SELECT *
  FROM public.get_public_catalogue_fallback(
    p_page,
    p_page_size,
    p_search,
    p_genre,
    p_verification,
    p_ai_type,
    p_include_nsfw,
    p_sort,
    p_platform
  );
$function$;
