BEGIN;

ALTER TABLE public.notifications
  DROP CONSTRAINT IF EXISTS notifications_kind_check;

ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_kind_check CHECK (kind IN (
    'admin_new_submission',
    'admin_feedback_moderation',
    'campaign_completed',
    'studio_invitation',
    'submission_needs_info',
    'submission_approved',
    'submission_rejected',
    'tester_playtest_available',
    'tester_feedback_accepted',
    'tester_feedback_useful',
    'tester_tips_available',
    'developer_feedback_received',
    'tester_tip_setup_required',
    'admin_tester_tip_setup_required',
    'developer_tester_tip_payout_ready'
  ));

CREATE OR REPLACE FUNCTION public._create_notification(
  p_recipient uuid,
  p_kind text,
  p_title text,
  p_message text,
  p_href text DEFAULT NULL,
  p_entity_type text DEFAULT NULL,
  p_entity_id uuid DEFAULT NULL,
  p_dedupe_key text DEFAULT NULL
) RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $fn$
DECLARE
  v_id bigint;
  v_reserved uuid;
BEGIN
  IF p_recipient IS NULL OR NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_recipient) THEN
    RAISE EXCEPTION 'Notification recipient is unavailable.';
  END IF;
  IF p_kind IS NULL OR p_kind NOT IN (
    'admin_new_submission','submission_needs_info','submission_approved','submission_rejected',
    'tester_playtest_available','tester_feedback_useful','developer_feedback_received',
    'tester_tip_setup_required','admin_tester_tip_setup_required','developer_tester_tip_payout_ready'
  ) THEN
    RAISE EXCEPTION 'Unsupported notification type.';
  END IF;
  IF nullif(btrim(p_title), '') IS NULL OR char_length(btrim(p_title)) > 120
     OR nullif(btrim(p_message), '') IS NULL OR char_length(btrim(p_message)) > 500 THEN
    RAISE EXCEPTION 'Notification content is invalid.';
  END IF;
  IF p_href IS NOT NULL AND (left(p_href,1) <> '/' OR left(p_href,2) = '//') THEN
    RAISE EXCEPTION 'Notification destination must be an internal path.';
  END IF;
  IF (p_entity_type IS NULL) <> (p_entity_id IS NULL)
     OR (p_entity_type IS NOT NULL AND p_entity_type NOT IN ('submission','playtest','game')) THEN
    RAISE EXCEPTION 'Notification entity reference is invalid.';
  END IF;

  IF p_dedupe_key IS NOT NULL THEN
    INSERT INTO public.notification_delivery_keys(recipient_id,dedupe_key)
    VALUES (p_recipient,p_dedupe_key)
    ON CONFLICT DO NOTHING
    RETURNING recipient_id INTO v_reserved;
    IF v_reserved IS NULL THEN
      RETURN (SELECT id FROM public.notifications WHERE recipient_id=p_recipient AND dedupe_key=p_dedupe_key);
    END IF;
  END IF;

  INSERT INTO public.notifications(
    recipient_id,kind,title,message,href,entity_type,entity_id,dedupe_key
  ) VALUES (
    p_recipient,p_kind,btrim(p_title),btrim(p_message),p_href,p_entity_type,p_entity_id,p_dedupe_key
  )
  ON CONFLICT (recipient_id,dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$fn$;

CREATE TABLE IF NOT EXISTS playtested_studios.tester_tip_payout_setup_waitlist (
  test_id uuid NOT NULL REFERENCES public.community_game_tests(id) ON DELETE CASCADE,
  developer_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  tester_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  tip_amount_pence integer NOT NULL CHECK (tip_amount_pence BETWEEN 500 AND 3000),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  notified_ready_at timestamptz,
  PRIMARY KEY (test_id, developer_id)
);
REVOKE ALL ON playtested_studios.tester_tip_payout_setup_waitlist FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.notify_tester_tip_payout_setup_required(
  p_test_id uuid,
  p_developer_id uuid,
  p_tip_amount_pence integer
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $fn$
DECLARE
  v_test public.community_game_tests%rowtype;
  v_campaign public.community_playtests%rowtype;
  v_amount text;
  v_admin uuid;
  v_key text;
BEGIN
  IF p_test_id IS NULL OR p_developer_id IS NULL
     OR p_tip_amount_pence IS NULL OR p_tip_amount_pence NOT BETWEEN 500 AND 3000 THEN
    RAISE EXCEPTION 'Invalid tester tip payout notification details.';
  END IF;

  SELECT * INTO v_test
  FROM public.community_game_tests
  WHERE id = p_test_id;

  IF NOT FOUND OR v_test.status IS DISTINCT FROM 'reviewed'
     OR v_test.review_outcome IS DISTINCT FROM 'accepted'
     OR v_test.replacement_at IS NOT NULL
     OR v_test.feedback_usefulness IS DISTINCT FROM 'useful' THEN
    RAISE EXCEPTION 'The feedback is not eligible for a tester tip.';
  END IF;

  SELECT * INTO v_campaign
  FROM public.community_playtests
  WHERE id = v_test.playtest_id;

  IF NOT FOUND OR v_campaign.developer_id IS DISTINCT FROM p_developer_id
     OR v_test.tester_id IS NULL OR v_test.tester_id = p_developer_id THEN
    RAISE EXCEPTION 'The developer does not own this tip recipient.';
  END IF;

  v_amount := '£' || to_char(p_tip_amount_pence::numeric / 100, 'FM999990.00');

  INSERT INTO playtested_studios.tester_tip_payout_setup_waitlist(
    test_id, developer_id, tester_id, tip_amount_pence, notified_ready_at
  ) VALUES (p_test_id, p_developer_id, v_test.tester_id, p_tip_amount_pence, NULL)
  ON CONFLICT (test_id, developer_id) DO UPDATE
    SET tip_amount_pence = EXCLUDED.tip_amount_pence,
        notified_ready_at = NULL
    WHERE playtested_studios.tester_tip_payout_setup_waitlist.notified_ready_at IS NULL;

  -- One notification per tester/developer/feedback combination. Repeated
  -- clicks cannot flood the tester or admins while payout setup is outstanding.
  v_key := 'tester-tip-payout-setup:' || p_test_id::text || ':' || p_developer_id::text;
  INSERT INTO public.notification_delivery_keys(recipient_id, dedupe_key)
  VALUES (v_test.tester_id, v_key)
  ON CONFLICT DO NOTHING;

  IF FOUND THEN
    INSERT INTO public.notifications(
      recipient_id, kind, title, message, href, entity_type, entity_id, dedupe_key
    ) VALUES (
      v_test.tester_id,
      'tester_tip_setup_required',
      'Set up Stripe to receive your tip',
      coalesce(nullif(btrim(v_campaign.title), ''), 'Your game') ||
        ' has tried to send you a ' || v_amount ||
        ' tip, but you have not set up Stripe payouts yet. Go to Account to set it up.',
      '/account#tester-payouts',
      'playtest',
      v_campaign.id,
      v_key
    )
    ON CONFLICT (recipient_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING;
  END IF;

  FOR v_admin IN
    SELECT id FROM public.profiles WHERE role = 'admin'
  LOOP
    v_key := 'admin-tester-tip-payout-setup:' || p_test_id::text || ':' ||
      p_developer_id::text || ':' || v_admin::text;

    INSERT INTO public.notification_delivery_keys(recipient_id, dedupe_key)
    VALUES (v_admin, v_key)
    ON CONFLICT DO NOTHING;

    IF FOUND THEN
      INSERT INTO public.notifications(
        recipient_id, kind, title, message, href, entity_type, entity_id, dedupe_key
      ) VALUES (
        v_admin,
        'admin_tester_tip_setup_required',
        'Tester cannot receive a tip yet',
        coalesce(nullif(btrim(v_campaign.title), ''), 'A game') ||
          ': a developer attempted a ' || v_amount ||
          ' tester tip, but the tester has not connected Stripe payouts.',
        '/admin/submissions',
        'playtest',
        v_campaign.id,
        v_key
      )
      ON CONFLICT (recipient_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING;
    END IF;
  END LOOP;
END;
$fn$;

REVOKE ALL ON FUNCTION public.notify_tester_tip_payout_setup_required(uuid,uuid,integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notify_tester_tip_payout_setup_required(uuid,uuid,integer)
  TO service_role;

CREATE OR REPLACE FUNCTION public.notify_developers_tester_tip_payout_ready(
  p_tester_id uuid
) RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $fn$
DECLARE
  v_row record;
  v_count integer := 0;
  v_game_name text;
BEGIN
  IF p_tester_id IS NULL THEN RAISE EXCEPTION 'Tester is required.'; END IF;

  FOR v_row IN
    SELECT w.test_id, w.developer_id, w.tester_id, w.tip_amount_pence,
           t.playtest_id, p.title
    FROM playtested_studios.tester_tip_payout_setup_waitlist w
    JOIN public.community_game_tests t ON t.id = w.test_id
    JOIN public.community_playtests p ON p.id = t.playtest_id
    WHERE w.tester_id = p_tester_id
      AND w.notified_ready_at IS NULL
      AND t.status = 'reviewed'
      AND t.review_outcome = 'accepted'
      AND t.replacement_at IS NULL
      AND t.feedback_usefulness = 'useful'
      AND p.developer_id = w.developer_id
    ORDER BY w.created_at
    FOR UPDATE OF w
  LOOP
    v_game_name := coalesce(nullif(btrim(v_row.title), ''), 'The tester');
    PERFORM public._create_notification(
      v_row.developer_id,
      'developer_tester_tip_payout_ready',
      'Tester has set up Stripe payouts',
      v_game_name || ': the tester has now set up Stripe payouts. Please try to send the tip again.',
      '/my-submissions?tab=games',
      'playtest',
      v_row.playtest_id,
      'developer-tester-tip-payout-ready:' || v_row.test_id::text || ':' || v_row.developer_id::text
    );
    UPDATE playtested_studios.tester_tip_payout_setup_waitlist
    SET notified_ready_at = clock_timestamp()
    WHERE test_id = v_row.test_id AND developer_id = v_row.developer_id;
    v_count := v_count + 1;
  END LOOP;
  RETURN v_count;
END;
$fn$;

REVOKE ALL ON FUNCTION public.notify_developers_tester_tip_payout_ready(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notify_developers_tester_tip_payout_ready(uuid)
  TO service_role;

NOTIFY pgrst, 'reload schema';

COMMIT;
