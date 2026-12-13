import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const migration = await readFile(new URL(
  "../supabase/migrations/20261213160000_tester_tip_refund_ledger.sql", import.meta.url,
), "utf8");
const db = new PGlite();
try {
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE SCHEMA playtested_studios;
    CREATE TABLE playtested_studios.tester_tips(id uuid PRIMARY KEY);
  `);
  await db.exec(migration);
  const tip = "10000000-0000-4000-8000-000000000001";
  await db.query("INSERT INTO playtested_studios.tester_tips(id) VALUES($1)",[tip]);
  const record = (kind,id,parent,amount,status="succeeded",purpose=null) =>
    db.query(`SELECT public.tester_tip_record_refund_event($1,$2,$3,$4,$5,'gbp',$6,$7)`,
      [tip,kind,id,parent,amount,status,purpose]);

  await record("customer_charge","re_customer_1","ch_customer_1",500);
  await record("customer_charge","re_customer_1","ch_customer_1",500);
  await record("customer_charge","re_customer_2","ch_customer_1",300,"pending");
  await record("customer_charge","re_customer_2","ch_customer_1",300,"succeeded");
  await record("platform_application_fee","fr_fee_1","fee_parent_1",87,"succeeded","tester_tip_processing_fee_offset");

  const rows = (await db.query(`
    SELECT refund_kind,stripe_refund_id,amount_pence,refund_status,purpose
    FROM playtested_studios.tester_tip_refunds ORDER BY stripe_refund_id
  `)).rows;
  assert.equal(rows.length,3,"duplicate refund deliveries must not create duplicate ledger rows");
  assert.equal(rows.find(r=>r.stripe_refund_id==="re_customer_2").refund_status,"succeeded");
  assert.equal(rows.find(r=>r.stripe_refund_id==="fr_fee_1").refund_kind,"platform_application_fee");
  assert.equal(rows.find(r=>r.stripe_refund_id==="fr_fee_1").purpose,"tester_tip_processing_fee_offset");

  await assert.rejects(record("customer_charge","re_customer_1","ch_other",500),/conflicts/);
  await assert.rejects(record("customer_charge","re_invalid","ch_invalid",0),/Invalid tester-tip refund event/);
  const access = await db.query(`
    SELECT has_function_privilege('authenticated',
      'public.tester_tip_record_refund_event(uuid,text,text,text,integer,text,text,text)','EXECUTE') AS auth_allowed,
      has_function_privilege('service_role',
      'public.tester_tip_record_refund_event(uuid,text,text,text,integer,text,text,text)','EXECUTE') AS service_allowed
  `);
  assert.equal(access.rows[0].auth_allowed,false);
  assert.equal(access.rows[0].service_allowed,true);
  console.log("Tester-tip refund ledger migration tests passed.");
} finally {
  await db.close();
}
