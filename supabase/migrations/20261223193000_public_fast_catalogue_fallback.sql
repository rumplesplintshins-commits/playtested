create or replace function public.get_public_catalogue_fallback(
  p_page integer default 1,
  p_page_size integer default 12,
  p_search text default '',
  p_genre text default 'All genres',
  p_verification text default 'All verification statuses',
  p_ai_type text default 'All AI types',
  p_include_nsfw boolean default false,
  p_sort text default 'Featured',
  p_platform text default 'all'
)
returns table (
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
language sql
stable
security definer
set search_path = ''
as $function$
  with
  approved_steam_ids as materialized (
    select distinct nullif(btrim(ag.steam_app_id::text), '') as steam_app_id
    from public.approved_games ag
    where nullif(btrim(ag.steam_app_id::text), '') is not null
  ),
  developer_profiles as materialized (
    select imported_game_id
    from public.m26_public_imported_profiles()
  ),
  catalogue as materialized (
    select
      'approved'::text as source_type,
      ag.id as game_id,
      nullif(btrim(ag.steam_app_id::text), '') as steam_app_id,
      coalesce(ag.title, 'Untitled game')::text as title,
      coalesce(ag.developer_name, 'Unknown developer')::text as developer_name,
      coalesce(ag.genre, 'Uncategorised')::text as genre,
      coalesce(ag.description, '')::text as description,
      coalesce(ag.image_url, '')::text as image_url,
      coalesce(ag.game_link, '')::text as game_link,
      coalesce(ag.ai_type, 'AI use unknown')::text as ai_type,
      coalesce(pgv.verification_status::text, 'Not yet verified') as verification_status,
      coalesce(pgv.quality_score, 0)::numeric as quality_score,
      ag.submitted_at as submitted_at,
      false as is_nsfw,
      true as has_playtested_profile,
      public.normalize_platform(ag.platform) as platform
    from public.approved_games ag
    left join public.published_game_verifications pgv on pgv.game_id = ag.id

    union all

    select
      'steam'::text as source_type,
      ig.id as game_id,
      nullif(btrim(ig.steam_app_id), '') as steam_app_id,
      coalesce(ig.title, 'Untitled Steam game')::text as title,
      coalesce(ig.developer_name, 'Unknown developer')::text as developer_name,
      coalesce(ig.genre, 'Uncategorised')::text as genre,
      coalesce(ig.description, '')::text as description,
      coalesce(ig.image_url, '')::text as image_url,
      coalesce(ig.steam_url,
        'https://store.steampowered.com/app/' || btrim(ig.steam_app_id) || '/'
      )::text as game_link,
      'AI use unknown'::text as ai_type,
      'Not yet verified'::text as verification_status,
      0::numeric as quality_score,
      ig.imported_at as submitted_at,
      coalesce(ig.is_nsfw, false) as is_nsfw,
      exists (
        select 1 from developer_profiles dp where dp.imported_game_id = ig.id
      ) as has_playtested_profile,
      public.normalize_platform(ig.platform) as platform
    from public.imported_games ig
    where
      ig.catalogue_eligible = true
      and ig.metadata_backfill_status = 'complete'
      and ig.title is not null
      and ig.developer_name is not null
      and ig.genre is not null
      and ig.image_url is not null
      and not public._m26_legacy_fixture_hidden(ig.id)
      and not exists (
        select 1
        from public.listing_controls lc
        where (lc.archived or lc.is_admin_test)
          and (
            lc.source_id = ig.id
            or (
              nullif(btrim(ig.steam_app_id), '') is not null
              and lc.steam_app_id = nullif(btrim(ig.steam_app_id), '')
            )
          )
      )
      and not exists (
        select 1
        from approved_steam_ids ag
        where ag.steam_app_id = nullif(btrim(ig.steam_app_id), '')
      )
  ),
  filtered as materialized (
    select
      c.*,
      case
        when lower(c.title) = lower(trim(coalesce(p_search, ''))) then 100
        when lower(c.title) like lower(trim(coalesce(p_search, ''))) || '%' then 90
        when lower(c.title) like '%' || lower(trim(coalesce(p_search, ''))) || '%' then 80
        when lower(c.developer_name) = lower(trim(coalesce(p_search, ''))) then 70
        when lower(c.developer_name) like lower(trim(coalesce(p_search, ''))) || '%' then 60
        when lower(c.developer_name) like '%' || lower(trim(coalesce(p_search, ''))) || '%' then 50
        when lower(c.genre) like '%' || lower(trim(coalesce(p_search, ''))) || '%' then 30
        when lower(c.description) like '%' || lower(trim(coalesce(p_search, ''))) || '%' then 10
        else 0
      end as search_relevance
    from catalogue c
    where
      (
        coalesce(trim(p_search), '') = ''
        or c.title ilike '%' || trim(p_search) || '%'
        or c.developer_name ilike '%' || trim(p_search) || '%'
        or c.genre ilike '%' || trim(p_search) || '%'
        or c.description ilike '%' || trim(p_search) || '%'
      )
      and (
        coalesce(p_genre, 'All genres') = 'All genres'
        or exists (
          select 1
          from unnest(string_to_array(c.genre, ',')) as genre_part
          where lower(trim(genre_part)) = lower(trim(p_genre))
        )
      )
      and (
        coalesce(p_verification, 'All verification statuses') = 'All verification statuses'
        or (p_verification = 'Steam listings' and c.source_type = 'steam')
        or (p_verification = 'Verified' and c.verification_status = 'Verified')
        or (p_verification = 'Assessed' and c.verification_status = 'Assessed')
        or (p_verification = 'Not yet verified' and c.verification_status = 'Not yet verified')
      )
      and (
        coalesce(p_ai_type, 'All AI types') = 'All AI types'
        or c.ai_type = p_ai_type
      )
      and (coalesce(p_include_nsfw, false) or c.is_nsfw = false)
      and (
        coalesce(lower(trim(p_platform)), 'all') in ('all', 'all platforms')
        or c.platform = public.normalize_platform(p_platform)
      )
  ),
  counted as (
    select f.*, count(*) over () as total_count
    from filtered f
  )
  select
    c.source_type,
    c.game_id,
    c.steam_app_id,
    c.title,
    c.developer_name,
    c.genre,
    c.description,
    c.image_url,
    c.game_link,
    c.ai_type,
    c.verification_status,
    c.quality_score,
    c.submitted_at,
    c.is_nsfw,
    c.has_playtested_profile,
    c.total_count,
    c.platform
  from counted c
  order by
    case when coalesce(trim(p_search), '') <> '' then c.search_relevance end desc nulls last,
    case when p_sort = 'Featured' and c.has_playtested_profile then 0
         when p_sort = 'Featured' then 1 end asc nulls last,
    case when p_sort in ('Featured', 'Recently added', 'Highest rated') then c.submitted_at end desc nulls last,
    case when p_sort = 'Highest rated' then c.quality_score end desc nulls last,
    case when p_sort = 'Title A-Z' then lower(c.title) end asc nulls last,
    c.submitted_at desc nulls last,
    lower(c.title) asc,
    c.game_id asc
  limit greatest(1, least(coalesce(p_page_size, 12), 100))
  offset (
    (greatest(coalesce(p_page, 1), 1) - 1)
    * greatest(1, least(coalesce(p_page_size, 12), 100))
  );
$function$;

grant execute on function public.get_public_catalogue_fallback(integer,integer,text,text,text,text,boolean,text,text)
to anon, authenticated;
