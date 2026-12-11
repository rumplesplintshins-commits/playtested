import assert from "node:assert/strict";
import {
  COMPLETION_EMAIL_SUBJECT,
  completionEmailHtml,
  sendZohoCompletionEmail,
  validEmail,
} from "../lib/campaign-completion-email.mjs";
import { deliverOne } from "../scripts/workers/campaign-completion-email-worker.mjs";

const TEST_RECIPIENT = "support.playtested@gmail.com";
const developerEmail = "developer@example.test";
const row = {
  campaign_id: "c-1", developer_id: "d-1", developer_email: developerEmail,
  campaign_title: "Test <Campaign>",
  review_href: "/my-submissions?tab=games&game=game-7&campaign=c-1",
  attempt_token: "token-1", attempt_count: 1,
};
const env = {
  ZOHO_OAUTH_CLIENT_ID: "client-id",
  ZOHO_OAUTH_CLIENT_SECRET: "client-secret",
  ZOHO_OAUTH_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
  CAMPAIGN_COMPLETION_EMAIL_MODE: "test",
  CAMPAIGN_COMPLETION_TEST_RECIPIENT: TEST_RECIPIENT,
  NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
  PLAYTESTED_SITE_URL: "https://playtested.co.uk",
};

assert.equal(validEmail("dev@example.test"), true);
assert.equal(validEmail("bad address"), false);
assert.equal(COMPLETION_EMAIL_SUBJECT, "Your playtest is complete!");

const html = completionEmailHtml({
  campaignTitle: row.campaign_title,
  reviewUrl: `https://playtested.co.uk${row.review_href}`,
  nextLaunchAt: "2026-12-15T00:30:00.000Z",
  now: Date.parse("2026-12-01T10:00:00.000Z"),
});
assert.match(html, /Your playtest is complete!/);
assert.match(html, /feedback target for <strong>Test &lt;Campaign&gt;<\/strong> has been reached/);
assert.match(html, /YOUR NEXT LAUNCH/);
assert.match(html, /15 December 2026 at 00:30 GMT/);
assert.match(html, /PLAYTESTED<span style="color:#77f29b">_<\/span>/);
assert.match(html, /FIND THE GEMS\. SKIP THE SLOP\./);
assert.match(html, /Your next step/);
assert.match(html, /Help make Playtested better/);
assert.match(html, /Great testers deserve recognition/);
assert.match(html, /Tips reward the time and care they put into a response, encourage great testers to return, and help Playtested grow/);
assert.match(html, /Ready for another round\?/);
assert.match(html, /View feedback in My Games &rarr;/);
assert.match(html, /https:\/\/playtested\.co\.uk\/my-submissions\?tab=games&amp;game=game-7&amp;campaign=c-1/);
assert.match(html, /max-width:600px/);
assert.ok(html.includes("Questions?"));
assert.ok(html.includes("mailto:support@playtested.co.uk"));
assert.match(html, /one-time transactional email/);
assert.match(html, /not a newsletter/);
assert.match(html, /@media screen and \(max-width:640px\)/);
assert.doesNotMatch(html, /automatically created|automatically charged|3 playtester slots|paid plan/i);

const summerHtml = completionEmailHtml({
  campaignTitle: "Test", reviewUrl: "https://playtested.co.uk/my-submissions",
  nextLaunchAt: "2026-07-15T00:30:00.000Z", now: Date.parse("2026-07-14T00:00:00.000Z"),
});
assert.match(summerHtml, /15 July 2026 at 01:30 BST/);
assert.match(completionEmailHtml({ campaignTitle: "Test", reviewUrl: "https://playtested.co.uk/my-submissions", nextLaunchAt: null }), /You can launch another Tester Hub campaign now/);

function mailClient(connection = {
  account_id: "123456789", email_address: "support@playtested.co.uk",
  refresh_token_ciphertext: "cipher", refresh_token_iv: "iv", refresh_token_tag: "tag",
}) {
  return { from: table => {
    assert.equal(table, "zoho_mail_connections");
    return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: connection, error: null }) }) }) };
  } };
}
function jsonResponse(body, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}
function apiFetchSequence(mailResponse = jsonResponse({
  status: { code: 200 }, data: { messageId: "zoho-message-1" },
})) {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url: String(url), options });
    if (calls.length === 1) return jsonResponse({ access_token: "fresh-access-token" });
    return mailResponse;
  };
  return { calls, fetchImpl };
}
const decryptableClient = mailClient();
let eligibilityDeveloper;
const { calls, fetchImpl } = apiFetchSequence();
const sent = await sendZohoCompletionEmail({
  env, row, recipient: TEST_RECIPIENT, client: decryptableClient, fetchImpl,
  getNextLaunchAt: async developerId => {
    eligibilityDeveloper = developerId;
    return "2026-12-15T00:30:00.000Z";
  },
});
// The helper decrypts the persisted token. Supply a deterministic valid encrypted token below.
assert.equal(sent.kind, "failed", "invalid encrypted test fixture is rejected without sending");
assert.equal(eligibilityDeveloper, row.developer_id);
assert.equal(calls.length, 0, "invalid encrypted token prevents outbound requests");

import { createCipheriv, randomBytes } from "node:crypto";
const key = Buffer.from(env.ZOHO_OAUTH_ENCRYPTION_KEY, "base64");
const iv = randomBytes(12);
const cipher = createCipheriv("aes-256-gcm", key, iv);
const ciphertext = Buffer.concat([cipher.update("refresh-token", "utf8"), cipher.final()]);
const validClient = mailClient({
  account_id: "123456789", email_address: "support@playtested.co.uk",
  refresh_token_ciphertext: ciphertext.toString("base64"),
  refresh_token_iv: iv.toString("base64"),
  refresh_token_tag: cipher.getAuthTag().toString("base64"),
});
const successfulApi = apiFetchSequence();
const delivered = await sendZohoCompletionEmail({
  env, row, recipient: TEST_RECIPIENT, client: validClient, fetchImpl: successfulApi.fetchImpl,
  getNextLaunchAt: async () => "2026-12-15T00:30:00.000Z",
});
assert.deepEqual(delivered, { kind: "sent", providerMessageId: "zoho-message-1" });
assert.equal(successfulApi.calls.length, 2);
assert.equal(successfulApi.calls[0].url, "https://accounts.zoho.uk/oauth/v2/token");
assert.match(successfulApi.calls[0].options.body.toString(), /grant_type=refresh_token/);
assert.equal(successfulApi.calls[1].url, "https://mail.zoho.uk/api/accounts/123456789/messages");
assert.equal(successfulApi.calls[1].options.headers.Authorization, "Zoho-oauthtoken fresh-access-token");
const apiPayload = JSON.parse(successfulApi.calls[1].options.body);
assert.equal(apiPayload.fromAddress, "Playtested <support@playtested.co.uk>");
assert.equal(apiPayload.toAddress, TEST_RECIPIENT);
assert.equal(apiPayload.subject, COMPLETION_EMAIL_SUBJECT);
assert.equal(apiPayload.mailFormat, "html");
assert.match(apiPayload.content, /15 December 2026 at 00:30 GMT/);
assert.match(apiPayload.content, /https:\/\/playtested\.co\.uk\/my-submissions\?tab=games&amp;game=game-7&amp;campaign=c-1/);

let noSendCalls = 0;
const noConnection = await sendZohoCompletionEmail({
  env, row, recipient: TEST_RECIPIENT, client: mailClient(null), getNextLaunchAt: async () => null,
  fetchImpl: async () => { noSendCalls++; throw new Error("must not fetch"); },
});
assert.equal(noConnection.kind, "retry");
assert.equal(noSendCalls, 0);

const failedEligibility = await sendZohoCompletionEmail({
  env, row, recipient: TEST_RECIPIENT, client: validClient,
  getNextLaunchAt: async () => { throw new Error("database unavailable"); },
  fetchImpl: async () => { noSendCalls++; },
});
assert.deepEqual(failedEligibility, { kind: "retry", error: "Campaign launch eligibility could not be checked; no email was sent." });
assert.equal(noSendCalls, 0);

const ambiguousApi = await sendZohoCompletionEmail({
  env, row, recipient: TEST_RECIPIENT, client: validClient, getNextLaunchAt: async () => null,
  fetchImpl: async url => {
    if (String(url).includes("oauth")) return jsonResponse({ access_token: "fresh" });
    throw new Error("socket closed after POST");
  },
});
assert.equal(ambiguousApi.kind, "unknown", "an interrupted send request is never automatically retried");

const rpcCalls = [];
let finishArgs;
const workerClient = {
  ...validClient,
  rpc: async (name, args) => {
    rpcCalls.push({ name, args });
    if (name === "claim_campaign_completion_email") return { data: [row], error: null };
    if (name === "get_campaign_completion_next_launch_at") return { data: "2026-12-15T00:30:00.000Z", error: null };
    finishArgs = args;
    return { data: true, error: null };
  },
};
let workerRecipient;
const workerResult = await deliverOne({
  client: workerClient, env,
  send: async args => {
    workerRecipient = args.recipient;
    assert.equal(args.row.campaign_title, row.campaign_title);
    return { kind: "sent", providerMessageId: "zoho-message-worker" };
  },
});
assert.equal(workerRecipient, TEST_RECIPIENT);
assert.notEqual(workerRecipient, developerEmail);
assert.equal(workerResult.kind, "test_sent");
assert.equal(finishArgs.p_status, "test_sent");
assert.equal(finishArgs.p_provider_message_id, "zoho-message-worker");
assert.equal(finishArgs.p_campaign_id, row.campaign_id);
assert.deepEqual(rpcCalls.map(call => call.name), [
  "claim_campaign_completion_email", "get_campaign_completion_next_launch_at", "finish_campaign_completion_email",
]);

let noAddressClaims = 0;
const noTestAddress = await deliverOne({
  client: { rpc: async () => { noAddressClaims++; return { data: [row], error: null }; } },
  env: { CAMPAIGN_COMPLETION_EMAIL_MODE: "test" },
});
assert.equal(noTestAddress.kind, "not_configured");
assert.equal(noAddressClaims, 0);
const wrongTestAddress = await deliverOne({
  client: { rpc: async () => { noAddressClaims++; return { data: [row], error: null }; } },
  env: { CAMPAIGN_COMPLETION_EMAIL_MODE: "test", CAMPAIGN_COMPLETION_TEST_RECIPIENT: developerEmail },
});
assert.equal(wrongTestAddress.kind, "not_configured");
assert.equal(noAddressClaims, 0);
const productionQueueTest = await deliverOne({
  client: { rpc: async () => { noAddressClaims++; return { data: [row], error: null }; } },
  env: { CAMPAIGN_COMPLETION_EMAIL_MODE: "test", CAMPAIGN_COMPLETION_TEST_RECIPIENT: TEST_RECIPIENT, NEXT_PUBLIC_SUPABASE_URL: "https://qtcmzckdhgahuqqilmzj.supabase.co" },
});
assert.equal(productionQueueTest.kind, "not_configured");
assert.equal(noAddressClaims, 0);

let liveRecipient;
let liveStatus;
const live = await deliverOne({
  client: {
    auth: { admin: { getUserById: async () => ({ data: { user: { email: developerEmail } }, error: null }) } },
    rpc: async (name, args) => {
      if (name === "claim_campaign_completion_email") return { data: [{ ...row, developer_email: null }], error: null };
      if (name === "get_campaign_completion_next_launch_at") return { data: null, error: null };
      liveStatus = args.p_status;
      return { data: true, error: null };
    },
  },
  env: { CAMPAIGN_COMPLETION_EMAIL_MODE: "live" },
  send: async ({ recipient }) => { liveRecipient = recipient; return { kind: "sent", providerMessageId: "live-provider-id" }; },
});
assert.equal(liveRecipient, developerEmail);
assert.equal(live.kind, "sent");
assert.equal(liveStatus, "sent");

let retryStatus;
const retrying = await deliverOne({
  client: { rpc: async (name, args) => name === "claim_campaign_completion_email" ? { data: [row], error: null } : (retryStatus = args.p_status, { data: true, error: null }) },
  env: { CAMPAIGN_COMPLETION_EMAIL_MODE: "live" },
  send: async () => ({ kind: "retry", error: "connect failed" }),
});
assert.equal(retrying.kind, "retry");
assert.equal(retryStatus, "retry");

console.log("PASS campaign completion email delivery safeguards");
