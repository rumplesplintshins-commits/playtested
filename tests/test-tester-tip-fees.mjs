import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const foundation = await readFile(
  new URL("../supabase/migrations/20261125140000_tester_tips_stripe_foundation.sql", import.meta.url),
  "utf8",
);
const progressiveFees = await readFile(
  new URL("../supabase/migrations/20261214095600_tester_tip_progressive_minimum_fee.sql", import.meta.url),
  "utf8",
);
const flatOnePoundFee = await readFile(
  new URL("../supabase/migrations/20261214096500_tester_tip_flat_one_pound_fee.sql", import.meta.url),
  "utf8",
);
const scaledMarginFee = await readFile(
  new URL("../supabase/migrations/20261215175823_tester_tip_scaled_margin_schedule.sql", import.meta.url),
  "utf8",
);
const scaledMarginBasisPointsFix = await readFile(
  new URL("../supabase/migrations/20261215180203_tester_tip_scaled_margin_basis_points_fix.sql", import.meta.url),
  "utf8",
);
const restoredMarginSchedule = await readFile(
  new URL("../supabase/migrations/20261215231000_tester_tip_restore_progressive_margin_floor.sql", import.meta.url),
  "utf8",
);
const cases = await readFile(
  new URL("./test-tester-tip-fees.sql", import.meta.url),
  "utf8",
);
const db = new PGlite();

try {
  await db.exec(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE ROLE service_role;
    CREATE SCHEMA playtested_studios;
    CREATE TABLE public.profiles (id uuid PRIMARY KEY);
    CREATE TABLE public.community_playtests (id uuid PRIMARY KEY);
    CREATE TABLE public.community_game_tests (id uuid PRIMARY KEY);
  `);
  await db.exec(foundation);
  await db.exec(progressiveFees);
  await db.exec(flatOnePoundFee);
  await db.exec(scaledMarginFee);
  await db.exec(scaledMarginBasisPointsFix);
  await db.exec(restoredMarginSchedule);
  await db.exec(cases);

  const activeRules = await db.query(
    "SELECT rule_order,from_pence,to_pence,fee_type,fee_value FROM playtested_studios.tester_tip_fee_rules WHERE active ORDER BY rule_order",
  );
  assert.equal(activeRules.rows.length, 4);
  assert.deepEqual(activeRules.rows.map(row => Number(row.fee_value)), [150, 2000, 500, 1000]);
  assert.deepEqual(activeRules.rows.map(row => Number(row.from_pence)), [0, 1000, 1500, 2500]);
  assert.deepEqual(activeRules.rows.map(row => row.to_pence === null ? null : Number(row.to_pence)), [1000, 1500, 2500, null]);

  const feeSource = await readFile(new URL("../lib/tester-tips/fees.ts", import.meta.url), "utf8");
  assert.match(feeSource, /return 0;/,
    "processing and FX exposure must be covered by the country-specific allowance, not a separate retained surcharge");
  console.log("Tester tip £1.50–£3.50 progressive service-margin and £1.00 retained-floor tests passed.");
} finally {
  await db.close();
}
