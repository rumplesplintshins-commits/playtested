alter table public.notifications drop constraint if exists notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (
  kind = any(array[
    'admin_new_submission','admin_feedback_moderation','campaign_completed','studio_invitation',
    'submission_needs_info','submission_approved','submission_rejected','tester_playtest_available',
    'tester_feedback_accepted','tester_feedback_useful','tester_feedback_provisional_rejection',
    'tester_feedback_final_rejection','admin_feedback_dispute','tester_tips_available',
    'developer_feedback_received','tester_tip_setup_required','admin_tester_tip_setup_required',
    'developer_tester_tip_payout_ready','tester_campaign_invitation','tester_campaign_invitation_accepted',
    'tester_campaign_invitation_declined','tester_campaign_invitation_expired','tester_campaign_invitation_cancelled',
    'tester_tip_received','featured_streamer_xp'
  ]::text[])
);