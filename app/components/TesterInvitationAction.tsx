"use client";

import {useEffect, useId, useRef, useState} from "react";
import {createClient} from "@/lib/supabase";

export type TesterInvitationStatus={
 id:string;
 status:"pending"|"accepted"|"declined"|"expired"|"cancelled";
 expires_at:string|null;
 campaign_id?:string|null;
 campaign_title?:string;
 sequence_number?:number;
};

export default function TesterInvitationAction({testId,initialStatuses,onStatusChange,disabled=false}: {
 testId:string;
 initialStatuses?:TesterInvitationStatus[];
 onStatusChange:(testId:string,row:TesterInvitationStatus)=>void;
 disabled?:boolean;
}) {
 const [busy,setBusy]=useState(false);
 const [confirmationOpen,setConfirmationOpen]=useState(false);
 const [error,setError]=useState("");
 const [success,setSuccess]=useState("");
 const dialogRef=useRef<HTMLDialogElement>(null);
 const titleId=useId();
 const descriptionId=useId();
 const hasActiveInvitation=(initialStatuses??[]).some(row=>row.status==="pending"||row.status==="accepted");

 useEffect(()=>{
  const dialog=dialogRef.current;
  if(!dialog)return;
  if(confirmationOpen&&!dialog.open)dialog.showModal();
  else if(!confirmationOpen&&dialog.open)dialog.close();
 },[confirmationOpen]);

 function openConfirmation(){
  if(disabled||busy||hasActiveInvitation)return;
  setError("");
  setSuccess("");
  setConfirmationOpen(true);
 }

 async function send(){
  if(busy||disabled||hasActiveInvitation)return;
  setBusy(true);
  setError("");
  try{
   const {data,error:rpcError}=await createClient().rpc("invite_previous_tester_for_next_campaign",{p_source_test_id:testId});
   if(rpcError||!data){setError(rpcError?.message||"The invitation could not be sent. Please try again.");return;}
   const result=data as Omit<TesterInvitationStatus,"status">&{status:"pending"};
   const row:TesterInvitationStatus={...result,id:String(result.id),status:"pending"};
   onStatusChange(testId,row);
   setConfirmationOpen(false);
   setSuccess("Invitation sent. Their place is reserved; the 72-hour response window starts when the campaign launches.");
  }catch{
   setError("The invitation could not be sent. Check your connection and try again.");
  }finally{
   setBusy(false);
  }
 }

 function closeConfirmation(){
  if(busy)return;
  setError("");
  setConfirmationOpen(false);
 }

 return <div className="mt-5 border-t border-white/10 pt-4" data-tester-invitation={testId}>
  <div className="flex flex-wrap items-center gap-2">
   {(initialStatuses??[]).map(status=><span key={status.id} className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold ${status.status==="accepted"?"border-emerald-300/25 text-emerald-200":status.status==="declined"?"border-zinc-300/20 text-zinc-300":status.status==="expired"?"border-amber-300/25 text-amber-200":"border-sky-300/25 text-sky-200"}`}>
    {status.status==="pending"?"Invitation sent":status.status[0].toUpperCase()+status.status.slice(1)}{status.campaign_id ? ` · ${status.campaign_title || "Campaign"}` : " · Next Campaign (not created yet)"}
   </span>)}
   {!disabled&&<button type="button" disabled={busy||hasActiveInvitation} onClick={openConfirmation} className="rounded-full border border-[#77f29b]/25 px-3 py-1.5 text-xs font-semibold text-[#b9f9ca] transition hover:border-[#77f29b]/50 hover:bg-[#77f29b]/[0.05] disabled:cursor-not-allowed disabled:opacity-45">
    {hasActiveInvitation?"Invitation already active":"Re-invite for next campaign"}
   </button>}
  </div>
  {success&&<p role="status" className="mt-2 text-xs leading-5 text-emerald-200">{success}</p>}
  {confirmationOpen&&<dialog ref={dialogRef} aria-labelledby={titleId} aria-describedby={descriptionId}
   onCancel={event=>{if(busy)event.preventDefault();else{setError("");setConfirmationOpen(false);}}}
   onClose={()=>setConfirmationOpen(false)}
   onClick={event=>{if(event.target===event.currentTarget&&!busy){dialogRef.current?.close();setConfirmationOpen(false);}}}
   className="fixed inset-0 m-auto max-h-[85dvh] w-[calc(100%_-_2rem)] max-w-lg overflow-y-auto rounded-2xl border border-white/15 bg-[#111512] p-0 text-zinc-200 shadow-2xl backdrop:bg-black/75">
   <div className="p-5 sm:p-6">
    <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#77f29b]">Tester invitation</p>
    <h2 id={titleId} className="mt-2 text-xl font-bold text-white">Reserve a place for the next campaign?</h2>
    <p id={descriptionId} className="mt-3 text-sm leading-6 text-zinc-300">The tester will be invited to return, and their place will be reserved now. They can accept before the campaign starts. If they have not responded by launch, the 72-hour response window begins then.</p>
    {error&&<p role="alert" className="mt-4 rounded-lg border border-red-300/25 bg-red-300/[0.06] p-3 text-sm leading-5 text-red-200">{error}</p>}
    <div className="mt-6 flex flex-wrap justify-end gap-2">
     <button type="button" disabled={busy} onClick={closeConfirmation} className="rounded-lg border border-white/20 px-4 py-2.5 text-sm font-semibold text-zinc-200 transition hover:border-white/35 hover:bg-white/[0.04] disabled:opacity-50">Cancel</button>
     <button type="button" disabled={busy} onClick={()=>void send()} className="inline-flex min-w-36 items-center justify-center gap-2 rounded-lg bg-[#77f29b] px-4 py-2.5 text-sm font-bold text-[#07110a] transition hover:bg-[#a2f6b7] disabled:cursor-wait disabled:opacity-60">
      {busy&&<span aria-hidden="true" className="size-4 animate-spin rounded-full border-2 border-[#07110a]/30 border-t-[#07110a]"/>}
      {busy?"Sending invitation…":"Send invitation"}
     </button>
    </div>
   </div>
  </dialog>}
 </div>;
}
