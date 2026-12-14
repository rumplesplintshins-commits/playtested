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
const flatFee = await readFile(\n  new URL("../supabase/migrations/20261214096400_tester_tip_flat_one_pound_platform_fee.sql", import.meta.url),\n  "utf8",\n);\nconst cases = await readFile(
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
  await db.exec(cases);
  const feeSource = await readFile(new URL("../lib/tester-tips/fees.ts", import.meta.url), "utf8");
  assert.match(feeSource, /"FR"/);
  assert.match(feeSource, /"DE"/);
  assert.doesNotMatch(feeSource, /"GB"\s*,/);
  assert.doesNotMatch(feeSource, /"DK"\s*,/);
  assert.doesNotMatch(feeSource, /"PL"\s*,/);
  assert.match(feeSource, /EURO_COUNTRY_CODES\.has\(countryCode\.trim\(\)\.toUpperCase\(\)\) \? 20 : 0/);
  console.log("Tester tip fee calculation tests passed.");
} finally {
  await db.close();
}
