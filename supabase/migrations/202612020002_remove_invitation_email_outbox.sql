begin;

-- Invitations use the existing in-platform notification workflow. Remove the
-- unused email outbox that an earlier local draft added to this migration.
drop function if exists public.mark_tester_campaign_invitation_email(uuid,uuid,text,boolean);
drop function if exists public.mark_tester_campaign_invitation_email(uuid,uuid,text);
drop function if exists public.claim_tester_campaign_invitation_emails(integer);
drop table if exists public.tester_campaign_invitation_email_outbox;

commit;
