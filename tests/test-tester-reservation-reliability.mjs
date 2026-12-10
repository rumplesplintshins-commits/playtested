import fs from "node:fs";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";

const db = new PGlite();
const id = n => `82000000-0000-4000-8000-${String(n).padStart(12,"0")}`;
const one = async (sql,args=[]) => (await db.query(sql,args)).rows[0];
const count = async (where,args=[]) => (await one("select count(*)::int n from public.notifications where "+where,args)).n;

try {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema auth;
    create function auth.uid() returns uuid language sql as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
    create table public.profiles(id uuid primary key,roles text[] not null default array['tester']);
    create table public.community_playtests(id uuid primary key,title text not null,status text not null default 'open',submission_id uuid,approved_game_id uuid);
    create table public.community_game_tests(
      id uuid primary key,
      tester_id uuid not null,
      playtest_id uuid,
      submission_id uuid,
      legacy_submission_id uuid,
      status text not null,
      submitted_at timestamptz,
      reservation_started_at timestamptz,
      reservation_expires_at timestamptz,
      reservation_round integer not null default 1
    );
    create table public.notifications(
      id bigint generated always as identity primary key,
      recipient_id uuid not null,
      kind text not null,
      title text not null,
      message text not null,
      href text,
      entity_type text,
      entity_id uuid,
      dedupe_key text,
      created_at timestamptz not null default clock_timestamp(),
      constraint notifications_kind_check check(kind in ('existing_kind')),
      unique(recipient_id,dedupe_key)
    );
    create table public.notification_delivery_keys(
      recipient_id uuid not null,
      dedupe_key text not null,
      primary key(recipient_id,dedupe_key)
    );
    create function public._create_notification(
      p_recipient uuid,p_kind text,p_title text,p_message text,
      p_href text default null,p_entity_type text default null,
      p_entity_id uuid default null,p_dedupe_key text default null
    ) returns bigint language plpgsql security definer set search_path='' as $$
    declare v_id bigint;
    begin
      if p_kind <> 'tester_reservation_update' then
        raise exception 'Unsupported notification type.';
      end if;
      insert into public.notifications(recipient_id,kind,title,message,href,entity_type,entity_id,dedupe_key)
      values(p_recipient,p_kind,p_title,p_message,p_href,p_entity_type,p_entity_id,p_dedupe_key)
      on conflict do nothing returning id into v_id;
      if v_id is null and p_dedupe_key is not null then
        select id into v_id from public.notifications where recipient_id=p_recipient and dedupe_key=p_dedupe_key;
      end if;
      return v_id;
    end;
    $$;
    insert into profiles(id) values('82000000-0000-4000-8000-000000000001'),('82000000-0000-4000-8000-000000000002'),('82000000-0000-4000-8000-000000000003'),('82000000-0000-4000-8000-000000000004'),('82000000-0000-4000-8000-000000000005');
    insert into community_playtests(id,title,status,submission_id) values
      ('82000000-0000-4000-8000-000000000101','Reminder fixture','open',null),
      ('82000000-0000-4000-8000-000000000102','Missed fixture','open',null),
      ('82000000-0000-4000-8000-000000000103','Cancelled fixture','closed','82000000-0000-4000-8000-000000001103');
    -- These already-expired reservations predate activation and are grandfathered.
    insert into community_game_tests(id,tester_id,playtest_id,status,reservation_expires_at,reservation_round) values
      ('82000000-0000-4000-8000-000000000210','82000000-0000-4000-8000-000000000005','82000000-0000-4000-8000-000000000101','claimed',clock_timestamp()-interval '48 hours',1),
      ('82000000-0000-4000-8000-000000000211','82000000-0000-4000-8000-000000000005','82000000-0000-4000-8000-000000000101','claimed',clock_timestamp()-interval '36 hours',1);
  `);

  const availabilityUi = fs.readFileSync("app/components/AvailabilityPreference.tsx","utf8");
  assert.match(availabilityUi,/Notify me when a place opens/,"Keep the useful availability action");
  assert.doesNotMatch(availabilityUi,/All places taken|Finish or release your current reservation|Optional bell alerts only|Requests expire after 30 days/,"Avoid repeating reservation explanations inside the game card");

  const migrationPath = "supabase/migrations/20261210010000_tester_reservation_reliability.sql";
  const migration = fs.readFileSync(migrationPath,"utf8");
  const notificationHelperMigration = fs.readFileSync("supabase/migrations/20261210011000_allow_tester_reservation_update_notifications.sql","utf8");
  assert.match(notificationHelperMigration,/create or replace function public\._create_notification/,"The shared notification helper is updated");
  assert.match(notificationHelperMigration,/'tester_reservation_update'/,"The helper explicitly permits reservation notifications");
  const schedulerStart = migration.indexOf("-- Reservations are 48 hours; run every five minutes");
  assert(schedulerStart > 0,"Migration includes the recurring reservation processor schedule");
  assert.match(migration,/cron\.schedule\([\s\S]*?'\*\/5 \* \* \* \*'/,"Reservation processor is scheduled every five minutes");
  await db.exec(migration.slice(0,schedulerStart)+"notify pgrst,'reload schema';commit;");
  // Move the fixture cutover ten minutes into the past. This leaves the two
  // seeded historical expiries grandfathered while allowing subsequent
  // expired-deadline fixtures to represent genuine post-activation misses.
  await db.query("update tester_reservation_reliability_config set activated_at=clock_timestamp()-interval '10 minutes' where singleton");

  const insertClaim = async (testId,testerId,campaignId,expiry) => db.query(
    "insert into community_game_tests(id,tester_id,playtest_id,status,reservation_started_at,reservation_expires_at,reservation_round) values($1,$2,$3,'claimed',clock_timestamp(),$4,1)",
    [testId,testerId,campaignId,expiry]
  );

  await insertClaim(id(201),id(1),id(101),new Date(Date.now()+23*3600000).toISOString());
  await db.query("select public.process_tester_reservation_reliability()");
  assert.equal(await one("select count(*)::int n from tester_reservation_events where tester_id=$1 and event_kind='expired'",[id(5)]).then(x=>x.n),0,"Pre-activation expiries never count as missed reservations");
  assert.equal(await one("select count(*)::int n from tester_reservation_events where tester_id=$1 and event_kind='expired_before_activation'",[id(5)]).then(x=>x.n),2,"Pre-activation expiries are marked processed exactly once");
  assert.equal(await count("recipient_id=$1",[id(5)]),0,"Pre-activation expiries do not send warnings");
  await db.query("update community_game_tests set reservation_round=2, reservation_started_at=clock_timestamp(), reservation_expires_at=clock_timestamp()+interval '48 hours' where id=$1",[id(211)]);
  assert.equal(await one("select count(*)::int n from tester_reservation_events where test_id=$1 and reservation_round=1 and event_kind='expired'",[id(211)]).then(x=>x.n),0,"Reclaiming a pre-activation expiry creates no strike");
  assert.equal(await one("select count(*)::int n from tester_reservation_events where tester_id=$1 and event_kind='expired'",[id(5)]).then(x=>x.n),0,"Grandfathered misses remain excluded after reclaim");
  await db.query("select public.process_tester_reservation_reliability()");
  assert.equal(await count("recipient_id=$1",[id(1)]),1,"A 24-hour reminder is delivered");
  await db.query("select public.process_tester_reservation_reliability()");
  assert.equal(await count("recipient_id=$1",[id(1)]),1,"Repeated processing does not duplicate the reminder");

  // Reclaiming an expired reservation before the periodic worker runs must
  // record the old round before its deadline is overwritten.
  await insertClaim(id(209),id(5),id(101),new Date(Date.now()+3600000).toISOString());
  await db.query("update community_game_tests set reservation_expires_at=clock_timestamp()-interval '1 minute' where id=$1",[id(209)]);
  await db.query("update community_game_tests set status='claimed', reservation_round=2, reservation_expires_at=clock_timestamp()+interval '48 hours' where id=$1",[id(209)]);
  assert.equal(await one("select count(*)::int n from tester_reservation_events where test_id=$1 and reservation_round=1 and event_kind='expired'",[id(209)]).then(x=>x.n),1,"Reclaim records the missed prior reservation round");
  assert.equal(await one("select count(*)::int n from tester_reservation_events where tester_id=$1 and event_kind='expired'",[id(5)]).then(x=>x.n),1,"Only the new post-activation miss counts after grandfathering");

  await db.query("update community_game_tests set reservation_expires_at=clock_timestamp()+interval '5 hours' where id=$1",[id(201)]);
  await db.query("select public.process_tester_reservation_reliability()");
  assert.equal(await count("recipient_id=$1",[id(1)]),2,"A separate 6-hour reminder is delivered");
  await db.query("select public.process_tester_reservation_reliability()");
  assert.equal(await count("recipient_id=$1",[id(1)]),2,"The 6-hour reminder is idempotent");

  await insertClaim(id(202),id(2),id(102),new Date(Date.now()-60000).toISOString());
  await db.query("select public.process_tester_reservation_reliability()");
  assert.equal(await one("select count(*)::int n from tester_reservation_events where tester_id=$1 and event_kind='expired'",[id(2)]).then(x=>x.n),1);
  assert.equal(await count("recipient_id=$1 and title='Playtest reservation expired'",[id(2)]),1,"The first expiry sends a warning");
  assert((await one("select message from notifications where recipient_id=$1",[id(2)])).message.includes("second missed reservation"),"First warning explains the repeat policy");

  // Reclaim the same game: its row ID stays stable and the reservation round increments.
  await db.query("update community_game_tests set reservation_expires_at=clock_timestamp()+interval '48 hours', reservation_round=2 where id=$1",[id(202)]);
  await db.query("update community_game_tests set reservation_expires_at=clock_timestamp()-interval '30 seconds' where id=$1",[id(202)]);
  await db.query("select public.process_tester_reservation_reliability()");
  assert.equal(await one("select count(*)::int n from tester_reservation_events where test_id=$1 and event_kind='expired'",[id(202)]).then(x=>x.n),2,"Each reclaimed reservation round is counted once");
  const suspension = await one("select suspended_until from tester_reservation_suspensions where tester_id=$1",[id(2)]);
  assert(suspension,"The second missed reservation creates a suspension");
  const remaining = Date.parse(suspension.suspended_until)-Date.now();
  assert(remaining>71*3600000&&remaining<=72*3600000,"The suspension lasts 72 hours from the second expiry");
  assert.equal(await count("recipient_id=$1 and title='Playtest claims paused for 72 hours'",[id(2)]),1);

  await db.exec("set test.uid='"+id(2)+"'");
  const status = await one("select public.get_my_reservation_reliability() data");
  assert.equal(status.data.missed_reservations_30d,2);
  assert(status.data.suspended_until);

  await assert.rejects(
    insertClaim(id(204),id(2),id(101),new Date(Date.now()+48*3600000).toISOString()),
    /New playtest claims are paused/
  );

  // Existing work can still move to in-progress while claims are paused.
  await insertClaim(id(207),id(4),id(101),new Date(Date.now()+24*3600000).toISOString());
  await db.query("insert into tester_reservation_suspensions(tester_id,suspended_until,last_missed_at) values($1,clock_timestamp()+interval '1 hour',clock_timestamp())",[id(4)]);
  await db.query("update community_game_tests set status='in_progress' where id=$1",[id(207)]);
  assert.equal((await one("select status from community_game_tests where id=$1",[id(207)])).status,"in_progress");

  // An early voluntary release does not create a missed-reservation event.
  await insertClaim(id(205),id(3),id(101),new Date(Date.now()+24*3600000).toISOString());
  await db.query("delete from community_game_tests where id=$1",[id(205)]);
  assert.equal(await one("select count(*)::int n from tester_reservation_events where test_id=$1 and event_kind='expired'",[id(205)]).then(x=>x.n),0);

  // Releasing after expiry still records a miss if the five-minute processor
  // has not reached the reservation yet.
  await insertClaim(id(206),id(3),id(101),new Date(Date.now()+3600000).toISOString());
  await db.query("update community_game_tests set reservation_expires_at=clock_timestamp()-interval '1 second' where id=$1",[id(206)]);
  await db.query("delete from community_game_tests where id=$1",[id(206)]);
  assert.equal(await one("select count(*)::int n from tester_reservation_events where test_id=$1 and event_kind='expired'",[id(206)]).then(x=>x.n),1);

  // A developer-closed campaign never creates a tester strike, even when its
  // stale active row is cleaned up after the deadline.
  await db.query(
    "insert into community_game_tests(id,tester_id,playtest_id,submission_id,status,reservation_expires_at,reservation_round) values($1,$2,null,$3,'claimed',clock_timestamp()-interval '1 minute',1)",
    [id(208),id(3),id(1103)]
  );
  await db.query("select public.process_tester_reservation_reliability()");
  await db.query("delete from community_game_tests where id=$1",[id(208)]);
  assert.equal(await one("select count(*)::int n from tester_reservation_events where test_id=$1 and event_kind='expired'",[id(208)]).then(x=>x.n),0,"Developer cancellations are not tester strikes");

  const kinds = (await db.query("select distinct kind from notifications order by kind")).rows.map(x=>x.kind);
  assert.deepEqual(kinds,["tester_reservation_update"]);
  assert.equal(await one("select has_function_privilege('authenticated','process_tester_reservation_reliability()','execute') ok").then(x=>x.ok),false);
  console.log("PASS tester reservation reliability: unique 24h/6h reminders, one expiry warning, second miss in 30 days triggers 72h pause, claim blocked server-side, active work remains available, voluntary release is not a strike, expired release is recorded, and processor access is restricted.");
} catch (error) {
  console.error(error.message,error.where || "");
  process.exitCode=1;
} finally {
  await db.close();
}
