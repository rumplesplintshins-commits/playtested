import assert from "node:assert/strict";
import { listingUpdates } from "../lib/listing-updates.ts";
import { publicIntentCounts } from "../lib/intent-counts.ts";
import { publicRecruitment } from "../lib/public-recruitment.ts";

const games=Array.from({length:25},(_,i)=>({kind:i%2?"approved":"imported",id:`game-${i+1}`}));
const recruitmentGames=games.map((game,i)=>({source_type:game.kind==="imported"?"steam":"approved",game_id:game.id}));
const calls=[];
const client={
 async rpc(name,{p_games}){
  calls.push({name,count:p_games.length,ids:p_games.map(x=>x.id??x.game_id)});
  const data=p_games.map(game=>name==="get_public_listing_updates"
   ?{...game,fields:{},disputed:false,reassessment:false,pending:false}
   :name==="get_public_intent_counts"
    ?{...game,lifetime:{recommend:{definitely:0,probably:0,answered:0},continue:{definitely:0,probably:0,answered:0}},builds:[]}
    :{...game,recruiting:true});
  return {data,error:null};
 }
};

const listing=await listingUpdates(client,games);
assert.equal(listing.length,25);
assert.deepEqual(calls.map(c=>c.count),[12,12,1]);
assert(calls.every(c=>c.name==="get_public_listing_updates"));
calls.length=0;

const intent=await publicIntentCounts(client,games);
assert.equal(intent.length,25);
assert.deepEqual(calls.map(c=>c.count),[12,12,1]);
assert(calls.every(c=>c.name==="get_public_intent_counts"));
calls.length=0;

const recruitment=await publicRecruitment(client,recruitmentGames);
assert.equal(recruitment.length,25);
assert.deepEqual(calls.map(c=>c.count),[12,12,1]);
assert(calls.every(c=>c.name==="get_public_recruitment"));

const failedClient={async rpc(){return {data:null,error:{code:"57014"}};}};
assert.equal(await listingUpdates(failedClient,games),null);
assert.equal(await publicIntentCounts(failedClient,games),null);
assert.deepEqual(await publicRecruitment(failedClient,recruitmentGames),[]);
console.log("PASS public catalogue enrichment: 25 games are split into 12/12/1 requests; failures remain safely unavailable.");
