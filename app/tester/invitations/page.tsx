"use client";

import {useCallback,useEffect,useState} from "react";
import {useRouter} from "next/navigation";
import SiteHeader from "@/app/components/SiteHeader";
import {createClient} from "@/lib/supabase";

type Invitation={
 id:string;
 status:"pending"|"accepted"|"declined"|"expired"|"cancelled";
 campaign_id:string|null;
 game_title:string;
 campaign_title:string;
 created_at:string;
 expires_at:string|null;
 decline_reason:string|null;
 campaign_status:string|null;
 scheduled_start_at:string|null;
 participation_id:string|null;
};

export default function TesterInvitationsPage(){
 const router=useRouter();
 const [rows,setRows]=useState<Invitation[]>([]);
 const [loading,setLoading]=useState(true);
 const [busy,setBusy]=useState<string|null>(null);
 const [error,setError]=useState("");
 const [reason,setReason]=useState<Record<string,string>>({});
 const [confirming,setConfirming]=useState<Invitation|null>(null);

 const load=useCallback(async()=>{
  setLoading(true);
  try{
   const {data,error}=await createClient().rpc("get_my_tester_campaign_invitations");
   if(error)throw error;
   setError("");
   setRows((data??[]) as Invitation[]);
  }catch{
   setError("Could not load invitations. Sign in with your tester account and try again.");
   setRows([]);
  }finally{
   setLoading(false);
  }
 },[]);

 useEffect(()=>{
  const timer=window.setTimeout(()=>void load(),0);
  return()=>window.clearTimeout(timer);
 },[load]);

 async function respond(row:Invitation,accept:boolean){
  if(busy)return;
  setBusy(row.id);
  setError("");
  try{
   const {error}=await createClient().rpc("respond_to_tester_campaign_invitation",{
    p_invitation_id:row.id,
    p_accept:accept,
    p_decline_reason:accept?null:(reason[row.id]||null)
   });
   if(error){
    setConfirming(null);
    setError(error.message||"Your response could not be saved. Please try again.");
    return;
   }
   setConfirming(null);
   await load();
  }catch{
   setConfirming(null);
   setError("Your response could not be saved. Please try again.");
  }finally{
   setBusy(null);
  }
 }

 async function claim(row:Invitation){
  if(busy)return;
  if(!row.campaign_id){
   setError("This campaign has not been created yet.");
   return;
  }
  setBusy(row.id);
  setError("");
  try{
   const {error}=await createClient().rpc("claim_accepted_tester_campaign_invitation",{
    p_invitation_id:row.id
   });
   if(error){
    setError(error.message||"Your confirmed place could not be opened. Please try again.");
    return;
   }
   router.push(`/tester?campaign=${encodeURIComponent(row.campaign_id)}`);
  }catch{
   setError("Your confirmed place could not be opened. Please try again.");
  }finally{
   setBusy(null);
  }
 }

 return <>
  <SiteHeader/>
  <main className="mx-auto w-full max-w-3xl px-4 py-10 sm:px-6">
   <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#77f29b]">Tester account</p>
   <h1 className="mt-2 text-3xl font-bold text-white">Invitations to return</h1>
   <p className="mt-2 max-w-2xl text-sm leading-6 text-zinc-400">
    Developers can invite you back to test a new build. Accept an invitation to confirm your place, or decline if you cannot take part.
   </p>

   {error&&<p role="alert" className="mt-5 rounded-lg border border-red-300/20 p-3 text-sm text-red-200">{error}</p>}

   {loading?
    <p className="py-12 text-center text-sm text-zinc-400">Loading invitations...</p>
   :rows.length===0?
    <div className="mt-6 rounded-xl border border-white/10 p-6 text-center text-sm text-zinc-400">No invitations yet.</div>
   :
    <div className="mt-7 space-y-4">
     {rows.map(row=><article key={row.id} className="overflow-hidden rounded-2xl border border-[#77f29b]/20 bg-[#111713]">
      <div className="p-5 sm:p-6">
       <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
         <p className="text-xs font-semibold uppercase tracking-wider text-[#77f29b]">Playtested invitation</p>
         <h2 className="mt-2 text-xl font-bold text-white">{row.game_title}</h2>
         <p className="mt-1 text-sm text-zinc-400">
          {row.campaign_id ? (row.campaign_title||"New campaign") : "Next Campaign (not created yet)"}
         </p>
        </div>
        <span className="rounded-full border border-white/15 px-3 py-1 text-xs font-semibold capitalize text-zinc-300">{row.status}</span>
       </div>

       {row.status==="pending"&&<>
        <div className="mt-5 rounded-xl border border-[#77f29b]/15 bg-[#77f29b]/[0.045] p-4">
         <p className="text-sm font-semibold text-white">{row.game_title} wants you back to test their new build.</p>
         <p className="mt-2 text-sm leading-6 text-zinc-300">A place has been reserved for the next build. Accept to confirm that you would like to take part, or decline if you are unavailable.</p>
        </div>
        {row.expires_at&&<p className="mt-4 text-xs text-zinc-500">Please respond by {new Date(row.expires_at).toLocaleString()}.</p>}
        <label className="mt-5 block text-xs font-medium text-zinc-400" htmlFor={`decline-${row.id}`}>Optional reason if declining</label>
        <textarea
         id={`decline-${row.id}`}
         maxLength={500}
         value={reason[row.id]??""}
         onChange={e=>setReason(prev=>({...prev,[row.id]:e.target.value}))}
         rows={3}
         className="mt-2 w-full rounded-xl border border-white/10 bg-black/20 p-3 text-sm text-zinc-200 placeholder:text-zinc-600 focus:border-[#77f29b]/40 focus:outline-none"
         placeholder="Share a reason if you'd like."
        />
        <div className="mt-5 flex flex-wrap gap-3">
         <button type="button" disabled={busy!==null} onClick={()=>setConfirming(row)} className="rounded-lg bg-[#77f29b] px-5 py-2.5 text-sm font-bold text-[#07110a] transition hover:bg-[#a2f6b7] disabled:opacity-50">
          Accept invitation
         </button>
         <button type="button" disabled={busy!==null} onClick={()=>void respond(row,false)} className="rounded-lg border border-white/20 px-5 py-2.5 text-sm font-semibold text-zinc-200 transition hover:bg-white/[0.05] disabled:opacity-50">
          Decline
         </button>
        </div>
       </>}

       {row.status==="declined"&&row.decline_reason&&<p className="mt-4 text-sm text-zinc-400">Your reason: {row.decline_reason}</p>}

       {row.status==="accepted"&&(!row.participation_id&&row.campaign_status!=="open"?
        <div className="mt-5 rounded-xl border border-[#77f29b]/15 bg-[#77f29b]/[0.045] p-4">
         <p className="text-sm font-semibold text-emerald-200">Your place is confirmed.</p>
         <p className="mt-1 text-sm text-zinc-400">The campaign has not started yet. We will let you know when your reserved place is ready.</p>
        </div>
        :
        <button type="button" disabled={busy!==null} onClick={()=>row.participation_id&&row.campaign_id?router.push(`/tester?campaign=${encodeURIComponent(row.campaign_id)}`):void claim(row)} className="mt-5 inline-flex rounded-lg border border-[#77f29b]/30 px-4 py-2.5 text-sm font-semibold text-[#b9f9ca] disabled:opacity-50">
         {busy===row.id?"Opening...":"Open campaign"}
        </button>
       )}
      </div>
     </article>)}
    </div>
   }
  </main>

  {confirming&&<div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/75 p-4" onMouseDown={e=>{if(e.target===e.currentTarget&&!busy)setConfirming(null);}}>
   <section role="dialog" aria-modal="true" aria-labelledby="invitation-confirm-title" className="w-full max-w-md rounded-2xl border border-white/15 bg-[#111713] p-6 shadow-2xl">
    <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#77f29b]">Confirm your place</p>
    <h2 id="invitation-confirm-title" className="mt-2 text-xl font-bold text-white">Would you like to return?</h2>
    <p className="mt-3 text-sm leading-6 text-zinc-300">
     Accept the invitation to confirm your reserved place for the next build of <strong className="text-white">{confirming.game_title}</strong>. The campaign will be available when the developer launches it.
    </p>
    <div className="mt-6 flex flex-wrap justify-end gap-3">
     <button type="button" disabled={busy!==null} onClick={()=>setConfirming(null)} className="rounded-lg border border-white/20 px-4 py-2.5 text-sm font-semibold text-zinc-200">Not now</button>
     <button type="button" disabled={busy!==null} onClick={()=>void respond(confirming,true)} className="rounded-lg bg-[#77f29b] px-4 py-2.5 text-sm font-bold text-[#07110a] disabled:opacity-50">
      {busy===confirming.id?"Confirming...":"Confirm place"}
     </button>
    </div>
   </section>
  </div>}
 </>;
}
