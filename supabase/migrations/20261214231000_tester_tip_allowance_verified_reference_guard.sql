-- Enforce explicit dated Stripe account pricing evidence for any rule enabled in live checkout.
-- Public list-price baselines remain disabled and marked SANDBOX_ONLY.
BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'playtested_studios.tester_tip_processing_allowance_rules'::regclass
      AND conname = 'tester_tip_processing_allowance_verified_reference_check'
  ) THEN
    ALTER TABLE playtested_studios.tester_tip_processing_allowance_rules
      ADD CONSTRAINT tester_tip_processing_allowance_verified_reference_check
      CHECK (
        NOT enabled OR
        coalesce(verification_reference, '') ~
          '^(ACCOUNT_VERIFIED|STRIPE_SUPPORT_CASE):[0-9]{4}-[0-9]{2}-[0-9]{2}:.+$'
      );
  END IF;
END;
$$;

COMMENT ON CONSTRAINT tester_tip_processing_allowance_verified_reference_check
ON playtested_studios.tester_tip_processing_allowance_rules IS
  'Live-enabled rates require a dated ACCOUNT_VERIFIED or STRIPE_SUPPORT_CASE evidence reference. Public pricing list URLs must remain disabled and SANDBOX_ONLY.';

NOTIFY pgrst, 'reload schema';
COMMIT;
