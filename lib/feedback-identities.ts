"use client";
import {createClient} from "@/lib/supabase";
export type FeedbackIdentity={current_rank:number|null;is_verified_tester:boolean};
type Listener=(identity:FeedbackIdentity|null)=>void;
const pending=new Set<string>(),listeners=new Map<string,Set<Listener>>();
let scheduled=false;
// Batch sibling rank labels into one authorised RPC. Never cache private tester identities.
export function subscribeFeedbackIdentity(id:string,listener:Listener){
 let set=listeners.get(id);if(!set){set=new Set();listeners.set(id,set);}set.add(listener);pending.add(id);
 if(!scheduled){scheduled=true;setTimeout(()=>void flush(),0);}
 return()=>{set?.delete(listener);if(!set?.size)listeners.delete(id);};
}
async function flush(){
 scheduled=false;const ids=[...pending];pending.clear();
 for(let offset=0;offset<ids.length;offset+=500){
  const batch=ids.slice(offset,offset+500);
  try{
   const {data,error}=await createClient().rpc("get_feedback_tester_identities",{p_test_ids:batch});
   const found=new Map<string,FeedbackIdentity>((error?[]:data||[]).map((row:{test_id:string;current_rank:number|null;is_verified_tester?:boolean})=>[row.test_id,{current_rank:row.current_rank,is_verified_tester:Boolean(row.is_verified_tester)}]));
   for(const id of batch)for(const listener of listeners.get(id)||[])listener(found.get(id)||null);
  }catch{for(const id of batch)for(const listener of listeners.get(id)||[])listener(null);}
 }
}
