import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const migration = await readFile(new URL(
  "../supabase/migrations/20261216004000_tester_tip_minimum_retained_margin_1gbp.sql",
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
      description text NOT NULL,
      active boolean NOT NULL
    );
    INSERT INTO playtested_studios.tester_tip_fee_rules
      (rule_order,from_pence,to_pence,fee_type,fee_value,description,active)
    VALUES
      (-3,1000,NULL,'percentage',600,'older archived rule',false),
      (-2,500,1000,'percentage',200,'older archived rule',false),
      (-1,0,500,'fixed',80,'older archived rule',false),
      (30001,0,500,'fixed',90,'previous archived rule',false),
      (30002,500,1000,'percentage',200,'previous archived rule',false),
      (30003,1000,NULL,'percentage',600,'previous archived rule',false),
      (1,0,500,'fixed',80,'current active rule',true),
      (2,500,1000,'percentage',200,'current active rule',true),
      (3,1000,NULL,'percentage',600,'current active rule',true);
  `);
  await db.exec(migration);
  const rows = await db.query(`
    SELECT rule_order,from_pence,to_pence,fee_type,fee_value,active
    FROM playtested_studios.tester_tip_fee_rules
    ORDER BY rule_order
  `);
  assert.ok(rows.rows.every(row => Number(row.rule_order) >= -32768 && Number(row.rule_order) <= 32767),
    "all archived and active rule_order values must fit production SMALLINT");
  const active = rows.rows.filter(row => row.active);
  assert.equal(active.length, 3);
  assert.deepEqual(active.map(row => Number(row.fee_value)), [100,200,600]);
  assert.ok(rows.rows.filter(row => !row.active).length >= 6,
    "existing fee-rule history must be retained");
  console.log("PASS £1 retained-margin migration: production SMALLINT rule history is archived without overflow.");
} finally {
  await db.close();
}
