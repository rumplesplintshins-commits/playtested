export const COMPLETION_EMAIL_SUBJECT = "Your Playtested campaign is complete – feedback is ready!";

export function validEmail(value) {
  return typeof value === "string" && value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

export function completionEmailHtml({ campaignTitle, reviewUrl }) {
  const escape = value => String(value).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const title = escape(campaignTitle || "your game");
  const url = escape(reviewUrl);
  return `<div style="background:#090b0a;color:#f4f4f5;font-family:Arial,sans-serif;line-height:1.6;padding:28px"><div style="max-width:600px;margin:auto;background:#101210;border:1px solid #272b28;border-radius:14px;padding:28px"><p style="color:#6ee7b7;font-weight:bold">PLAYTESTED</p><h1 style="font-size:24px">Your campaign is complete</h1><p>The playtest round for <strong>${title}</strong> has reached its allocated feedback target. Your feedback is ready to review.</p><p><a href="${url}" style="display:inline-block;background:#34d399;color:#052e22;text-decoration:none;font-weight:bold;padding:12px 18px;border-radius:8px">Review your feedback</a></p><p>As you read each report, please mark it <strong>useful</strong> or <strong>not useful</strong>. Your feedback helps testers and improves future rounds.</p><p>Thanks for using Playtested. When you are ready, launch another playtest round. You can now consider increasing your campaign to <strong>3 playtester slots</strong> to gather a broader range of feedback.</p><p style="color:#a1a1aa">No new campaign has been created or charged. You choose if and when to start another round.</p><p>— The Playtested team</p></div></div>`;
}

export function zohoEndpoints(env = process.env) {
  const accounts = (env.ZOHO_ACCOUNTS_BASE_URL || "").trim();
  const mail = (env.ZOHO_MAIL_API_BASE_URL || "").trim();
  if (!accounts || !mail) throw new Error("Zoho account and Mail API base URLs are not configured.");
  for (const value of [accounts, mail]) {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password) throw new Error("Zoho endpoints must be HTTPS URLs.");
  }
  return { accounts: accounts.replace(/\/$/, ""), mail: mail.replace(/\/$/, "") };
}

export async function sendZohoCompletionEmail({ env = process.env, row, recipient, fetchImpl = fetch }) {
  const required = ["ZOHO_CLIENT_ID", "ZOHO_CLIENT_SECRET", "ZOHO_REFRESH_TOKEN", "ZOHO_MAIL_ACCOUNT_ID"];
  if (required.some(key => !env[key]?.trim())) throw new Error("Zoho Mail OAuth settings are incomplete.");
  const { accounts, mail } = zohoEndpoints(env);
  const tokenUrl = new URL(`${accounts}/oauth/v2/token`);
  let tokenResponse;
  try {
    tokenResponse = await fetchImpl(tokenUrl, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ refresh_token: env.ZOHO_REFRESH_TOKEN, grant_type: "refresh_token", client_id: env.ZOHO_CLIENT_ID, client_secret: env.ZOHO_CLIENT_SECRET }).toString() });
  } catch {
    return { kind: "retry", error: "Zoho authentication service could not be reached; no mail request was made." };
  }
  const tokenData = await tokenResponse.json().catch(() => ({}));
  if (!tokenResponse.ok || typeof tokenData.access_token !== "string") return { kind: tokenResponse.status === 429 || tokenResponse.status >= 500 ? "retry" : "failed", error: `Zoho OAuth token refresh failed (${tokenResponse.status}); no mail request was made.` };

  const site = new URL(env.PLAYTESTED_SITE_URL || "https://playtested.co.uk");
  if (site.protocol !== "https:") throw new Error("PLAYTESTED_SITE_URL must use HTTPS.");
  const path = typeof row.review_href === "string" && row.review_href.startsWith("/") && !row.review_href.startsWith("//") ? row.review_href : "/my-submissions?tab=games";
  let response;
  try { response = await fetchImpl(`${mail}/api/accounts/${encodeURIComponent(env.ZOHO_MAIL_ACCOUNT_ID)}/messages`, {
    method: "POST",
    headers: { Authorization: `Zoho-oauthtoken ${tokenData.access_token}`, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ fromAddress: "support@playtested.co.uk", toAddress: recipient, subject: COMPLETION_EMAIL_SUBJECT, content: completionEmailHtml({ campaignTitle: row.campaign_title, reviewUrl: new URL(path, site).toString() }), mailFormat: "html" }),
  }); } catch {
    return { kind: "unknown", error: "Zoho mail connection failed after the send request began; check Zoho before retrying." };
  }
  const data = await response.json().catch(() => ({}));
  if (response.status === 429) return { kind: "retry", error: "Zoho rate limit reached." };
  if (!response.ok) return { kind: response.status >= 500 ? "unknown" : "failed", error: `Zoho send request failed (${response.status}).` };
  if (data?.status?.code !== 200 || !data?.data?.messageId) return { kind: "unknown", error: "Zoho response did not confirm a message ID; delivery outcome requires review." };
  return { kind: "sent", providerMessageId: String(data.data.messageId) };
}
