"use client";
import {useEffect,useState} from "react";
import {createClient} from "@/lib/supabase";
type Award={id:string;xp_amount:number;description:string;created_at:string};
const PAGE_SIZE = 5;
export default function DeveloperXpHistory(){
  const [awards,setAwards]=useState<Award[]>([]);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState(false);
  const [open,setOpen]=useState(false);
  const [page,setPage]=useState(0);
  useEffect(()=>{let active=true;void createClient().rpc("get_my_developer_xp_history",{p_limit:20}).then(({data,error})=>{
    if(!active)return;setError(Boolean(error));setAwards((data??[]) as Award[]);setLoading(false);
  });return()=>{active=false;};},[]);
  const pageCount=Math.max(1,Math.ceil(awards.length/PAGE_SIZE));
  const safePage=Math.min(page,pageCount-1);
  const visibleAwards=awards.slice(safePage*PAGE_SIZE,(safePage+1)*PAGE_SIZE);
  const firstRecord=awards.length===0?0:safePage*PAGE_SIZE+1;
  const lastRecord=Math.min((safePage+1)*PAGE_SIZE,awards.length);
  return <details id="developer-xp-history" open={open} onToggle={event=>setOpen(event.currentTarget.open)} className="mt-8 overflow-hidden rounded-2xl border border-white/10 bg-[#0d110f] shadow-2xl shadow-black/20">
    <summary aria-expanded={open} aria-controls="developer-xp-history-content" className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 p-5 focus-visible:outline-2 focus-visible:outline-emerald-300 sm:p-6 [&::-webkit-details-marker]:hidden">
      <span className="min-w-0"><span className="block text-[10px] font-bold uppercase tracking-[0.16em] text-[#77f29b]">Developer rewards</span><span className="mt-1 block text-sm font-semibold text-zinc-100 sm:text-base">Developer XP history</span></span>
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={`h-4 w-4 shrink-0 text-zinc-500 transition-transform duration-200 ${open?"rotate-90":""}`}><path strokeLinecap="round" strokeLinejoin="round" d="m9 18 6-6-6-6"/></svg>
    </summary>
    <div id="developer-xp-history-content" className="space-y-3 border-t border-white/10 p-4 sm:p-5">
      {loading?<p className="p-2 text-sm text-zinc-400">Loading XP history...</p>:error?<p role="alert" className="p-2 text-sm text-zinc-400">Developer XP history is unavailable.</p>:awards.length===0?<p className="p-2 text-sm text-zinc-400">No Developer XP awards yet.</p>:<>
        <ol className="space-y-2" aria-label={`Developer XP history, page ${safePage+1} of ${pageCount}`}>{visibleAwards.map(award=><li key={award.id} className="flex min-w-0 flex-col gap-2 rounded-xl border border-white/10 bg-[#090b0a] p-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:p-4">
          <div className="min-w-0 flex-1"><p className="break-words text-sm font-medium text-zinc-200">{award.description}</p><time dateTime={award.created_at} className="mt-1 block text-xs text-zinc-500">{new Date(award.created_at).toLocaleString()}</time></div>
          <span className="shrink-0 self-end text-sm font-semibold text-[#77f29b] sm:self-auto">+{award.xp_amount} Developer XP</span>
        </li>)}</ol>
        {pageCount>1&&<nav aria-label="Developer XP history pages" className="flex flex-col gap-3 border-t border-white/10 pt-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-zinc-500">Showing {firstRecord}–{lastRecord} of {awards.length} awards</p>
          <div className="flex items-center gap-2">
            <button type="button" onClick={()=>setPage(current=>Math.max(0,current-1))} disabled={safePage===0} className="min-h-10 rounded-lg border border-white/15 px-3 py-2 text-sm font-medium text-zinc-200 transition hover:border-[#77f29b]/40 hover:text-white disabled:cursor-not-allowed disabled:opacity-40">Previous</button>
            <span aria-live="polite" className="min-w-16 text-center text-xs tabular-nums text-zinc-400">Page {safePage+1} of {pageCount}</span>
            <button type="button" onClick={()=>setPage(current=>Math.min(pageCount-1,current+1))} disabled={safePage>=pageCount-1} className="min-h-10 rounded-lg border border-white/15 px-3 py-2 text-sm font-medium text-zinc-200 transition hover:border-[#77f29b]/40 hover:text-white disabled:cursor-not-allowed disabled:opacity-40">Next</button>
          </div>
        </nav>}
      </>}
    </div>
  </details>;
}
