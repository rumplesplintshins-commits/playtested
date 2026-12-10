"use client";
import {createContext,useCallback,useContext,useEffect,useRef,useState,type ReactNode} from "react";
import {trackProInterest} from "@/lib/pro-interest";
import {createClient} from "@/lib/supabase";
export type DeveloperPlan={plan:"free"|"pro"|"trial";launch_limit:number;window_hours:number;gap_hours:number;rank_targeting:boolean;genre_targeting:boolean;rounds_used:number;cooldown_until:string|null;quota_until:string|null;next_at:string|null;server_now:string;can_assign:boolean;studio_name?:string;studio_role?:string;studio_enabled?:boolean;available_launches?:number;trial_expires_at?:string|null};
export function allowanceError(rpc:string,error:{code?:string;message?:string}){
 const code=error.code||"network";
 const reason=["PGRST202","42883"].includes(code)?"Function unavailable: check migration 014 and the API schema cache before applying SQL.":["42501","PGRST301","PGRST302"].includes(code)||/sign|auth|permission|developer account/i.test(error.message||"")?"Access could not be verified. Sign in again with your developer account.":"Request failed. Check your connection and retry.";
 return `Plan unavailable. ${reason} (${rpc}: ${code})`;
}
export function parseDeveloperPlan(value:unknown):DeveloperPlan{
 if(!value||typeof value!=="object"||Array.isArray(value))throw new Error("Plan unavailable. Unexpected get_my_developer_plan response; check the deployed RPC version.");
 const p=value as DeveloperPlan;
 if(!["free","pro","trial"].includes(p.plan)||!Number.isInteger(p.rounds_used)||p.rounds_used<0||!Number.isInteger(p.launch_limit)||p.launch_limit<1||typeof p.rank_targeting!=="boolean"||typeof p.genre_targeting!=="boolean"||!Number.isFinite(Date.parse(p.server_now))||[p.next_at,p.quota_until,p.cooldown_until].some(v=>v!==null&&(typeof v!=="string"||!Number.isFinite(Date.parse(v)))))throw new Error("Plan unavailable. Invalid allowance response; check the deployed RPC contract.");
 if(p.window_hours!==720||p.launch_limit!==(p.plan==="pro"?5:p.plan==="trial"?2:1)||p.gap_hours!==(p.plan==="pro"?48:0))throw new Error("Plan unavailable. Server policy differs from the configured Free, Pro or trial policy; review configuration before launching.");
 return p;
}
const Context=createContext<{studioId?:string;data:DeveloperPlan|null;loading:boolean;error:string;refresh:()=>Promise<void>}>({data:null,loading:false,error:"Plan unavailable",refresh:async()=>{}});
export function useDeveloperPlan(){return useContext(Context);}
export function DeveloperPlanProvider({children,enabled=true,studioId,initialPlan}:{children:ReactNode;enabled?:boolean;studioId?:string;initialPlan?:DeveloperPlan}){
 // The initial server response avoids a second browser request after hydration.
 const seededPlan=(()=>{try{return initialPlan?parseDeveloperPlan(initialPlan):null;}catch{return null;}})();
 const [data,setData]=useState<DeveloperPlan|null>(seededPlan),[loading,setLoading]=useState(enabled&&!seededPlan),[error,setError]=useState("");const request=useRef(0);
 const load=useCallback(()=>{const sequence=++request.current;return Promise.resolve().then(()=>studioId?createClient().rpc("get_studio_developer_plan",{p_studio:studioId}):createClient().rpc("get_my_developer_plan")).then(result=>{if(sequence!==request.current)return;if(result.error)throw new Error(allowanceError("get_my_developer_plan",result.error));setData(parseDeveloperPlan(result.data));setError("");}).catch(e=>{if(sequence===request.current){setData(null);setError(e instanceof Error?e.message:"Plan unavailable.");}}).finally(()=>{if(sequence===request.current)setLoading(false);});},[studioId]);
 useEffect(()=>{const pending=request;if(enabled&&!seededPlan)void load();return()=>{pending.current++;};},[enabled,load,seededPlan]);
 const refresh=useCallback(async()=>{setLoading(true);await load();},[load]);
 return <Context.Provider value={{studioId,data,loading,error,refresh}}>{children}</Context.Provider>;
}
export function DeveloperPlanSummary(){
 const {studioId,data,loading,error,refresh}=useDeveloperPlan();const [target,setTarget]=useState(""),[plan,setPlan]=useState("free"),[reason,setReason]=useState(""),[notice,setNotice]=useState(""),[busy,setBusy]=useState(false);
 async function assign(){setBusy(true);setNotice("");try{const result=await createClient().rpc("admin_assign_developer_plan",{p_developer_id:target.trim(),p_plan:plan,p_reason:reason});if(result.error)throw new Error(result.error.message);setNotice(result.data?.changed?"Plan assignment saved and audited. Running campaigns and launch history are unchanged.":"This account already has that plan; no change was made.");await refresh();}catch(e){setNotice(e instanceof Error?e.message:"Assignment could not be confirmed; refresh before retrying.");}finally{setBusy(false);}}
 const availableLaunches=data?(data.available_launches??(data.next_at?0:Math.max(0,data.launch_limit-data.rounds_used))):0;
  const planName=data?.plan==="pro"?"Pro":data?.plan==="trial"?"Trial":"Free";
  const launchPeriod=data?data.window_hours/24:0;
  return <section aria-label="Developer plan" className="mb-6 rounded-xl border border-sky-300/25 bg-[#0d110f] p-4 sm:p-6">
   <div className="flex flex-wrap items-start justify-between gap-4">
    <div className="min-w-0">
     <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-sky-200">Account allowance</p>
     <h2 className="mt-1 text-lg font-semibold text-white">{studioId?data?.studio_name||"Studio developer plan":"Personal developer plan"} {data&&<span className="ml-2 inline-flex align-middle rounded-full border border-sky-200/25 px-2.5 py-1 text-[11px] font-semibold text-sky-100">{studioId?"Studio ":""}{planName}</span>}</h2>
    </div>
    <button disabled={loading} onClick={()=>void refresh()} className="min-h-10 rounded-lg border border-white/20 px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-white/[0.04] disabled:opacity-50">Refresh allowance</button>
   </div>
   {loading?<p role="status" className="mt-5 text-sm text-zinc-400">Checking workspace plan and launch usage...</p>:error?<p role="alert" className="mt-5 text-sm text-amber-200">{error}</p>:data&&<div className="mt-5 grid gap-3 sm:grid-cols-2">
    <div className={`rounded-xl border p-4 sm:p-5 ${availableLaunches>0&&data.studio_enabled!==false?"border-emerald-300/25 bg-emerald-300/[0.045]":"border-amber-300/25 bg-amber-300/[0.045]"}`}>
     <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-zinc-300">Available to start</p>
     <p className="mt-3 flex flex-wrap items-baseline gap-x-2 gap-y-1">
      <span className="text-4xl font-bold leading-none tracking-tight text-white tabular-nums">{availableLaunches}</span>
      <span className={`text-base font-semibold ${availableLaunches>0&&data.studio_enabled!==false?"text-emerald-100":"text-amber-100"}`}>{availableLaunches===0?"No launches available":availableLaunches===1?"launch available":"launches available"}</span>
     </p>
     <p className="mt-3 text-xs font-medium text-zinc-300">{planName} plan: {data.launch_limit} {data.launch_limit===1?"launch":"launches"} per rolling {launchPeriod} days</p>
    </div>
    <div className="rounded-xl border border-white/10 bg-black/20 p-4 sm:p-5">
     <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-zinc-400">Usage this period</p>
     <p className="mt-3 text-xl font-semibold text-white tabular-nums">{data.rounds_used} <span className="text-sm font-medium text-zinc-300">{data.rounds_used===1?"launch":"launches"} recorded</span></p>
     <p className="mt-1 text-xs text-zinc-400">In the last {launchPeriod} days</p>
     <p className="mt-3 text-xs text-zinc-400">{studioId?"Shared across all authorised studio members.":"Shared across all your personal games."}</p>
    </div>
    {data.studio_enabled===false&&<p className="sm:col-span-2 text-sm text-amber-200">This legacy studio retains access. Its owner has reached the studio limit, so new Tester Hub launches are unavailable.</p>}
    {data.studio_role==="viewer"&&<p className="sm:col-span-2 text-sm text-zinc-300">Viewer access · Owners and Editors can launch.</p>}
    {data.plan==="trial"&&data.trial_expires_at&&<p className="sm:col-span-2 text-sm text-emerald-200">Trial access expires: {new Date(data.trial_expires_at).toLocaleString()}</p>}
    {data.next_at&&<p className="sm:col-span-2 text-xs text-amber-200">Next launch available: {new Date(data.next_at).toLocaleString()} (local time)</p>}
    <details className="sm:col-span-2 mt-1 border-t border-white/10 pt-3 text-xs text-zinc-400"><summary className="w-fit cursor-pointer py-2 font-semibold">Launch rules</summary><p className="mt-2">Usage spans all your games; historical launches are not reset or clamped to the current plan. Drafts and community-only campaigns do not consume this allowance.</p>{data.gap_hours>0&&<p>At least {data.gap_hours} elapsed hours between Tester Hub launches.</p>}<p>Closing a round does not remove its recorded launch. Capacity permits recruitment, not guaranteed participation. Plans do not buy tester rank, XP or favourable feedback. Billing is not connected.</p></details>
   </div>}
  </section>
  {!studioId && data && data.rounds_used >= data.launch_limit && <div className="mt-4 flex flex-wrap items-center gap-3 rounded-lg border border-amber-300/20 bg-amber-300/[0.04] p-3"><div className="min-w-0 flex-1"><p className="font-semibold text-zinc-100">Need more playtests?</p><p className="mt-1 text-xs text-zinc-400">Your current campaign allowance is used. Pro and extra campaigns are coming soon; no payments are available yet.</p></div><a onClick={trackProInterest} href="/contact?subject=Pro%20playtests" className="rounded-lg border border-emerald-300/40 px-4 py-2 text-sm font-semibold text-emerald-200 hover:bg-emerald-300/10">Ask about Pro</a></div>}
 {data?.can_assign&&<details className="mt-4 border-t border-white/10 pt-3"><summary className="cursor-pointer text-sm font-semibold">Admin: assign developer plan</summary><form className="mt-3 grid gap-3" onSubmit={event=>{event.preventDefault();void assign();}}><label className="text-sm">Developer account UUID<input required pattern="[0-9a-fA-F-]{36}" value={target} onChange={event=>setTarget(event.target.value)} className="mt-1 block w-full rounded border border-white/20 bg-black p-2"/></label><label className="text-sm">Plan<select value={plan} onChange={event=>setPlan(event.target.value)} className="ml-3 rounded border border-white/20 bg-black p-2"><option value="free">Free</option><option value="pro">Pro</option></select></label><label className="text-sm">Audit reason<textarea required value={reason} onChange={event=>setReason(event.target.value)} className="mt-1 block w-full rounded border border-white/20 bg-black p-2"/></label><button disabled={busy||!reason.trim()} className="w-fit rounded-lg border border-sky-200/30 px-4 py-2 text-sm disabled:opacity-50">{busy?"Saving assignment...":"Save plan assignment"}</button><p className="text-xs text-zinc-400">Free revokes Pro for new launches/targeting. Existing rounds and collected feedback remain available.</p><p role="status" className="text-sm text-zinc-300">{notice}</p></form></details>}
 </section>;
}
