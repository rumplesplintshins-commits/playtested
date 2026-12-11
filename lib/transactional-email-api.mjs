import { sendZohoMailApi } from "./zoho-mail-api.mjs";

const RESEND_EMAILS_ENDPOINT = "https://api.resend.com/emails";

function cleanText(value, limit = 220) {
  return typeof value === "string" ? value.replace(/[\r\n\t]+/g, " ").trim().slice(0, limit) : "";
}

function htmlToPlainText(html) {
  return String(html || "")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<br\s*\/?\s*>/gi, "\n")
    .replace(/<\/\s*(p|div|tr|h[1-6]|li|td|table)\s*>/gi, "\n")
    .replace(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, "$2 ($1)")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&rarr;/gi, "→")
    .replace(/&#(\d+);/g, (_match, value) => String.fromCodePoint(Number(value)))
    .replace(/&#x([0-9a-f]+);/gi, (_match, value) => String.fromCodePoint(parseInt(value, 16)))
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export async function sendResendEmail({
  env = process.env,
  recipient,
  subject,
  html,
  text,
  idempotencyKey,
  fetchImpl = fetch,
}) {
  const apiKey = typeof env.RESEND_API_KEY === "string" ? env.RESEND_API_KEY.trim() : "";
  if (!apiKey) return { kind: "failed", error: "Resend is selected but RESEND_API_KEY is not configured; no email was sent." };

  const to = typeof recipient === "string" ? recipient.trim() : "";
  const safeSubject = typeof subject === "string" ? subject.trim() : "";
  const htmlBody = typeof html === "string" ? html : "";
  const textBody = typeof text === "string" && text.trim() ? text.trim() : htmlToPlainText(htmlBody);
  const key = typeof idempotencyKey === "string" ? idempotencyKey.trim() : "";
  const fromAddress = (env.TRANSACTIONAL_EMAIL_FROM_EMAIL || env.ZOHO_CPAAS_FROM_EMAIL || "support@playtested.co.uk").trim();
  const fromName = (env.TRANSACTIONAL_EMAIL_FROM_NAME || env.ZOHO_CPAAS_FROM_NAME || "Playtested Support").trim();

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to) || to.length > 254 ||
      !safeSubject || safeSubject.length > 200 || /[\r\n]/.test(safeSubject) ||
      (!htmlBody.trim() && !textBody) || htmlBody.length > 100_000 || textBody.length > 100_000 ||
      !key || key.length > 256 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fromAddress) || fromAddress.length > 254 ||
      !fromName || fromName.length > 100 || /[\r\n<>]/.test(fromName)) {
    return { kind: "failed", error: "Resend requires a valid sender, recipient, subject, body and idempotency key; no email was sent." };
  }

  const payload = {
    from: fromName + " <" + fromAddress + ">",
    to: [to],
    reply_to: fromAddress,
    subject: safeSubject,
    ...(htmlBody ? { html: htmlBody } : {}),
    ...(textBody ? { text: textBody } : {}),
  };

  let response;
  try {
    response = await fetchImpl(RESEND_EMAILS_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + apiKey,
        "Content-Type": "application/json",
        Accept: "application/json",
        "Idempotency-Key": key,
      },
      body: JSON.stringify(payload),
      cache: "no-store",
    });
  } catch {
    return { kind: "unknown", error: "Resend connection failed after the send request began; delivery outcome is unknown." };
  }

  let result = null;
  try { result = await response.json(); } catch { /* Preserve a safe diagnostic below. */ }
  const emailId = cleanText(result?.id || result?.data?.id, 150);
  const errorName = cleanText(result?.name || result?.error || result?.code, 100);
  const errorMessage = cleanText(result?.message || result?.error?.message, 240);
  const diagnostic = [
    "HTTP " + response.status,
    errorName,
    errorMessage,
  ].filter(Boolean).join("; ").slice(0, 320);

  if (response.status === 429) {
    return { kind: "retry", error: "Resend rate limit reached (" + diagnostic + "); retry is safe with the same idempotency key." };
  }
  if (response.status === 409 && errorName === "concurrent_idempotent_requests") {
    return { kind: "retry", error: "Resend is already processing this idempotent request (" + diagnostic + "); retry later with the same key." };
  }
  if (response.status >= 500) {
    return { kind: "unknown", error: "Resend returned a server error (" + diagnostic + "); delivery outcome is unknown. Retry only with the same idempotency key." };
  }
  if (response.ok && emailId) return { kind: "sent", providerMessageId: emailId };
  if (response.ok && !emailId) {
    return { kind: "unknown", error: "Resend accepted the HTTP request but returned no email ID; delivery outcome is unknown." };
  }
  return { kind: "failed", error: "Resend did not accept the message (" + (diagnostic || "unrecognised response") + ")." };
}

export function getTransactionalEmailProvider(env = process.env) {
  return typeof env.TRANSACTIONAL_EMAIL_PROVIDER === "string"
    ? env.TRANSACTIONAL_EMAIL_PROVIDER.trim().toLowerCase()
    : "zoho_cpaas";
}

export function hasTransactionalEmailProviderConfig(env = process.env) {
  const provider = getTransactionalEmailProvider(env);
  if (provider === "resend") return typeof env.RESEND_API_KEY === "string" && Boolean(env.RESEND_API_KEY.trim());
  if (provider === "zoho_cpaas") return typeof env.ZOHO_CPAAS_API_KEY === "string" && Boolean(env.ZOHO_CPAAS_API_KEY.trim());
  return false;
}

export async function sendTransactionalEmail(args) {
  const provider = getTransactionalEmailProvider(args?.env || process.env);
  if (provider === "resend") return sendResendEmail(args);
  if (provider === "zoho_cpaas") return sendZohoMailApi(args);
  return { kind: "failed", error: "Unsupported TRANSACTIONAL_EMAIL_PROVIDER configuration; no email was sent." };
}
