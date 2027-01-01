begin;
create or replace function public.admin_attach_dispute_private_evidence(
  p_test_id uuid,
  p_document_url text,
  p_reason text
) returns void
language plpgsql security definer set search_path=''
as $function$
declare
  v_test public.community_game_tests%rowtype;
  v_appeal public.playtest_feedback_appeals%rowtype;
  v_document text;
  v_old_document text;
  v_old_recording text;
begin
  if not exists(select 1 from public.profiles p where p.id=auth.uid() and p.role='admin') then
    raise exception 'Admin access required.';
  end if;
  if length(btrim(coalesce(p_reason,'')))<12 then
    raise exception 'Document the reason for evidence correction.';
  end if;
  select * into v_test from public.community_game_tests where id=p_test_id for update;
  if not found or v_test.status<>'submitted' or v_test.review_outcome<>'pending' then
    raise exception 'Only pending submitted reports can receive dispute evidence.';
  end if;
  select * into v_appeal from public.playtest_feedback_appeals where test_id=p_test_id for update;
  if not found or v_appeal.state<>'disputed' then
    raise exception 'The report must have an active dispute.';
  end if;
  v_document:=public._playtest_safe_evidence_url(p_document_url,'document');
  if v_document is null then raise exception 'A valid supporting document link is required.'; end if;
  select document_url,recording_url into v_old_document,v_old_recording
    from public.playtest_private_evidence where test_id=p_test_id;
  insert into public.playtest_private_evidence_audit
    (test_id,actor_id,action,previous_public_feedback,previous_document_url,previous_recording_url,reason)
  values(p_test_id,auth.uid(),'attach_dispute_clarification',null,v_old_document,v_old_recording,btrim(p_reason));
  insert into public.playtest_private_evidence(test_id,document_url,recording_url)
  values(p_test_id,v_document,v_old_recording)
  on conflict(test_id) do update set document_url=excluded.document_url,updated_at=now();
end;
$function$;
revoke all on function public.admin_attach_dispute_private_evidence(uuid,text,text) from public,anon;
grant execute on function public.admin_attach_dispute_private_evidence(uuid,text,text) to authenticated;
commit;
