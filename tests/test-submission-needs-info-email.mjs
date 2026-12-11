import assert from "node:assert/strict";
import {
  SUBMISSION_NEEDS_INFO_EMAIL_SUBJECT,
  submissionNeedsInfoEmailHtml,
  sendSubmissionNeedsInfoEmail,
} from "../lib/submission-needs-info-email.mjs";
import { deliverOneSubmissionNeedsInfoEmail } from "../scripts/workers/submission-needs-info-email-worker.mjs";
import { createZohoIdempotencyKey } from "../lib/zoho-mail-api.mjs";

const TEST_RECIPIENT = "rumplesplintshins@gmail.com";
const row = {
  submission_id: "submission-dodge-valley",
  submission_revision: 0,
  developer_id: "developer-1",
  game_title: "Dodge Valley",
  review_reason: "",
  missing_fields: [
    { field: "ai_explanation", label: "AI-use explanation", reason: "Required" },
    { field: "game_link", label: "Game link", reason: "Required for this platform." },
  ],
  completeness_message: "Please complete these details before we can review your game.",
  review_href: "/my-submissions",
  attempt_token: "token-1",
  attempt_count: 1,
};
assert.equal(SUBMISSION_NEEDS_INFO_EMAIL_SUBJECT, "Action needed: update your Playtested game submission");
const needsInfoKey = createZohoIdempotencyKey("submission-needs-info", row.submission_id + ":" + row.submission_revision);
assert.match(needsInfoKey, /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
let needsInfoPayload;
const apiResult = await sendSubmissionNeedsInfoEmail({
  env: { ZOHO_CPAAS_API_KEY: "test-key", PLAYTESTED_SITE_URL: "https://playtested.co.uk" },
  row,
  recipient: TEST_RECIPIENT,
  fetchImpl: async (_url, options) => {
    needsInfoPayload = JSON.parse(options.body);
    return new Response(JSON.stringify({ request_id: "needs-info-request-1", message: "OK", data: [{ code: "EM_104", message: "OK" }] }), { status: 201, headers: { "Content-Type": "application/json" } });
  },
});
assert.equal(apiResult.kind, "sent");
assert.equal(needsInfoPayload.idempotency_key, needsInfoKey);

const html = submissionNeedsInfoEmailHtml({
  gameTitle: row.game_title,
  reviewUrl: "https://playtested.co.uk/my-submissions",
  missingFields: row.missing_fields,
  reviewReason: row.review_reason,
});
assert.match(html, /Dodge Valley/);
assert.match(html, /AI-use explanation/);
assert.match(html, /Game link/);
assert.match(html, /Required for this platform/);
assert.match(html, /Open My Games/);
assert.match(html, /Resubmit for review/);
assert.match(html, /Questions\?/);
assert.match(html, /mailto:support@playtested\.co\.uk/);
assert.match(html, /https:\/\/playtested\.co\.uk/);
assert.match(html, /one-time transactional email/);
assert.match(html, /not a newsletter/);

let recipient, finish;
const client = {
  rpc: async (name, args) => {
    if (name === "claim_submission_needs_info_email") return { data: [row], error: null };
    finish = args;
    return { data: true, error: null };
  },
};
const testResult = await deliverOneSubmissionNeedsInfoEmail({
  client,
  env: {
    SUBMISSION_NEEDS_INFO_EMAIL_MODE: "test",
    SUBMISSION_NEEDS_INFO_EMAIL_TEST_RECIPIENT: TEST_RECIPIENT,
  },
  send: async args => {
    recipient = args.recipient;
    return { kind: "sent", providerMessageId: "zoho-needs-info-test" };
  },
});
assert.equal(testResult.kind, "test_sent");
assert.equal(recipient, TEST_RECIPIENT);
assert.equal(finish.p_status, "test_sent");
assert.equal(finish.p_submission_revision, 0);
let defaultRecipient, defaultStatus;
const defaultModeResult = await deliverOneSubmissionNeedsInfoEmail({
  client: {
    rpc: async (name, args) => {
      if (name === "claim_submission_needs_info_email") return { data: [row], error: null };
      defaultStatus = args.p_status;
      return { data: true, error: null };
    },
  },
  env: {},
  send: async args => { defaultRecipient = args.recipient; return { kind: "sent" }; },
});
assert.equal(defaultModeResult.kind, "test_sent");
assert.equal(defaultRecipient, TEST_RECIPIENT);
assert.equal(defaultStatus, "test_sent");


let claims = 0;
const wrongRecipient = await deliverOneSubmissionNeedsInfoEmail({
  client: { rpc: async () => { claims++; return { data: [row], error: null }; } },
  env: {
    SUBMISSION_NEEDS_INFO_EMAIL_MODE: "test",
    SUBMISSION_NEEDS_INFO_EMAIL_TEST_RECIPIENT: "developer@example.com",
  },
});
assert.equal(wrongRecipient.kind, "not_configured");
assert.equal(claims, 0);

let liveRecipient, liveStatus;
const liveClient = {
  auth: { admin: { getUserById: async () => ({ data: { user: { email: "developer@example.com" } }, error: null }) } },
  rpc: async (name, args) => {
    if (name === "claim_submission_needs_info_email") return { data: [row], error: null };
    liveStatus = args.p_status;
    return { data: true, error: null };
  },
};
const liveResult = await deliverOneSubmissionNeedsInfoEmail({
  client: liveClient,
  env: { SUBMISSION_NEEDS_INFO_EMAIL_MODE: "live" },
  send: async args => {
    liveRecipient = args.recipient;
    return { kind: "sent", providerMessageId: "zoho-needs-info-live" };
  },
});
assert.equal(liveRecipient, "developer@example.com");
assert.equal(liveStatus, "sent");
assert.equal(liveResult.kind, "sent");

console.log("PASS submission needs-information email content and test/live routing");
