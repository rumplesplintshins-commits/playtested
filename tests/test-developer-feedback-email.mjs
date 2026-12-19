import assert from "node:assert/strict";
import { DEVELOPER_FEEDBACK_EMAIL_SUBJECT, developerFeedbackEmailHtml, sendDeveloperFeedbackEmail } from "../lib/developer-feedback-email.mjs";
import { createZohoIdempotencyKey } from "../lib/zoho-mail-api.mjs";
import { deliverOneDeveloperFeedbackEmail } from "../scripts/workers/developer-feedback-email-worker.mjs";

const TEST_RECIPIENT = "rumplesplintshins@gmail.com";
const row = { test_id: "test-1", campaign_id: "campaign-1", developer_id: "dev-1", game_title: "Every Castle Needs a Wizard", review_href: "/my-submissions?tab=games&game=game-1&campaign=campaign-1", attempt_token: "token-1", attempt_count: 1 };
assert.equal(DEVELOPER_FEEDBACK_EMAIL_SUBJECT, "New playtest feedback is ready to review");
const feedbackKey = createZohoIdempotencyKey("developer-feedback", row.test_id);
assert.match(feedbackKey, /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
let feedbackPayload;
const apiResult = await sendDeveloperFeedbackEmail({
  env: { ZOHO_CPAAS_API_KEY: "test-key", PLAYTESTED_SITE_URL: "https://playtested.co.uk" },
  row,
  recipient: TEST_RECIPIENT,
  fetchImpl: async (_url, options) => {
    feedbackPayload = JSON.parse(options.body);
    return new Response(JSON.stringify({ request_id: "feedback-request-1", message: "OK", data: [{ code: "EM_104", message: "OK" }] }), { status: 201, headers: { "Content-Type": "application/json" } });
  },
});
assert.equal(apiResult.kind, "sent");
assert.equal(feedbackPayload.idempotency_key, feedbackKey);

const html = developerFeedbackEmailHtml({ gameTitle: row.game_title, reviewUrl: `https://playtested.co.uk${row.review_href}` });
assert.match(html, /Every Castle Needs a Wizard/);
assert.match(html, /mark it useful or not useful/);
assert.match(html, /Share this playtest/);
assert.match(html, /campaign-1/);
assert.match(html, /Review feedback in My Games/);
assert.ok(html.includes("Questions?"));
assert.ok(html.includes("mailto:support@playtested.co.uk"));
assert.match(html, /one-time transactional email/);
assert.match(html, /not a newsletter/);

let recipient, finish;
const client = { rpc: async (name,args) => {
  if (name === "claim_developer_feedback_email") return { data: [row], error: null };
  finish = args; return { data: true, error: null };
}};
const result = await deliverOneDeveloperFeedbackEmail({
  client,
  env: { DEVELOPER_FEEDBACK_EMAIL_MODE: "test", DEVELOPER_FEEDBACK_EMAIL_TEST_RECIPIENT: TEST_RECIPIENT },
  send: async args => { recipient = args.recipient; return { kind: "sent", providerMessageId: "zoho-test-1" }; },
});
assert.equal(result.kind, "test_sent");
assert.equal(recipient, TEST_RECIPIENT);
assert.equal(finish.p_status, "test_sent");

let claims = 0;
const wrongRecipient = await deliverOneDeveloperFeedbackEmail({
  client: { rpc: async () => { claims++; return { data: [row], error: null }; } },
  env: { DEVELOPER_FEEDBACK_EMAIL_MODE: "test", DEVELOPER_FEEDBACK_EMAIL_TEST_RECIPIENT: "dev@example.com" },
});
assert.equal(wrongRecipient.kind, "not_configured");
assert.equal(claims, 0);

let liveRecipient, liveStatus;
const liveClient = {
  auth: { admin: { getUserById: async () => ({ data: { user: { email: "developer@example.com" } }, error: null }) } },
  rpc: async (name,args) => {
    if (name === "claim_developer_feedback_email") return { data: [row], error: null };
    liveStatus = args.p_status; return { data: true, error: null };
  },
};
const live = await deliverOneDeveloperFeedbackEmail({
  client: liveClient, env: { DEVELOPER_FEEDBACK_EMAIL_MODE: "live" },
  send: async args => { liveRecipient = args.recipient; return { kind: "sent", providerMessageId: "zoho-live-1" }; },
});
assert.equal(liveRecipient, "developer@example.com");
assert.equal(liveStatus, "sent");
assert.equal(live.kind, "sent");

console.log("PASS developer feedback email test routing and copy");
