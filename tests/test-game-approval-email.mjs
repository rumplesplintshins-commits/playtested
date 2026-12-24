import assert from "node:assert/strict";
import { GAME_APPROVAL_EMAIL_SUBJECT, gameApprovalEmailHtml } from "../lib/game-approval-email.mjs";
import { deliverOneGameApprovalEmail } from "../scripts/workers/game-approval-email-worker.mjs";

const TEST_RECIPIENT = "rumplesplintshins@gmail.com";
const row = {
  submission_id: "submission-1",
  developer_id: "developer-1",
  game_title: "The Lantern Below",
  review_href: "/my-submissions",
  attempt_token: "token-1",
  attempt_count: 1,
};
assert.equal(GAME_APPROVAL_EMAIL_SUBJECT, "Your game has been approved on Playtested");
const html = gameApprovalEmailHtml({ gameTitle: row.game_title, reviewUrl: `https://playtested.co.uk${row.review_href}` });
assert.match(html, /The Lantern Below/);
assert.match(html, /approved and added to the Playtested catalogue/);
assert.match(html, /Open My Games/);
assert.match(html, /start a playtest/);
assert.match(html, /Reddit/);
assert.match(html, /Discord/);
assert.match(html, /https:\/\/discord\.gg\/WuvuWQCXZM/);
assert.match(html, /Join the Playtested Discord/);
assert.match(html, /follow each community's self-promotion rules/);
assert.match(html, /support@playtested\.co\.uk/);
assert.match(html, /mailto:support@playtested\.co\.uk/);
assert.match(html, /https:\/\/playtested\.co\.uk/);
assert.match(html, /one-time transactional email/);
assert.match(html, /not a newsletter/);
assert.match(html, /does not subscribe you to marketing emails/);
assert.match(html, /submission or playtest on Playtested/);
assert.match(html, /https:\/\/playtested\.co\.uk\/my-submissions/);

let recipient, finish;
const client = { rpc: async (name, args) => {
  if (name === "claim_game_approval_email") return { data: [row], error: null };
  finish = args; return { data: true, error: null };
}};
const testResult = await deliverOneGameApprovalEmail({
  client,
  env: { GAME_APPROVAL_EMAIL_MODE: "test", GAME_APPROVAL_EMAIL_TEST_RECIPIENT: TEST_RECIPIENT },
  send: async args => { recipient = args.recipient; return { kind: "sent", providerMessageId: "zoho-approval-test" }; },
});
assert.equal(testResult.kind, "test_sent");
assert.equal(recipient, TEST_RECIPIENT);
assert.equal(finish.p_status, "test_sent");

let claims = 0;
const wrongRecipient = await deliverOneGameApprovalEmail({
  client: { rpc: async () => { claims++; return { data: [row], error: null }; } },
  env: { GAME_APPROVAL_EMAIL_MODE: "test", GAME_APPROVAL_EMAIL_TEST_RECIPIENT: "developer@example.com" },
});
assert.equal(wrongRecipient.kind, "not_configured");
assert.equal(claims, 0);

let liveRecipient, liveStatus;
const liveClient = {
  auth: { admin: { getUserById: async () => ({ data: { user: { email: "developer@example.com" } }, error: null }) } },
  rpc: async (name, args) => {
    if (name === "claim_game_approval_email") return { data: [row], error: null };
    liveStatus = args.p_status; return { data: true, error: null };
  },
};
const liveResult = await deliverOneGameApprovalEmail({
  client: liveClient, env: { GAME_APPROVAL_EMAIL_MODE: "live" },
  send: async args => { liveRecipient = args.recipient; return { kind: "sent", providerMessageId: "zoho-approval-live" }; },
});
assert.equal(liveRecipient, "developer@example.com");
assert.equal(liveStatus, "sent");
assert.equal(liveResult.kind, "sent");
console.log("PASS game approval email copy and test/live routing");
