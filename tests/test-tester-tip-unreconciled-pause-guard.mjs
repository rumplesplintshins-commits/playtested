import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const migration = await readFile(
  new URL("../supabase/migrations/20261216100000_tester_tip_unreconciled_pause_guard.sql", import.meta.url),
  "utf8",
);
const route = await readFile(
  new URL("../app/api/admin/tester-tipping/route.ts", import.meta.url),
  "utf8",
);
const db = new PGlite();
try {
  await db.exec(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE ROLE service_role;
    CREATE SCHEMA playtested_studios;
    CREATE TABLE playtested_studios.tester_tips (
      id uuid PRIMARY KEY,
      created_at timestamptz NOT NULL,
      status text NOT NULL,
      stripe_charge_id text,
      actual_processing_fee_pence integer,
      processing_fee_reconciliation_status text,
      processing_tester_refund_status text,
      processing_developer_refund_status text,
      processing_application_fee_offset_status text,
      stripe_connected_account_id text
    );
    CREATE TABLE playtested_studios.tester_stripe_accounts (
      tester_id uuid PRIMARY KEY,
      standard_merchant_stripe_account_id text
    );
    INSERT INTO playtested_studios.tester_stripe_accounts VALUES
      ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'acct_standard');
    INSERT INTO playtested_studios.tester_tips VALUES
      -- Legacy paid Express payment: successful historical payment, must not
      -- block onboarding/rollout of the new Standard account flow.
      ('11111111-1111-4111-8111-111111111111','2026-12-07T19:03:29Z','paid',NULL,NULL,'not_started','not_started','not_started','not_started','acct_legacy'),
      ('22222222-2222-4222-8222-222222222222','2026-12-08T19:03:29Z','paid','ch_reconciled',56,'reconciled','succeeded','not_required','not_required','acct_standard'),
      ('33333333-3333-4333-8333-333333333333','2026-12-09T19:03:29Z','pending',NULL,NULL,'not_started','not_started','not_started','not_started','acct_standard'),
      ('44444444-4444-4444-8444-444444444444','2026-12-10T19:03:29Z','paid','ch_null_state',56,NULL,NULL,NULL,NULL,'acct_standard'),
      ('55555555-5555-4555-8555-555555555555','2026-12-11T19:03:29Z','paid',NULL,NULL,'not_started','not_started','not_started','not_started','acct_standard');
  `);
  await db.exec(migration);
  await db.exec(migration);

  const result = await db.query("SELECT * FROM public.admin_list_unreconciled_tester_tips()");
  assert.equal(result.rows.length, 2,
    "only unreconciled completed tips attached to new Standard accounts block resuming tips");
  assert.equal(result.rows[0].tip_id, "44444444-4444-4444-8444-444444444444");
  assert.match(result.rows[0].reason, /Processing-fee reconciliation not complete/);
  assert.match(result.rows[0].reason, /Tester reimbursement not complete/);
  assert.equal(result.rows[1].tip_id, "55555555-5555-4555-8555-555555555555");
  assert.match(result.rows[1].reason, /Stripe charge ID missing/);
  assert.match(result.rows[1].reason, /Actual Stripe processing fee missing/);
  assert.match(result.rows[1].reason, /Tester reimbursement not complete/);
  assert.doesNotMatch(JSON.stringify(result.rows), /11111111-1111-4111-8111-111111111111/,
    "a historical Express payment must not block the new Standard account rollout");
  assert.equal(
    (await db.query("SELECT has_function_privilege('anon','public.admin_list_unreconciled_tester_tips()','EXECUTE') AS allowed")).rows[0].allowed,
    false,
  );
  assert.equal(
    (await db.query("SELECT has_function_privilege('authenticated','public.admin_list_unreconciled_tester_tips()','EXECUTE') AS allowed")).rows[0].allowed,
    false,
  );
  assert.equal(
    (await db.query("SELECT has_function_privilege('service_role','public.admin_list_unreconciled_tester_tips()','EXECUTE') AS allowed")).rows[0].allowed,
    true,
  );

  assert.match(route, /admin_list_unreconciled_tester_tips/);
  assert.match(route, /unreconciledTips\.length > 0/);
  assert.match(route, /Tipping remains paused/);
  const firstReconciliationCheck = route.indexOf("const unreconciledTips = await listUnreconciledTips(admin)");
  const stripeSessionRecovery = route.indexOf("const session = await stripeV1Get");
  const postRecoveryReconciliationCheck = route.indexOf("const newlyUnreconciledTips = await listUnreconciledTips(admin)");
  const unpauseWrite = route.indexOf("admin_set_tester_tipping_paused");
  assert.ok(firstReconciliationCheck >= 0 && stripeSessionRecovery > firstReconciliationCheck &&
    postRecoveryReconciliationCheck > stripeSessionRecovery && unpauseWrite > postRecoveryReconciliationCheck,
    "the admin route must re-check completed tips after recovering Stripe sessions and before clearing the pause");
  console.log("Unreconciled completed-tip pause guard migration and admin route checks passed.");
} finally {
  await db.close();
}
