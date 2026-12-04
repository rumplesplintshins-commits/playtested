do $migration$
declare
  v_definition text;
begin
  v_definition := pg_get_functiondef('public.get_my_tester_campaign_invitations()'::regprocedure);
  if position($old$coalesce(c.title,'Campaign #'||r.sequence_number||' (not created yet)')$old$ in v_definition) = 0 then
    raise exception 'Expected tester invitation title was not found.';
  end if;
  v_definition := replace(v_definition,
    $old$coalesce(c.title,'Campaign #'||r.sequence_number||' (not created yet)')$old$,
    $new$coalesce(c.title,'Next Campaign (not created yet)')$new$);
  execute v_definition;

  v_definition := pg_get_functiondef('public.get_developer_tester_invitation_statuses(uuid[])'::regprocedure);
  if position($old$coalesce(c.title,'Campaign #'||r.sequence_number||' (not created yet)')$old$ in v_definition) = 0 then
    raise exception 'Expected developer invitation title was not found.';
  end if;
  v_definition := replace(v_definition,
    $old$coalesce(c.title,'Campaign #'||r.sequence_number||' (not created yet)')$old$,
    $new$coalesce(c.title,'Next Campaign (not created yet)')$new$);
  execute v_definition;

  v_definition := pg_get_functiondef('public.invite_previous_tester_for_next_campaign(uuid)'::regprocedure);
  if position($old$coalesce(game_name,'This game')||' wants you back for Campaign #'||target_round.sequence_number||'. A place has been reserved for you.'||$old$ in v_definition) = 0 then
    raise exception 'Expected invitation notification wording was not found.';
  end if;
  v_definition := replace(v_definition,
    $old$coalesce(game_name,'This game')||' wants you back for Campaign #'||target_round.sequence_number||'. A place has been reserved for you.'||$old$,
    $new$coalesce(game_name,'This game')||' wants you back to test their new build. A place has been reserved for you.'||$new$);
  v_definition := replace(v_definition,
    $old$coalesce(target_campaign.title,'Campaign #'||target_round.sequence_number||' (not created yet)')$old$,
    $new$coalesce(target_campaign.title,'Next Campaign (not created yet)')$new$);
  execute v_definition;
end;
$migration$;
