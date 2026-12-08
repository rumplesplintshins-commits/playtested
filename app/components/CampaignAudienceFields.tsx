"use client";
import {useEffect,useState,useId} from "react";
import {createClient} from "@/lib/supabase";
import { GAME_GENRES } from "@/lib/genres";
import {RANKS,testerRankPresentation} from "@/lib/tester-rank";
import {useDeveloperPlan} from "./DeveloperPlan";
export type AudienceAvailability = {key:string;available:boolean;message:string};
export function audienceSelectionKey(rank:number,genre:string,restricted:boolean){return JSON.stringify([rank,genre,restricted]);}
export function CampaignAudienceFields({ genre, setGenre, onAvailability, enabled=true }: {
    enabled?: boolean;
    onAvailability?: (value:AudienceAvailability)=>void;
    genre: string;
    setGenre: (v: string) => void;
}) {
    const description=useId();
    const key=audienceSelectionKey(0,genre,false);
    const [result,setResult]=useState<AudienceAvailability|null>(null);
    const [retry,setRetry]=useState(0);
    useEffect(()=>{
      if(!enabled)return;
      let active=true;
      const timeout=setTimeout(()=>{
        void (async()=>{
          let value:AudienceAvailability;
          try {
            const {data,error}=await createClient().rpc("get_testing_audience_availability",{p_minimum_rank:0,p_testing_genre:genre||null,p_genre_restricted:false});
            value={key,available:!error&&data===true,message:error?"Tester availability could not be checked. Retry before publishing.":data===true?"Registered testers match this campaign's genre settings. Participation is not guaranteed.":"No registered testers currently match this campaign's genre settings."};
          }catch{value={key,available:false,message:"Tester availability could not be checked. Retry before publishing."};}
          if(active){setResult(value);onAvailability?.(value);}
        })();
      },200);
      return()=>{active=false;clearTimeout(timeout);};
    },[key,genre,onAvailability,retry,enabled]);
    if(!enabled)return null;
    return <fieldset aria-describedby={description} className="my-4 space-y-3 rounded-xl border border-white/10 p-4"><legend>Testing genre</legend>
      <p id={description} className="text-xs leading-5 text-zinc-400">Choose a genre for this campaign, or use the game&apos;s existing genre.</p>
      <label className="block"><select aria-label="Testing genre" className="mt-1 block w-full max-w-full rounded border border-white/15 bg-black p-2" value={genre} onChange={e=>setGenre(e.target.value)}><option value="">Use the game&apos;s genre</option>{genre && !GAME_GENRES.some(g => g === genre) && <option value={genre}>Existing genre (unchanged)</option>}{GAME_GENRES.map(g => <option key={g} value={g}>{g}</option>)}</select></label>
      <div role="status" className={`rounded-lg border p-3 text-sm ${result?.key===key&&!result.available?"border-amber-300/30 text-amber-100":"border-white/10 text-zinc-400"}`}>
        {result?.key===key?result.message:"Checking registered tester availability…"}
        {result?.key===key&&!result.available&&<button type="button" onClick={()=>setRetry(value=>value+1)} className="ml-2 rounded border border-white/20 px-3 py-2 underline">Check again</button>}
      </div>
    </fieldset>;
}
