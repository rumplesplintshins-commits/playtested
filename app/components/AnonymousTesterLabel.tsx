"use client";
import {useEffect,useState} from "react";
import {subscribeFeedbackIdentity,type FeedbackIdentity} from "@/lib/feedback-identities";
import {testerRankPresentation} from "@/lib/tester-rank";
const RANK_TEXT_COLORS:Record<string,string>={"Bronze Tester":"text-[#e7b181]","Silver Tester":"text-[#d4d9e2]","Gold Tester":"text-[#f1cf76]","Platinum Tester":"text-[#bce5f5]"};
export default function AnonymousTesterLabel({testId,compact=false,genres,rankLabel,rankTone}:{testId:string;compact?:boolean;rankOnly?:boolean;genres?:string[];rankLabel?:string;rankTone?:string}){
  const [identity,setIdentity]=useState<FeedbackIdentity|null>(null);
  useEffect(()=>{if(!rankLabel)return subscribeFeedbackIdentity(testId,setIdentity);},[testId,rankLabel]);
  let rank;
  if(rankLabel){rank={known:true,label:rankLabel,text:RANK_TEXT_COLORS[rankLabel]??RANK_TEXT_COLORS[`${rankTone} Tester`]??"text-zinc-300"};}
  else rank=testerRankPresentation(identity?.current_rank);
  const label=rank.known?rank.label:"Rank unavailable";
  const verified = Boolean(identity?.is_verified_tester);
  return <span className={compact?rank.text:"font-semibold "+rank.text} title="Tester rank; no public tester identifier is displayed">{label}{verified && <span title="Verified Tester" aria-label="Verified Tester" className="ml-1 inline-flex h-5 w-5 translate-y-1 items-center justify-center rounded border border-emerald-300/35 bg-emerald-300/10 text-emerald-200"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-3 w-3" aria-hidden="true"><path d="M12 3 19 6v5c0 4.5-3 7.5-7 10-4-2.5-7-5.5-7-10V6l7-3Z"/><path d="m9 12 2 2 4-4"/></svg></span>}
   {genres && genres.length>0 && <span className="ml-2 flex flex-wrap gap-1">{genres.map((g)=><span key={g} className="rounded-full border border-white/10 bg-white/[0.03] px-2 py-0.5 text-[10px] font-semibold text-zinc-400">{g}</span>)}</span>}</span>;
}
