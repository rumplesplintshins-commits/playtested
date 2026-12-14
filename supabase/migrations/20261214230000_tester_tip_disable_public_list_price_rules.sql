-- Public Stripe list prices are research baselines, not account-specific Connect pricing.
-- Keep these rates available only to the isolated test-mode sandbox. The live quote
-- route requires an enabled, account-verified rule and therefore remains fail-closed.
BEGIN;

UPDATE playtested_studios.tester_tip_processing_allowance_rules
SET enabled = false,
    verification_reference = CASE
      WHEN verification_reference LIKE 'SANDBOX_ONLY:%' THEN verification_reference
      ELSE 'SANDBOX_ONLY: ' || verification_reference
    END,
    verification_notes = concat_ws(
      E'\n',
      nullif(verification_notes, ''),
      'Public list-price baseline only. Disabled for live checkout; usable only by the private Stripe test-mode sandbox.'
    ),
    updated_at = clock_timestamp()
WHERE verification_reference IS NOT NULL
  AND btrim(verification_reference) <> ''
  AND verification_reference NOT LIKE 'ACCOUNT_VERIFIED:%'
  AND verification_reference NOT LIKE 'STRIPE_SUPPORT_CASE:%';

COMMENT ON TABLE playtested_studios.tester_tip_processing_allowance_rules IS
  'Live checkout may use only enabled account-verified pricing rules. Public list-price research is stored disabled with a SANDBOX_ONLY reference for private test-mode scenarios.';

NOTIFY pgrst, 'reload schema';
COMMIT;
