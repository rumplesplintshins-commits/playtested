import assert from "node:assert/strict";
import { createZohoIdempotencyKey, sendZohoMailApi } from "../lib/zoho-mail-api.mjs";

const env = {
  ZOHO_CPAAS_API_KEY: "test-cpaas-agent-key",
  ZOHO_CPAAS_FROM_EMAIL: "support@playtested.co.uk",
  ZOHO_CPAAS_FROM_NAME: "Playtested Support",
};
const idempotencyKey = "10000000-0000-0000-0000-000000000001";

const stableKey = createZohoIdempotencyKey("developer-feedback", "test-event-1");
assert.match(stableKey, /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
assert.equal(stableKey, createZohoIdempotencyKey("developer-feedback", "test-event-1"));
assert.notEqual(stableKey, createZohoIdempotencyKey("campaign-completion", "test-event-1"));
assert.notEqual(stableKey, createZohoIdempotencyKey("developer-feedback", "test-event-2"));

function jsonResponse(payload, status = 201) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

async function scenario(response, overrides = {}) {
  let requestUrl;
  let requestOptions;
  const result = await sendZohoMailApi({
    env: { ...env, ...(overrides.env || {}) },
    recipient: "developer@example.com",
    subject: "Your game has been approved on Playtested",
    html: "<p>Your game is approved.</p>",
    idempotencyKey,
    fetchImpl: async (url, options) => {
      requestUrl = url;
      requestOptions = options;
      return typeof response === "function" ? response(url, options) : response;
    },
  });
  return {
    result,
    requestUrl,
    requestOptions,
    body: requestOptions?.body ? JSON.parse(requestOptions.body) : null,
  };
}

const accepted = await scenario(jsonResponse({
  request_id: "req-zoho-cpaas-123",
  message: "OK",
  data: [{ code: "EM_104", message: "OK" }],
}));
assert.equal(accepted.result.kind, "sent");
assert.equal(accepted.result.providerMessageId, "req-zoho-cpaas-123");
assert.equal(accepted.requestUrl, "https://cpaas.zoho.uk/v1.1/email");
assert.equal(accepted.requestOptions.method, "POST");
assert.equal(accepted.requestOptions.headers.Authorization, "Zoho-enczapikey test-cpaas-agent-key");
assert.equal(accepted.body.from.address, "support@playtested.co.uk");
assert.equal(accepted.body.from.name, "Playtested Support");
assert.equal(accepted.body.to[0].email_address.address, "developer@example.com");
assert.equal(accepted.body.subject, "Your game has been approved on Playtested");
assert.equal(accepted.body.htmlbody, "<p>Your game is approved.</p>");
assert.equal(accepted.body.idempotency_key, idempotencyKey);
assert.equal(accepted.body.reply_to[0].address, "support@playtested.co.uk");

const textOnly = await sendZohoMailApi({
  env,
  recipient: "developer@example.com",
  subject: "Plain text check",
  text: "A plain text notification.",
  idempotencyKey: "20000000-0000-4000-8000-000000000002",
  fetchImpl: async (_url, options) => {
    const body = JSON.parse(options.body);
    assert.equal(body.textbody, "A plain text notification.");
    assert.equal(body.htmlbody, undefined);
    return jsonResponse({
      request_id: "req-plain-text",
      message: "OK",
      data: [{ code: "EM_104", message: "OK" }],
    });
  },
});
assert.equal(textOnly.kind, "sent");

const duplicate = await scenario(jsonResponse({
  code: "TM_7001",
  details: [{ code: "SM_158", message: "Duplicate idempotency key found." }],
  message: "Request Denied",
}, 400));
assert.equal(duplicate.result.kind, "sent");
assert.equal(duplicate.result.providerMessageId, "duplicate-idempotency:" + idempotencyKey);

const throttled = await scenario(jsonResponse({
  message: "Too many requests",
  data: { error_code: "SMI_115", message: "Per day limit exhausted" },
}, 429));
assert.equal(throttled.result.kind, "retry");

const serverError = await scenario(jsonResponse({
  message: "Internal error",
  data: { message: "Temporary provider error" },
}, 503));
assert.equal(serverError.result.kind, "unknown");
assert.match(serverError.result.error, /HTTP 503/);

const unverifiedSender = await scenario(jsonResponse({
  message: "error",
  data: { error_code: "TM_4001", message: "Sender address domain is not verified in your Agent" },
}, 400));
assert.equal(unverifiedSender.result.kind, "failed");
assert.match(unverifiedSender.result.error, /TM_4001/);
assert.match(unverifiedSender.result.error, /Sender address domain is not verified/);

const missingRequestId = await scenario(jsonResponse({
  message: "OK",
  data: [{ code: "EM_104", message: "OK" }],
}, 201));
assert.equal(missingRequestId.result.kind, "unknown");
assert.match(missingRequestId.result.error, /without a request ID/);

let networkCalls = 0;
const networkFailure = await sendZohoMailApi({
  env,
  recipient: "developer@example.com",
  subject: "Network failure",
  html: "<p>Network failure test</p>",
  idempotencyKey: "30000000-0000-4000-8000-000000000003",
  fetchImpl: async () => {
    networkCalls += 1;
    throw new Error("Connection dropped after request started");
  },
});
assert.equal(networkCalls, 1);
assert.equal(networkFailure.kind, "unknown");

let missingKeyFetches = 0;
const missingKey = await sendZohoMailApi({
  env: {},
  recipient: "developer@example.com",
  subject: "Missing configuration",
  text: "This must not send.",
  idempotencyKey: "40000000-0000-4000-8000-000000000004",
  fetchImpl: async () => {
    missingKeyFetches += 1;
    return jsonResponse({ request_id: "unexpected" });
  },
});
assert.equal(missingKey.kind, "failed");
assert.equal(missingKeyFetches, 0);

const invalidEndpoint = await sendZohoMailApi({
  env: { ...env, ZOHO_CPAAS_API_BASE_URL: "https://attacker.example" },
  recipient: "developer@example.com",
  subject: "Invalid endpoint",
  text: "This must not send.",
  idempotencyKey: "50000000-0000-4000-8000-000000000005",
  fetchImpl: async () => {
    throw new Error("Must not be called");
  },
});
assert.equal(invalidEndpoint.kind, "failed");
assert.match(invalidEndpoint.error, /endpoint configuration is invalid/);

console.log("PASS Zoho CPaaS EU API contract, sender verification diagnostics, idempotency and ambiguous-delivery handling");
