import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { analyticsService } from "@/lib/admin-server";
import { decryptZohoToken, refreshZohoAccessToken } from "@/lib/zoho-mail/server";

const json = (status: number, body: Record<string, unknown>) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

function authorised(request: Request) {
  const secret = process.env.PLAYTESTED_CHATGPT_MAIL_API_KEY;
  const supplied = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!secret || !supplied) return false;
  const a = Buffer.from(secret);
  const b = Buffer.from(supplied);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(request: Request) {
  if (!authorised(request)) return json(401, { error: "Unauthorised." });
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    return json(415, { error: "Expected JSON." });
  }

  let body: unknown;
  try {
    const raw = await request.text();
    if (raw.length > 24_000) return json(413, { error: "Request too large." });
    body = JSON.parse(raw);
  } catch {
    return json(400, { error: "Invalid JSON." });
  }

  if (!body || typeof body !== "object") return json(400, { error: "Invalid message." });
  const value = body as Record<string, unknown>;
  const to = typeof value.to === "string" ? value.to.trim() : "";
  const subject = typeof value.subject === "string" ? value.subject.trim() : "";
  const content = typeof value.content === "string" ? value.content : "";
  const key = request.headers.get("idempotency-key") ?? "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to) || to.length > 254 ||
      !subject || subject.length > 200 || /[\r\n]/.test(subject) || !content.trim() || content.length > 20_000 ||
      !/^[a-zA-Z0-9._:-]{16,128}$/.test(key)) {
    return json(400, { error: "A valid recipient, subject, message and idempotency key are required." });
  }

  const admin = analyticsService();
  if (!admin) return json(503, { error: "Mail service is not configured." });

  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { count: sentLastDay, error: rateLimitError } = await admin
    .from("zoho_mail_send_ledger")
    .select("id", { count: "exact", head: true })
    .gte("created_at", since);
  if (rateLimitError) return json(503, { error: "Mail sending could not be checked safely." });
  if ((sentLastDay ?? 0) >= 25) return json(429, { error: "The daily sending limit has been reached." });

  const { data: connection, error: connectionError } = await admin
    .from("zoho_mail_connections")
    .select("account_id,email_address,refresh_token_ciphertext,refresh_token_iv,refresh_token_tag")
    .eq("id", true)
    .maybeSingle();
  if (connectionError || !connection) return json(503, { error: "Zoho Mail is not connected." });

  const { data: existing } = await admin.from("zoho_mail_send_ledger")
    .select("status,provider_message_id").eq("idempotency_key", key).maybeSingle();
  if (existing) return json(409, {
    error: "This message key has already been used. It will not be sent again.",
    status: existing.status,
  });

  const { error: ledgerError } = await admin.from("zoho_mail_send_ledger").insert({
    idempotency_key: key,
    recipient: to,
    subject,
    status: "sending",
  });
  if (ledgerError) return json(409, { error: "This message key is already in use or could not be reserved." });

  try {
    const refreshToken = decryptZohoToken({
      ciphertext: connection.refresh_token_ciphertext,
      iv: connection.refresh_token_iv,
      tag: connection.refresh_token_tag,
    });
    const accessToken = await refreshZohoAccessToken(refreshToken);
    const response = await fetch(
      `https://mail.zoho.uk/api/accounts/${encodeURIComponent(connection.account_id)}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Zoho-oauthtoken ${accessToken}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          fromAddress: "support@playtested.co.uk",
          toAddress: to,
          subject,
          content,
          mailFormat: "plaintext",
        }),
        cache: "no-store",
      },
    );
    const result = await response.json().catch(() => null);
    const providerCode = Number(result?.status?.code || 0);
    const providerDescription = typeof result?.status?.description === "string"
      ? result.status.description.replace(/[\\r\\n\\t]+/g, " ").trim().slice(0, 160)
      : "";
    const providerInfo = typeof result?.data?.moreInfo === "string"
      ? result.data.moreInfo.replace(/[\\r\\n\\t]+/g, " ").trim().slice(0, 160)
      : "";
    const providerDetail = [providerDescription, providerInfo].filter(Boolean).join("; ").slice(0, 240);
    if (!response.ok || providerCode !== 200 || typeof result?.data?.messageId !== "string") {
      const ambiguous = response.status >= 500 || providerCode >= 500 ||
        (response.ok && providerCode === 200 && typeof result?.data?.messageId !== "string");
      await admin.from("zoho_mail_send_ledger").update({
        status: ambiguous ? "unknown" : "failed",
      }).eq("idempotency_key", key);
      const diagnostic = "HTTP " + response.status + (providerCode ? "; Zoho code " + providerCode : "") +
        (providerDetail ? "; " + providerDetail : "");
      if (ambiguous) {
        return json(502, { error: "Delivery outcome is unknown (" + diagnostic + "). Check Zoho Sent before retrying." });
      }
      return json(502, { error: "Zoho did not accept the message (" + diagnostic + ")." });
    }
    const messageId = result.data.messageId;
    await admin.from("zoho_mail_send_ledger").update({
      status: "sent",
      provider_message_id: messageId,
      sent_at: new Date().toISOString(),
    }).eq("idempotency_key", key);
    return json(200, { status: "sent", messageId });
  } catch {
    await admin.from("zoho_mail_send_ledger").update({ status: "unknown" }).eq("idempotency_key", key);
    return json(502, { error: "Delivery outcome is unknown. Check Zoho sent mail before taking further action." });
  }
}
