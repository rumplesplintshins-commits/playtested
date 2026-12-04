BEGIN;

CREATE OR REPLACE FUNCTION public._playtested_free_allowance_at(
  p_developer_id uuid,
  p_checked_at timestamptz
)
RETURNS TABLE(
  campaigns_used integer,
  campaigns_limit integer,
  campaigns_remaining integer,
  place_cap integer,
  next_at timestamptz
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT
    w.rounds_used,
    1,
    greatest(1 - w.rounds_used, 0),
    3,
    w.next_at
  FROM playtested_studios.usage_at(
    'personal:' || p_developer_id,
    (SELECT p FROM public.developer_plan_policy p WHERE p.plan = 'free'),
    p_checked_at
  ) w
$function$;

COMMIT;