"use client";
import {useEffect,useState} from "react";
import {createClient} from "@/lib/supabase";
import CompactDetails from "./CompactDetails";
type Award={id:string;xp_amount:number;description:string;created_at:string};
const PAGE_SIZE = 5;
export default function DeveloperXpHistory(){
  const [awards,setAwards]=useState<Award[]>([]);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState(false);
  const [page,setPage]=useState(0);
  useEffect(()=>{let active=true;void createClient().rpc("get_my_developer_xp_history",{p_limit:20}).then(({data,error})=>{
    if(!active)return;setError(Boolean(error));setAwards((data??[]) as Award[]);setLoading(false);
  });return()=>{active=false;};},[]);
  const pageCount=Math.max(1,Math.ceil(awards.length/PAGE_SIZE));
  const safePage=Math.min(page,pageCount-1);
  const visibleAwards=awards.slice(safePage*PAGE_SIZE,(safePage+1)*PAGE_SIZE);
  const firstRecord=awards.length===0?0:safePage*PAGE_SIZE+1;
  const lastRecord=Math.min((safePage+1)*PAGE_SIZE,awards.length);
  return <section id="developer-xp-history" className="mt-6 scroll-mt-8">
    <CompactDetails surface="solid" title={<span className="flex flex-col gap-2"><span className="text-xs font-bold uppercase tracking-[0.2em] text-[#77f29b]">DEVELOPER REWARDS</span><span className="text-lg font-semibold text-white">Developer XP history</span></span>}>
      <div className="space-y-3 border-t border-white/10 p-4 sm:p-5">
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
    </CompactDetails>
  </section>;
}
