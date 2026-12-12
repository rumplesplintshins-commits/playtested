import fs from "node:fs";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";

const db = new PGlite();
const user = "1281af8d-0681-4f06-8cfa-9b045b39e883";
const other = "82000000-0000-4000-8000-000000000002";
const id = n => \`82000000-0000-4000-8000-\${String(n).padStart(12,"0")}\`;
const one = async (sql,args=[]) => (await db.query(sql,args)).rows[0];

try {
  await db.exec(\`
    create role anon;
    create role authenticated;
    create schema auth;
    create schema playtested_studios;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
    create table public.community_playtests(
      id uuid primary key,
      developer_id uuid not null,
      status text not null,
      published_at timestamptz
    );
    create table public.community_game_tests(
      id uuid primary key,
      tester_id uuid not null,
      playtest_id uuid,
      status text not null,
      review_outcome text not null,
      reviewed_at timestamptz,
      submitted_at timestamptz,
      claimed_at timestamptz not null default now(),
      replacement_at timestamptz
    );
    create table playtested_studios.tester_tips(
      id uuid primary key,
      developer_id uuid not null,
      status text not null,
      paid_at timestamptz,
      refunded_amount_pence integer not null default 0,
      created_at timestamptz not null default now()
    );
    insert into auth.users values ('1281af8d-0681-4f06-8cfa-9b045b39e883'),('82000000-0000-4000-8000-000000000002');
  \`);

  const migration = fs.readFileSync("supabase/migrations/20261212090000_developer_reciprocity_unlocks.sql","utf8");
  await db.exec(migration);

  await db.exec("set test.uid='1281af8d-0681-4f06-8cfa-9b045b39e883'");
  let status = await one("select * from public.get_my_developer_reciprocity_status()");
  assert.equal(status.enabled,true);
  assert.equal(status.published_campaigns_since_activation,0);
  assert.equal(status.free_campaign_remaining,true);
  assert.equal(status.eligible_to_publish,true);

  await db.query("insert into public.community_playtests values($1,$2,'draft',null)",[id(1),user]);
  status = await one("select * from public.get_my_developer_reciprocity_status()");
  assert.equal(status.published_campaigns_since_activation,0);

  await db.query("update public.community_playtests set status='open',published_at=now() where id=$1",[id(1)]);
  status = await one("select * from public.get_my_developer_reciprocity_status()");
  assert.equal(status.published_campaigns_since_activation,1);
  assert.equal(status.free_campaign_remaining,false);
  assert.equal(status.eligible_to_publish,false);

  await assert.rejects(
    db.query("insert into public.community_playtests values($1,$2,'open',now())",[id(2),user]),
    /Your first campaign is free/
  );

  await db.query("insert into playtested_studios.tester_tips(id,developer_id,status,paid_at,refunded_amount_pence) values($1,$2,'paid',now(),0)",[id(101),user]);
  status = await one("select * from public.get_my_developer_reciprocity_status()");
  assert.equal(status.available_unlock_count,1);
  await db.query("insert into public.community_playtests values($1,$2,'open',now())",[id(2),user]);
  status = await one("select * from public.get_my_developer_reciprocity_status()");
  assert.equal(status.published_campaigns_since_activation,2);
  assert.equal(status.available_unlock_count,0);
  assert.equal(status.eligible_to_publish,false);

  await db.query("insert into public.community_playtests values($1,$2,'open',now())",[id(900),other]);
  await db.query("insert into public.community_game_tests(id,tester_id,playtest_id,status,review_outcome,reviewed_at) values($1,$2,$3,'reviewed','accepted',now())",[id(102),user,id(900)]);
  status = await one("select * from public.get_my_developer_reciprocity_status()");
  assert.equal(status.available_unlock_count,1);
  await db.query("insert into public.community_playtests values($1,$2,'open',now())",[id(3),user]);
  status = await one("select * from public.get_my_developer_reciprocity_status()");
  assert.equal(status.published_campaigns_since_activation,3);
  assert.equal(status.available_unlock_count,0);

  await db.query("insert into playtested_studios.tester_tips(id,developer_id,status,paid_at,refunded_amount_pence) values($1,$2,'paid',now(),500)",[id(103),user]);
  await db.query("insert into public.community_game_tests(id,tester_id,playtest_id,status,review_outcome,reviewed_at,replacement_at) values($1,$2,$3,'reviewed','accepted',now(),now())",[id(104),user,id(900)]);
  status = await one("select * from public.get_my_developer_reciprocity_status()");
  assert.equal(status.available_unlock_count,0);

  await db.query("update public.community_playtests set status='paused' where id=$1",[id(3)]);
  await db.query("update public.community_playtests set status='open' where id=$1",[id(3)]);
  status = await one("select * from public.get_my_developer_reciprocity_status()");
  assert.equal(status.published_campaigns_since_activation,3);

  await db.exec("set test.uid='82000000-0000-4000-8000-000000000002'");
  status = await one("select * from public.get_my_developer_reciprocity_status()");
  assert.equal(status.enabled,false);
  assert.equal(status.eligible_to_publish,true);
  await db.query("insert into public.community_playtests values($1,$2,'open',now())",[id(4),other]);

  await db.exec("set test.uid='1281af8d-0681-4f06-8cfa-9b045b39e883'");
  await db.query("insert into public.community_playtests values($1,$2,'draft',null)",[id(5),user]);
  await assert.rejects(
    db.query("update public.community_playtests set status='open',published_at=now() where id=$1",[id(5)]),
    /Your first campaign is free/
  );

  const ui = fs.readFileSync("app/components/StartPlaytest.tsx","utf8");
  assert.match(ui,/get_my_developer_reciprocity_status/);
  assert.match(ui,/reciprocityStatus\\?\\.enabled && !reciprocityStatus\\.eligible_to_publish/);
  assert.match(ui,/The £6\\.99 one-time unlock is coming soon/);

  console.log("Developer reciprocity: first free launch, paid tip unlock, accepted-test unlock, single-use credits, refund/replacement exclusions, drafts, draft publication, paused resume and non-allowlisted accounts PASS");
} finally {
  await db.close();
}
