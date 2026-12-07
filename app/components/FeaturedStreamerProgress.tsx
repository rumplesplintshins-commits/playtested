"use client";

import {useEffect,useState} from "react";
import {createClient} from "@/lib/supabase";

type Progress={display_name:string;slug:string;xp:number;level:number;next_level_xp:number;is_preview?:boolean;awards:{xp_amount:number;description:string;created_at:string}[]};

export default function FeaturedStreamerProgress(){
  const [progress,setProgress]=useState<Progress|null>(null);
  const [loading,setLoading]=useState(true);
  useEffect(()=>{
    let active=true;
    void createClient().rpc("get_my_featured_streamer_progress").then(({data,error})=>{
      if(!active)return;
      if(!error&&data)setProgress(data as Progress);
      setLoading(false);
    });
    return()=>{active=false;};
  },[]);
  if(loading||!progress)return null;
  const currentLevelFloor=progress.level===1?0:progress.level===2?50:progress.level===3?150:progress.level===4?300:progress.level===5?500:500+(progress.level-5)*250;
  const span=Math.max(1,progress.next_level_xp-currentLevelFloor);
  const percent=Math.max(0,Math.min(100,((progress.xp-currentLevelFloor)/span)*100));
  const remaining=Math.max(0,progress.next_level_xp-progress.xp);
  return <section aria-label="Your private Featured Streamer progression" className="mx-auto mt-4 w-full max-w-md overflow-hidden rounded-2xl border border-violet-300/25 bg-gradient-to-br from-violet-500/[0.13] via-[#171522] to-[#111019] p-4 shadow-[0_12px_36px_rgba(0,0,0,0.22)] sm:p-5">
    <div className="flex items-center justify-between gap-3">
      <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-violet-200/75">{progress.is_preview ? "Administrator preview" : "Streamer progression"}</p>
      <div className="rounded-full border border-violet-300/25 bg-violet-300/10 px-3 py-1 text-xs font-bold tabular-nums text-violet-100">{progress.xp} XP</div>
    </div>
    <div className="mt-4 flex items-end justify-between gap-3">
      <div>
        <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-zinc-400">Current level</p>
        <div className="mt-1 flex items-baseline gap-2">
          <span className="text-4xl font-black tracking-tight text-white">0{progress.level}</span>
          <span className="pb-1 text-sm font-semibold tracking-wide text-zinc-300">STREAMER</span>
        </div>
      </div>
      <p className="pb-1 text-right text-xs text-zinc-400"><span className="block text-lg font-bold text-white tabular-nums">{remaining}</span>XP to next level</p>
    </div>
    <div className="mt-4 h-2 overflow-hidden rounded-full bg-white/10">
      <div className="h-full rounded-full bg-gradient-to-r from-violet-400 to-fuchsia-300 transition-all" style={{width:percent+"%"}}/>
    </div>
    <div className="mt-4 border-t border-white/10 pt-3">
      <div className="flex items-center justify-between gap-3">
        <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-zinc-400">XP activity</p>
        <p className="text-[10px] text-zinc-500">Latest rewards</p>
      </div>
      {progress.awards.length>0?<ul className="mt-2 space-y-2">{progress.awards.slice(0,5).map((award,index)=><li key={award.created_at+index} className="flex items-center justify-between gap-3 text-xs"><span className="text-zinc-300">{award.description}</span><strong className="shrink-0 font-semibold text-violet-200">+{award.xp_amount} XP</strong></li>)}</ul>:<p className="mt-2 text-xs text-zinc-500">No XP activity yet</p>}
    </div>
    {progress.is_preview&&<p className="mt-4 border-t border-white/10 pt-3 text-[11px] leading-relaxed text-violet-100/65">Sample progression shown only to administrators. No XP is awarded and no streamer profile is claimed.</p>}
  </section>;
}
