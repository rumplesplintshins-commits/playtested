-- Persist Stripe dispute lifecycle separately from the tester-tip payment status.
BEGIN;

ALTER TABLE playtested_studios.tester_tips
  ADD COLUMN IF NOT EXISTS stripe_dispute_id text,
  ADD COLUMN IF NOT EXISTS stripe_dispute_status text
    CHECK (stripe_dispute_status IS NULL OR stripe_dispute_status IN
      ('warning_needs_response','warning_under_review','warning_closed','needs_response','under_review','won','lost')),
  ADD COLUMN IF NOT EXISTS stripe_dispute_fee_pence integer
    CHECK (stripe_dispute_fee_pence IS NULL OR stripe_dispute_fee_pence >= 0),
  ADD COLUMN IF NOT EXISTS stripe_dispute_fee_currency text
    CHECK (stripe_dispute_fee_currency IS NULL OR stripe_dispute_fee_currency ~ '^[a-z]{3}$'),
  ADD COLUMN IF NOT EXISTS stripe_dispute_closed_at timestamptz;

CREATE UNIQUE INDEX IF NOT EXISTS tester_tips_stripe_dispute_id_uidx
  ON playtested_studios.tester_tips(stripe_dispute_id)
  WHERE stripe_dispute_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.tester_tip_record_dispute(
  p_tip_id uuid,
  p_payment_intent_id text,
  p_charge_id text,
  p_dispute_id text,
  p_dispute_status text,
  p_dispute_fee_pence integer DEFAULT NULL,
  p_dispute_fee_currency text DEFAULT NULL,
  p_dispute_closed_at timestamptz DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $fn$
BEGIN
  IF p_tip_id IS NULL
     OR p_payment_intent_id IS NULL OR p_payment_intent_id !~ '^pi_[A-Za-z0-9_]+$'
     OR p_charge_id IS NULL OR p_charge_id !~ '^ch_[A-Za-z0-9_]+$'
     OR p_dispute_id IS NULL OR p_dispute_id !~ '^dp_[A-Za-z0-9_]+$'
     OR p_dispute_status IS NULL OR p_dispute_status NOT IN
       ('warning_needs_response','warning_under_review','warning_closed','needs_response','under_review','won','lost')
     OR (p_dispute_fee_pence IS NOT NULL AND p_dispute_fee_pence < 0)
     OR (p_dispute_fee_currency IS NOT NULL AND p_dispute_fee_currency !~ '^[a-z]{3}$')
     OR (p_dispute_fee_pence IS NULL AND p_dispute_fee_currency IS NOT NULL) THEN
    RAISE EXCEPTION 'Invalid Stripe dispute reconciliation details.';
  END IF;

  UPDATE playtested_studios.tester_tips
  SET status = CASE
        WHEN status = 'refunded' THEN 'refunded'
        WHEN p_dispute_status IN ('won','lost') AND refunded_amount_pence > 0
          AND refunded_amount_pence >= total_amount_pence THEN 'refunded'
        ELSE 'disputed'
      END,
      stripe_payment_intent_id = coalesce(stripe_payment_intent_id,p_payment_intent_id),
      stripe_charge_id = coalesce(stripe_charge_id,p_charge_id),
      stripe_dispute_id = coalesce(stripe_dispute_id,p_dispute_id),
      stripe_dispute_status = CASE
        WHEN stripe_dispute_status IN ('won','lost','warning_closed')
          AND p_dispute_status IN ('warning_needs_response','warning_under_review','needs_response','under_review')
          THEN stripe_dispute_status
        ELSE p_dispute_status
      END,
      stripe_dispute_fee_pence = coalesce(p_dispute_fee_pence,stripe_dispute_fee_pence),
      stripe_dispute_fee_currency = coalesce(p_dispute_fee_currency,stripe_dispute_fee_currency),
      stripe_dispute_closed_at = coalesce(p_dispute_closed_at,stripe_dispute_closed_at),
      updated_at = clock_timestamp()
  WHERE id = p_tip_id
    AND (stripe_payment_intent_id IS NULL OR stripe_payment_intent_id = p_payment_intent_id)
    AND (stripe_charge_id IS NULL OR stripe_charge_id = p_charge_id)
    AND (stripe_dispute_id IS NULL OR stripe_dispute_id = p_dispute_id);

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Tip not found or Stripe dispute identifiers conflict.';
  END IF;
END;
$fn$;

REVOKE ALL ON FUNCTION public.tester_tip_record_dispute(uuid,text,text,text,text,integer,text,timestamptz)
FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.tester_tip_record_dispute(uuid,text,text,text,text,integer,text,timestamptz)
TO service_role;

NOTIFY pgrst,'reload schema';
COMMIT;
