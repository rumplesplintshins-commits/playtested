import assert from "node:assert/strict";
import {
  COMPLETION_EMAIL_FROM,
  COMPLETION_EMAIL_SUBJECT,
  completionEmailHtml,
  sendZohoCompletionEmail,
  validEmail,
  zohoSmtpOptions,
} from "../lib/campaign-completion-email.mjs";
import { deliverOne } from "../scripts/workers/campaign-completion-email-worker.mjs";

const TEST_RECIPIENT = "support.playtested@gmail.com";
const developerEmail = "developer@example.test";
const row = {
  campaign_id: "c-1",
  developer_id: "d-1",
  developer_email: developerEmail,
  campaign_title: "Test <Campaign>",
  review_href: "/my-submissions?tab=games&game=game-7&campaign=c-1",
  attempt_token: "token-1",
  attempt_count: 1,
};
const env = {
  ZOHO_SMTP_PASSWORD: "smtp-secret-for-test-only",
  CAMPAIGN_COMPLETION_EMAIL_MODE: "test",
  CAMPAIGN_COMPLETION_TEST_RECIPIENT: TEST_RECIPIENT,
  NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
  PLAYTESTED_SITE_URL: "https://playtested.co.uk",
};

assert.equal(validEmail("dev@example.test"), true);
assert.equal(validEmail("bad address"), false);
assert.equal(COMPLETION_EMAIL_SUBJECT, "Your playtest is complete!");
assert.equal(COMPLETION_EMAIL_FROM, '"Playtested" <support@playtested.co.uk>');
assert.deepEqual(zohoSmtpOptions(env), {
  host: "smtppro.zoho.uk",
  port: 465,
  secure: true,
  auth: { user: "support@playtested.co.uk", pass: "smtp-secret-for-test-only" },
});
assert.equal(zohoSmtpOptions({}), null, "missing SMTP password prevents transport setup");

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
assert.match(html, /Your next campaign is available to launch/);
assert.match(html, /PLAYTESTED<span style="color:#77f29b">_<\/span>/);
assert.match(html, /FIND THE GEMS\. SKIP THE SLOP\./);
assert.doesNotMatch(html, /GAMES ARE BETTER TESTED/);
assert.match(html, /Your next step/);
assert.match(html, /Help make Playtested better/);
assert.match(html, /Great testers deserve recognition/);
assert.match(html, /Tips reward the time and care they put into a response, encourage great testers to return, and help Playtested grow/);
assert.match(html, /Ready for another round\?/);
assert.match(html, /View feedback in My Games &rarr;/);
assert.match(html, /https:\/\/playtested\.co\.uk\/my-submissions\?tab=games&amp;game=game-7&amp;campaign=c-1/);
assert.match(html, /max-width:600px/);
assert.match(html, /@media screen and \(max-width:640px\)/);
assert.doesNotMatch(html, /automatically created|automatically charged|3 playtester slots|paid plan/i);

const summerHtml = completionEmailHtml({
  campaignTitle: "Test",
  reviewUrl: "https://playtested.co.uk/my-submissions",
  nextLaunchAt: "2026-07-15T00:30:00.000Z",
  now: Date.parse("2026-07-14T00:00:00.000Z"),
});
assert.match(summerHtml, /15 July 2026 at 01:30 BST/, "Europe/London formatting applies British Summer Time");
const immediateHtml = completionEmailHtml({ campaignTitle: "Test", reviewUrl: "https://playtested.co.uk/my-submissions", nextLaunchAt: null });
assert.match(immediateHtml, /You can launch another Tester Hub campaign now/);

let transportOptions;
let mailOptions;
const createTransport = options => {
  transportOptions = options;
  return {
    sendMail: async message => {
      mailOptions = message;
      return { accepted: [message.to], rejected: [], messageId: "<smtp-accepted-1@zoho.uk>", response: "250 Message received" };
    },
  };
};
let eligibilityDeveloper;
const sent = await sendZohoCompletionEmail({
  env,
  row,
  recipient: TEST_RECIPIENT,
  getNextLaunchAt: async developerId => {
    eligibilityDeveloper = developerId;
    return "2026-12-15T00:30:00.000Z";
  },
  createTransport,
});
assert.deepEqual(sent, { kind: "sent", providerMessageId: "<smtp-accepted-1@zoho.uk>" });
assert.equal(eligibilityDeveloper, row.developer_id, "the actual campaign developer's eligibility is resolved for this send");
assert.deepEqual(transportOptions, {
  host: "smtppro.zoho.uk",
  port: 465,
  secure: true,
  auth: { user: "support@playtested.co.uk", pass: "smtp-secret-for-test-only" },
});
assert.equal(mailOptions.from, '"Playtested" <support@playtested.co.uk>');
assert.equal(mailOptions.to, TEST_RECIPIENT);
assert.equal(mailOptions.subject, COMPLETION_EMAIL_SUBJECT);
assert.match(mailOptions.html, /15 December 2026 at 00:30 GMT/);
assert.match(mailOptions.html, /https:\/\/playtested\.co\.uk\/my-submissions\?tab=games&amp;game=game-7&amp;campaign=c-1/);

let missingCredentialSendCalls = 0;
const missingCredential = await sendZohoCompletionEmail({
  env: {}, row, recipient: TEST_RECIPIENT,
  getNextLaunchAt: async () => null,
  createTransport: () => { missingCredentialSendCalls++; throw new Error("must not create transport"); },
});
assert.deepEqual(missingCredential, { kind: "failed", error: "Zoho SMTP credentials are not configured; no email was sent." });
assert.equal(missingCredentialSendCalls, 0);

let failedEligibilitySendCalls = 0;
const failedEligibility = await sendZohoCompletionEmail({
  env, row, recipient: TEST_RECIPIENT,
  getNextLaunchAt: async () => { throw new Error("database unavailable"); },
  createTransport: () => ({ sendMail: async () => { failedEligibilitySendCalls++; } }),
});
assert.deepEqual(failedEligibility, { kind: "retry", error: "Campaign launch eligibility could not be checked; no email was sent." });
assert.equal(failedEligibilitySendCalls, 0, "failed eligibility lookup prevents sending");
const invalidEligibility = await sendZohoCompletionEmail({
  env, row, recipient: TEST_RECIPIENT,
  getNextLaunchAt: async () => "not a date",
  createTransport: () => ({ sendMail: async () => { failedEligibilitySendCalls++; } }),
});
assert.equal(invalidEligibility.kind, "retry");
assert.equal(failedEligibilitySendCalls, 0, "invalid eligibility result prevents sending");

const ambiguous = await sendZohoCompletionEmail({
  env, row, recipient: TEST_RECIPIENT, getNextLaunchAt: async () => null,
  createTransport: () => ({ sendMail: async () => { throw Object.assign(new Error("timeout after message data"), { command: "DATA", code: "ETIMEDOUT" }); } }),
});
assert.equal(ambiguous.kind, "unknown", "SMTP failure during DATA is never automatically retried");
const preSendFailure = await sendZohoCompletionEmail({
  env, row, recipient: TEST_RECIPIENT, getNextLaunchAt: async () => null,
  createTransport: () => ({ sendMail: async () => { throw Object.assign(new Error("connection refused"), { command: "CONN", code: "ECONNECTION" }); } }),
});
assert.equal(preSendFailure.kind, "retry", "a known connection failure before message transfer can be retried");

const rpcCalls = [];
let finishArgs;
const client = {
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
  client,
  env,
  send: async args => {
    workerRecipient = args.recipient;
    assert.equal(args.row.campaign_title, row.campaign_title);
    return sendZohoCompletionEmail({ ...args, createTransport });
  },
});
assert.equal(workerRecipient, TEST_RECIPIENT, "TEST mode overrides the developer address with the fixed Gmail recipient");
assert.notEqual(workerRecipient, developerEmail, "TEST mode never routes to the developer email");
assert.equal(workerResult.kind, "test_sent");
assert.equal(mailOptions.to, TEST_RECIPIENT, "the SMTP message uses only the approved TEST mailbox");
assert.doesNotMatch(JSON.stringify(mailOptions), /developer@example\.test/, "the developer address is not present in the TEST SMTP message");
assert.equal(finishArgs.p_status, "test_sent");
assert.equal(finishArgs.p_provider_message_id, "<smtp-accepted-1@zoho.uk>");
assert.equal(finishArgs.p_campaign_id, row.campaign_id);
assert.deepEqual(rpcCalls.map(call => call.name), [
  "claim_campaign_completion_email",
  "get_campaign_completion_next_launch_at",
  "finish_campaign_completion_email",
]);

let noAddressClaims = 0;
const noTestAddress = await deliverOne({
  client: { rpc: async () => { noAddressClaims++; return { data: [row], error: null }; } },
  env: { CAMPAIGN_COMPLETION_EMAIL_MODE: "test" },
});
assert.equal(noTestAddress.kind, "not_configured");
assert.equal(noAddressClaims, 0, "TEST mode without the exact controlled Gmail recipient does not claim work");
const wrongTestAddress = await deliverOne({
  client: { rpc: async () => { noAddressClaims++; return { data: [row], error: null }; } },
  env: { CAMPAIGN_COMPLETION_EMAIL_MODE: "test", CAMPAIGN_COMPLETION_TEST_RECIPIENT: developerEmail },
});
assert.equal(wrongTestAddress.kind, "not_configured");
assert.equal(noAddressClaims, 0, "TEST mode rejects any recipient other than the approved test mailbox");
const productionQueueTest = await deliverOne({
  client: { rpc: async () => { noAddressClaims++; return { data: [row], error: null }; } },
  env: { CAMPAIGN_COMPLETION_EMAIL_MODE: "test", CAMPAIGN_COMPLETION_TEST_RECIPIENT: TEST_RECIPIENT, NEXT_PUBLIC_SUPABASE_URL: "https://qtcmzckdhgahuqqilmzj.supabase.co" },
});
assert.equal(productionQueueTest.kind, "not_configured");
assert.equal(noAddressClaims, 0, "TEST mode refuses to claim any production database queue entries");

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
assert.equal(liveRecipient, developerEmail, "LIVE mode retains the developer email routing");
assert.equal(live.kind, "sent");
assert.equal(liveStatus, "sent", "only LIVE mode records sent");

let retryStatus;
const retrying = await deliverOne({
  client: { rpc: async (name, args) => name === "claim_campaign_completion_email" ? { data: [row], error: null } : (retryStatus = args.p_status, { data: true, error: null }) },
  env: { CAMPAIGN_COMPLETION_EMAIL_MODE: "live" },
  send: async () => ({ kind: "retry", error: "connect failed" }),
});
assert.equal(retrying.kind, "retry");
assert.equal(retryStatus, "retry");

console.log("PASS campaign completion email delivery safeguards");
