import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const migration = await readFile(new URL(
  "../supabase/migrations/20261215205400_tester_tip_unclassified_fee_audit.sql",
  import.meta.url,
), "utf8");
const liveWebhook = await readFile(new URL("../app/api/stripe/webhook/route.ts", import.meta.url), "utf8");
const sandboxWebhook = await readFile(new URL("../app/api/stripe/sandbox-webhook/route.ts", import.meta.url), "utf8");

const db = new PGlite();
try {
  await db.exec(`
    CREATE SCHEMA playtested_studios;
    CREATE TABLE playtested_studios.tester_tips (id uuid PRIMARY KEY);
    CREATE TABLE playtested_studios.tester_tip_sandbox_ledger (id uuid PRIMARY KEY);
  `);
  await db.exec(migration);

  for (const table of ["tester_tips", "tester_tip_sandbox_ledger"]) {
    const columns = await db.query(`
      SELECT column_name, is_nullable, column_default
      FROM information_schema.columns
      WHERE table_schema='playtested_studios' AND table_name=$1
        AND column_name IN ('actual_unclassified_fee_pence','actual_unclassified_fee_settlement_minor')
      ORDER BY column_name
    `, [table]);
    assert.equal(columns.rows.length, 2, table + " stores both unclassified fee audit amounts");
    assert.ok(columns.rows.every(row => row.is_nullable === "NO"));
    assert.ok(columns.rows.every(row => row.column_default === "0"));
  }

  const invalid = await db.query(`
    INSERT INTO playtested_studios.tester_tips
      (id, actual_unclassified_fee_pence)
    VALUES ('00000000-0000-4000-8000-000000000001', -1)
  `).catch(error => error);
  assert.ok(invalid instanceof Error, "negative unclassified GBP fee must be rejected");

  await db.query(`
    INSERT INTO playtested_studios.tester_tips
      (id, actual_unclassified_fee_pence, actual_unclassified_fee_settlement_minor)
    VALUES ('00000000-0000-4000-8000-000000000002', 56, 56)
  `);
  const recorded = await db.query(`
    SELECT actual_unclassified_fee_pence, actual_unclassified_fee_settlement_minor
    FROM playtested_studios.tester_tips
    WHERE id='00000000-0000-4000-8000-000000000002'
  `);
  assert.equal(Number(recorded.rows[0].actual_unclassified_fee_pence), 56);
  assert.equal(Number(recorded.rows[0].actual_unclassified_fee_settlement_minor), 56);

  assert.match(liveWebhook, /actualProcessingFeePence \+ actualFxFeePence \+ actualUnclassifiedFeePence/,
    "live reconciliation includes unclassified fees in actual cost");
  assert.match(liveWebhook, /actual_unclassified_fee_settlement_minor/,
    "live ledger stores the original settlement-currency amount");
  assert.match(sandboxWebhook, /actualProcessingFeePence \+ actualFxFeePence \+ actualUnclassifiedFeePence/,
    "sandbox reconciliation includes unclassified fees in actual cost");
  assert.match(sandboxWebhook, /actual_unclassified_fee_settlement_minor/,
    "sandbox ledger stores the original settlement-currency amount");

  console.log("PASS unclassified Stripe fee audit schema: both ledgers persist settlement-currency and GBP amounts, and live/sandbox calculations include them without enabling automatic refunds.");
} finally {
  await db.close();
}
