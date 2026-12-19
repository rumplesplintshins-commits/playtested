import { createClient } from "@supabase/supabase-js";
import { sendSubmissionNeedsInfoEmail } from "../../lib/submission-needs-info-email.mjs";
import { getTransactionalEmailProvider, hasTransactionalEmailProviderConfig } from "../../lib/transactional-email-api.mjs";

const TEST_RECIPIENT = "rumplesplintshins@gmail.com";

export async function deliverOneSubmissionNeedsInfoEmail({ client, env = process.env, send = sendSubmissionNeedsInfoEmail }) {
  const mode = env.SUBMISSION_NEEDS_INFO_EMAIL_MODE || "test";
  if (mode !== "test" && mode !== "live") return { kind: "disabled" };
  if (mode === "test" && env.SUBMISSION_NEEDS_INFO_EMAIL_TEST_RECIPIENT?.trim().toLowerCase() !== TEST_RECIPIENT) return { kind: "not_configured" };

  const { data: rows, error } = await client.rpc("claim_submission_needs_info_email");
  if (error) throw error;
  const row = rows?.[0];
  if (!row) return { kind: "empty" };

  let recipient = TEST_RECIPIENT;
  if (mode === "live") {
    try {
      const { data, error: userError } = await client.auth.admin.getUserById(row.developer_id);
      if (userError) throw userError;
      recipient = data.user?.email?.trim() || null;
    } catch {
      const { data: saved, error: saveError } = await client.rpc("finish_submission_needs_info_email", {
        p_submission_id: row.submission_id,
        p_submission_revision: row.submission_revision,
        p_attempt_token: row.attempt_token,
        p_status: "retry",
        p_error: "Developer email lookup failed; no email was sent.",
        p_provider_message_id: null,
        p_next_attempt_at: new Date(Date.now() + 15 * 60_000).toISOString(),
      });
      if (saveError) throw saveError;
      if (saved !== true) throw new Error("Submission update email lease was lost before status could be recorded.");
      return { kind: "retry", submissionId: row.submission_id };
    }
  }

  let result;
  try {
    result = await send({ env, row, recipient, client });
  } catch {
    result = { kind: "unknown", error: "Delivery outcome is unknown after a Zoho Mail API error; check Zoho Sent before retrying." };
  }
  const status = result.kind === "sent" ? (mode === "test" ? "test_sent" : "sent")
    : result.kind === "retry" && row.attempt_count < 8 ? "retry"
    : result.kind === "retry" ? "failed" : result.kind;
  const retryAt = status === "retry"
    ? new Date(Date.now() + Math.min(60, 2 ** Math.min(row.attempt_count, 6)) * 60_000).toISOString()
    : null;
  const { data: saved, error: saveError } = await client.rpc("finish_submission_needs_info_email", {
    p_submission_id: row.submission_id,
    p_submission_revision: row.submission_revision,
    p_attempt_token: row.attempt_token,
    p_status: status,
    p_error: result.error || null,
    p_provider_message_id: result.providerMessageId || null,
    p_next_attempt_at: retryAt,
  });
  if (saveError) throw saveError;
  if (saved !== true) throw new Error("Submission update email lease was lost before status could be recorded.");
  return { kind: status, submissionId: row.submission_id };
}

export function startSubmissionNeedsInfoEmailWorker() {
  if (globalThis.__submissionNeedsInfoEmailWorker) return;
  const mode = process.env.SUBMISSION_NEEDS_INFO_EMAIL_MODE || "test";
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (mode !== "test" && mode !== "live") {
    console.info("Submission needs-information email worker is disabled.");
    return;
  }
  if (!url || !key) {
    console.error("Submission needs-information email worker cannot start: Supabase URL or service-role key is missing.");
    return;
  }
  if (mode === "test" && (process.env.SUBMISSION_NEEDS_INFO_EMAIL_TEST_RECIPIENT?.trim().toLowerCase() || TEST_RECIPIENT) !== TEST_RECIPIENT) {
    console.warn("Submission needs-information email worker is waiting for the approved test recipient.");
    return;
  }
  if (!hasTransactionalEmailProviderConfig(process.env)) {
    console.warn(`Submission needs-information email worker is waiting for ${getTransactionalEmailProvider(process.env)} API configuration.`);
    return;
  }
  const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  globalThis.__submissionNeedsInfoEmailWorker = true;
  console.info(`Submission needs-information email worker started in ${mode} mode; polling every 300 seconds.`);
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      for (let i = 0; i < 10; i++) {
        const result = await deliverOneSubmissionNeedsInfoEmail({ client });
        if (["empty", "disabled", "not_configured"].includes(result.kind)) break;
        console.info("Submission needs-information email worker processed a queue item:", result.kind, result.submissionId || "");
      }
    } catch (error) {
      console.error("Submission needs-information email worker error:", error instanceof Error ? error.message : "Unknown error");
    } finally { running = false; }
  };
  const timer = setInterval(() => { void tick(); }, 300_000);
  timer.unref?.();
  void tick();
}
