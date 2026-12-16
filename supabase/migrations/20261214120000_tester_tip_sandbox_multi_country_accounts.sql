-- Allow the private test tester to hold one isolated Stripe test account per country.
-- This affects only the sandbox account registry, not live connected-account mappings.
BEGIN;

ALTER TABLE playtested_studios.tester_tip_sandbox_accounts
  DROP CONSTRAINT IF EXISTS tester_tip_sandbox_accounts_pkey;

ALTER TABLE playtested_studios.tester_tip_sandbox_accounts
  ADD CONSTRAINT tester_tip_sandbox_accounts_pkey
  PRIMARY KEY (tester_id, payout_country);

-- Stripe account IDs remain globally unique across all sandbox tester-country pairs.
CREATE UNIQUE INDEX IF NOT EXISTS tester_tip_sandbox_accounts_stripe_account_id_uidx
  ON playtested_studios.tester_tip_sandbox_accounts (stripe_account_id);

COMMIT;
