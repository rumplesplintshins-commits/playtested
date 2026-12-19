"use client";
import {developerSaved} from "@/lib/developer-save";
/* eslint-disable @next/next/no-img-element -- Browser-local previews and private no-store media must bypass the image optimizer. */
import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase";
import { screenshotUrl, validateScreenshot, type GameScreenshot } from "@/lib/game-screenshots";

export async function uploadScreenshot(id: string, slot: number, file: File, progress?: (percent:number)=>void) {
  const body = new FormData(); body.set("file", file);
  if(progress){
    await new Promise<void>((resolve,reject)=>{
      const xhr=new XMLHttpRequest();xhr.open("PUT",`/api/game-media/${encodeURIComponent(id)}/${slot}`);xhr.timeout=120000;
      xhr.upload.onprogress=event=>{if(event.lengthComputable)progress(Math.round(event.loaded/event.total*100));};
      xhr.onerror=()=>reject(new Error("Upload connection failed. Check saved screenshots before retrying."));
      xhr.ontimeout=()=>reject(new Error("Upload timed out. Check saved screenshots before retrying."));
      xhr.onload=()=>{if(xhr.status>=200&&xhr.status<300)resolve();else{let message="Screenshot upload failed.";try{message=JSON.parse(xhr.responseText).error||message;}catch{}reject(new Error(message));}};
      xhr.send(body);
    });return;
  }
  const response = await fetch(`/api/game-media/${encodeURIComponent(id)}/${slot}`, { method: "PUT", body });
  if (!response.ok) throw new Error((await response.json()).error || "Screenshot upload failed.");
}
export default function ScreenshotManager({ id, management=false }: { id: string; management?:boolean }) {
  const [screenshots, setScreenshots] = useState<GameScreenshot[]>([]);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [retry, setRetry] = useState(0);
  const [progress,setProgress]=useState(0),[previews,setPreviews]=useState<Record<number,string>>({});
  const heading=useRef<HTMLHeadingElement>(null),lock=useRef(false),previewSlots=useRef(new Map<number,string>()),urls=useRef(new Set<string>()),active=useRef(true);
  useEffect(()=>{active.current=true;const current=urls.current;return()=>{active.current=false;for(const url of current)URL.revokeObjectURL(url);};},[]);
  const load = useCallback(async () => {
    const result = await createClient().from("game_screenshots").select("slot,revision").eq("submission_id", id).order("slot");
    if (result.error) throw new Error("Screenshots could not be loaded. Please retry.");
    return result.data || [];
  }, [id]);
  async function refresh() { setScreenshots(await load()); setReady(true); }
  useEffect(() => { let active = true; void load().then(data => { if (active) { setScreenshots(data); setReady(true); } }).catch(e => { if (active) setMessage(e.message); }); return () => { active = false; }; }, [load, retry]);
  async function upload(files: File[], replaceSlot?: number) {
    if (!files.length||lock.current) return;
    const free = [1, 2, 3, 4, 5].filter(slot => !screenshots.some(s => s.slot === slot));
    if (replaceSlot === undefined && files.length > free.length) { setMessage("A game can have up to five screenshots. Remove or replace an existing screenshot first."); return; }
    lock.current=true;setBusy(true); setMessage("");setProgress(0);
    try {
      const pixels:number[]=[];for (const file of files)pixels.push(await validateScreenshot(file));
      let next=0;const transferred=files.map(()=>0),bytes=files.reduce((n,f)=>n+f.size,0);let failure:unknown;
      async function worker(){while(next<files.length&&!failure){const i=next++,slot=replaceSlot??free[i];try{
        await uploadScreenshot(id,slot,files[i],percent=>{transferred[i]=files[i].size*percent/100;if(active.current)setProgress(Math.round(transferred.reduce((a,b)=>a+b,0)/bytes*100));});
        if(active.current){const previous=previewSlots.current.get(slot);if(previous){URL.revokeObjectURL(previous);urls.current.delete(previous);}const url=URL.createObjectURL(files[i]);previewSlots.current.set(slot,url);urls.current.add(url);setPreviews(previous=>({...previous,[slot]:url}));setScreenshots(previous=>[...previous.filter(shot=>shot.slot!==slot),{slot,revision:"local-preview"}].sort((a,b)=>a.slot-b.slot));}
      }catch(error){failure=error;}}}
      await Promise.all(Array.from({length:Math.min(pixels.some(n=>n>4000000)?1:2,files.length)},worker));if(failure)throw failure;if(!active.current)return;
      setMessage(replaceSlot ? "Screenshot replaced." : "Screenshots added.");
      if(management)developerSaved(replaceSlot ? "Screenshot replaced." : "Screenshots added.",{preserveScroll:true});
    } catch (e) { setMessage(e instanceof Error ? e.message : "Could not upload screenshots. Please retry."); }
    finally { if(active.current){await refresh().catch(()=>setMessage("Check saved screenshots before retrying; the metadata refresh failed."));setBusy(false);heading.current?.focus({preventScroll:true});}lock.current=false; }
  }
  async function remove(slot: number) {
    if(lock.current)return;lock.current=true;
    setBusy(true); setMessage("");
    try {
      const response = await fetch(`/api/game-media/${encodeURIComponent(id)}/${slot}`, { method: "DELETE" });
      if (!response.ok) throw new Error((await response.json()).error || "Could not remove screenshot.");
      const old=previewSlots.current.get(slot);if(old){URL.revokeObjectURL(old);urls.current.delete(old);previewSlots.current.delete(slot);}setScreenshots(previous=>previous.filter(shot=>shot.slot!==slot));setPreviews(previous=>{const next={...previous};delete next[slot];return next;});setMessage("Screenshot removed.");
      if(management)developerSaved("Screenshot removed.",{preserveScroll:true});
    } catch (e) { setMessage(e instanceof Error ? e.message : "Could not remove screenshot. Please retry."); }
    finally { lock.current=false;setBusy(false);heading.current?.focus({preventScroll:true}); }
  }
  async function reorder(fromSlot:number,toSlot:number){
    if(lock.current)return;lock.current=true;setBusy(true);setMessage("");
    try{
      const slots=new Set(screenshots.map(shot=>shot.slot));
      if(!slots.has(toSlot))return;
      const order=screenshots.map(shot=>shot.slot).sort((a,b)=>a-b);
      const i=order.indexOf(fromSlot),j=order.indexOf(toSlot);[order[i],order[j]]=[order[j],order[i]];
      const response=await fetch(`/api/game-media/${encodeURIComponent(id)}/reorder`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({order})});
      if(!response.ok)throw new Error((await response.json()).error||"Could not reorder screenshots.");
      setScreenshots(previous=>previous.map(shot=>shot.slot===fromSlot?{...shot,slot:toSlot}:shot.slot===toSlot?{...shot,slot:fromSlot}:shot).sort((a,b)=>a.slot-b.slot));
      setMessage("Screenshot order updated.");
      if(management)developerSaved("Screenshot order updated.",{preserveScroll:true});
    }catch(e){setMessage(e instanceof Error ? e.message : "Could not reorder screenshots. Please retry.");}
    finally{lock.current=false;setBusy(false);}
  }
  return <section className="my-5 min-w-0 [overflow-anchor:none] rounded-xl border border-zinc-700 bg-[#0d110f] p-5"><h3 ref={heading} tabIndex={-1} className="font-semibold">Screenshots (optional)</h3>
    <p className="mt-2 text-sm leading-6 text-zinc-400">Up to five JPG, PNG or WebP screenshots, 5 MB each and 25 megapixels maximum. These are separate from your catalogue thumbnail. Images keep their proportions and are displayed publicly only while the game is approved.</p>
    {!ready && !message && <p role="status" className="mt-3 text-sm">Loading screenshots…</p>}
    {!ready && message && <button type="button" onClick={() => setRetry(n => n + 1)} className="mt-3 rounded border px-3 py-2">Retry screenshots</button>}
    {ready && <fieldset disabled={busy} className="mt-4 min-w-0 space-y-4 rounded-lg bg-[#0d110f] p-3 sm:p-4"><legend className="sr-only">Manage screenshots</legend>
      <p className="text-sm text-zinc-400">{screenshots.length ? `${screenshots.length} / 5 screenshots` : "No screenshots yet."}</p>
      <div className="grid min-w-0 gap-4 sm:grid-cols-2">{screenshots.map(shot=>{const ordered=screenshots.map(s=>s.slot).sort((a,b)=>a-b);const below=ordered.reduce((acc,s)=>s<shot.slot?s:acc,undefined as number|undefined);const above=ordered.find(s=>s>shot.slot);return (<div key={shot.slot} className="min-w-0 rounded-lg border border-zinc-700 bg-[#101310] p-3"><img loading="lazy" src={previews[shot.slot]||screenshotUrl(id, shot, true)} alt={`Screenshot ${shot.slot}`} className="aspect-video w-full rounded bg-black/40 object-contain" /><div className="mt-3 flex flex-wrap gap-3"><label className="cursor-pointer rounded border border-white/20 px-3 py-2 text-sm focus-within:outline-2 focus-within:outline-emerald-300">Replace screenshot {shot.slot}<input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" aria-label={`Replace screenshot ${shot.slot}`} onChange={e => { const files = Array.from(e.target.files || []); e.target.value = ""; void upload(files, shot.slot); }} /></label><button type="button" onClick={() => void remove(shot.slot)} className="rounded border border-white/20 px-3 py-2 text-sm">Remove screenshot {shot.slot}</button>{below!==undefined?<button type="button" onClick={()=>void reorder(shot.slot,below)} className="rounded border border-white/20 px-3 py-2 text-sm" title="Move screenshot up">&#8593;</button>:null}{above!==undefined?<button type="button" onClick={()=>void reorder(shot.slot,above)} className="rounded border border-white/20 px-3 py-2 text-sm" title="Move screenshot down">&#8595;</button>:null}</div></div>);})}</div>
      <label className={`inline-block rounded border border-emerald-300/30 px-4 py-2 text-sm focus-within:outline-2 focus-within:outline-emerald-300 ${screenshots.length === 5 ? "opacity-40" : "cursor-pointer"}`}>Add screenshots<input type="file" multiple accept="image/jpeg,image/png,image/webp" disabled={screenshots.length === 5 || busy} className="sr-only" aria-label="Add screenshots" onChange={e => { const files = Array.from(e.target.files || []); e.target.value = ""; void upload(files); }} /></label>
    </fieldset>}
    {busy && <div className="mt-3"><div role="progressbar" aria-label="Screenshot upload progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress} className="h-2 w-full overflow-hidden rounded-full bg-zinc-800"><div className="h-full rounded-full bg-emerald-400 transition-[width]" style={{width:`${progress}%`}}/></div><p role="status" className="text-sm">Transfer {progress}%. Validation and storage may continue after transfer completes.</p></div>}{message && <p role="status" className="mt-3 text-sm">{message}</p>}
  </section>;
}
