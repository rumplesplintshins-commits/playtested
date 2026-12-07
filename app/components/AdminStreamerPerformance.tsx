"use client";

import { useEffect, useState } from "react";
import DisclosureControl from "./DisclosureControl";

type Streamer = {
  slug: string;
  display_name: string;
  active: boolean;
  signups: number;
  signups_7d: number;
  signups_30d: number;
  testers: number;
  active_testers: number;
  developers: number;
};
type Totals = Omit<Streamer, "slug" | "display_name" | "active">;
type Data = { totals: Totals; streamers: Streamer[] };

function referralUrl(slug: string) {
  return `https://playtested.co.uk/login?mode=signup&role=tester&ref=${encodeURIComponent(slug)}`;
}

function Metrics() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [copied, setCopied] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      setError("");
      try {
        const response = await fetch("/api/admin/analytics/streamers", { cache: "no-store", signal: controller.signal });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Streamer analytics could not be loaded.");
        if (!controller.signal.aborted) setData(result);
      } catch (e) {
        if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "Streamer analytics could not be loaded.");
      }
    })();
    return () => controller.abort();
  }, [retry]);

  async function copyLink(slug: string) {
    try {
      await navigator.clipboard.writeText(referralUrl(slug));
      setCopied(slug);
    } catch {
      setCopied("error");
    }
  }

  return <div className="space-y-4 border-t border-white/10 p-4 sm:p-5">
    <p className="text-sm text-zinc-400">New accounts are attributed to the first valid creator link used during signup. Returning accounts cannot overwrite an existing attribution. Active testers are referred accounts with the Tester role and at least one accepted playtest. These are registered accounts, not link clicks.</p>
    {error ? <p role="alert" className="text-sm text-amber-200">{error} <button type="button" onClick={() => setRetry(n => n + 1)} className="underline">Retry</button></p> : !data ? <p role="status" className="text-sm text-zinc-400">Loading streamer performance…</p> : <>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {([
          ["Attributed signups", data.totals.signups],
          ["New signups · 7 days", data.totals.signups_7d],
          ["New signups · 30 days", data.totals.signups_30d],
          ["Tester accounts", data.totals.testers],
          ["Active testers", data.totals.active_testers],
          ["Developer accounts", data.totals.developers],
        ] as const).map(([label, value]) => <div key={label} className="rounded-lg border border-white/10 bg-white/[0.02] p-4"><p className="text-sm text-zinc-400">{label}</p><p className="mt-2 text-2xl font-semibold tabular-nums">{value.toLocaleString()}</p></div>)}
      </div>
      {!data.streamers.length ? <p className="text-sm text-zinc-400">No featured streamers have been configured yet.</p> : <div className="overflow-x-auto rounded-lg border border-white/10">
        <table className="w-full text-left text-sm">
          <thead className="bg-white/[0.03] text-zinc-400"><tr><th className="p-3">Streamer</th><th className="p-3">Signups</th><th className="p-3">7 days</th><th className="p-3">30 days</th><th className="p-3">Testers</th><th className="p-3">Active testers</th><th className="p-3">Developers</th><th className="p-3">Referral link</th></tr></thead>
          <tbody>{data.streamers.map(streamer => <tr key={streamer.slug} className="border-t border-white/10 align-top">
            <td className="p-3 font-medium">{streamer.display_name}{!streamer.active && <span className="ml-2 text-xs text-zinc-500">Inactive</span>}</td>
            <td className="p-3 tabular-nums">{streamer.signups}</td><td className="p-3 tabular-nums">{streamer.signups_7d}</td><td className="p-3 tabular-nums">{streamer.signups_30d}</td><td className="p-3 tabular-nums">{streamer.testers}</td><td className="p-3 tabular-nums">{streamer.active_testers}</td><td className="p-3 tabular-nums">{streamer.developers}</td>
            <td className="p-3"><button type="button" onClick={() => void copyLink(streamer.slug)} className="whitespace-nowrap rounded-lg border border-emerald-400/40 px-3 py-2 text-xs text-emerald-200 hover:bg-emerald-400/10">Copy link</button>{copied===streamer.slug&&<span className="ml-2 text-xs text-emerald-300">Copied</span>}{copied==="error"&&<span className="ml-2 text-xs text-amber-200">Copy unavailable</span>}</td>
          </tr>)}</tbody>
        </table>
      </div>}
    </>}
  </div>;
}

export default function AdminStreamerPerformance() {
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);
  return <section className="my-6 min-w-0 overflow-hidden rounded-2xl border border-zinc-800 bg-[#101210]">
    <button type="button" aria-expanded={open} aria-controls="streamer-performance-content" onClick={() => { setOpen(!open); setLoaded(true); }} className="flex w-full items-center justify-between gap-4 p-5 text-left focus-visible:outline-2 focus-visible:outline-emerald-300">
      <span><span className="block text-lg font-semibold">Streamer Performance</span><span className="mt-1 block text-sm text-zinc-400">Creator-attributed registrations and tester activity</span></span>
      <DisclosureControl expanded={open}/>
    </button>
    <div id="streamer-performance-content" hidden={!open}>{loaded && <Metrics/>}</div>
  </section>;
}
