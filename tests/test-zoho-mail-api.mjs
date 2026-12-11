import assert from "node:assert/strict";
import { createCipheriv } from "node:crypto";
import { sendZohoMailApi } from "../lib/zoho-mail-api.mjs";

const encryptionKey = Buffer.alloc(32, 7);
const iv = Buffer.alloc(12, 3);
const cipher = createCipheriv("aes-256-gcm", encryptionKey, iv);
const encrypted = Buffer.concat([cipher.update("test-refresh-token", "utf8"), cipher.final()]);
const connection = {
  account_id: "63818000000002002",
  email_address: "support@playtested.co.uk",
  refresh_token_ciphertext: encrypted.toString("base64"),
  refresh_token_iv: iv.toString("base64"),
  refresh_token_tag: cipher.getAuthTag().toString("base64"),
};
const env = {
  ZOHO_OAUTH_ENCRYPTION_KEY: encryptionKey.toString("base64"),
  ZOHO_OAUTH_CLIENT_ID: "test-client",
  ZOHO_OAUTH_CLIENT_SECRET: "test-secret",
};

function makeClient() {
  return {
    from(table) {
      assert.equal(table, "zoho_mail_connections");
      const query = {
        select() { return query; },
        eq(column, value) { assert.equal(column, "id"); assert.equal(value, true); return query; },
        async maybeSingle() { return { data: connection, error: null }; },
      };
      return query;
    },
  };
}

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

async function scenario(mailResponse) {
  let mailRequest;
  const result = await sendZohoMailApi({
    client: makeClient(),
    env,
    recipient: "developer@example.com",
    subject: "Playtested delivery test",
    html: "<p>Test</p>",
    fetchImpl: async (url, options) => {
      if (url === "https://accounts.zoho.uk/oauth/v2/token") {
        assert.equal(options.method, "POST");
        return jsonResponse({ access_token: "test-access-token" });
      }
      assert.match(url, /^https:\/\/mail\.zoho\.uk\/api\/accounts\/63818000000002002\/messages$/);
      mailRequest = JSON.parse(options.body);
      assert.equal(options.headers.Authorization, "Zoho-oauthtoken test-access-token");
      return mailResponse;
    },
  });
  return { result, mailRequest };
}

const success = await scenario(jsonResponse({
  status: { code: 200, description: "success" },
  data: { messageId: "zoho-message-123" },
}));
assert.equal(success.result.kind, "sent");
assert.equal(success.result.providerMessageId, "zoho-message-123");
assert.equal(success.mailRequest.fromAddress, "support@playtested.co.uk");
assert.equal(success.mailRequest.toAddress, "developer@example.com");
assert.equal(success.mailRequest.mailFormat, "html");

const httpServerError = await scenario(jsonResponse({
  status: { code: 500, description: "Internal Error" },
  data: { moreInfo: "Provider internal error" },
}, 503));
assert.equal(httpServerError.result.kind, "unknown");
assert.match(httpServerError.result.error, /HTTP 503/);
assert.match(httpServerError.result.error, /Zoho code 500/);
assert.match(httpServerError.result.error, /Provider internal error/);

const providerServerError = await scenario(jsonResponse({
  status: { code: 500, description: "Internal Error" },
  data: { moreInfo: "Provider internal error" },
}, 200));
assert.equal(providerServerError.result.kind, "unknown");
assert.match(providerServerError.result.error, /Zoho code 500/);

const rateLimited = await scenario(jsonResponse({
  status: { code: 429, description: "Rate limit exceeded" },
}, 429));
assert.equal(rateLimited.result.kind, "retry");

let callCount = 0;
const networkFailure = await sendZohoMailApi({
  client: makeClient(),
  env,
  recipient: "developer@example.com",
  subject: "Playtested delivery test",
  html: "<p>Test</p>",
  fetchImpl: async url => {
    callCount += 1;
    if (String(url).startsWith("https://accounts.zoho.uk/")) {
      return jsonResponse({ access_token: "test-access-token" });
    }
    throw new Error("Connection reset after POST began");
  },
});
assert.equal(callCount, 2);
assert.equal(networkFailure.kind, "unknown");

console.log("PASS Zoho Mail send contract, diagnostics and ambiguous-delivery handling");
