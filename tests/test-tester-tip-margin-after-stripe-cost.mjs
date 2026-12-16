import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const migration = await readFile(new URL(
  "../supabase/migrations/20261216110000_tester_tip_margin_after_stripe_cost.sql",
  import.meta.url,
), "utf8");
const db = new PGlite();
try {
  await db.exec(`
    CREATE SCHEMA playtested_studios;
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE ROLE service_role;
    CREATE TABLE playtested_studios.tester_tip_fee_rules (
      id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
      rule_order smallint NOT NULL,
      from_pence integer NOT NULL,
      to_pence integer,
      fee_type text NOT NULL,
      fee_value integer NOT NULL,
      active boolean NOT NULL,
      description text NOT NULL
    );
    INSERT INTO playtested_studios.tester_tip_fee_rules
      (rule_order,from_pence,to_pence,fee_type,fee_value,active,description)
    VALUES
      (1,0,500,'fixed',100,true,'old fixed fee'),
      (2,500,1000,'percentage',200,true,'old middle band'),
      (3,1000,NULL,'percentage',600,true,'old upper band');
  `);
  await db.exec(migration);
  const { rows } = await db.query(`
    SELECT playtested_studios.calculate_tester_tip_fee_pence(500) AS fee_5,
           playtested_studios.calculate_tester_tip_fee_pence(1000) AS fee_10,
           playtested_studios.calculate_tester_tip_fee_pence(1500) AS fee_15,
           playtested_studios.calculate_tester_tip_fee_pence(3000) AS fee_30
  `);
  assert.deepEqual(
    [Number(rows[0].fee_5),Number(rows[0].fee_10),Number(rows[0].fee_15),Number(rows[0].fee_30)],
    [140,150,170,230],
    "fee schedule should be £1.40 at £5, £1.50 at £10, £1.70 at £15 and £2.30 at £30",
  );
  const { rows: active } = await db.query(`
    SELECT rule_order,fee_value FROM playtested_studios.tester_tip_fee_rules
    WHERE active ORDER BY rule_order
  `);
  assert.deepEqual(active.map(row=>Number(row.fee_value)),[140,200,400]);
  await assert.rejects(
    db.query("SELECT playtested_studios.calculate_tester_tip_fee_pence(299)"),
    /between £3 and £30/i,
  );
  console.log("PASS tester-tip margin after Stripe cost schedule.");
} finally {
  await db.close();
}
