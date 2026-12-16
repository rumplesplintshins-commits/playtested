-- Keep the private sandbox repeatable and reconcile actual test-mode fees
-- without deleting the previous sandbox payment/event evidence.
BEGIN;

ALTER TABLE playtested_studios.tester_tip_sandbox_ledger
  ADD COLUMN IF NOT EXISTS estimated_card_country char(2),
  ADD COLUMN IF NOT EXISTS stripe_card_country char(2),
  ADD COLUMN IF NOT EXISTS actual_processing_fee_pence integer,
  ADD COLUMN IF NOT EXISTS actual_fx_fee_pence integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS application_fee_refund_pence integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS developer_allowance_refund_pence integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS processing_shortfall_pence integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS stripe_application_fee_id text,
  ADD COLUMN IF NOT EXISTS stripe_application_fee_refund_id text,
  ADD COLUMN IF NOT EXISTS stripe_developer_refund_id text,
  ADD COLUMN IF NOT EXISTS tester_reimbursement_status text NOT NULL DEFAULT 'not_started',
  ADD COLUMN IF NOT EXISTS developer_allowance_refund_status text NOT NULL DEFAULT 'not_started',
  ADD COLUMN IF NOT EXISTS processing_reconciliation_status text NOT NULL DEFAULT 'not_started';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'playtested_studios.tester_tip_sandbox_ledger'::regclass
      AND conname = 'tester_tip_sandbox_ledger_country_format_check'
  ) THEN
    ALTER TABLE playtested_studios.tester_tip_sandbox_ledger
      ADD CONSTRAINT tester_tip_sandbox_ledger_country_format_check CHECK (
        (estimated_card_country IS NULL OR estimated_card_country ~ '^[A-Z]{2}$')
        AND (stripe_card_country IS NULL OR stripe_card_country ~ '^[A-Z]{2}$')
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'playtested_studios.tester_tip_sandbox_ledger'::regclass
      AND conname = 'tester_tip_sandbox_ledger_fee_amounts_check'
  ) THEN
    ALTER TABLE playtested_studios.tester_tip_sandbox_ledger
      ADD CONSTRAINT tester_tip_sandbox_ledger_fee_amounts_check CHECK (
        (actual_processing_fee_pence IS NULL OR actual_processing_fee_pence >= 0)
        AND actual_fx_fee_pence >= 0
        AND application_fee_refund_pence >= 0
        AND developer_allowance_refund_pence >= 0
        AND processing_shortfall_pence >= 0
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'playtested_studios.tester_tip_sandbox_ledger'::regclass
      AND conname = 'tester_tip_sandbox_ledger_reconciliation_status_check'
  ) THEN
    ALTER TABLE playtested_studios.tester_tip_sandbox_ledger
      ADD CONSTRAINT tester_tip_sandbox_ledger_reconciliation_status_check CHECK (
        tester_reimbursement_status IN ('not_started','pending','succeeded','failed','manual_review','not_required')
        AND developer_allowance_refund_status IN ('not_started','pending','succeeded','failed','manual_review','not_required')
        AND processing_reconciliation_status IN ('not_started','pending','reconciled','manual_review','failed')
      );
  END IF;
END;
$$;

-- Preserve all earlier paid sandbox attempts. Permit another attempt only once
-- the preceding one is no longer awaiting checkout; keep one active attempt.
DROP INDEX IF EXISTS playtested_studios.tester_tip_sandbox_ledger_feedback_account_uidx;
CREATE UNIQUE INDEX IF NOT EXISTS tester_tip_sandbox_ledger_one_active_attempt_uidx
  ON playtested_studios.tester_tip_sandbox_ledger (feedback_id, stripe_account_id)
  WHERE status IN ('pending','checkout_created');

CREATE INDEX IF NOT EXISTS tester_tip_sandbox_ledger_feedback_account_created_idx
  ON playtested_studios.tester_tip_sandbox_ledger (feedback_id, stripe_account_id, created_at DESC);

COMMIT;
