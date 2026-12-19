alter table public.community_game_tests
  add column if not exists feedback_edit_count integer not null default 0,
  add column if not exists feedback_edited_at timestamptz;
alter table public.community_game_tests drop constraint if exists community_game_tests_feedback_edit_count_check;
alter table public.community_game_tests add constraint community_game_tests_feedback_edit_count_check check (feedback_edit_count between 0 and 5);

create or replace function public.edit_submitted_community_game_test_with_evidence(
 p_test_id uuid,p_gameplay_score integer,p_performance_score integer,p_bugs_found text,p_feedback text,
 p_hours_played numeric,p_overall_score integer,p_continue_playing text,p_recommend_game text,
 p_enjoyed_most text,p_frustrations text,p_biggest_improvement text,p_focus_responses jsonb default '{}'::jsonb,
 p_document_url text default null,p_recording_url text default null
) returns integer language plpgsql security definer set search_path = ''
as $function$
declare v_tester uuid; v_status text; v_outcome text; v_edits integer; v_document text; v_recording text;
begin
 if auth.uid() is null then raise exception 'Sign in to edit your feedback.'; end if;
 select t.tester_id,t.status,t.review_outcome,t.feedback_edit_count into v_tester,v_status,v_outcome,v_edits
 from public.community_game_tests t where t.id=p_test_id for update;
 if not found or v_tester is distinct from auth.uid() then raise exception 'You do not own this feedback report.'; end if;
 if v_status <> 'submitted' or v_outcome <> 'pending' then raise exception 'This report can no longer be edited because its review has started or finished.'; end if;
 if v_edits >= 5 then raise exception 'You have used all five feedback edits.'; end if;
 if not exists(select 1 from public.profiles where id=auth.uid() and 'tester'=any(roles)) then raise exception 'You must have the Tester role to edit feedback.'; end if;
 if p_overall_score is null or p_overall_score not between 1 and 10 or p_gameplay_score is null or p_gameplay_score not between 1 and 10 or p_performance_score is null or p_performance_score not between 1 and 10 then raise exception 'All ratings must be between 1 and 10.'; end if;
 if p_continue_playing not in ('definitely','probably','maybe','probably_not','definitely_not') or p_recommend_game not in ('definitely','probably','maybe','probably_not','definitely_not') then raise exception 'Please complete the recommendation questions.'; end if;
 if p_hours_played is null or p_hours_played < 0 or p_hours_played > 1000 then raise exception 'Hours played must be between 0 and 1000.'; end if;
 if nullif(btrim(p_enjoyed_most),'') is null or nullif(btrim(p_frustrations),'') is null or nullif(btrim(p_biggest_improvement),'') is null or p_focus_responses is null or jsonb_typeof(p_focus_responses) <> 'object' then raise exception 'Please complete all required feedback fields.'; end if;
 if not (public._playtest_public_comment_is_safe(p_feedback) and public._playtest_public_comment_is_safe(p_bugs_found) and public._playtest_public_comment_is_safe(p_enjoyed_most) and public._playtest_public_comment_is_safe(p_frustrations) and public._playtest_public_comment_is_safe(p_biggest_improvement) and public._playtest_public_comment_is_safe(p_focus_responses::text)) then raise exception 'Remove links and personal contact details from public feedback. Use the private evidence fields.'; end if;
 v_document:=public._playtest_safe_evidence_url(p_document_url,'document');
 v_recording:=public._playtest_safe_evidence_url(p_recording_url,'recording');
 update public.community_game_tests set overall_score=p_overall_score,gameplay_score=p_gameplay_score,performance_score=p_performance_score,
 continue_playing=p_continue_playing,recommend_game=p_recommend_game,enjoyed_most=trim(p_enjoyed_most),frustrations=trim(p_frustrations),
 bugs_found=nullif(trim(p_bugs_found),''),biggest_improvement=trim(p_biggest_improvement),feedback=nullif(trim(p_feedback),''),
 hours_played=p_hours_played,focus_responses=p_focus_responses,feedback_edit_count=v_edits+1,feedback_edited_at=now()
 where id=p_test_id;
 if v_document is null and v_recording is null then delete from public.playtest_private_evidence where test_id=p_test_id;
 else insert into public.playtest_private_evidence(test_id,document_url,recording_url) values(p_test_id,v_document,v_recording)
 on conflict(test_id) do update set document_url=excluded.document_url,recording_url=excluded.recording_url,updated_at=now(); end if;
 return v_edits+1;
end;
$function$;
revoke all on function public.edit_submitted_community_game_test_with_evidence(uuid,integer,integer,text,text,numeric,integer,text,text,text,text,text,jsonb,text,text) from public;
grant execute on function public.edit_submitted_community_game_test_with_evidence(uuid,integer,integer,text,text,numeric,integer,text,text,text,text,text,jsonb,text,text) to authenticated;
