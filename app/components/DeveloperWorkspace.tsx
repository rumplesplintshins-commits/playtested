"use client";
import {useEffect,useRef,useState,type ReactNode} from "react";
import {DeveloperPlanProvider,DeveloperPlanSummary,type DeveloperPlan} from "./DeveloperPlan";
import {submissionReviewPresentation} from "@/lib/submission-completeness";
import DisclosureControl from "./DisclosureControl";
import {useRouter} from "next/navigation";
import {paginateItems,sortWorkspaceSubmissions} from "@/lib/workspace-pagination";

export type WorkspaceItem={bookTesterHref?:string;campaignIds?:string[];missingCount?:number;correctionHref?:string;id:string;title:string;status:string;image?:string|null;platformLabel?:string|null;context?:string;submittedAt?:string|null;feedback?:string;summaryStats?:{label:string;value:string}[];active?:boolean;hasPlaytest?:boolean;hasFeedback?:boolean;content:ReactNode};
type Tab="games"|"submissions"|"claims"|"diagnostics";
type Selection={tab:Tab;filter:string;search:string;item:string;page:number;campaign?:string;launch?:boolean};
const labels={games:"My games",submissions:"Game submissions",claims:"Developer claims",diagnostics:"Diagnostics"};
const filters={games:["All","Active playtest","Current Hub feedback"],submissions:["All","Pending Review","Approved","Needs More Information","Rejected"],claims:["All","Pending","Approved","Needs More Information","Rejected"],diagnostics:["All"]};
function readSelection():Selection{
 const query=new URLSearchParams(window.location.search);const value=query.get("tab");const tab:Tab=value==="claims"||value==="submissions"||value==="diagnostics"?value:"games";
 return {tab,filter:(tab==="diagnostics"||filters[tab].includes(query.get("filter")||""))?(query.get("filter")||"All"):"All",search:query.get("q")||"",item:query.get("game")||"",page:Math.max(1,Number.parseInt(query.get("page")||"1",10)||1),campaign:query.get("campaign")||undefined,launch:query.get("launch")==="1"};
}
export function WorkspaceRetry({message}:{message:string}){const router=useRouter();const [busy,setBusy]=useState(false);return <div role="alert" className="my-5 rounded-xl border border-amber-300/30 bg-[#0d110f] p-5 text-sm text-amber-100"><p>{message}</p><button type="button" disabled={busy} onClick={()=>{setBusy(true);router.refresh();setTimeout(()=>setBusy(false),1200);}} className="mt-3 rounded-lg border border-white/20 px-4 py-2 focus-visible:outline-2">{busy?"Refreshing…":"Refresh workspace"}</button></div>;}
export default function DeveloperWorkspace({games,submissions,claims,diagnostics=[],diagnosticsReady=true,diagnosticsNotice,warnings=[],extras,feedbackCountsReady=true,showPlan=false,studioId="",studios=[],studioRole,initialPlan}:{initialPlan?:DeveloperPlan;studioId?:string;studios?:{id:string;name:string;role:string}[];studioRole?:string;games:WorkspaceItem[];submissions:WorkspaceItem[];claims:WorkspaceItem[];diagnostics?:WorkspaceItem[];diagnosticsReady?:boolean;diagnosticsNotice?:ReactNode;warnings?:string[];extras?:ReactNode;feedbackCountsReady?:boolean;showPlan?:boolean}){
 const router=useRouter();const [selection,setSelection]=useState<Selection>({tab:"games",filter:"All",search:"",item:"",page:1});const [mobileDetail,setMobileDetail]=useState(false);const panel=useRef<HTMLDivElement>(null);const tabs=useRef<Array<HTMLButtonElement|null>>([]);
 function choose(next:Selection,replace=false){const cleanNext={...next,page:Math.max(1,Math.floor(next.page||1)),campaign:undefined,launch:undefined};setSelection(cleanNext);const url=new URL(window.location.href);for(const key of ["tab","filter","q","game","campaign","launch","responses","page"])url.searchParams.delete(key);url.searchParams.set("tab",cleanNext.tab);if(cleanNext.filter!=="All")url.searchParams.set("filter",cleanNext.filter);if(cleanNext.search)url.searchParams.set("q",cleanNext.search);if(cleanNext.item)url.searchParams.set("game",cleanNext.item);if(cleanNext.tab==="submissions"&&cleanNext.page>1)url.searchParams.set("page",String(cleanNext.page));window.history[replace?"replaceState":"pushState"](null,"",url);}
 const groups={games,submissions,claims,diagnostics};const items=groups[selection.tab];
 const statusFilters=selection.tab==="diagnostics"?["All",...new Set(diagnostics.map(run=>run.status))]:filters[selection.tab];
 const effectiveFilter=selection.tab==="diagnostics"&&!statusFilters.includes(selection.filter)?"All":selection.filter==="Current Hub feedback"&&!feedbackCountsReady?"All":selection.filter;
 const priority=(status:string)=>status==="Needs More Information"?0:status==="Pending Review"||status==="Pending"?1:status==="Approved"?2:status==="Rejected"?3:4;
 const filteredItems=items.filter(item=>item.title.toLowerCase().includes(selection.search.trim().toLowerCase())&&(effectiveFilter==="All"||(effectiveFilter==="Active playtest"?item.active:effectiveFilter==="Current Hub feedback"?item.hasFeedback:item.status===effectiveFilter)));
 const orderedItems=selection.tab==="submissions"?sortWorkspaceSubmissions(filteredItems):selection.tab==="claims"?[...filteredItems].sort((a,b)=>priority(a.status)-priority(b.status)):filteredItems;
 const requestedItemIndex=selection.tab==="submissions"&&selection.item?orderedItems.findIndex(item=>item.id===selection.item):-1;
 const requestedSubmissionPage=selection.page>1?selection.page:requestedItemIndex>=10?Math.floor(requestedItemIndex/10)+1:selection.page;
 const submissionPagination=paginateItems(orderedItems,selection.tab==="submissions"?requestedSubmissionPage:1,10);
 const visible=selection.tab==="submissions"?submissionPagination.items:orderedItems;
 const emptyDiagnostics=selection.tab==="diagnostics"&&diagnosticsReady&&diagnostics.length===0;
 // A claimed Steam game may have several relationship IDs collapsed into one card.
 const selected=visible.find(item=>item.id===selection.item)||visible.find(item=>selection.campaign&&item.campaignIds?.includes(selection.campaign))||(selection.tab==="games"?undefined:visible[0]);
 const [scrollRequest,setScrollRequest]=useState<{id:string;tab:Tab;feedback:boolean;launch?:boolean}|null>(null);
 const handledScroll=useRef<typeof scrollRequest>(null);
 useEffect(()=>{function sync(){const next=readSelection();setSelection(next);setMobileDetail(!!next.item);if(next.item&&(next.campaign||next.launch))setScrollRequest({id:next.item,tab:next.tab,feedback:!!next.campaign,launch:next.launch});}sync();window.addEventListener("popstate",sync);return()=>window.removeEventListener("popstate",sync);},[]);
 useEffect(()=>{
  if(!scrollRequest||handledScroll.current===scrollRequest)return;
  handledScroll.current=scrollRequest;
  const root=panel.current;
  if(!root||(selected?.id!==scrollRequest.id&&!selected?.campaignIds?.includes(selection.campaign||""))||selection.tab!==scrollRequest.tab)return;
  const detail=root.querySelector<HTMLElement>('[role="tabpanel"]:not([hidden]) > div:not([hidden])')||root;
  root.focus({preventScroll:true});
  function scroll(target:HTMLElement){
   // Native scrolling handles the document AND any nested scrollports; never scroll the list.
   const boundaries=[0];
   for(let parent=target.parentElement;parent;parent=parent.parentElement){if(/auto|scroll/.test(getComputedStyle(parent).overflowY))boundaries.push(parent.getBoundingClientRect().top+parent.clientTop);}
   let inset=16;
   for(const header of document.querySelectorAll<HTMLElement>('header,[data-workspace-sticky-header]')){
    const style=getComputedStyle(header);
    if(!['fixed','sticky'].includes(style.position))continue;
    const rect=header.getBoundingClientRect();
    if(style.position==='sticky'&&(header.compareDocumentPosition(target)&Node.DOCUMENT_POSITION_FOLLOWING))inset=Math.max(inset,rect.height+(parseFloat(style.top)||0)+16);
    for(const top of boundaries)if(rect.top<=top+1&&rect.bottom>top)inset=Math.max(inset,rect.bottom-top+16);
   }
   target.style.scrollMarginTop=`${inset}px`;
   target.focus({preventScroll:true});
   const behavior=window.matchMedia('(prefers-reduced-motion: reduce)').matches?"instant":"smooth";
   if(target===root&&root.scrollHeight>root.clientHeight)root.scrollTo({top:0,behavior});
   target.scrollIntoView({block:"start",inline:"nearest",behavior});
  }
  if(scrollRequest.launch){const target=detail.querySelector<HTMLElement>("[data-start-playtest]");if(target){scroll(target);return;}}
  if(!scrollRequest.feedback){const gameCard=selection.tab==="games"?root.closest<HTMLElement>("[data-workspace-game-card]"):null;scroll(gameCard||root);return;}
  // The result panel may mount only after its disclosure opens. Observe that commit, not a timer.
  const reveal=()=>{const target=detail.querySelector<HTMLElement>('[data-build-feedback]');if(target&&target.getClientRects().length){scroll(target);return true;}return false;};
  const toggle=detail.querySelector<HTMLButtonElement>('[data-results-toggle][aria-expanded="false"]');
  if(!toggle&&reveal())return;
  const observer=new MutationObserver(()=>{if(reveal())observer.disconnect();});
  observer.observe(root,{subtree:true,childList:true,attributes:true,attributeFilter:['hidden','class','aria-expanded','open']});
  toggle?.click();
  if(reveal())observer.disconnect();
  return()=>observer.disconnect();
 },[scrollRequest,selected?.id,selection.tab,selection.campaign,mobileDetail]);
 function selectTab(tab:Tab){choose({tab,filter:"All",search:"",item:"",page:1});setMobileDetail(false);}
 function selectItem(id:string,feedback=false){if(selection.tab==="games"||(!mobileDetail&&window.matchMedia("(max-width: 1023px)").matches)||feedback)setScrollRequest({id,tab:selection.tab,feedback});choose({...selection,item:id});setMobileDetail(true);}
 function goToSubmissionPage(nextPage:number){const next=paginateItems(orderedItems,nextPage,10);choose({...selection,page:next.currentPage,item:next.items[0]?.id??""});setMobileDetail(false);}
 return <DeveloperPlanProvider enabled={showPlan} studioId={studioId||undefined} initialPlan={initialPlan}><div className="mt-7 min-w-0">
  <div className="flex flex-wrap items-center justify-between gap-3"><p className="text-sm text-zinc-400">Choose a game to manage its campaigns and build feedback.</p><div className="flex flex-wrap gap-2"><a href={studioId?"/my-team?studio="+studioId:"/my-team"} className="inline-flex items-center gap-2 rounded-lg border border-white/15 px-4 py-2 text-sm focus-visible:outline-2 focus-visible:outline-emerald-300"><svg aria-hidden="true" viewBox="0 0 24 24" className="size-4 fill-none stroke-current" strokeWidth="1.7"><circle cx="9" cy="7" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2M16 4a3 3 0 0 1 0 6m1 2a5 5 0 0 1 4 5v3"/></svg>Manage Team</a>{(!studioId||studioRole==="owner")&&<a href="/submit" className="rounded-lg bg-emerald-400 px-4 py-2 text-sm font-semibold text-black focus-visible:outline-2 focus-visible:outline-offset-4">Add or claim a game</a>}</div></div>
  {studios.length>0&&<label className="mt-4 flex w-full max-w-sm flex-col gap-2 text-sm font-semibold text-zinc-200 sm:mt-0">Workspace
    <select className="block h-11 w-full min-w-0 rounded-lg border border-white/20 bg-[#111512] px-3 py-2" value={studioId} onChange={event=>router.push(event.target.value?"/my-submissions?studio="+event.target.value:"/my-submissions")}>
      <option value="">Personal games</option>{studios.map(studio=><option key={studio.id} value={studio.id}>{studio.name}</option>)}
    </select>
  </label>}
  {warnings.map(warning=><WorkspaceRetry key={warning} message={warning}/>)}
  <div role="tablist" aria-label="Developer workspace" className="mt-6 flex flex-wrap gap-1 border-b border-white/10">{(Object.keys(labels) as Tab[]).map((tab,index)=><button key={tab} ref={element=>{tabs.current[index]=element;}} role="tab" id={`workspace-tab-${tab}`} aria-selected={selection.tab===tab} aria-controls={`workspace-panel-${tab}`} tabIndex={selection.tab===tab?0:-1} onClick={()=>selectTab(tab)} onKeyDown={event=>{const keys=["ArrowLeft","ArrowRight","Home","End"];if(!keys.includes(event.key))return;event.preventDefault();const target=event.key==="Home"?0:event.key==="End"?3:(index+(event.key==="ArrowRight"?1:3))%4;selectTab((Object.keys(labels) as Tab[])[target]);tabs.current[target]?.focus();}} className={`border-b-2 px-3 py-4 text-sm focus-visible:outline-2 focus-visible:outline-emerald-300 ${selection.tab===tab?"border-emerald-400 text-emerald-300":"border-transparent text-zinc-400"}`}>{labels[tab]} {!(tab==="diagnostics"&&diagnosticsReady&&diagnostics.length===0)&&<span className="ml-2 rounded-full bg-amber-400/15 px-2 py-0.5 text-xs text-amber-200">{tab==="diagnostics"&&!diagnosticsReady?"Unavailable":groups[tab].length}</span>}</button>)}</div>
  {!emptyDiagnostics&&<p className="mt-3 text-sm text-zinc-300">Requests needing information: {[...submissions,...claims].filter(item=>item.status==="Needs More Information").length} · {submissions.filter(item=>item.status==="Pending Review").length} submissions and {claims.filter(item=>item.status==="Pending").length} claims awaiting review.</p>}
   {!emptyDiagnostics&&<div className="my-5 flex flex-wrap items-end gap-3"><label className="min-w-0 flex-1 text-sm text-zinc-300">Search by game name<input type="search" value={selection.search} onChange={event=>{choose({...selection,search:event.target.value,item:"",page:1},true);setMobileDetail(false);}} className="mt-2 block w-full rounded-lg border border-white/15 bg-black/30 p-3"/></label><label className="max-w-full text-sm text-zinc-300">Status filter<select value={effectiveFilter} onChange={event=>{choose({...selection,filter:event.target.value,item:"",page:1});setMobileDetail(false);}} className="mt-2 block max-w-full rounded-lg border border-white/15 bg-[#101310] p-3">{statusFilters.map(filter=><option key={filter} value={filter} disabled={filter==="Current Hub feedback"&&!feedbackCountsReady}>{filter}{filter==="Needs More Information"?` (${items.filter(item=>item.status===filter).length})`:""}</option>)}</select></label></div>}
   {!emptyDiagnostics&&<p role="status" className="mb-3 text-xs text-zinc-400">{selection.tab==="games"?`${visible.length} of ${items.length} games shown. Select a game card below to manage its playtests and feedback.`:selection.tab==="submissions"?`Showing ${submissionPagination.startIndex+1}–${submissionPagination.endIndex} of ${orderedItems.length} submissions · newest first. Ten per page.`:`${visible.length} of ${items.length} shown. Switching tabs keeps campaign form edits on this page; refreshing does not save them.`}</p>}
   {selection.tab==="submissions"&&submissionPagination.pageCount>1&&<nav aria-label="Game submission pages" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#77f29b]/20 bg-[#0d110f] px-4 py-3 shadow-[0_8px_24px_rgba(0,0,0,0.16)]">
    <div className="min-w-0"><p className="text-sm font-semibold text-zinc-100">Submission page <span className="text-[#77f29b]">{submissionPagination.currentPage}</span> <span className="font-normal text-zinc-500">of {submissionPagination.pageCount}</span></p><p className="mt-0.5 text-xs text-zinc-400">Showing {submissionPagination.startIndex+1}–{submissionPagination.endIndex} of {orderedItems.length} · newest first</p></div>
    <div className="flex items-center gap-2">
     <button type="button" aria-label="Previous submissions page" onClick={()=>goToSubmissionPage(submissionPagination.currentPage-1)} disabled={submissionPagination.currentPage<=1} className="rounded-lg border border-white/15 bg-white/[0.03] px-3 py-2 text-xs font-semibold text-zinc-200 transition hover:border-[#77f29b]/40 hover:bg-[#77f29b]/[0.06] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-300 disabled:cursor-not-allowed disabled:opacity-35">Previous</button>
     <button type="button" aria-label="Next submissions page" onClick={()=>goToSubmissionPage(submissionPagination.currentPage+1)} disabled={submissionPagination.currentPage>=submissionPagination.pageCount} className="rounded-lg border border-[#77f29b]/30 bg-[#77f29b]/10 px-3 py-2 text-xs font-semibold text-[#baf8ca] transition hover:bg-[#77f29b]/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-300 disabled:cursor-not-allowed disabled:opacity-35">Next</button>
    </div>
   </nav>}
   {selection.tab==="diagnostics"&&!emptyDiagnostics&&diagnosticsNotice}
   {selection.tab==="diagnostics"&&diagnostics.length>0&&<p className="mb-4 text-sm text-zinc-400">Runs are linked to their submitted game and stored build identifier. Showing up to the latest 50 runs across your games. Technical results do not rate gameplay quality.</p>}
   {selection.tab==="diagnostics"&&!diagnosticsReady&&<WorkspaceRetry message="Diagnostics could not be loaded. Refresh to retry; your games and campaign actions remain available."/>}
   {emptyDiagnostics&&<div className="mt-5 flex min-h-40 items-center justify-center rounded-xl border-2 border-dashed border-white/25 bg-[#0d110f] px-5 py-10 text-center text-lg font-semibold text-zinc-300">No diagnostics yet</div>}
   {visible.length===0&&selection.tab!=="diagnostics"&&<div className="rounded-xl border border-white/10 bg-[#0d110f] p-7"><h2 className="font-semibold">{items.length?"No matching results":`No ${labels[selection.tab].toLowerCase()} yet`}</h2><p className="mt-2 text-sm text-zinc-400">{items.length?"Try another game name or status filter.":selection.tab==="games"?"Approved developer relationships appear here. Check submissions and claims for review progress.":"Add or claim a game to get started. Review reasons will appear with your records."}</p>{items.length>0&&<button className="mt-4 rounded-lg border border-white/20 px-4 py-2 text-sm" onClick={()=>choose({...selection,filter:"All",search:"",item:"",page:1})}>Clear search and filters</button>}</div>}
  {emptyDiagnostics ? null : selection.tab==="games" ? <div className="space-y-3" aria-label="My games">
   {visible.map(item=><article key={item.id} data-workspace-game-card={item.id} className={`overflow-hidden rounded-2xl border transition-colors ${selected?.id===item.id?"border-emerald-300/50 bg-[#101b14] shadow-[0_0_0_1px_rgba(110,231,183,0.06)]":"border-white/10 bg-[#0d110f] hover:border-white/20"}`}>
    <button type="button" onClick={()=>selected?.id===item.id?choose({...selection,item:""}):selectItem(item.id)} aria-expanded={selected?.id===item.id} aria-controls={`workspace-game-panel-${item.id}`} aria-current={selected?.id===item.id?"true":undefined} className="flex w-full min-w-0 items-center gap-4 p-4 text-left transition-colors hover:bg-white/[0.025] focus-visible:outline-2 focus-visible:outline-emerald-300 sm:gap-5 sm:p-5">
     <div className="size-16 shrink-0 overflow-hidden rounded-xl border border-white/10 bg-black/40 sm:size-20">{item.image?<img src={item.image} alt="" className="h-full w-full object-cover"/>:<div className="flex h-full items-center justify-center text-xs text-zinc-500">No cover</div>}</div>
     <div className="min-w-0 flex-1">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1"><h2 className="break-words text-base font-semibold text-white sm:text-lg">{item.title}</h2>{selected?.id===item.id&&<span className="rounded-full border border-emerald-300/25 bg-emerald-300/10 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-emerald-200">Selected</span>}</div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
       <span className={`text-xs font-medium ${["FAILED","BLOCKED","Rejected"].includes(item.status)?"text-red-200":item.status==="Needs More Information"?"text-amber-200":"text-emerald-200"}`}>{item.status}</span>
       {item.platformLabel&&<span className="rounded-md border border-[#77f29b]/20 bg-[#77f29b]/[0.05] px-2 py-0.5 text-[11px] font-medium text-[#b9f9ca]">{item.platformLabel}</span>}
       {item.context&&<span className="text-xs text-zinc-400">{item.context}</span>}
      </div>
      {item.feedback&&<p className="mt-2 line-clamp-1 text-xs text-zinc-400">{item.feedback}</p>}
      {item.summaryStats&&item.summaryStats.length>0&&<div className="mt-3 flex flex-wrap gap-2">{item.summaryStats.map(stat=><span key={stat.label} className="inline-flex items-center gap-1.5 rounded-md border border-white/10 bg-black/20 px-2 py-1 text-[11px] text-zinc-400"><span>{stat.label}</span><strong className="font-semibold text-zinc-200">{stat.value}</strong></span>)}</div>}
     </div>
     <div className="flex shrink-0 items-center"><DisclosureControl expanded={selected?.id===item.id}/></div>
    </button>
    {item.bookTesterHref&&<div className="px-4 pb-4 sm:px-5"><a href={item.bookTesterHref} className="inline-flex rounded-lg border border-emerald-300/30 bg-emerald-300/10 px-4 py-2 text-sm font-semibold text-emerald-200 transition hover:bg-emerald-300/15">Book a Tester</a></div>}
    {selected?.id===item.id&&<div id={`workspace-game-panel-${item.id}`} ref={panel} role="tabpanel" aria-labelledby={`workspace-tab-games`} tabIndex={-1} data-workspace-item={item.id} className="border-t border-emerald-300/15 bg-[#0a0e0c] px-3 py-4 outline-none sm:px-5 sm:py-6">
     <div className="min-w-0 [overflow-wrap:anywhere]">{item.content}</div>
    </div>}
   </article>)}
  </div> : <div className="grid min-w-0 items-start gap-5 lg:grid-cols-[minmax(240px,0.36fr)_minmax(0,1fr)]">
   <div className={`min-w-0 max-h-[45vh] space-y-3 overflow-y-auto lg:max-h-none lg:overflow-visible ${mobileDetail?"hidden lg:block":""}`} aria-label={`${labels[selection.tab]} list`}>{visible.map(item=><div key={item.id} className={`min-w-0 rounded-xl border p-3 ${selected?.id===item.id?"border-emerald-300/40 bg-[#142019]":"border-white/10 bg-[#0d110f]"}`}><button type="button" onClick={()=>selectItem(item.id)} aria-current={selected?.id===item.id?"true":undefined} className="flex w-full min-w-0 gap-3 text-left focus-visible:outline-2 focus-visible:outline-emerald-300"><div className="flex h-14 w-16 shrink-0 items-center justify-center overflow-hidden rounded-md bg-black/40">{item.image?<img src={item.image} alt="" className="h-full w-full object-cover"/>:<span className="text-[10px] text-zinc-500">No cover</span>}</div><div className="min-w-0"><p className="break-words text-sm font-semibold text-white">{item.title}</p><div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1"><p className={`text-xs ${["FAILED","BLOCKED","Rejected"].includes(item.status)?"text-red-200":item.status==="Needs More Information"?"text-amber-200":"text-emerald-200"}`}>{item.status}</p></div><p className="mt-1 break-words text-xs text-zinc-400">{item.context}</p></div></button>{item.status==="Needs More Information"&&<p className="mt-3 text-xs text-amber-200">{item.missingCount?`${item.missingCount} required details need correction`:"See the reviewer request"}</p>}{item.correctionHref&&<a href={item.correctionHref} className="mt-3 block rounded-lg bg-emerald-400 px-3 py-2 text-center text-xs font-semibold text-black">{selection.tab==="submissions"?submissionReviewPresentation(item.status).action:"Complete information"}</a>}{item.feedback&&<p className="mt-3 whitespace-pre-line text-xs text-zinc-400">{item.feedback}</p>}</div>)}</div>
   <div ref={panel} tabIndex={-1} className={`min-w-0 rounded-xl [overflow-wrap:anywhere] focus:outline-none ${mobileDetail?"":"hidden lg:block"}`}>
    {mobileDetail&&<button type="button" onClick={()=>{setMobileDetail(false);choose({...selection,item:""});}} className="mb-4 rounded-lg border border-white/20 px-4 py-2 text-sm lg:hidden">Back to list</button>}
    {(Object.keys(groups) as Tab[]).map(tab=><section key={tab} role="tabpanel" id={`workspace-panel-${tab}`} aria-labelledby={`workspace-tab-${tab}`} hidden={selection.tab!==tab}>{groups[tab].map(item=><div key={item.id} data-workspace-item={item.id} hidden={selected?.id!==item.id}>{item.content}</div>)}</section>)}
   </div>
  </div>}
  {showPlan&&selection.tab==="games"&&<div className="mt-6"><DeveloperPlanSummary/></div>}
  {extras&&<section aria-label="Developer experience" className="mt-8 rounded-xl border border-white/10 bg-[#0d110f] p-4"><h2 className="text-base font-semibold text-zinc-100">Developer experience</h2><p className="mt-1 text-sm text-zinc-400">Account-wide developer XP and progress. Game diagnostics are in the Diagnostics tab.</p>{extras}</section>}
 </div></DeveloperPlanProvider>;
}
