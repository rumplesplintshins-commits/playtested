import assert from "node:assert/strict";
import { completionEmailHtml, COMPLETION_EMAIL_SUBJECT, sendZohoCompletionEmail, validEmail } from "../lib/campaign-completion-email.mjs";
import { deliverOne } from "../scripts/workers/campaign-completion-email-worker.mjs";

const row = { campaign_id: "c-1", developer_id: "d-1", developer_email: "developer@example.test", campaign_title: "Test <Campaign>", review_href: "/my-submissions?tab=games&campaign=c-1", attempt_token: "token-1", attempt_count: 1 };
const baseEnv = { ZOHO_CLIENT_ID: "id", ZOHO_CLIENT_SECRET: "secret", ZOHO_REFRESH_TOKEN: "refresh", ZOHO_MAIL_ACCOUNT_ID: "account", ZOHO_ACCOUNTS_BASE_URL: "https://accounts.zoho.eu", ZOHO_MAIL_API_BASE_URL: "https://mail.zoho.eu", PLAYTESTED_SITE_URL: "https://playtested.co.uk" };
const createClient = ({ rows = [row], saved = true } = {}) => ({ rpc: async (name, args) => name === "claim_campaign_completion_email" ? { data: rows, error: null } : { data: saved, error: null, args } });

assert.equal(validEmail("dev@example.test"), true);
assert.equal(validEmail("bad address"), false);
assert.equal(COMPLETION_EMAIL_SUBJECT, "Your Playtested campaign is complete – feedback is ready!");
const html = completionEmailHtml({ campaignTitle: "<script>", reviewUrl: "https://playtested.co.uk/my-submissions" });
assert.equal(html.includes("&lt;script&gt;"), true, "campaign title is HTML escaped");
assert.match(html, /mark it <strong>useful<\/strong> or <strong>not useful<\/strong>/);
assert.match(html, /3 playtester slots/);
assert.match(html, /No new campaign has been created or charged/);

let usedRecipient;
let savedStatus;
const mockClient = { rpc: async (name, args) => {
  if (name === "claim_campaign_completion_email") return { data: [row], error: null };
  savedStatus = args;
  return { data: true, error: null };
} };
const routed = await deliverOne({ client: mockClient, env: { CAMPAIGN_COMPLETION_EMAIL_MODE: "test", CAMPAIGN_COMPLETION_TEST_RECIPIENT: "qa@example.test" }, send: async ({ recipient }) => { usedRecipient = recipient; return { kind: "sent", providerMessageId: "m-1" }; } });
assert.equal(usedRecipient, "qa@example.test", "test mode sends only to the controlled recipient");
assert.equal(routed.kind, "test_sent");
assert.equal(savedStatus.p_status, "test_sent", "test recipient deliveries are not recorded as developer deliveries");
assert.equal(savedStatus.p_campaign_id, row.campaign_id);

let claimCalls = 0;
const noTestAddress = await deliverOne({ client: { rpc: async () => { claimCalls++; return { data: [row], error: null }; } }, env: { CAMPAIGN_COMPLETION_EMAIL_MODE: "test" } });
assert.equal(noTestAddress.kind, "not_configured");
assert.equal(claimCalls, 0, "test mode with no valid test recipient does not claim or send mail");

let missingAddressStatus;
const missingAddress = await deliverOne({ client: { rpc: async (name,args) => name === "claim_campaign_completion_email" ? { data: [{ ...row, developer_email: "invalid" }], error: null } : (missingAddressStatus=args.p_status,{data:true,error:null}) }, env: { CAMPAIGN_COMPLETION_EMAIL_MODE: "live" } });
assert.equal(missingAddress.kind, "failed");
assert.equal(missingAddressStatus, "failed", "invalid developer address is recorded without sending");

const calls = [];
const fetchImpl = async (url, init) => {
  calls.push({ url: String(url), init });
  if (calls.length === 1) return { ok: true, status: 200, json: async () => ({ access_token: "access" }) };
  return { ok: true, status: 200, json: async () => ({ status: { code: 200 }, data: { messageId: "provider-1" } }) };
};
const sent = await sendZohoCompletionEmail({ env: baseEnv, row, recipient: "qa@example.test", fetchImpl });
assert.deepEqual(sent, { kind: "sent", providerMessageId: "provider-1" });
assert.match(calls[0].url, /accounts\.zoho\.eu\/oauth\/v2\/token/);
assert.match(calls[1].url, /mail\.zoho\.eu\/api\/accounts\/account\/messages/);
assert.equal(JSON.parse(calls[1].init.body).toAddress, "qa@example.test");
assert.equal(JSON.parse(calls[1].init.body).fromAddress, "support@playtested.co.uk");

const rateLimitFetch = async (url) => String(url).includes("accounts.zoho.eu") ? { ok: true, status: 200, json: async () => ({ access_token: "access" }) } : { ok: false, status: 429, json: async () => ({}) };
assert.deepEqual(await sendZohoCompletionEmail({ env: baseEnv, row, recipient: "qa@example.test", fetchImpl: rateLimitFetch }), { kind: "retry", error: "Zoho rate limit reached." });
const serverErrorFetch = async url => String(url).includes("accounts.zoho.eu") ? { ok: true, status: 200, json: async () => ({ access_token: "access" }) } : { ok: false, status: 503, json: async () => ({}) };
assert.deepEqual(await sendZohoCompletionEmail({ env: baseEnv, row, recipient: "qa@example.test", fetchImpl: serverErrorFetch }), { kind: "unknown", error: "Zoho send request failed (503)." });
let failureStatus;
const retrying = await deliverOne({ client: { rpc: async (name,args) => name === "claim_campaign_completion_email" ? { data: [row], error: null } : (failureStatus=args.p_status,{data:true,error:null}) }, env: { CAMPAIGN_COMPLETION_EMAIL_MODE: "live" }, send: async () => ({ kind: "retry", error: "rate limited" }) });
assert.equal(retrying.kind, "retry");
assert.equal(failureStatus, "retry", "a confirmed provider rate limit uses the scheduled retry status");
let uncertainStatus;
let uncertainError;
const uncertain = await deliverOne({ client: { rpc: async (name,args) => name === "claim_campaign_completion_email" ? { data: [row], error: null } : (uncertainStatus=args.p_status,uncertainError=args.p_error,{data:true,error:null}) }, env: { CAMPAIGN_COMPLETION_EMAIL_MODE: "live" }, send: async () => { throw new Error("transport error includes a secret token"); } });
assert.equal(uncertain.kind, "unknown");
assert.equal(uncertainStatus, "unknown", "ambiguous delivery is never automatically retried");
assert.doesNotMatch(uncertainError, /secret token/, "provider/network errors cannot leak secrets into delivery status");

console.log("PASS campaign completion email delivery safeguards");
