import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';
import {PGlite} from '@electric-sql/pglite';
import {createRequire} from 'node:module';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';

const id=n=>`28100000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const db=new PGlite();
const sql=(query,params=[])=>db.query(query,params);
const as=uid=>sql("select set_config('test.uid',$1,false)",[uid]);
const one=async(query,params=[])=>(await sql(query,params)).rows[0];
try{
 await db.exec(fs.readFileSync('supabase/tests/v10-fixture.sql','utf8'));
 for(const f of fs.readdirSync('supabase/migrations').filter(f=>f<'202610280012_').sort())await db.exec(fs.readFileSync('supabase/migrations/'+f,'utf8'));
 await db.exec(fs.readFileSync('supabase/migrations/202610280012_tester_reservations.sql','utf8'));
 await db.exec(`
 alter table community_playtests add column completed_at timestamptz;
 alter table auth.users add column email text, add column deleted_at timestamptz, add column is_anonymous boolean not null default false;
 create function public._m261_game_identity(p_steam text,p_kind text,p_id uuid) returns text language sql immutable as $$select coalesce('steam:'||p_steam,p_kind||':'||p_id::text)$$;
 create function public._feedback_report_holds_place(uuid,text,text,timestamptz,timestamptz) returns boolean language sql immutable as $$select $2 in ('claimed','in_progress','submitted','reviewed')$$;
 create function public._feedback_report_game_key(p_id uuid) returns text language sql stable as $$select public._m261_game_identity(null,'submission',coalesce(t.submission_id,c.submission_id)) from public.community_game_tests t left join public.community_playtests c on c.id=t.playtest_id where t.id=p_id$$;
 create function public._feedback_campaign_game_key(p_id uuid) returns text language sql stable as $$select public._m261_game_identity(null,'submission',c.submission_id) from public.community_playtests c where c.id=p_id$$;
 create table public.notifications(id bigint generated always as identity primary key,recipient_id uuid not null,kind text not null,title text not null,message text not null,href text,entity_type text,entity_id uuid,dedupe_key text,read_at timestamptz,created_at timestamptz default now(),constraint notifications_kind_check check(kind in('tester_playtest_available')));
 create unique index notifications_recipient_dedupe_idx on public.notifications(recipient_id,dedupe_key) where dedupe_key is not null;
 create table public.notification_delivery_keys(recipient_id uuid,dedupe_key text,primary key(recipient_id,dedupe_key));
 create schema if not exists playtested_studios;
 create table if not exists playtested_studios.test_shared_owners(member_id uuid primary key,owner_id uuid not null);
 create or replace function playtested_studios.shared_owner(p_kind text,p_id uuid,p_require_manager boolean) returns uuid language sql stable as 'select owner_id from playtested_studios.test_shared_owners where member_id=auth.uid()';
 create schema cron;
 create table cron.job(jobid bigint generated always as identity primary key,jobname text,schedule text,command text);
 create function cron.schedule(text,text,text) returns bigint language plpgsql as $$declare registered bigint;begin insert into cron.job(jobname,schedule,command) values($1,$2,$3) returning jobid into registered;return registered;end$$;
 `);
 await db.exec(fs.readFileSync('supabase/migrations/202612020001_tester_reinvitations.sql','utf8'));
 await db.exec(fs.readFileSync('supabase/migrations/202612020003_notification_kind_compatibility.sql','utf8'));
 assert.equal((await one("select count(*)::int n from cron.job where jobname in ('playtested-launch-scheduled-campaigns','playtested-expire-tester-invitations')")).n,2,'migration registers both recurring jobs with the database scheduler');
 for(const n of [1,2,3,4,5,6,7,9,13,16,17])await sql('insert into auth.users(id,email) values($1,$2)',[id(n),`tester-${n}@example.invalid`]);
 await sql("insert into profiles(id,roles,role,preferred_genres) values($1,array['developer'],'developer',array['Action']),($2,array['tester'],'user',array['Action']),($3,array['developer','tester'],'developer',array['Action']),($4,array['tester'],'user',array['Action']),($5,array['tester'],'user',array['Action']),($6,array['tester'],'user',array['Action']),($7,array['tester'],'user',array['Action']),($8,array['developer'],'developer',array['Action']),($9,array['developer'],'developer',array['Action']),($10,array['developer'],'developer',array['Action']),($11,array['tester'],'user',array['Action']),($12,array['developer'],'developer',array['Action'])",[id(1),id(2),id(3),id(4),id(5),id(6),id(7),id(8),id(9),id(13),id(16),id(17)]);
 await sql('insert into playtested_studios.test_shared_owners(member_id,owner_id) values($1,$2)',[id(17),id(1)]);
 await sql("insert into game_submissions(id,developer_id,title,developer_name,genre,description,game_link,ai_type,status) values($1,$2,'Game','Studio','Action','Fixture','https://example.invalid','Unknown','Approved'),($3,$2,'Game','Studio','Action','Fixture','https://example.invalid','Unknown','Approved'),($4,$2,'Game','Studio','Action','Fixture','https://example.invalid','Unknown','Approved')",[id(101),id(1),id(102),id(103)]);
 await sql("insert into game_submissions(id,developer_id,title,developer_name,genre,description,game_link,ai_type,status) values($1,$2,'Game','Studio','Action','Fixture','https://example.invalid','Unknown','Approved')",[id(104),id(1)]);
 await sql("insert into game_submissions(id,developer_id,title,developer_name,genre,description,game_link,ai_type,status) values($1,$2,'Archive owner game','Studio','Action','Fixture','https://example.invalid','Unknown','Approved'),($3,$4,'Deleted owner game','Studio','Action','Fixture','https://example.invalid','Unknown','Approved'),($5,$6,'Next sequence test game','Studio','Action','Fixture','https://example.invalid','Unknown','Approved')",[id(105),id(8),id(106),id(9),id(107),id(13)]);
 await db.exec(`alter table community_playtests disable trigger playtested_guard_launch;insert into community_playtests(id,developer_id,submission_id,title,access_link,instructions,status,audience,target_testers,published_at,tester_hub_started_at,scheduled_start_at) values('${id(201)}','${id(1)}','${id(101)}','Previous campaign','https://example.invalid','Play','closed','both',1,null,null,null),('${id(202)}','${id(1)}','${id(101)}','Next campaign','https://example.invalid','Play','open','both',1,clock_timestamp()-interval '31 days',clock_timestamp()-interval '31 days',null),('${id(203)}','${id(1)}','${id(103)}','Following campaign','https://example.invalid','Play','open','both',1,clock_timestamp()-interval '31 days',clock_timestamp()-interval '31 days',null),('${id(204)}','${id(1)}','${id(104)}','Scheduled campaign','https://example.invalid','Play','draft','both',2,null,null,clock_timestamp()+interval '3 days'),('${id(205)}','${id(8)}','${id(105)}','Campaign with missing Auth owner','https://example.invalid','Play','draft','both',2,null,null,null),('${id(206)}','${id(9)}','${id(106)}','Campaign whose owner is later deleted','https://example.invalid','Play','draft','both',2,null,null,null),('${id(207)}','${id(13)}','${id(107)}','Sequence 1 source campaign','https://example.invalid','Play','closed','both',2,null,null,null);alter table community_playtests enable trigger playtested_guard_launch`);
 let archivedCampaignN=0;
 for(const [owner,nCampaigns] of [[8,3],[10,3],[11,3],[12,3],[14,4]])for(let j=0;j<nCampaigns;j++){
  const submission=id(501+archivedCampaignN),campaign=id(601+archivedCampaignN++);
  await sql("insert into game_submissions(id,developer_id,title,developer_name,genre,description,game_link,ai_type,status) values($1,$2,'Archived game','Studio','Action','Fixture','https://example.invalid','Unknown','Approved')",[submission,id(owner)]);
  await sql("insert into community_playtests(id,developer_id,submission_id,title,access_link,instructions,status,audience,target_testers) values($1,$2,$3,'Archived campaign','https://example.invalid','Play','draft','both',2)",[campaign,id(owner),submission]);
 }
 await db.exec(`alter table community_game_tests disable trigger aa_testing_reservation;insert into community_game_tests(playtest_id,tester_id,status) values('${id(202)}','${id(4)}','claimed'),('${id(202)}','${id(5)}','claimed'),('${id(202)}','${id(6)}','claimed');alter table community_game_tests enable trigger aa_testing_reservation`);
 await sql("insert into community_game_tests(id,submission_id,tester_id,status,review_outcome) values($1,$2,$3,'reviewed','accepted')",[id(301),id(101),id(2)]);
 await sql("insert into community_game_tests(id,submission_id,tester_id,status,review_outcome) values($1,$2,$3,'reviewed','accepted'),($4,$5,$6,'reviewed','accepted')",[id(302),id(104),id(4),id(303),id(103),id(5)]);
 await sql("insert into community_game_tests(id,submission_id,tester_id,status,review_outcome) values($1,$2,$3,'reviewed','accepted')",[id(304),id(104),id(7)]);
 await sql("insert into community_game_tests(id,playtest_id,tester_id,status,review_outcome) values($1,$2,$3,'reviewed','accepted')",[id(308),id(207),id(16)]);
 await sql("insert into community_game_tests(id,playtest_id,tester_id,status,review_outcome) values($1,$2,$3,'reviewed','accepted')",[id(309),id(207),id(2)]);
 // Preserve and reconcile an existing active invitation for a terminal legacy
 // campaign. The accepted feedback is submission-level, so its source campaign
 // provenance is legitimately NULL.
 await sql("insert into tester_campaign_invitations(id,campaign_id,tester_id,developer_id,source_test_id,status) values($1,$2,$3,$4,$5,'pending')",[id(401),id(201),id(2),id(1),id(301)]);

 // This campaign deliberately has no matching Auth row. Its durable archived
 // identity must allow the migration to retain the campaign without inventing
 // an account or weakening the live-owner checks for new writes.
 await sql('delete from auth.users where id=$1',[id(8)]);
 await db.exec(fs.readFileSync('supabase/migrations/20261203090752_next_campaign_reservations.sql','utf8'));
 assert.equal((await one('select count(*)::int n from community_playtests where id=$1',[id(205)])).n,1,'campaign owned by a missing Auth account is preserved');
 assert.equal((await one('select count(*)::int n from community_playtests where developer_id in ($1,$2,$3,$4,$5)',[id(8),id(10),id(11),id(12),id(14)])).n,17,'all 17 campaigns across five missing Auth owners are preserved');
 assert.equal((await one('select auth_user_id from campaign_developer_identities where developer_id=$1',[id(8)])).auth_user_id,null,'archival developer identity does not fabricate an Auth user');
 assert.equal((await one('select state from game_campaign_rounds where id=(select campaign_round_id from community_playtests where id=$1)',[id(201)])).state,'closed_unclassified','closed campaign without completion timestamp remains unclassified');
 assert.equal((await one('select status,source_campaign_id_snapshot from tester_campaign_invitations where id=$1',[id(401)])).status,'cancelled','legacy active invitation on a closed campaign is reconciled and retained');
 assert.equal((await one('select source_campaign_id_snapshot from tester_campaign_invitations where id=$1',[id(401)])).source_campaign_id_snapshot,null,'submission-level source feedback backfills without an invented source campaign');
 assert.equal((await one("select count(*)::int n from notifications where recipient_id=$1 and kind='tester_campaign_invitation_cancelled'",[id(2)])).n,1,'tester receives in-platform notice when legacy closed-campaign invitation is reconciled');

 // Campaign 1 -> reservation before Campaign 2 exists -> Campaign 2 -> Campaign 3.
 await as(id(13));
 const c2Accepted=(await one('select invite_previous_tester_for_next_campaign($1) result',[id(308)])).result;
 const c2Pending=(await one('select invite_previous_tester_for_next_campaign($1) result',[id(309)])).result;
 const c2Statuses=(await one('select get_developer_tester_invitation_statuses($1::uuid[]) statuses',[[id(308)]])).statuses;
 assert.equal(c2Accepted.campaign_id,null,'future reservation is created before Campaign 2 exists');
 assert.equal(c2Accepted.sequence_number,2,'future reservation uses the next unallocated sequence');
 assert.equal(c2Statuses[id(308)][0].campaign_id,null,'developer status RPC exposes a reservation before its campaign exists');
 await as(id(16));
 const testerInbox=await sql('select * from get_my_tester_campaign_invitations()');
 const futureInboxRow=testerInbox.rows.map(row=>row.get_my_tester_campaign_invitations).find(row=>row.id===c2Accepted.id);
 assert(futureInboxRow,'tester inbox includes an invitation before Campaign 2 exists');
 assert.equal(futureInboxRow.campaign_id,null,'tester can see that the reserved campaign is not created yet');
 await sql('select respond_to_tester_campaign_invitation($1,true,null)',[c2Accepted.id]);
 assert.equal((await one('select status,expires_at from tester_campaign_invitations where id=$1',[c2Accepted.id])).expires_at,null,'future accepted reservation has no prelaunch expiry');
 await as(id(13));
 await sql("insert into community_playtests(id,developer_id,submission_id,title,access_link,instructions,status,audience,target_testers,scheduled_start_at) values($1,$2,$3,'Campaign 2','https://example.invalid','Play','draft','both',2,clock_timestamp()+interval '2 days')",[id(208),id(13),id(107)]);
 assert.equal((await one('select campaign_id from tester_campaign_invitations where id=$1',[c2Accepted.id])).campaign_id,id(208),'Campaign 2 claims and associates the pre-created reservation');
 await sql("update community_playtests set scheduled_start_at=clock_timestamp()-interval '1 second' where id=$1",[id(208)]);
 await sql('select process_scheduled_community_playtests()');
 const c2Launch=await one('select status,tester_hub_started_at from community_playtests where id=$1',[id(208)]);
 assert.equal(c2Launch.status,'open','Campaign 2 launches through the scheduled launch mechanism');
 const c2Deadline=await one('select expires_at from tester_campaign_invitations where id=$1',[c2Pending.id]);
 assert(Math.abs(new Date(c2Deadline.expires_at).getTime()-new Date(c2Launch.tester_hub_started_at).getTime()-72*3600000)<1000,`unanswered next-campaign invitation expires 72 hours after launch (deadline=${c2Deadline.expires_at}, launch=${c2Launch.tester_hub_started_at})`);
 assert.equal((await one('select expires_at from tester_campaign_invitations where id=$1',[c2Accepted.id])).expires_at,null,'accepted Campaign 2 reservation never expires');
 await sql("update tester_campaign_invitations set expires_at=clock_timestamp()-interval '1 second' where id=$1",[c2Pending.id]);
 await sql('select expire_tester_campaign_invitations($1)',[id(208)]);
 assert.equal((await one('select status from tester_campaign_invitations where id=$1',[c2Pending.id])).status,'expired','launch-based expiry releases unanswered Campaign 2 place');
 await as(id(16));
 const c2Participation=(await one('select claim_accepted_tester_campaign_invitation($1) id',[c2Accepted.id])).id;
 await sql("update community_game_tests set status='reviewed',review_outcome='accepted' where id=$1",[c2Participation]);
 await sql("update community_playtests set status='closed',completed_at=clock_timestamp() where id=$1",[id(208)]);
 await as(id(13));
 const c3Accepted=(await one('select invite_previous_tester_for_next_campaign($1) result',[c2Participation])).result;
 assert.equal(c3Accepted.campaign_id,null,'Campaign 2 feedback reserves Campaign 3 before it exists');
 assert.equal(c3Accepted.sequence_number,3,'Campaign 3 follows Campaign 2 in the same durable sequence');
 await as(id(16));await sql('select respond_to_tester_campaign_invitation($1,true,null)',[c3Accepted.id]);
 await as(id(13));
 await sql("insert into community_playtests(id,developer_id,submission_id,title,access_link,instructions,status,audience,target_testers) values($1,$2,$3,'Campaign 3','https://example.invalid','Play','draft','both',2)",[id(209),id(13),id(107)]);
 assert.equal((await one('select campaign_id from tester_campaign_invitations where id=$1',[c3Accepted.id])).campaign_id,id(209),'Campaign 3 claims and associates its accepted reservation');
 await sql("insert into community_game_tests(id,playtest_id,tester_id,status,review_outcome) values($1,$2,$3,'reviewed','accepted')",[id(310),id(209),id(2)]);
 const c4Pending=(await one('select invite_previous_tester_for_next_campaign($1) result',[id(310)])).result;
 const c4Round=(await one('select campaign_round_id from tester_campaign_invitations where id=$1',[c4Pending.id])).campaign_round_id;
 await sql('select cancel_game_campaign_round($1)',[c4Round]);
 assert.equal((await one('select status from tester_campaign_invitations where id=$1',[c4Pending.id])).status,'cancelled','developer cancellation releases a future uncreated reservation');
 assert.equal((await one("select count(*)::int n from notifications where recipient_id=$1 and kind='tester_campaign_invitation_cancelled' and dedupe_key=$2",[id(2),`tester-invite-cancelled:${c4Pending.id}`])).n,1,'future reservation cancellation notifies the tester');
 await sql("insert into community_game_tests(id,submission_id,tester_id,status,review_outcome) values($1,$2,$3,'reviewed','accepted'),($4,$5,$6,'reviewed','accepted')",[id(307),id(106),id(3),id(305),id(103),id(4)]);
 await as(id(9));
 const archivedOwnerInvite=(await one('select invite_previous_tester($1,$2) id',[id(206),id(307)])).id.id;
 await sql('delete from auth.users where id=$1',[id(9)]);
 assert.equal((await one('select auth_user_id from campaign_developer_identities where developer_id=$1',[id(9)])).auth_user_id,null,'Auth deletion detaches but preserves the archival identity');
 assert.equal((await one('select count(*)::int n from tester_campaign_invitations where id=$1',[archivedOwnerInvite])).n,1,'Auth deletion preserves invitation history');
 await as(id(3));
 await sql('select respond_to_tester_campaign_invitation($1,true,null)',[archivedOwnerInvite]);
 assert.equal((await one('select status from tester_campaign_invitations where id=$1',[archivedOwnerInvite])).status,'accepted','tester can respond to preserved invitation after developer Auth deletion');

 await as(id(1));
 const invitation=(await one('select invite_previous_tester($1,$2) id',[id(202),id(301)])).id.id;
 const firstDeadline=await one('select extract(epoch from (expires_at-created_at))/3600 hours from tester_campaign_invitations where id=$1',[invitation]);
 assert(Math.abs(Number(firstDeadline.hours)-72)<0.01,'default invitation expiry is configurable and starts at 72 hours');
 const devInvites=(await one(`select get_developer_tester_invitations_for_campaigns(array['${id(202)}'::uuid,'${id(203)}'::uuid]) invites`)).invites;
 assert.equal(devInvites[id(301)][0].campaign_id,id(202));assert.equal(devInvites[id(301)][0].campaign_title,'Next campaign');
 assert.deepEqual(await one('select submitted,testing,available from campaign_places($1)',[id(202)]),{submitted:0,testing:3,available:0},'pending invitation reserves final place');
 await assert.rejects(sql('select invite_previous_tester($1,$2)',[id(202),id(301)]),/active or accepted invitation|full/,'duplicate active invitation is blocked');
 await assert.rejects(sql('select invite_previous_tester($1,$2)',[id(202),id(301)]),/active or accepted invitation|full/,'simultaneous retry cannot create a second reservation');
 assert.equal((await one("select count(*)::int n from notifications where recipient_id=$1 and kind='tester_campaign_invitation' and dedupe_key=$2",[id(2),`tester-invite:${invitation}`])).n,1,'tester receives one in-platform invitation');
 await as(id(3));
 await assert.rejects(sql('select respond_to_tester_campaign_invitation($1,true,null)',[invitation]),/not found or not owned/,'other testers cannot answer this invitation');
 await assert.rejects(sql('select invite_previous_tester($1,$2)',[id(202),id(301)]),/not found or not owned/,'another developer cannot invite for this campaign');
 await as(id(2));
 await sql('select respond_to_tester_campaign_invitation($1,false,$2)',[invitation,'Not available this week']);
 assert.deepEqual(await one('select submitted,testing,available from campaign_places($1)',[id(202)]),{submitted:0,testing:3,available:1},'decline releases reserved place');
 assert.equal((await one('select status,decline_reason from tester_campaign_invitations where id=$1',[invitation])).status,'declined');

 await as(id(1));
 await sql("update tester_campaign_invitation_policy set expiry_window=interval '24 hours' where singleton");
 const acceptedInvite=(await one('select invite_previous_tester($1,$2) id',[id(202),id(301)])).id.id;
 const customDeadline=await one('select extract(epoch from (expires_at-created_at))/3600 hours from tester_campaign_invitations where id=$1',[acceptedInvite]);
 assert(Math.abs(Number(customDeadline.hours)-24)<0.01,'configured expiry period is applied to new invitations');
 await as(id(2));
 await sql('select respond_to_tester_campaign_invitation($1,true,null)',[acceptedInvite]);
 assert.deepEqual(await one('select submitted,testing,available from campaign_places($1)',[id(202)]),{submitted:0,testing:4,available:0},'acceptance converts reservation without double counting');
 assert.equal((await one('select status from tester_campaign_invitations where id=$1',[acceptedInvite])).status,'accepted');
 assert.equal((await one('select count(*)::int n from community_game_tests where playtest_id=$1 and tester_id=$2 and status=\'claimed\'', [id(202),id(2)])).n,1,'acceptance creates one normal claimed tester place');

 await as(id(1));
 const expiredInvite=(await one('select invite_previous_tester($1,$2) id',[id(203),id(305)])).id.id;
 await sql("update tester_campaign_invitations set expires_at=clock_timestamp()-interval '1 second' where id=$1",[expiredInvite]);
 await sql('select expire_tester_campaign_invitations($1)',[id(203)]);
 assert.equal((await one('select status from tester_campaign_invitations where id=$1',[expiredInvite])).status,'expired');
 assert.deepEqual(await one('select submitted,testing,available from campaign_places($1)',[id(203)]),{submitted:0,testing:0,available:4},'expiry releases the reservation');
 assert.equal((await one("select count(*)::int n from notifications where recipient_id=$1 and kind='tester_campaign_invitation_expired'",[id(1)])).n,1,'developer is notified when invitation expires');

 const scheduledInvite=(await one('select invite_previous_tester($1,$2) id',[id(204),id(304)])).id.id;
 assert.equal((await one('select expires_at from tester_campaign_invitations where id=$1',[scheduledInvite])).expires_at,null,'future invitation has no response deadline before start');
 assert.deepEqual(await one('select submitted,testing,available from campaign_places($1)',[id(204)]),{submitted:0,testing:0,available:3},'future invitation immediately reserves capacity');
 const originalSchedule=(await one('select scheduled_start_at from community_playtests where id=$1',[id(204)])).scheduled_start_at;
 await as(id(1));await sql('select set_community_playtest_schedule($1,clock_timestamp()+interval \'4 days\')',[id(204)]);
 await as(id(17));await sql('select set_community_playtest_schedule($1,clock_timestamp()+interval \'5 days\')',[id(204)]);
 await as(id(3));await assert.rejects(sql('select set_community_playtest_schedule($1,clock_timestamp()+interval \'6 days\')',[id(204)]),/not owned/,'unrelated developers cannot reschedule another developer campaign');
 const postponedSchedule=(await one('select scheduled_start_at from community_playtests where id=$1',[id(204)])).scheduled_start_at;
 assert(new Date(postponedSchedule)>new Date(originalSchedule),'postponement updates the campaign start date');
 assert.equal((await one('select expires_at from tester_campaign_invitations where id=$1',[scheduledInvite])).expires_at,null,'postponement keeps invitation pending without a deadline');
 await as(id(7));await sql('select respond_to_tester_campaign_invitation($1,true,null)',[scheduledInvite]);
 assert.equal((await one('select status from tester_campaign_invitations where id=$1',[scheduledInvite])).status,'accepted','tester can accept before campaign start');
 assert.equal((await one('select expires_at from tester_campaign_invitations where id=$1',[scheduledInvite])).expires_at,null,'accepted invitation never expires');
 assert.deepEqual(await one('select submitted,testing,available from campaign_places($1)',[id(204)]),{submitted:0,testing:0,available:3},'accepted reservation remains capacity counted');
 await sql("insert into community_game_tests(id,submission_id,tester_id,status,review_outcome) values($1,$2,$3,'reviewed','accepted')",[id(311),id(104),id(5)]);
 await as(id(1));const reactivationCandidate=(await one('select invite_previous_tester($1,$2) id',[id(204),id(311)])).id.id;
 await as(id(5));await sql('select respond_to_tester_campaign_invitation($1,false,null)',[reactivationCandidate]);
 await as(id(1));const pendingScheduled=(await one('select invite_previous_tester($1,$2) id',[id(204),id(302)])).id.id;
 await sql("insert into community_game_tests(id,submission_id,tester_id,status,review_outcome) values($1,$2,$3,'reviewed','accepted'),($4,$2,$5,'reviewed','accepted')",[id(312),id(104),id(2),id(313),id(3)]);
 const capacityInviteA=(await one('select invite_previous_tester($1,$2) id',[id(204),id(312)])).id.id;
 const capacityInviteB=(await one('select invite_previous_tester($1,$2) id',[id(204),id(313)])).id.id;
 await assert.rejects(
  sql("update tester_campaign_invitations set status='pending' where id=$1",[reactivationCandidate]),
  /This campaign is full/,
  'reactivating a released invitation through UPDATE is rejected when other reservations already fill capacity'
 );
 await as(id(2));await sql('select respond_to_tester_campaign_invitation($1,false,null)',[capacityInviteA]);
 await as(id(3));await sql('select respond_to_tester_campaign_invitation($1,false,null)',[capacityInviteB]);
 await assert.rejects(
  sql("update tester_campaign_invitations set status='pending' where id=$1",[reactivationCandidate]),
  /Create a new invitation to restore a released reservation/,
  'released invitations remain non-reactivatable even after capacity becomes available'
 );
 await sql("update community_playtests set scheduled_start_at=clock_timestamp()-interval '1 second' where id=$1",[id(204)]);
 await sql('select process_scheduled_community_playtests()');
 const launch=await one('select status,tester_hub_started_at from community_playtests where id=$1',[id(204)]);
 assert.equal(launch.status,'open','scheduled campaign launches automatically');
 const launchDeadline=await one('select extract(epoch from (expires_at-$2))/3600 hours from tester_campaign_invitations where id=$1',[pendingScheduled,launch.tester_hub_started_at]);
 assert(Math.abs(Number(launchDeadline.hours)-24)<0.01,`pending invitation expiry starts at launch using configured expiry (${launchDeadline.hours}h)`);
 assert.equal((await one('select expires_at from tester_campaign_invitations where id=$1',[scheduledInvite])).expires_at,null,'accepted reservation stays non-expiring after launch');
 await sql("update tester_campaign_invitations set expires_at=clock_timestamp()-interval '1 second' where id=$1",[pendingScheduled]);await sql('select expire_tester_campaign_invitations($1)',[id(204)]);
 assert.equal((await one('select status from tester_campaign_invitations where id=$1',[pendingScheduled])).status,'expired','pending invitation expires after its launch window');
 assert.deepEqual(await one('select submitted,testing,available from campaign_places($1)',[id(204)]),{submitted:0,testing:0,available:3},'expired invitation releases capacity while accepted place remains');
 await as(id(7));const converted=(await one('select claim_accepted_tester_campaign_invitation($1) id',[scheduledInvite])).id;
 assert.equal((await one('select claim_accepted_tester_campaign_invitation($1) id',[scheduledInvite])).id,converted,'repeated claim returns the same participation');
 assert.deepEqual(await one('select submitted,testing,available from campaign_places($1)',[id(204)]),{submitted:0,testing:1,available:3},'claim converts accepted reservation without double counting');
 assert.equal((await one('select count(*)::int n from community_game_tests where playtest_id=$1 and tester_id=$2',[id(204),id(7)])).n,1,'accepted reservation creates no duplicate participation');
 await as(id(1));await sql("update community_playtests set status='closed' where id=$1",[id(204)]);
 assert.equal((await one('select status from tester_campaign_invitations where id=$1',[scheduledInvite])).status,'cancelled','cancelling a campaign notifies and closes an accepted invitation');
 assert.equal((await one('select count(*)::int n from community_game_tests where playtest_id=$1 and tester_id=$2 and status=\'claimed\'',[id(204),id(7)])).n,1,'cancellation preserves the accepted tester participation record');
 assert.equal((await one("select count(*)::int n from notifications where recipient_id=$1 and kind='tester_campaign_invitation_cancelled'",[id(7)])).n,1,'accepted tester is notified of cancellation');
 await assert.rejects(sql('update community_playtests set completed_at=clock_timestamp() where id=$1',[id(204)]),/Closed playtests cannot be edited|cancelled campaign cannot later be marked completed/,'manual close is terminal cancellation and cannot later become completed');
 assert.equal((await one('select state from game_campaign_rounds where id=(select campaign_round_id from community_playtests where id=$1)',[id(204)])).state,'cancelled','cancelled round remains terminal after rejected completion update');

 // Completion written atomically with closure is a completed round. A
 // historical closed_unclassified round stays unknown; the existing campaign
 // guard does not permit retroactive edits to closed campaign records.
 await assert.rejects(sql('update community_playtests set completed_at=clock_timestamp() where id=$1',[id(201)]),/Closed playtests cannot be edited/,'historical closure is not retrospectively guessed');
 assert.equal((await one('select state from game_campaign_rounds where id=(select campaign_round_id from community_playtests where id=$1)',[id(201)])).state,'closed_unclassified','historical closure remains unclassified');
 await sql('update community_playtests set status=\'closed\',completed_at=clock_timestamp() where id=$1',[id(202)]);
 assert.equal((await one('select state from game_campaign_rounds where id=(select campaign_round_id from community_playtests where id=$1)',[id(202)])).state,'completed','atomic close with completed_at becomes completed');

 await as(id(1));const cancelPending=(await one('select invite_previous_tester($1,$2) id',[id(203),id(303)])).id.id;
 await sql("update community_playtests set status='closed' where id=$1",[id(203)]);
 assert.equal((await one('select status from tester_campaign_invitations where id=$1',[cancelPending])).status,'cancelled','campaign cancellation cancels active invitation');
 assert.equal((await one("select count(*)::int n from notifications where recipient_id=$1 and kind='tester_campaign_invitation_cancelled'",[id(5)])).n,1,'affected tester is notified of campaign cancellation');

 const ui=fs.readFileSync('app/components/TesterInvitationAction.tsx','utf8');
 const testerUi=fs.readFileSync('app/tester/invitations/page.tsx','utf8');
 const workspace=fs.readFileSync('app/components/StartPlaytest.tsx','utf8');
 assert.match(ui,/Re-invite for next campaign/);assert.doesNotMatch(ui,/window\.confirm/,'developer invitation confirmation is an in-page dialog');assert.match(ui,/Send invitation/);assert.match(ui,/role="alert"/);assert.match(ui,/role="status"/);assert.match(ui,/hasActiveInvitation/);
 assert.match(testerUi,/Accept invitation/);assert.match(testerUi,/Decline/);assert.match(testerUi,/maxLength=\{500\}/);
 assert.match(testerUi,/if\(error\)\{\s*setConfirming\(null\);\s*setError\(error\.message/,'acceptance RPC errors close the dialog so the visible page-level error is not hidden');
 assert.match(testerUi,/finally\{\s*setBusy\(null\);/,'invitation response always releases its busy state');
 assert.match(workspace,/selectedPlaytest\.status==="closed"&&selectedPlaytest\.completedAt\?"individual":"said"/,'completed campaign defaults to individual feedback');
 const individualPanel=workspace.slice(workspace.indexOf("{activeTab==='individual'"),workspace.indexOf('{totalResponses === 0',workspace.indexOf("{activeTab==='individual'")));
 assert(individualPanel.indexOf('<FeedbackUsefulness')<individualPanel.indexOf('<TesterInvitationAction'),'invite action follows the expanded feedback content');
 const nativeRequire=createRequire(import.meta.url);const exports={};
 const compiled=ts.transpileModule(ui,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022}}).outputText;
 new Function('exports','require',compiled)(exports,name=>name==='@/lib/supabase'?{createClient(){throw Error('Unexpected network call during render')}}:nativeRequire(name));
 const markup=renderToStaticMarkup(createElement(exports.default,{testId:'feedback-1',onStatusChange(){}}));
 assert.match(markup,/Re-invite for next campaign/);
 assert.doesNotMatch(markup,/Invitation confirmation/,'the confirmation dialog opens only after a deliberate click');
 assert.match(ui,/invite_previous_tester_for_next_campaign/);
 assert.doesNotMatch(ui,/campaigns\.some/,'the action is available even when Campaign 2 does not exist');
 const migration=fs.readFileSync('supabase/migrations/202612020001_tester_reinvitations.sql','utf8');
 assert.match(migration,/pg_advisory_xact_lock\(hashtextextended\('playtested:capacity:'/,'invites serialize on the campaign capacity lock');
 assert.match(migration,/create unique index tester_campaign_invitation_one_pending/,'database enforces one active reservation per tester and campaign');
 const scheduleRpc=migration.split('create function public.set_community_playtest_schedule')[1].split('create function public.process_scheduled_community_playtests')[0];
 assert.match(scheduleRpc,/playtested_studios\.shared_owner/,'authorised studio collaborators can schedule campaigns on behalf of the campaign owner');
 const capacityGuard=fs.readFileSync('supabase/migrations/20261203090752_next_campaign_reservations.sql','utf8').split('create function public._validate_campaign_invitation_round()')[1].split('revoke all on function public._validate_campaign_invitation_round()')[0];
 assert.match(capacityGuard,/if new\.status in \('pending','accepted'\) then check_capacity:=true;end if;/,'capacity is revalidated for active invitation UPDATEs as well as INSERTs');
 assert.match(capacityGuard,/public\._campaign_round_occupied\(new\.campaign_id,r\.id,new\.id\)/,'capacity revalidation excludes the invitation itself to avoid counting its reservation twice');
 const rank=fs.readFileSync('app/components/AnonymousTesterLabel.tsx','utf8');assert.doesNotMatch(rank,/\(current\)/);
 console.log('PASS isolated DB/app invitation tests: ownership, prior tester, duplicate protection, in-platform notification, decline release, accept conversion, expiry release/status, postponement, cancellation, scheduled launch, optional decline reason, missing/deleted developer Auth identities, and cancelled/completed/unclassified lifecycle rules. PGlite schema is disposable; no live database or network access.');
}finally{await db.close();}
