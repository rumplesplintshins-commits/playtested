import Link from "next/link";
import { connection } from "next/server";
import SiteHeader from "@/app/components/SiteHeader";
import { analyticsService, requireAdmin } from "@/lib/admin-server";

export const instant = false;

const PAGE_SIZE = 10;

type CompletionEmail = {
  campaign_id: string;
  developer_id: string;
  status: string;
  attempt_count: number;
  created_at: string;
  attempted_at: string | null;
  sent_at: string | null;
  last_error: string | null;
};

type FeedbackEmail = {
  test_id: string;
  campaign_id: string;
  developer_id: string;
  game_title: string;
  status: string;
  attempt_count: number;
  created_at: string;
  attempted_at: string | null;
  sent_at: string | null;
  last_error: string | null;
};

type ApprovalEmail = {
  submission_id: string;
  developer_id: string;
  game_title: string;
  status: string;
  attempt_count: number;
  created_at: string;
  attempted_at: string | null;
  sent_at: string | null;
  last_error: string | null;
};

type NeedsInfoEmail = {
  submission_id: string;
  submission_revision: number;
  developer_id: string;
  game_title: string;
  status: string;
  attempt_count: number;
  created_at: string;
  attempted_at: string | null;
  sent_at: string | null;
  last_error: string | null;
};

type Delivery = {
  id: string;
  kind: "campaign_complete" | "feedback_received" | "game_approved" | "needs_more_information";
  label: string;
  title: string;
  campaign_id: string | null;
  detail: string;
  status: string;
  attempt_count: number;
  created_at: string;
  attempted_at: string | null;
  sent_at: string | null;
  last_error: string | null;
};

const date = (value: string | null) =>
  value
    ? new Date(value).toLocaleString("en-GB", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: "UTC",
      }) + " UTC"
    : "—";

const statusClass = (status: string) =>
  status === "sent"
    ? "border-emerald-300/30 text-emerald-300"
    : status === "failed" || status === "unknown" || status === "test_sent"
      ? "border-amber-300/30 text-amber-200"
      : "border-white/15 text-zinc-300";

const statusLabel = (status: string) =>
  status === "test_sent" ? "test recipient only" : status;

export default async function CampaignEmailAdminPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; zoho?: string }>;
}) {
  await connection();
  const access = await requireAdmin();
  if (access.status !== 200) {
    return (
      <main className="min-h-screen bg-[#090b0a] p-8 text-zinc-100">
        Administrator access required.
      </main>
    );
  }

  const params = await searchParams;
  const zohoStatus =
    params.zoho === "connected" || params.zoho === "error"
      ? params.zoho
      : null;
  const requestedPage = Number.parseInt(params.page || "1", 10);
  const page = Number.isFinite(requestedPage)
    ? Math.max(1, Math.min(100000, requestedPage))
    : 1;
  const offset = (page - 1) * PAGE_SIZE;
  const fetchThrough = offset + PAGE_SIZE;

  // This is a server component and the signed-in user is checked as admin
  // above. Use the service client for the two outboxes, which intentionally
  // grant table access only to service_role.
  const admin = analyticsService();
  let queryError = !admin;
  let totalCount = 0;
  let rows: Delivery[] = [];

  if (admin) {
    const [completionResult, feedbackResult, approvalResult, needsInfoResult] = await Promise.all([
      admin
        .from("campaign_completion_emails")
        .select(
          "campaign_id,developer_id,status,attempt_count,created_at,attempted_at,sent_at,last_error",
          { count: "exact" },
        )
        .order("created_at", { ascending: false })
        .range(0, fetchThrough - 1),
      admin
        .from("developer_feedback_emails")
        .select(
          "test_id,campaign_id,developer_id,game_title,status,attempt_count,created_at,attempted_at,sent_at,last_error",
          { count: "exact" },
        )
        .order("created_at", { ascending: false })
        .range(0, fetchThrough - 1),
      admin
        .from("game_approval_emails")
        .select(
          "submission_id,developer_id,game_title,status,attempt_count,created_at,attempted_at,sent_at,last_error",
          { count: "exact" },
        )
        .order("created_at", { ascending: false })
        .range(0, fetchThrough - 1),
      admin
        .from("submission_needs_info_emails")
        .select(
          "submission_id,submission_revision,developer_id,game_title,status,attempt_count,created_at,attempted_at,sent_at,last_error",
          { count: "exact" },
        )
        .order("created_at", { ascending: false })
        .range(0, fetchThrough - 1),
    ]);

    queryError = Boolean(completionResult.error || feedbackResult.error || approvalResult.error || needsInfoResult.error);
    if (!queryError) {
      const completions = (completionResult.data || []) as CompletionEmail[];
      const feedback = (feedbackResult.data || []) as FeedbackEmail[];
      const approvals = (approvalResult.data || []) as ApprovalEmail[];
      const needsInfo = (needsInfoResult.data || []) as NeedsInfoEmail[];
      totalCount =
        (completionResult.count || 0) + (feedbackResult.count || 0) + (approvalResult.count || 0) + (needsInfoResult.count || 0);

      const campaignIds = Array.from(
        new Set([
          ...completions.map((item) => item.campaign_id),
          ...feedback.map((item) => item.campaign_id),
        ]),
      );
      const { data: campaigns, error: campaignError } = campaignIds.length
        ? await admin
            .from("community_playtests")
            .select("id,title")
            .in("id", campaignIds)
        : { data: [], error: null };

      if (campaignError) {
        queryError = true;
      } else {
        const campaignTitles = new Map(
          (campaigns || []).map((campaign) => [campaign.id, campaign.title]),
        );

        const completionRows: Delivery[] = completions.map((item) => ({
          id: `completion:${item.campaign_id}`,
          kind: "campaign_complete",
          label: "Campaign complete",
          title: campaignTitles.get(item.campaign_id) || "Completed campaign",
          campaign_id: item.campaign_id,
          detail: `Campaign ${item.campaign_id}`,
          status: item.status,
          attempt_count: item.attempt_count,
          created_at: item.created_at,
          attempted_at: item.attempted_at,
          sent_at: item.sent_at,
          last_error: item.last_error,
        }));

        const feedbackRows: Delivery[] = feedback.map((item) => ({
          id: `feedback:${item.test_id}`,
          kind: "feedback_received",
          label: "Feedback received",
          title: item.game_title || "Game feedback",
          campaign_id: item.campaign_id,
          detail: `Campaign ${campaignTitles.get(item.campaign_id) || item.campaign_id}`,
          status: item.status,
          attempt_count: item.attempt_count,
          created_at: item.created_at,
          attempted_at: item.attempted_at,
          sent_at: item.sent_at,
          last_error: item.last_error,
        }));

        const approvalRows: Delivery[] = approvals.map((item) => ({
          id: `approval:${item.submission_id}`,
          kind: "game_approved",
          label: "Game approved",
          title: item.game_title || "Approved game",
          campaign_id: null,
          detail: `Submission ${item.submission_id}`,
          status: item.status,
          attempt_count: item.attempt_count,
          created_at: item.created_at,
          attempted_at: item.attempted_at,
          sent_at: item.sent_at,
          last_error: item.last_error,
        }));

        const needsInfoRows: Delivery[] = needsInfo.map((item) => ({
          id: `needs-info:${item.submission_id}:${item.submission_revision}`,
          kind: "needs_more_information",
          label: "Needs more information",
          title: item.game_title || "Submission update",
          campaign_id: null,
          detail: `Submission ${item.submission_id} · revision ${item.submission_revision}`,
          status: item.status,
          attempt_count: item.attempt_count,
          created_at: item.created_at,
          attempted_at: item.attempted_at,
          sent_at: item.sent_at,
          last_error: item.last_error,
        }));

        rows = [...completionRows, ...feedbackRows, ...approvalRows, ...needsInfoRows]
          .sort(
            (a, b) =>
              new Date(b.created_at).getTime() -
              new Date(a.created_at).getTime(),
          )
          .slice(offset, offset + PAGE_SIZE);
      }
    }
  }

  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  const pageHref = (value: number) =>
    value === 1
      ? "/admin/campaign-emails"
      : `/admin/campaign-emails?page=${value}`;

  return (
    <main className="min-h-screen bg-[#090b0a] text-zinc-100">
      <SiteHeader />
      <article className="mx-auto max-w-6xl px-5 py-10">
        <Link
          href="/admin/submissions"
          className="text-sm text-emerald-300 underline"
        >
          Back to submission review
        </Link>
        <h1 className="mt-5 text-3xl font-bold">Email delivery history</h1>
        {zohoStatus === "connected" && (
          <p
            role="status"
            className="mt-4 rounded-xl border border-emerald-400/30 bg-emerald-400/10 p-4 text-sm text-emerald-200"
          >
            Zoho mail is connected. The outgoing sender name has been set to
            Playtested.
          </p>
        )}
        {zohoStatus === "error" && (
          <p
            role="alert"
            className="mt-4 rounded-xl border border-amber-300/30 bg-amber-300/5 p-4 text-sm text-amber-200"
          >
            Zoho authorisation was not completed. Please reconnect and approve
            the requested permissions.
          </p>
        )}
        <p className="mt-2 max-w-3xl text-sm leading-6 text-zinc-400">
          Delivery status for game approvals, needs-information requests, new-feedback
          notifications and campaign-completion emails. Test-only deliveries are clearly marked.
          Uncertain outcomes are held for manual checking to avoid duplicate mail.
        </p>
        {queryError ? (
          <p
            role="alert"
            className="mt-6 rounded-xl border border-amber-300/30 bg-amber-300/5 p-4"
          >
            Could not load email delivery history. Confirm administrator access
            and all email outboxes are available.
          </p>
        ) : !totalCount ? (
          <p className="mt-6 rounded-xl border border-white/10 bg-[#101210] p-5 text-sm text-zinc-400">
            No approval, needs-information, feedback or campaign emails have been queued.
          </p>
        ) : (
          <>
            <div className="mt-6 flex flex-wrap items-center justify-between gap-3 text-sm text-zinc-400">
              <p>
                Showing {offset + 1}–{Math.min(offset + rows.length, totalCount)}{" "}
                of {totalCount} emails
              </p>
              <p>
                Page {page} of {totalPages}
              </p>
            </div>
            <div className="mt-3 space-y-3">
              {rows.map((row) => (
                <section
                  key={row.id}
                  className="rounded-xl border border-zinc-800 bg-[#101210] p-4 sm:p-5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="mb-2">
                        <span
                          className={
                            row.kind === "feedback_received"
                              ? "rounded-full border border-sky-300/30 px-2.5 py-1 text-xs font-medium text-sky-200"
                              : row.kind === "game_approved"
                                ? "rounded-full border border-emerald-300/30 px-2.5 py-1 text-xs font-medium text-emerald-200"
                                : row.kind === "needs_more_information"
                                  ? "rounded-full border border-amber-300/30 px-2.5 py-1 text-xs font-medium text-amber-200"
                                  : "rounded-full border border-violet-300/30 px-2.5 py-1 text-xs font-medium text-violet-200"
                          }
                        >
                          {row.label}
                        </span>
                      </div>
                      <h2 className="font-semibold">{row.title}</h2>
                      <p className="mt-1 text-xs text-zinc-500">
                        {row.detail}
                      </p>
                    </div>
                    <span
                      className={`rounded-full border px-2.5 py-1 text-xs font-medium ${statusClass(row.status)}`}
                    >
                      {statusLabel(row.status)}
                    </span>
                  </div>
                  <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-4">
                    <div>
                      <dt className="text-xs text-zinc-500">Queued</dt>
                      <dd>{date(row.created_at)}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-zinc-500">Last attempt</dt>
                      <dd>{date(row.attempted_at)}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-zinc-500">Sent</dt>
                      <dd>{date(row.sent_at)}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-zinc-500">Attempts</dt>
                      <dd>{row.attempt_count ?? 0}</dd>
                    </div>
                  </dl>
                  {row.last_error && (
                    <p className="mt-3 break-words text-sm text-amber-200">
                      {row.last_error}
                    </p>
                  )}
                </section>
              ))}
            </div>
            <nav
              aria-label="Email history pages"
              className="mt-6 flex items-center justify-between border-t border-zinc-800 pt-5"
            >
              {page > 1 ? (
                <Link
                  rel="prev"
                  href={pageHref(page - 1)}
                  className="rounded-lg border border-zinc-700 px-4 py-2 text-sm text-zinc-200 hover:border-emerald-400"
                >
                  ← Previous
                </Link>
              ) : (
                <span className="rounded-lg border border-zinc-800 px-4 py-2 text-sm text-zinc-600">
                  ← Previous
                </span>
              )}
              <span className="text-xs text-zinc-500">{PAGE_SIZE} per page</span>
              {page < totalPages ? (
                <Link
                  rel="next"
                  href={pageHref(page + 1)}
                  className="rounded-lg border border-zinc-700 px-4 py-2 text-sm text-zinc-200 hover:border-emerald-400"
                >
                  Next →
                </Link>
              ) : (
                <span className="rounded-lg border border-zinc-800 px-4 py-2 text-sm text-zinc-600">
                  Next →
                </span>
              )}
            </nav>
          </>
        )}
      </article>
    </main>
  );
}
