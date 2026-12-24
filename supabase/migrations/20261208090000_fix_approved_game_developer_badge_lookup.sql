-- Include an approved game's original submitter relationship in the public badge lookup.
create or replace function public.get_public_approved_game_developer_badges(p_approved_game_id uuid)
returns table(badge_key text, awarded_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $function$
  select b.badge_key, b.awarded_at
  from public.game_developer_links l
  join public.approved_games g on g.id = p_approved_game_id
  join public.developer_badges b on b.developer_id = l.developer_id
  where (l.approved_game_id = p_approved_game_id
     or (l.approved_game_id is null
         and l.submission_id = p_approved_game_id
         and l.relationship = 'Original submitter'))
  order by b.awarded_at
$function$;
revoke all on function public.get_public_approved_game_developer_badges(uuid) from public;
grant execute on function public.get_public_approved_game_developer_badges(uuid) to anon, authenticated;
