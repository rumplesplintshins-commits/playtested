import { createDecipheriv } from "node:crypto";

const MAIL_API = "https://mail.zoho.uk";
const ACCOUNTS_API = "https://accounts.zoho.uk";

function decryptRefreshToken(connection, env) {
  const raw = env.ZOHO_OAUTH_ENCRYPTION_KEY;
  if (!raw) throw new Error("Zoho token encryption is not configured.");
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) throw new Error("Zoho token encryption key must be 32 bytes.");
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(connection.refresh_token_iv, "base64"));
  decipher.setAuthTag(Buffer.from(connection.refresh_token_tag, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(connection.refresh_token_ciphertext, "base64")),
    decipher.final(),
  ]).toString("utf8");
}

async function responseJson(response) {
  try { return await response.json(); } catch { return null; }
}

export async function sendZohoMailApi({ client, env = process.env, recipient, subject, html, fetchImpl = fetch }) {
  if (!client) return { kind: "retry", error: "Zoho Mail connection could not be loaded; no email was sent." };
  const { data: connection, error: connectionError } = await client
    .from("zoho_mail_connections")
    .select("account_id,email_address,refresh_token_ciphertext,refresh_token_iv,refresh_token_tag")
    .eq("id", true)
    .maybeSingle();
  if (connectionError || !connection || connection.email_address?.toLowerCase() !== "support@playtested.co.uk") {
    return { kind: "retry", error: "Zoho Mail is not authorised for the Playtested support mailbox; no email was sent." };
  }

  let refreshToken;
  try { refreshToken = decryptRefreshToken(connection, env); }
  catch { return { kind: "failed", error: "Zoho Mail token configuration is invalid; no email was sent." }; }

  const clientId = env.ZOHO_OAUTH_CLIENT_ID;
  const clientSecret = env.ZOHO_OAUTH_CLIENT_SECRET;
  if (!clientId || !clientSecret) return { kind: "failed", error: "Zoho OAuth credentials are not configured; no email was sent." };

  let tokenResponse;
  try {
    tokenResponse = await fetchImpl(`${ACCOUNTS_API}/oauth/v2/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        refresh_token: refreshToken,
        grant_type: "refresh_token",
        client_id: clientId,
        client_secret: clientSecret,
      }),
      cache: "no-store",
    });
  } catch {
    return { kind: "retry", error: "Zoho OAuth could not be reached; no email was sent." };
  }
  const tokenData = await responseJson(tokenResponse);
  if (!tokenResponse.ok || typeof tokenData?.access_token !== "string") {
    return { kind: tokenResponse.status === 429 || tokenResponse.status >= 500 ? "retry" : "failed",
      error: `Zoho OAuth token refresh failed (${tokenResponse.status}); no email was sent.` };
  }

  let mailResponse;
  try {
    mailResponse = await fetchImpl(
      `${MAIL_API}/api/accounts/${encodeURIComponent(connection.account_id)}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Zoho-oauthtoken ${tokenData.access_token}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          fromAddress: "support@playtested.co.uk",
          toAddress: recipient,
          subject,
          content: html,
          mailFormat: "html",
        }),
        cache: "no-store",
      },
    );
  } catch {
    // The request may have reached Zoho. Never automatically resend an ambiguous send.
    return { kind: "unknown", error: "Zoho Mail API connection failed after the send request began; check Zoho Sent before retrying." };
  }

  const result = await responseJson(mailResponse);
  const providerCode = Number(result?.status?.code || 0);
  const providerDescription = typeof result?.status?.description === "string"
    ? result.status.description.replace(/[\\r\\n\\t]+/g, " ").trim().slice(0, 120)
    : "";
  const providerInfo = typeof result?.data?.moreInfo === "string"
    ? result.data.moreInfo.replace(/[\\r\\n\\t]+/g, " ").trim().slice(0, 120)
    : "";
  const diagnostic = ["HTTP " + mailResponse.status, providerCode ? "Zoho code " + providerCode : "", providerDescription, providerInfo]
    .filter(Boolean).join("; ").slice(0, 320);

  if (!mailResponse.ok || providerCode !== 200 || !result?.data?.messageId) {
    if (mailResponse.status === 429 || providerCode === 429) {
      return { kind: "retry", error: "Zoho Mail API rate limit reached (" + diagnostic + "); the message was not accepted." };
    }
    if (mailResponse.status >= 500 || providerCode >= 500) {
      return { kind: "unknown", error: "Zoho Mail API returned a server error (" + diagnostic + "); check Zoho Sent before retrying." };
    }
    if (mailResponse.ok && providerCode === 200 && !result?.data?.messageId) {
      return { kind: "unknown", error: "Zoho Mail API reported success without a message ID; check Zoho Sent before retrying." };
    }
    return { kind: "failed", error: "Zoho Mail API did not accept the message (" + (diagnostic || "unknown response") + ")." };
  }

  return { kind: "sent", providerMessageId: String(result.data.messageId) };
}
