import Link from "next/link";
import SiteHeader from "@/app/components/SiteHeader";
import { createClient } from "@/lib/supabase-server";
import { requireAdmin } from "@/lib/admin-server";

export const instant = false;

type Delivery = {
  campaign_id: string; campaign_title: string; developer_id: string; status: string;
  attempt_count: number; created_at: string; attempted_at: string | null; sent_at: string | null; last_error: string | null;
};

const date = (value: string | null) => value ? new Date(value).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }) + " UTC" : "—";

export default async function CampaignEmailAdminPage() {
  const access = await requireAdmin();
  if (access.status !== 200) return <main className="min-h-screen bg-[#090b0a] p-8 text-zinc-100">Administrator access required.</main>;
  const { data, error } = await (await createClient()).rpc("get_campaign_completion_email_status");
  const rows = (data || []) as Delivery[];
  return <main className="min-h-screen bg-[#090b0a] text-zinc-100"><SiteHeader/><article className="mx-auto max-w-6xl px-5 py-10">
    <Link href="/admin/submissions" className="text-sm text-emerald-300 underline">Back to submission review</Link>
    <h1 className="mt-5 text-3xl font-bold">Campaign completion emails</h1>
    <p className="mt-2 max-w-3xl text-sm leading-6 text-zinc-400">Delivery status for campaigns that reached their accepted feedback target. Pending and failed messages are listed here; uncertain outcomes are held for manual checking to avoid duplicate mail.</p>
    {error ? <p role="alert" className="mt-6 rounded-xl border border-amber-300/30 bg-amber-300/5 p-4">Could not load campaign email status. Confirm administrator access and the completion email migration.</p> : !rows.length ? <p className="mt-6 rounded-xl border border-white/10 bg-[#101210] p-5 text-sm text-zinc-400">No campaign completion emails have been queued.</p> : <div className="mt-6 space-y-3">{rows.map(row => <section key={row.campaign_id} className="rounded-xl border border-zinc-800 bg-[#101210] p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="font-semibold">{row.campaign_title}</h2><p className="mt-1 text-xs text-zinc-500">Campaign {row.campaign_id}</p></div><span className={`rounded-full border px-2.5 py-1 text-xs font-medium ${row.status === "sent" ? "border-emerald-300/30 text-emerald-300" : row.status === "failed" || row.status === "unknown" || row.status === "test_sent" ? "border-amber-300/30 text-amber-200" : "border-white/15 text-zinc-300"}`}>{row.status === "test_sent" ? "test recipient only" : row.status}</span></div>
      <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-3"><div><dt className="text-xs text-zinc-500">Queued</dt><dd>{date(row.created_at)}</dd></div><div><dt className="text-xs text-zinc-500">Last attempt</dt><dd>{date(row.attempted_at)}</dd></div><div><dt className="text-xs text-zinc-500">Sent</dt><dd>{date(row.sent_at)}</dd></div><div><dt className="text-xs text-zinc-500">Attempts</dt><dd>{row.attempt_count}</dd></div></dl>
      {row.last_error && <p className="mt-3 break-words text-sm text-amber-200">{row.last_error}</p>}
    </section>)}</div>}
  </article></main>;
}
