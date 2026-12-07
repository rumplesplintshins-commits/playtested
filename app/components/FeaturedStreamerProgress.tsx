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
  return <section aria-label="Your private Featured Streamer progression" className="mt-4 max-w-xl rounded-xl border border-violet-400/30 bg-violet-500/[0.08] p-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><p className="text-xs font-semibold uppercase tracking-wider text-violet-200">{progress.is_preview ? "Admin preview · example progression" : "Your streamer progression"}</p><p className="mt-1 text-lg font-bold text-white">Level {progress.level} Streamer</p></div>
      <p className="text-lg font-bold text-violet-200">{progress.xp} XP</p>
    </div>
    <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-violet-400 transition-all" style={{width:percent+"%"}}/></div>
    <p className="mt-2 text-xs text-zinc-400">{Math.max(0,progress.next_level_xp-progress.xp)} XP to Level {progress.level+1}</p>{progress.is_preview&&<p className="mt-2 text-xs text-violet-200/80">This is sample data visible only to administrators. It does not award XP or claim a streamer profile.</p>}
    {progress.awards.length>0&&<details className="mt-3 border-t border-white/10 pt-3"><summary className="cursor-pointer text-sm font-medium text-violet-200">XP activity</summary><ul className="mt-2 space-y-2">{progress.awards.slice(0,5).map((award,index)=><li key={award.created_at+index} className="flex items-start justify-between gap-3 text-xs"><span className="text-zinc-300">{award.description}</span><strong className="shrink-0 text-violet-200">+{award.xp_amount} XP</strong></li>)}</ul></details>}
  </section>;
}
