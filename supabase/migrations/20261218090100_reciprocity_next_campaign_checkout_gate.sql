begin;

-- A personal Free developer's first post-activation campaign is free.
-- After it has launched, every further campaign must have an earned or paid
-- reciprocity credit. Do not let the ordinary Free rolling allowance make
-- the UI say "eligible" when the final publication guard will reject it.
-- Preserve listing admission, active-playtest and same-game first-launch
-- checks. A paid credit remains available only after that first launch.
do $migration$
declare
  definition text;
  revised text;
  old_block text := $old$
  if reciprocity_first_free
     and r.tester_hub_reason is distinct from 'This canonical game is in its 30-day Free launch cooldown.' then
    r.tester_hub_eligible:=true;
    r.tester_hub_reason:='Your first campaign after activation is free.';
    r.next_tester_hub_at:=null;
  elsif reciprocity_credit_available then
    r.tester_hub_eligible:=true;
    r.tester_hub_reason:='One additional campaign unlock is available through community reciprocity.';
    r.next_tester_hub_at:=null;
  end if;
$old$;
  new_block text := $new$
  if reciprocity_first_free then
    -- The first free launch still respects this canonical game's existing
    -- 30-day cooldown. It is not something the first-free flag can bypass.
    if r.tester_hub_reason is distinct from 'This canonical game is in its 30-day Free launch cooldown.' then
      r.tester_hub_eligible:=true;
      r.tester_hub_reason:='Your first campaign after activation is free.';
      r.next_tester_hub_at:=null;
    end if;
  elsif reciprocity_credit_available then
    r.tester_hub_eligible:=true;
    r.tester_hub_reason:='One additional campaign unlock is available through community reciprocity.';
    r.next_tester_hub_at:=null;
  else
    -- This must take precedence over any unused ordinary Free allowance:
    -- the publication trigger requires a reciprocity credit after campaign 1.
    r.tester_hub_eligible:=false;
    r.tester_hub_reason:='Reciprocity unlock required: your first campaign is free; each campaign after that needs an earned community credit or a one-time paid unlock.';
    r.next_tester_hub_at:=null;
  end if;
$new$;
begin
  definition := pg_get_functiondef('public.get_playtest_eligibility(uuid,uuid,uuid)'::regprocedure);
  revised := replace(definition, old_block, new_block);

  if revised = definition then
    raise exception 'Could not align campaign eligibility with the post-first-campaign reciprocity publish guard.';
  end if;

  execute revised;
end
$migration$;

notify pgrst, 'reload schema';

commit;
