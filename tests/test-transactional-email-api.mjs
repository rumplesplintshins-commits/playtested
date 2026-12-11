import assert from "node:assert/strict";
import { getTransactionalEmailProvider, hasTransactionalEmailProviderConfig, sendResendEmail, sendTransactionalEmail } from "../lib/transactional-email-api.mjs";

const idempotencyKey = "5d5d5d5d-1111-5111-8111-555555555555";
const env = {
  TRANSACTIONAL_EMAIL_PROVIDER: "resend",
  RESEND_API_KEY: "re_test_only",
  TRANSACTIONAL_EMAIL_FROM_EMAIL: "support@playtested.co.uk",
  TRANSACTIONAL_EMAIL_FROM_NAME: "Playtested Support",
};

assert.equal(getTransactionalEmailProvider(env), "resend");
assert.equal(hasTransactionalEmailProviderConfig(env), true);
assert.equal(hasTransactionalEmailProviderConfig({ TRANSACTIONAL_EMAIL_PROVIDER: "resend" }), false);
assert.equal(getTransactionalEmailProvider({ ZOHO_CPAAS_API_KEY: "legacy-key" }), "zoho_cpaas");
assert.equal(hasTransactionalEmailProviderConfig({ ZOHO_CPAAS_API_KEY: "legacy-key" }), true);
assert.equal(hasTransactionalEmailProviderConfig({ TRANSACTIONAL_EMAIL_PROVIDER: "unsupported", RESEND_API_KEY: "key" }), false);

function response(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

let request;
const accepted = await sendResendEmail({
  env,
  recipient: "developer@example.com",
  subject: "Your game has been approved on Playtested",
  html: "<p>Your game is approved.</p><p><a href=\"https://playtested.co.uk/my-games\">Open My Games</a></p>",
  idempotencyKey,
  fetchImpl: async (url, options) => {
    request = { url, options, body: JSON.parse(options.body) };
    return response({ id: "re_1234567890" });
  },
});
assert.deepEqual(accepted, { kind: "sent", providerMessageId: "re_1234567890" });
assert.equal(request.url, "https://api.resend.com/emails");
assert.equal(request.options.method, "POST");
assert.equal(request.options.headers.Authorization, "Bearer re_test_only");
assert.equal(request.options.headers["Idempotency-Key"], idempotencyKey);
assert.equal(request.body.from, "Playtested Support <support@playtested.co.uk>");
assert.deepEqual(request.body.to, ["developer@example.com"]);
assert.equal(request.body.reply_to, "support@playtested.co.uk");
assert.equal(request.body.subject, "Your game has been approved on Playtested");
assert.equal(request.body.html, "<p>Your game is approved.</p><p><a href=\"https://playtested.co.uk/my-games\">Open My Games</a></p>");
assert.match(request.body.text, /Your game is approved/);
assert.match(request.body.text, /Open My Games \(https:\/\/playtested\.co\.uk\/my-games\)/);

const textOnly = await sendResendEmail({
  env,
  recipient: "developer@example.com",
  subject: "Text only",
  text: "Plain text content.",
  idempotencyKey,
  fetchImpl: async (_url, options) => {
    const body = JSON.parse(options.body);
    assert.equal(body.text, "Plain text content.");
    assert.equal(body.html, undefined);
    return response({ id: "re_text_only" });
  },
});
assert.deepEqual(textOnly, { kind: "sent", providerMessageId: "re_text_only" });

const throttled = await sendResendEmail({
  env, recipient: "developer@example.com", subject: "Limit", text: "Body", idempotencyKey,
  fetchImpl: async () => response({ name: "rate_limit_exceeded", message: "Too many requests" }, 429),
});
assert.equal(throttled.kind, "retry");
assert.match(throttled.error, /rate_limit_exceeded/);

const concurrent = await sendResendEmail({
  env, recipient: "developer@example.com", subject: "Concurrent", text: "Body", idempotencyKey,
  fetchImpl: async () => response({ name: "concurrent_idempotent_requests", message: "In progress" }, 409),
});
assert.equal(concurrent.kind, "retry");

const mismatch = await sendResendEmail({
  env, recipient: "developer@example.com", subject: "Conflict", text: "Body", idempotencyKey,
  fetchImpl: async () => response({ name: "invalid_idempotent_request", message: "Same key, different payload" }, 409),
});
assert.equal(mismatch.kind, "failed");

const serverError = await sendResendEmail({
  env, recipient: "developer@example.com", subject: "Server error", text: "Body", idempotencyKey,
  fetchImpl: async () => response({ name: "internal_server_error", message: "Temporary error" }, 503),
});
assert.equal(serverError.kind, "unknown");
assert.match(serverError.error, /HTTP 503/);

let noKeyFetch = 0;
const noKey = await sendResendEmail({
  env: { ...env, RESEND_API_KEY: "" },
  recipient: "developer@example.com", subject: "No key", text: "Body", idempotencyKey,
  fetchImpl: async () => { noKeyFetch++; return response({ id: "not-sent" }); },
});
assert.equal(noKey.kind, "failed");
assert.equal(noKeyFetch, 0);

let zohoFetch = 0;
const zohoSelected = await sendTransactionalEmail({
  env: { ZOHO_CPAAS_API_KEY: "zoho_test", ZOHO_CPAAS_FROM_EMAIL: "support@playtested.co.uk" },
  recipient: "developer@example.com", subject: "Zoho fallback", html: "<p>Body</p>", idempotencyKey,
  fetchImpl: async url => {
    zohoFetch++;
    assert.equal(url, "https://cpaas.zoho.uk/v1.1/email");
    return response({ request_id: "zoho_123", data: [{ code: "EM_104", message: "OK" }] }, 201);
  },
});
assert.deepEqual(zohoSelected, { kind: "sent", providerMessageId: "zoho_123" });
assert.equal(zohoFetch, 1);

const noFallback = await sendTransactionalEmail({
  env: { TRANSACTIONAL_EMAIL_PROVIDER: "resend", ZOHO_CPAAS_API_KEY: "zoho_test" },
  recipient: "developer@example.com", subject: "No fallback", text: "Body", idempotencyKey,
  fetchImpl: async () => { throw new Error("No provider call without Resend key"); },
});
assert.equal(noFallback.kind, "failed");
assert.match(noFallback.error, /RESEND_API_KEY/);

const unsupported = await sendTransactionalEmail({
  env: { TRANSACTIONAL_EMAIL_PROVIDER: "unknown" },
  recipient: "developer@example.com", subject: "Unsupported", text: "Body", idempotencyKey,
});
assert.equal(unsupported.kind, "failed");

console.log("PASS Resend API contract, sender identity, plain-text part, idempotency and provider routing");
