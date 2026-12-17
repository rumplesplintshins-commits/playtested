begin;

-- The server-side publication guard must describe the payment option now that
-- the £6.99 one-time Checkout flow is connected. The UI already offers the
-- payment option; this keeps the race-safe database error consistent.
do $patch$
declare
  v_definition text;
  v_old text := 'A £6.99 one-time unlock will be available soon.';
  v_new text := 'Use the one-time campaign unlock option to publish one additional campaign.';
begin
  v_definition := pg_get_functiondef('private.enforce_developer_reciprocity_publish()'::regprocedure);
  if position(v_old in v_definition) = 0 then
    raise exception 'Could not locate the existing campaign reciprocity error wording.';
  end if;
  execute replace(v_definition, v_old, v_new);
end
$patch$;

commit;
