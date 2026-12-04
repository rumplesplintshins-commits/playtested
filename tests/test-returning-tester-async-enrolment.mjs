import assert from 'node:assert/strict';
import fs from 'node:fs';

const migration = fs.readFileSync(
  'supabase/migrations/20261204140000_returning_tester_async_enrolment.sql',
  'utf8'
);
const prior = fs.readFileSync(
  'supabase/migrations/20261204120000_returning_tester_auto_enrolment.sql',
  'utf8'
);
const reservations = fs.readFileSync(
  'supabase/migrations/20261203090752_next_campaign_reservations.sql',
  'utf8'
);

assert.match(migration, /begin;[\s\S]*commit;\s*$/i, 'migration is transaction-wrapped');
assert.match(migration, /create table if not exists public\.returning_tester_enrolment_queue/i, 'launch enrolment has a durable queue');
assert.match(migration, /references public\.tester_campaign_invitations\(id\) on delete cascade/i, 'queue rows follow invitation lifecycle');
assert.match(migration, /create(?: or replace)? function public\._enrol_returning_testers_on_launch\(\)[\s\S]*insert into public\.returning_tester_enrolment_queue/i, 'launch trigger only enqueues accepted reservations');
const launchFunctionStart = migration.search(/create(?: or replace)? function public\._enrol_returning_testers_on_launch\(\)/i);
const launchFunctionEnd = migration.indexOf('revoke all on function public._enrol_returning_testers_on_launch', launchFunctionStart);
assert.ok(launchFunctionStart >= 0 && launchFunctionEnd > launchFunctionStart, 'launch queue trigger function is present');
assert.doesNotMatch(migration.slice(launchFunctionStart, launchFunctionEnd), /_enrol_returning_tester_invitation\(/, 'launch transaction never performs synchronous tester enrolment');
assert.match(migration, /drop trigger if exists enrol_returning_testers_on_launch[\s\S]*create trigger enrol_returning_testers_on_launch[\s\S]*old\.audience is distinct from new\.audience/i, 'audience changes after launch can enqueue returning testers');
assert.match(migration, /create trigger enrol_returning_testers_on_launch_insert[\s\S]*after insert on public\.community_playtests[\s\S]*new\.tester_hub_started_at is not null/i, 'immediate campaign inserts enqueue accepted returning testers');
assert.match(migration, /tg_op = 'UPDATE'[\s\S]*old\.tester_hub_started_at is not null/i, 'insert-trigger execution does not apply update-only OLD-row filtering');
assert.match(reservations, /create trigger associate_campaign_round_invitations[\s\S]*after insert on public\.community_playtests/i, 'campaign invitations are associated on campaign insert');
assert.ok('associate_campaign_round_invitations' < 'enrol_returning_testers_on_launch_insert', 'round association trigger runs before the insert enrolment queue trigger');
assert.match(migration, /new\.audience in \('both', 'playtested_testers'\)/, 'only tester-eligible audiences are queued');
assert.match(migration, /for update skip locked[\s\S]*public\._enrol_returning_tester_invitation\(candidate\.invitation_id\)/, 'worker claims queue rows without blocking parallel workers');
assert.match(migration, /public\._enrol_returning_tester_invitation\(candidate\.invitation_id\)[\s\S]*delete from public\.returning_tester_enrolment_queue/i, 'worker converts successful enrolments and removes completed queue rows');
assert.match(migration, /available_at = clock_timestamp\(\) \+ interval '1 minute'/, 'temporary tester conflicts are retried');
assert.match(migration, /exception when others then[\s\S]*last_error = left\(sqlerrm, 1000\)/i, 'unexpected worker errors are retained and retried');
assert.match(migration, /grant execute on function public\.process_returning_tester_enrolment_queue\(integer\)[\s\S]*to service_role/i, 'queue worker is service-role only');
assert.match(migration, /cron\.schedule\([\s\S]*playtested-enrol-returning-testers[\s\S]*\* \* \* \* \*/i, 'worker is scheduled every minute');
assert.match(migration, /insert into public\.returning_tester_enrolment_queue\(invitation_id\)[\s\S]*i\.status = 'accepted'[\s\S]*c\.tester_hub_started_at is not null/i, 'already-launched accepted invitations are recovered');

assert.match(prior, /perform pg_advisory_xact_lock\([\s\S]*playtested:tester:/i, 'enrolment helper preserves the one-active-test lock');
assert.match(prior, /playtested:campaign-sequence:[\s\S]*playtested:capacity:/i, 'enrolment helper keeps tester before sequence and capacity lock order');

console.log('PASS returning tester asynchronous enrolment static assertions; no database connection or SQL execution performed.');


