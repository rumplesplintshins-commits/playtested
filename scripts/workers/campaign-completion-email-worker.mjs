import { createClient } from "@supabase/supabase-js";
import { sendZohoCompletionEmail, validEmail } from "../../lib/campaign-completion-email.mjs";
import { getTransactionalEmailProvider, hasTransactionalEmailProviderConfig } from "../../lib/transactional-email-api.mjs";

const TEST_RECIPIENT = "support.playtested@gmail.com";

function isLocalSupabaseUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  } catch {
    return false;
  }
}

export async function deliverOne({ client, env = process.env, send = sendZohoCompletionEmail }) {
  const mode = env.CAMPAIGN_COMPLETION_EMAIL_MODE;
  if (mode !== "test" && mode !== "live") return { kind: "disabled" };
  if (mode === "test" && env.CAMPAIGN_COMPLETION_TEST_RECIPIENT?.trim().toLowerCase() !== TEST_RECIPIENT) return { kind: "not_configured" };
  if (mode === "test" && !isLocalSupabaseUrl(env.NEXT_PUBLIC_SUPABASE_URL)) return { kind: "not_configured" };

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
  const recipient = mode === "test" ? TEST_RECIPIENT : developerEmail?.trim();
  let result;
  if (!validEmail(recipient)) result = { kind: "failed", error: "Developer account has no valid email address." };
  else {
    const getNextLaunchAt = async developerId => {
      const { data, error } = await client.rpc("get_campaign_completion_next_launch_at", { p_developer_id: developerId });
      if (error) throw error;
      return data;
    };
    try { result = await send({ env, row, recipient, getNextLaunchAt, client }); }
    catch {
      // A request might have reached Zoho before the connection failed. Do not
      // automatically repeat it because the provider has no idempotency key.
      result = { kind: "unknown", error: "Delivery outcome is unknown after a Zoho Mail API error; check Zoho before retrying." };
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
  if (mode !== "test" && mode !== "live") {
    console.warn("Campaign completion email worker is disabled: set CAMPAIGN_COMPLETION_EMAIL_MODE to live.");
    return;
  }
  if (!url || !key) {
    console.error("Campaign completion email worker cannot start: Supabase URL or service-role key is missing.");
    return;
  }
  if (mode === "test" && process.env.CAMPAIGN_COMPLETION_TEST_RECIPIENT?.trim().toLowerCase() !== TEST_RECIPIENT) {
    console.warn("Campaign email worker is waiting for a valid test recipient.");
    return;
  }
  if (mode === "test" && !isLocalSupabaseUrl(url)) {
    console.warn("Campaign email worker TEST mode requires a local Supabase URL.");
    return;
  }
  if (!hasTransactionalEmailProviderConfig(process.env)) {
    console.warn(`Campaign completion email worker is waiting for ${getTransactionalEmailProvider(process.env)} API configuration.`);
    return;
  }
  const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  globalThis.__campaignCompletionEmailWorker = true;
  console.info(`Campaign completion email worker started in ${mode} mode; polling every 300 seconds.`);
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      for (let i = 0; i < 10; i++) {
        const result = await deliverOne({ client });
        if (result.kind === "empty" || result.kind === "disabled" || result.kind === "not_configured") break;
        console.info("Campaign completion email worker processed a queue item:", result.kind, result.campaignId || "");
      }
    } catch (error) {
      console.error("Campaign completion email worker error:", error instanceof Error ? error.message : "Unknown error");
    } finally {
      running = false;
    }
  };
  const timer = setInterval(() => { void tick(); }, 300_000);
  timer.unref?.();
  void tick();
}
