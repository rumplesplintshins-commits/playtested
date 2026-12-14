-- Permit one private sandbox test payment per feedback and connected-country account.
-- Duplicate payments for the same feedback/account remain blocked.
BEGIN;

ALTER TABLE playtested_studios.tester_tip_sandbox_ledger
  DROP CONSTRAINT IF EXISTS tester_tip_sandbox_ledger_feedback_id_key;

CREATE UNIQUE INDEX IF NOT EXISTS tester_tip_sandbox_ledger_feedback_account_uidx
  ON playtested_studios.tester_tip_sandbox_ledger (feedback_id, stripe_account_id);

COMMIT;
