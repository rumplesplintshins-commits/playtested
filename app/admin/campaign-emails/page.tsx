import Link from "next/link";
import SiteHeader from "@/app/components/SiteHeader";
import { createClient } from "@/lib/supabase-server";
import { requireAdmin } from "@/lib/admin-server";

export const instant = false;

const PAGE_SIZE = 10;

type Delivery = {
  campaign_id: string | null; campaign_title: string | null; developer_id: string | null; status: string | null;
  attempt_count: number | null; created_at: string | null; attempted_at: string | null; sent_at: string | null;
  last_error: string | null; total_count: number;
};

const date = (value: string | null) => value ? new Date(value).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }) + " UTC" : "—";

export default async function CampaignEmailAdminPage({ searchParams }: { searchParams: Promise<{ page?: string; zoho?: string }> }) {
  const access = await requireAdmin();
  if (access.status !== 200) return <main className="min-h-screen bg-[#090b0a] p-8 text-zinc-100">Administrator access required.</main>;

  const params = await searchParams;
  const zohoStatus = params.zoho === "connected" || params.zoho === "error" ? params.zoho : null;
  const requestedPage = Number.parseInt(params.page || "1", 10);
  const page = Number.isFinite(requestedPage) ? Math.max(1, Math.min(100000, requestedPage)) : 1;
  const offset = (page - 1) * PAGE_SIZE;
  const { data, error } = await (await createClient()).rpc("get_campaign_completion_email_status_page", {
    p_limit: PAGE_SIZE,
    p_offset: offset,
  });
  const result = (data || []) as Delivery[];
  const totalCount = Number(result[0]?.total_count || 0);
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  const rows = result.filter((row): row is Delivery & { campaign_id: string; campaign_title: string; status: string } => Boolean(row.campaign_id && row.campaign_title && row.status));
  const pageHref = (value: number) => value === 1 ? "/admin/campaign-emails" : `/admin/campaign-emails?page=${value}`;

  return <main className="min-h-screen bg-[#090b0a] text-zinc-100"><SiteHeader/><article className="mx-auto max-w-6xl px-5 py-10">
    <Link href="/admin/submissions" className="text-sm text-emerald-300 underline">Back to submission review</Link>
    <h1 className="mt-5 text-3xl font-bold">Campaign completion emails</h1>
    {zohoStatus === "connected" && <p role="status" className="mt-4 rounded-xl border border-emerald-400/30 bg-emerald-400/10 p-4 text-sm text-emerald-200">Zoho mail is connected. The outgoing sender name has been set to Playtested.</p>}
    {zohoStatus === "error" && <p role="alert" className="mt-4 rounded-xl border border-amber-300/30 bg-amber-300/5 p-4 text-sm text-amber-200">Zoho authorisation was not completed. Please reconnect and approve the requested permissions.</p>}
    <p className="mt-2 max-w-3xl text-sm leading-6 text-zinc-400">Delivery status for campaigns that reached their accepted feedback target. Pending and failed messages are listed here; uncertain outcomes are held for manual checking to avoid duplicate mail.</p>
    {error ? <p role="alert" className="mt-6 rounded-xl border border-amber-300/30 bg-amber-300/5 p-4">Could not load campaign email status. Confirm administrator access and the campaign email pagination migration.</p> : !totalCount ? <p className="mt-6 rounded-xl border border-white/10 bg-[#101210] p-5 text-sm text-zinc-400">No campaign completion emails have been queued.</p> : <>
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3 text-sm text-zinc-400">
        <p>Showing {offset + 1}–{Math.min(offset + rows.length, totalCount)} of {totalCount} campaign emails</p>
        <p>Page {page} of {totalPages}</p>
      </div>
      <div className="mt-3 space-y-3">{rows.map(row => <section key={row.campaign_id} className="rounded-xl border border-zinc-800 bg-[#101210] p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="font-semibold">{row.campaign_title}</h2><p className="mt-1 text-xs text-zinc-500">Campaign {row.campaign_id}</p></div><span className={`rounded-full border px-2.5 py-1 text-xs font-medium ${row.status === "sent" ? "border-emerald-300/30 text-emerald-300" : row.status === "failed" || row.status === "unknown" || row.status === "test_sent" ? "border-amber-300/30 text-amber-200" : "border-white/15 text-zinc-300"}`}>{row.status === "test_sent" ? "test recipient only" : row.status}</span></div>
        <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-3"><div><dt className="text-xs text-zinc-500">Queued</dt><dd>{date(row.created_at)}</dd></div><div><dt className="text-xs text-zinc-500">Last attempt</dt><dd>{date(row.attempted_at)}</dd></div><div><dt className="text-xs text-zinc-500">Sent</dt><dd>{date(row.sent_at)}</dd></div><div><dt className="text-xs text-zinc-500">Attempts</dt><dd>{row.attempt_count ?? 0}</dd></div></dl>
        {row.last_error && <p className="mt-3 break-words text-sm text-amber-200">{row.last_error}</p>}
      </section>)}</div>
      <nav aria-label="Campaign email pages" className="mt-6 flex items-center justify-between border-t border-zinc-800 pt-5">
        {page > 1 ? <Link rel="prev" href={pageHref(page - 1)} className="rounded-lg border border-zinc-700 px-4 py-2 text-sm text-zinc-200 hover:border-emerald-400">← Previous</Link> : <span className="rounded-lg border border-zinc-800 px-4 py-2 text-sm text-zinc-600">← Previous</span>}
        <span className="text-xs text-zinc-500">{PAGE_SIZE} per page</span>
        {page < totalPages ? <Link rel="next" href={pageHref(page + 1)} className="rounded-lg border border-zinc-700 px-4 py-2 text-sm text-zinc-200 hover:border-emerald-400">Next →</Link> : <span className="rounded-lg border border-zinc-800 px-4 py-2 text-sm text-zinc-600">Next →</span>}
      </nav>
    </>}
  </article></main>;
}
