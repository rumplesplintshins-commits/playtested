import { createHash } from "node:crypto";

const PLAYTESTED_IDEMPOTENCY_NAMESPACE = Buffer.from("f7aef2b48f315b7f9de34e7a5b5cc7e1", "hex");

/**
 * Creates a stable UUID v5 from an email event scope and its unique identity.
 * The same event produces the same key on retry, while different event types
 * and revisions cannot suppress one another.
 */
export function createZohoIdempotencyKey(scope, identity) {
  const safeScope = typeof scope === "string" ? scope.trim() : "";
  const safeIdentity = typeof identity === "string" ? identity.trim() : String(identity ?? "").trim();
  if (!safeScope || !safeIdentity) throw new TypeError("An idempotency scope and identity are required.");
  const digest = createHash("sha1")
    .update(PLAYTESTED_IDEMPOTENCY_NAMESPACE)
    .update(safeScope + ":" + safeIdentity, "utf8")
    .digest();
  const bytes = Buffer.from(digest.subarray(0, 16));
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}

const DEFAULT_CPAAS_BASE_URL = "https://cpaas.zoho.uk";
const ALLOWED_CPAAS_HOSTS = new Set([
  "cpaas.zoho.uk",
  "cpaas.zoho.eu",
  "cpaas.zoho.com",
  "cpaas.zoho.in",
  "cpaas.zoho.com.au",
  "cpaas.zoho.jp",
  "cpaas.zoho.com.cn",
]);

function cleanProviderText(value, maxLength = 180) {
  return typeof value === "string"
    ? value.replace(/[\r\n\t]+/g, " ").trim().slice(0, maxLength)
    : "";
}

function getCpaasEndpoint(env) {
  const configured = env.ZOHO_CPAAS_API_BASE_URL?.trim() || DEFAULT_CPAAS_BASE_URL;
  let url;
  try {
    url = new URL(configured);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || !ALLOWED_CPAAS_HOSTS.has(url.hostname) ||
      url.username || url.password || url.search || url.hash) {
    return null;
  }
  return url.origin + "/v1.1/email";
}

/**
 * Sends a transactional message through Zoho CPaaS (ZeptoMail).
 * Standard Zoho Mail is intentionally not used for automated/transactional sends.
 */
export async function sendZohoMailApi({
  env = process.env,
  recipient,
  subject,
  html,
  text,
  idempotencyKey,
  fetchImpl = fetch,
}) {
  const apiKey = env.ZOHO_CPAAS_API_KEY?.trim();
  if (!apiKey) {
    return { kind: "failed", error: "Zoho CPaaS is not configured; no email was sent." };
  }

  const endpoint = getCpaasEndpoint(env);
  if (!endpoint) {
    return { kind: "failed", error: "Zoho CPaaS EU API endpoint configuration is invalid; no email was sent." };
  }

  const to = typeof recipient === "string" ? recipient.trim() : "";
  const safeSubject = typeof subject === "string" ? subject.trim() : "";
  const htmlBody = typeof html === "string" ? html : "";
  const textBody = typeof text === "string" ? text : "";
  const key = typeof idempotencyKey === "string" ? idempotencyKey.trim() : "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to) || to.length > 254 ||
      !safeSubject || safeSubject.length > 200 || /[\r\n]/.test(safeSubject) ||
      (!htmlBody.trim() && !textBody.trim()) || htmlBody.length > 100_000 || textBody.length > 100_000 ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(key)) {
    return { kind: "failed", error: "Zoho CPaaS requires a valid recipient, subject, body and idempotency key; no email was sent." };
  }

  const fromAddress = env.ZOHO_CPAAS_FROM_EMAIL?.trim() || "support@playtested.co.uk";
  const fromName = env.ZOHO_CPAAS_FROM_NAME?.trim() || "Playtested Support";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fromAddress) || fromAddress.length > 254 ||
      !fromName || fromName.length > 100 || /[\r\n]/.test(fromName)) {
    return { kind: "failed", error: "Zoho CPaaS sender configuration is invalid; no email was sent." };
  }

  const requestBody = {
    from: { address: fromAddress, name: fromName },
    to: [{ email_address: { address: to } }],
    reply_to: [{ address: fromAddress, name: fromName }],
    subject: safeSubject,
    idempotency_key: key,
    ...(htmlBody ? { htmlbody: htmlBody } : {}),
    ...(textBody ? { textbody: textBody } : {}),
  };

  let response;
  try {
    response = await fetchImpl(endpoint, {
      method: "POST",
      headers: {
        Authorization: "Zoho-enczapikey " + apiKey,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(requestBody),
      cache: "no-store",
    });
  } catch {
    // CPaaS idempotency keys protect subsequent retries from creating duplicate messages.
    return { kind: "unknown", error: "Zoho CPaaS connection failed after the send request began; delivery outcome is unknown." };
  }

  let result = null;
  try {
    result = await response.json();
  } catch {
    // A non-JSON reply cannot confirm acceptance.
  }

  const requestId = cleanProviderText(result?.request_id || result?.error?.request_id, 120);
  const topMessage = cleanProviderText(result?.message || result?.error?.message, 160);
  const data = Array.isArray(result?.data) ? result.data[0] : result?.data;
  const providerError = result?.error && typeof result.error === "object" ? result.error : null;
  const providerCode = cleanProviderText(result?.code || providerError?.code || data?.code || data?.error_code, 80);
  const providerMessage = cleanProviderText(data?.message, 180);
  const detail = Array.isArray(providerError?.details) ? providerError.details[0] : null;
  const detailCode = cleanProviderText(detail?.code, 80);
  const detailMessage = cleanProviderText(detail?.message, 180);
  const detailTarget = cleanProviderText(detail?.target, 60);
  const detailValue = cleanProviderText(detail?.target_value, 100);
  const diagnostic = [
    "HTTP " + response.status,
    providerCode ? "Zoho code " + providerCode : "",
    detailCode ? "detail " + detailCode : "",
    detailMessage || providerMessage || topMessage,
    detailTarget ? "field " + detailTarget : "",
    detailValue ? "value " + detailValue : "",
  ].filter(Boolean).join("; ").slice(0, 320);

  // Zoho CPaaS returns TM_7001 when the same idempotency key was already
  // accepted. Treat it as the original submission, not a fresh failure.
  if (providerCode === "TM_7001") {
    return { kind: "sent", providerMessageId: "duplicate-idempotency:" + key };
  }

  if (response.status === 429) {
    return { kind: "retry", error: "Zoho CPaaS rate limit reached (" + diagnostic + "); no new message was accepted." };
  }
  if (response.status >= 500) {
    return { kind: "unknown", error: "Zoho CPaaS returned a server error (" + diagnostic + "); delivery outcome is unknown." };
  }
  if (response.status === 201 && providerCode === "EM_104" && requestId) {
    return { kind: "sent", providerMessageId: requestId };
  }
  if (response.status === 201 && !requestId) {
    return { kind: "unknown", error: "Zoho CPaaS returned HTTP 201 without a request ID; delivery outcome is unknown." };
  }
  return {
    kind: "failed",
    error: "Zoho CPaaS did not accept the message (" + (diagnostic || "unrecognised response") + ").",
  };
}
