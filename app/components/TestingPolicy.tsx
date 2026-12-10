"use client";
import AvailabilityPreference from "./AvailabilityPreference";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase";
import { GAME_GENRES, normalizeGenrePreferences } from "@/lib/genres";
import { TesterRankSummary } from "./TesterRankSummary";
import {RANKS} from "@/lib/tester-rank";
export {RANKS} from "@/lib/tester-rank";
import {FEEDBACK_QUALITY_CRITERIA,feedbackQualityLabel,type FeedbackQualityRecord,type FeedbackAppeal} from "@/lib/feedback-review";
export const QUALITY_CRITERIA=Object.fromEntries(Object.entries(FEEDBACK_QUALITY_CRITERIA).map(([key,value])=>[key,value.label]));

export function QualityGuidance({ collapsible = false, title = "Feedback and XP guide", children }: { collapsible?: boolean; title?: string; children?: React.ReactNode }) {
    const content = <div className="space-y-3 text-sm leading-6 text-zinc-400">
      <ul className="list-disc space-y-1 pl-5">{Object.values(QUALITY_CRITERIA).map(c => <li key={c}>{c}</li>)}</ul>
      <p>Useful praise and honest criticism earn equal treatment. An admin first assesses credible originality/non-spam and relevance, then awards 0 to 100 XP for feedback quality in 20 XP steps. This is an assessment of usefulness, not automated originality verification or proof of subjective opinions. Finding no bugs is valid.</p>
      <p>Game scores, positivity, polished English, length and time played do not determine admin quality XP. A developer marking accepted feedback Useful adds a separate one-time +5 Tester XP bonus; Not useful adds none. Do not invent bugs or criticism.</p>
    </div>;
    if (collapsible) return <details className="group my-4 rounded-xl border border-white/[0.08] bg-white/[0.015]">
      <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm [&::-webkit-details-marker]:hidden"><span className="font-medium text-zinc-300">{title} <span className="ml-2 font-normal text-zinc-500">Up to 100 quality XP per report</span></span><span className="text-xs text-zinc-500"><span className="group-open:hidden">Show guide +</span><span className="hidden group-open:inline">Hide guide −</span></span></summary>
      <div className="border-t border-white/[0.06] px-5 py-4">{content}{children}</div>
    </details>;
    return <aside className="my-4 space-y-3 rounded-xl border border-white/10 p-4"><p className="text-sm font-semibold text-white">How feedback earns XP</p>{content}</aside>;
}
type Progress = {
    rank: number;
    xp: number;
    accepted: number;
    reviewed: number;
    passed: number;
    genres: string[];
};
export function TesterRankPanel({onProgress,revision=0}: {onProgress?: (data: Progress) => void;revision?:number}) {
    const [data, setData] = useState<Progress | null>(null);
    const [error, setError] = useState("");
    useEffect(() => {
        let active = true;
        void createClient().rpc("get_my_testing_progress").then(({ data, error }) => {
            if (active) {
                setData(data);
                if (data) onProgress?.(data);
                setError(error?.message || "");
            }
        });
        return () => { active = false; };
    }, [onProgress,revision]);
    if (error)
        return <p role="alert">Tester progress unavailable: {error}</p>;
    if (!data)
        return <p>Loading tester rank…</p>;
    return <TesterRankSummary data={data} ranks={RANKS}/>;
}

export function GenrePreferences() {
    const [mappingReady, setMappingReady] = useState(false);
    const [selected, setSelected] = useState<string[]>([]);
    const [status, setStatus] = useState("");
    const [busy, setBusy] = useState(true);
    useEffect(() => {
        let active = true;
        const client = createClient();
        void Promise.all([
            client.rpc("get_testing_genres"), client.rpc("get_my_testing_progress")
        ]).then(([options, progress]) => {
            if (!active) return;
            const ready = options.data?.length === GAME_GENRES.length && options.data.every((g: string) => GAME_GENRES.some(option => option === g));
            setMappingReady(!!ready);
            setSelected(normalizeGenrePreferences(progress.data?.genres || []));
            setStatus(options.error?.message || progress.error?.message || (!ready ? "Your saved preferences remain active. Genre updates will be available shortly." : ""));
            setBusy(false);
        });
        return () => { active = false; };
    }, []);
    async function save() {
        setBusy(true);
        const { error } = await createClient().rpc("update_my_testing_genres", { p_genres: selected });
        setStatus(error?.message || "Preferences saved. These are interests, not verified expertise.");
        setBusy(false);
    }
    return (
        <section id="testing-interests" className="my-6 scroll-mt-24 rounded-2xl border border-[#77f29b]/20 bg-[#0d110f] p-5 sm:p-7">
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#77f29b]">Tester interests</p>
            <h2 className="mt-2 text-lg font-semibold text-white">Preferred testing genres</h2>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-zinc-400">Select any genres you enjoy testing. You can change these at any time. These are interests, not verified expertise.</p>
            <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
                {GAME_GENRES.map(g => (
                    <label key={g} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-white/10 bg-[#090b0a] px-3 py-2.5 text-sm text-zinc-200 transition hover:border-[#77f29b]/30 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-60">
                        <input type="checkbox" disabled={busy} checked={selected.includes(g)} onChange={e => setSelected(s => e.target.checked ? [...s, g] : s.filter(x => x !== g))} className="h-4 w-4 shrink-0 accent-[#77f29b]"/>
                        <span>{g}</span>
                    </label>
                ))}
            </div>
            <div className="mt-5 flex flex-col items-start gap-3 sm:flex-row sm:items-center">
                <button type="button" disabled={busy || !mappingReady} onClick={() => void save()} className="rounded-lg bg-[#77f29b] px-5 py-3 text-sm font-bold text-[#071009] transition hover:bg-[#8af6a8] disabled:cursor-not-allowed disabled:opacity-50">
                    {busy ? "Loading genres..." : "Save testing genres"}
                </button>
                {status && <p role="status" className="text-sm text-zinc-400">{status}</p>}
            </div>
        </section>
    );
}
export function Reconsideration({testId,reason,appeal,serverNow,onRefresh}: {testId:string;reason:string|null;appeal?:FeedbackAppeal|null;serverNow?:number|null;onRefresh?:()=>Promise<void>}) {
 const [text,setText]=useState(""),[busy,setBusy]=useState(false),[notice,setNotice]=useState("");
 const open=appeal?.state==="provisional_rejection";
 const deadline=appeal?.dispute_deadline?Date.parse(appeal.dispute_deadline):null;
 const windowClosed=deadline!==null&&serverNow!=null&&serverNow>=deadline;
 async function dispute(){setBusy(true);setNotice("");try{const {error}=await createClient().rpc("request_test_reconsideration",{p_test_id:testId,p_reason:text.trim()});if(error){setNotice(error.message);return;}setNotice("Dispute submitted. Your original report and place are preserved until an admin decides.");await onRefresh?.();}catch{setNotice("Could not confirm the dispute. Refresh review status before retrying.");}finally{setBusy(false);}}
 return <section id={"feedback-dispute-"+testId} aria-label="Feedback decision and dispute" className="mt-3 space-y-3 rounded-lg border border-amber-200/20 p-3 text-sm"><p>Review reason: {appeal?.decision_reason||appeal?.rejection_reason||reason||"No recorded reason."}</p>
 {open?<><p>Your feedback was provisionally rejected. Your original report continues to occupy its place. You may send one written dispute within 24 hours of the initial rejection.</p><p>Dispute deadline: {appeal.dispute_deadline?new Date(appeal.dispute_deadline).toLocaleString():"Checking deadline"}</p>{windowClosed?<p>The dispute window has closed. The server will finalise the rejection automatically.</p>:<><label className="block">Additional information or clarification<textarea maxLength={10000} rows={4} value={text} onChange={event=>setText(event.target.value)} disabled={busy} className="mt-2 block w-full rounded border border-white/20 bg-black/30 p-2"/></label><button type="button" disabled={busy||!text.trim()} onClick={()=>void dispute()} className="rounded border border-amber-200/30 px-3 py-2 disabled:opacity-50">Submit one dispute</button></>}</>:
 appeal?.state==="disputed"?<><p>Your dispute is awaiting an admin decision. Your place remains occupied; it does not expire while the dispute is active.</p><p className="whitespace-pre-wrap break-words">Your clarification: {appeal.dispute_text}</p></>:<p>Final rejection. You can test other games now. {appeal?.cooldown_until?<>The 24-hour same-game cooldown ends {new Date(appeal.cooldown_until).toLocaleString()}. After it ends, you may claim a new place if the campaign is open and space is available.</>:"A 24-hour same-game cooldown applies before a new claim."} Your original report remains in history.</p>}
 {notice&&<p role="status">{notice}</p>}<button type="button" disabled={busy} className="text-xs text-zinc-400 underline" onClick={()=>void onRefresh?.()}>Refresh review status</button></section>;
}
export function useTestingCapacityPolicy(){
 const [data,setData]=useState<{places:number;reservation_hours:number;server_now:string;activated_at:string|null}|null>(null);
 useEffect(()=>{let active=true;void createClient().rpc('get_testing_capacity_policy').then(({data,error})=>{if(active&&!error&&data)setData(data);});return()=>{active=false;};},[]);
 return data;
}
export function PlacesRules({inline=false,hours}:{inline?:boolean;hours?:number}){const content=<p className="mt-2">A new confirmed claim reserves one place {hours?`for ${hours} hours`:"until its server-issued deadline"}. Already-issued deadlines are preserved. Starting or refreshing does not extend it. Release or expiry before submission frees the place, with no XP penalty. Expired drafts are kept; reclaim a place before submitting. Submitted feedback, provisional rejections and active disputes keep their place. You have 24 hours from an initial rejection to submit one written dispute. Only final rejection releases the place; a 24-hour same-game cooldown then applies before a new claim. Original reports remain in history. Accepted feedback counts toward the target. Community feedback is separate. Places do not guarantee participation or accepted feedback.</p>;return inline?content:<details className="mt-2 text-sm leading-6 text-zinc-400"><summary className="w-fit cursor-pointer py-2">How places work</summary>{content}</details>;}
export function ReservationReliabilityNotice() {
  const [data, setData] = useState<{ missed_reservations_30d: number; suspended_until: string | null; server_now: string } | null>(null);

  useEffect(() => {
    let active = true;
    const refresh = async () => {
      const { data: result, error } = await createClient().rpc("get_my_reservation_reliability");
      if (active && !error && result) setData(result);
    };
    void refresh();
    window.addEventListener("focus", refresh);
    return () => {
      active = false;
      window.removeEventListener("focus", refresh);
    };
  }, []);

  if (!data) return null;
  const now = Date.parse(data.server_now);
  const suspendedUntil = data.suspended_until ? Date.parse(data.suspended_until) : NaN;
  const missed = Number(data.missed_reservations_30d) || 0;

  if (Number.isFinite(suspendedUntil) && Number.isFinite(now) && suspendedUntil > now) {
    return (
      <div role="alert" className="mt-4 rounded-lg border border-amber-300/25 bg-amber-300/[0.06] px-3 py-2 text-xs leading-5 text-amber-100">
        <strong>New playtest claims are paused until {new Date(suspendedUntil).toLocaleString("en-GB")}.</strong>
        <span className="block text-amber-100/75">Two reservations expired without feedback within 30 days. You can still finish existing work and submit saved feedback.</span>
      </div>
    );
  }

  if (missed >= 2) {
    return <p role="status" className="mt-3 text-xs leading-5 text-amber-200">You have missed {missed} reservations in the last 30 days. A further missed reservation will pause new claims for 72 hours.</p>;
  }

  if (missed === 1) {
    return <p role="status" className="mt-3 text-xs leading-5 text-amber-200">One reservation expired without feedback in the last 30 days. A second missed reservation will pause new claims for 72 hours.</p>;
  }

  return null;
}

export function ReservationNotice({expiresAt,now,hours,claimed=false}:{expiresAt?:string|null;now:number|null;hours?:number;claimed?:boolean}){
 if(!expiresAt&&claimed)return <p className="mt-2 text-xs text-zinc-400">{hours?"Historical reservation: its original transition has not been activated yet.":"Reservation deadline unavailable. Your existing claim is unchanged."}</p>;
 if(!expiresAt)return <p className="mt-2 text-xs text-zinc-400">{now&&hours?`If claimed now: submit by ${new Date(now+hours*3600000).toLocaleString()}. ${hours}-hour reservation begins when confirmed.`:'Reservation deadline will be shown when server rules are available.'}</p>;
 if(now===null)return <p className="mt-2 text-xs text-zinc-400">Checking reservation deadline…</p>;
 const remaining=Date.parse(expiresAt)-now;
 return <p role="status" className={`mt-2 text-sm ${remaining<=86400000?'text-amber-200':'text-zinc-400'}`}>{remaining<=0?'Reservation expired. Your draft is kept. Reclaim a place before submitting.':`${remaining<=86400000?'Final 24 hours · ':''}${Math.ceil(remaining/3600000)}h remaining · Submit by ${new Date(expiresAt).toLocaleString()}.`}</p>;
}
export function CampaignPlaces({
  id,
  refreshKey,
  compact = false,
  showRules = true,
  summaryOnly = false,
  availabilityOptIn = false,
  canRequestAvailability = true,
  showRefreshButton = true,
  testerHubLayout = false,
}: {
  id: string;
  refreshKey?: string;
  compact?: boolean;
  showRules?: boolean;
  summaryOnly?: boolean;
  availabilityOptIn?: boolean;
  canRequestAvailability?: boolean;
  showRefreshButton?: boolean;
  testerHubLayout?: boolean;
}) {
  const [data, setData] = useState<{
    submitted: number;
    testing: number;
    available: number;
    capacity?: number;
    accepted?: number;
    pending?: number;
    awaiting_admin?: number;
    awaiting_tester?: number;
    disputes?: number;
    rejected?: number;
    reservation_hours?: number;
  } | null>(null);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadedId, setLoadedId] = useState("");

  useEffect(() => {
    let active = true;
    void Promise.resolve()
      .then(() => {
        if (active) setLoading(true);
        return createClient().rpc("get_campaign_testing_details", { p_id: id });
      })
      .then(({ data, error }) => {
        if (active) {
          setLoadedId(id);
          setData(data);
          setError(error?.message || (!data ? "Places data unavailable" : ""));
        }
      })
      .catch(() => {
        if (active) {
          setLoadedId(id);
          setData(null);
          setError("Request failed. Retry to check current places.");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id, refreshKey, revision]);

  const current = loadedId === id ? data : null;
  const problem = loadedId === id ? error : "";
  const capacity = current
    ? current.capacity ?? current.submitted + current.testing + current.available
    : 0;
  const acceptedLabel =
    current && typeof current.accepted === "number"
      ? `${current.accepted}/${capacity}`
      : "—";
  const awaitingAdmin =
    current?.awaiting_admin ??
    current?.pending ??
    (current ? Math.max(0, current.submitted - (current.accepted ?? 0)) : 0);
  const capacityLabel = current
    ? compact
      ? current.available === 0
        ? current.submitted >= capacity
          ? "Capacity reached"
          : "All places reserved"
        : "Places available"
      : `${capacity} places`
    : "";

  if (summaryOnly) {
    return (
      <span className="block text-xs leading-4 text-[#77f29b]" role={problem ? "alert" : "status"}>
        {problem
          ? "Places currently unavailable"
          : current
            ? `${current.available} ${current.available === 1 ? "place" : "places"} available`
            : "Checking places…"}
      </span>
    );
  }

  if (testerHubLayout) {
    return (
      <section className="my-3 min-w-0 overflow-hidden rounded-xl border border-white/10 bg-black/15 p-3 sm:p-4" aria-label="Playtest places">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-zinc-400">
            Playtest places
          </p>
          {showRefreshButton && (
            <button
              type="button"
              disabled={loading}
              onClick={() => {
                setLoading(true);
                setRevision(value => value + 1);
              }}
              className="rounded-lg border border-white/15 px-3 py-1.5 text-xs font-medium text-zinc-300 transition hover:border-white/25 hover:bg-white/[0.04] disabled:opacity-50"
            >
              {loading ? "Refreshing…" : "Refresh"}
            </button>
          )}
        </div>

        {problem ? (
          <p className="mt-3 text-sm text-amber-200" role="alert">
            Places unavailable: {problem}
          </p>
        ) : !current ? (
          <p className="mt-3 text-sm text-zinc-400" role="status">
            Loading current places…
          </p>
        ) : (
          <>
            <div className="mt-3 grid min-w-0 grid-cols-2 gap-2.5">
              {[
                { label: "Total places", value: String(capacity), tone: "text-white" },
                { label: "Accepted", value: acceptedLabel, tone: "text-[#b9f9ca]" },
                { label: "Reserved", value: String(current.testing), tone: "text-amber-200" },
                { label: "Available", value: String(current.available), tone: "text-[#77f29b]" },
              ].map((item) => (
                <div key={item.label} className="flex min-h-[72px] min-w-0 flex-col justify-between overflow-hidden rounded-lg border border-white/[0.07] bg-white/[0.025] px-3 py-2.5">
                  <p className="min-w-0 text-[11px] font-semibold leading-4 text-zinc-400">
                    {item.label}
                  </p>
                  <p className={`mt-1 text-xl font-semibold leading-6 tabular-nums ${item.tone}`}>
                    {item.value}
                  </p>
                </div>
              ))}
            </div>
            <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-zinc-500">
              <span>{awaitingAdmin} awaiting admin review</span>
              {current.awaiting_tester ? <span>{current.awaiting_tester} provisional rejections</span> : null}
              {current.disputes ? <span>{current.disputes} active disputes</span> : null}
              {current.rejected ? <span>{current.rejected} rejected</span> : null}
            </div>
          </>
        )}

        {!compact && showRules && <PlacesRules hours={current?.reservation_hours} />}
        {availabilityOptIn && current && (
          <AvailabilityPreference id={id} available={current.available} canRequest={canRequestAvailability} />
        )}
      </section>
    );
  }

  return (
    <div className="my-2">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <p className="min-w-0 text-sm text-zinc-300" role={problem ? "alert" : "status"}>
          {problem
            ? `Places unavailable: ${problem}`
            : current
              ? `${capacityLabel}${current && typeof current.accepted === "number" && current.capacity ? ` | ${current.accepted}/${current.capacity} accepted` : ""} | ${current.awaiting_admin ?? current.pending ?? Math.max(0, current.submitted - (current.accepted ?? 0))} awaiting admin review${current.awaiting_tester ? ` | ${current.awaiting_tester} provisional rejection` : ""}${current.disputes ? ` | ${current.disputes} active dispute` : ""} | ${current.testing} reserved | ${current.available} available`
              : "Loading places…"}
        </p>
        {showRefreshButton && (
          <button
            type="button"
            disabled={loading}
            onClick={() => {
              setLoading(true);
              setRevision(value => value + 1);
            }}
            className="rounded border border-white/20 px-3 py-2 text-sm text-zinc-300 disabled:opacity-50"
          >
            {loading ? "Refreshing places…" : "Refresh places"}
          </button>
        )}
      </div>
      {!compact && showRules && <PlacesRules hours={current?.reservation_hours} />}
      {availabilityOptIn && current && (
        <AvailabilityPreference id={id} available={current.available} canRequest={canRequestAvailability} />
      )}
    </div>
  );
}

export function FeedbackSignal({ testId }: {
    testId: string;
}) {
    const [signal, setSignal] = useState("helpful");
    const [reason, setReason] = useState("");
    const [status, setStatus] = useState("");
    const [busy, setBusy] = useState(false);
    async function send() { setBusy(true); const { error } = await createClient().rpc("signal_test_feedback", { p_test_id: testId, p_signal: signal, p_reason: reason }); setStatus(error?.message || "Signal saved for moderator consideration. XP and rank are unchanged."); setBusy(false); }
    return <div className="mt-3 text-sm"><label>Feedback quality signal <select className="bg-black" value={signal} onChange={e => setSignal(e.target.value)}><option value="helpful">Helpful</option><option value="concern">Specific quality concern</option></select></label><label className="block">Reason<textarea className="block w-full bg-black p-2" value={reason} onChange={e => setReason(e.target.value)}/></label><p>Disagreement with a rating is not a quality concern. Signals do not award or remove XP.</p><button disabled={busy || !reason.trim()} onClick={send} className="rounded border px-3 py-2">Save signal</button><p role="status">{status}</p></div>;
}
type QualityReport = FeedbackQualityRecord & {
    id: string;
    outcome: string;
    overall: number | null;
    enjoyed: string | null;
    frustrations: string | null;
    improvement: string | null;
    bugs: string | null;
    feedback: string | null;
};
export function DeveloperQualityReports({ campaignId }: {
    campaignId: string;
}) {
    const [reports, setReports] = useState<QualityReport[]>([]);
    const [error, setError] = useState("");
    useEffect(() => { let active = true; void createClient().rpc("get_developer_quality_reports", { p_playtest_id: campaignId }).then(({ data, error }) => { if (active) {
        setReports(data || []);
        setError(error?.message || "");
    } }); return () => { active = false; }; }, [campaignId]);
    return <section className="my-4 rounded-xl border border-white/10 p-4"><h3 className="font-semibold">Independent reports and quality signals</h3><CampaignPlaces id={campaignId}/><p className="my-2 text-sm text-zinc-400">Pending reports, provisional rejections and active disputes occupy a place. Accepted reports count toward the target. Only final rejection releases the place and starts the same-game cooldown. Small samples are early feedback, not statistical confidence. Community responses are separate. The platform allowance does not prevent public link sharing or feedback collected elsewhere.</p>{error && <p role="alert">{error}</p>}{reports.map(r => <details key={r.id} className="my-3 rounded border border-white/10 p-3"><summary>Independent report · {r.outcome} · Overall {r.overall ?? "unrated"}</summary><p className="mt-2 text-xs text-zinc-400">{feedbackQualityLabel(r)}</p>{([['What worked', r.enjoyed], ['What did not', r.frustrations], ['Improvement', r.improvement], ['Bugs', r.bugs], ['Additional feedback', r.feedback]] as const).map(([label, text]) => <div className="my-2" key={label}><h4 className="font-semibold">{label}</h4><p className="whitespace-pre-wrap">{text || "Not provided"}</p></div>)}<FeedbackSignal testId={r.id}/></details>)}</section>;
}
