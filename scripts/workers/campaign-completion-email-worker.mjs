import { createClient } from "@supabase/supabase-js";
import { sendZohoCompletionEmail, validEmail } from "../../lib/campaign-completion-email.mjs";

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

export async function deliverOne({ client, env = process.env, send = sendZohoCompletionEmail }) {
  const mode = env.CAMPAIGN_COMPLETION_EMAIL_MODE;
  if (mode !== "test" && mode !== "live") return { kind: "disabled" };
  if (mode === "test" && !validEmail(env.CAMPAIGN_COMPLETION_TEST_RECIPIENT)) return { kind: "not_configured" };

  const { data: rows, error } = await client.rpc("claim_campaign_completion_email");
  if (error) throw error;
  const row = rows?.[0];
  if (!row) return { kind: "empty" };
  let developerEmail = row.developer_email;
  if (mode === "live" && !developerEmail) {
    try {
      const { data, error } = await client.auth.admin.getUserById(row.developer_id);
      if (error) throw error;
      developerEmail = data.user?.email || null;
    } catch {
      const { data: saved, error: saveError } = await client.rpc("finish_campaign_completion_email", {
        p_campaign_id: row.campaign_id, p_attempt_token: row.attempt_token, p_status: "retry",
        p_error: "Developer email lookup failed; no email was sent.", p_provider_message_id: null,
        p_next_attempt_at: new Date(Date.now() + 15 * 60_000).toISOString(),
      });
      if (saveError) throw saveError;
      if (saved !== true) throw new Error("Campaign email delivery lease was lost before status could be recorded.");
      return { kind: "retry", campaignId: row.campaign_id };
    }
  }
  const recipient = mode === "test" ? env.CAMPAIGN_COMPLETION_TEST_RECIPIENT.trim() : developerEmail?.trim();
  let result;
  if (!validEmail(recipient)) result = { kind: "failed", error: "Developer account has no valid email address." };
  else {
    try { result = await send({ env, row, recipient }); }
    catch {
      // A request might have reached Zoho before the connection failed. Do not
      // automatically repeat it because the provider has no idempotency key.
      result = { kind: "unknown", error: "Delivery outcome is unknown after a Zoho request error; check Zoho before retrying." };
    }
  }
  const status = result.kind === "sent" ? (mode === "test" ? "test_sent" : "sent") : result.kind === "retry" && row.attempt_count < 8 ? "retry" : result.kind === "retry" ? "failed" : result.kind;
  const retryAt = status === "retry" ? new Date(Date.now() + Math.min(60, 2 ** Math.min(row.attempt_count, 6)) * 60_000).toISOString() : null;
  const { data: saved, error: saveError } = await client.rpc("finish_campaign_completion_email", {
    p_campaign_id: row.campaign_id, p_attempt_token: row.attempt_token, p_status: status,
    p_error: result.error || null, p_provider_message_id: result.providerMessageId || null, p_next_attempt_at: retryAt,
  });
  if (saveError) throw saveError;
  if (saved !== true) throw new Error("Campaign email delivery lease was lost before status could be recorded.");
  return { kind: status, campaignId: row.campaign_id };
}

export function startCampaignCompletionEmailWorker() {
  if (globalThis.__campaignCompletionEmailWorker) return;
  const mode = process.env.CAMPAIGN_COMPLETION_EMAIL_MODE;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if ((mode !== "test" && mode !== "live") || !url || !key) return;
  if (mode === "test" && !validEmail(process.env.CAMPAIGN_COMPLETION_TEST_RECIPIENT)) {
    console.warn("Campaign email worker is waiting for a valid test recipient.");
    return;
  }
  if (["ZOHO_CLIENT_ID", "ZOHO_CLIENT_SECRET", "ZOHO_REFRESH_TOKEN", "ZOHO_MAIL_ACCOUNT_ID", "ZOHO_ACCOUNTS_BASE_URL", "ZOHO_MAIL_API_BASE_URL"].some(name => !process.env[name]?.trim())) {
    console.warn("Campaign email worker is waiting for Zoho Mail API configuration.");
    return;
  }
  const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  globalThis.__campaignCompletionEmailWorker = true;
  const tick = async () => {
    try {
      for (let i = 0; i < 10; i++) {
        const result = await deliverOne({ client });
        if (result.kind === "empty" || result.kind === "disabled" || result.kind === "not_configured") break;
      }
    } catch (error) { console.error("Campaign completion email worker error:", error instanceof Error ? error.message : "Unknown error"); }
  };
  const timer = setInterval(() => { void tick(); }, 60_000);
  timer.unref?.();
  void tick();
}
