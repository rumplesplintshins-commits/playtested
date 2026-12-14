import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = path => readFile(new URL(path, import.meta.url), "utf8");
const [checkout, sandboxClient, webhook, usefulness] = await Promise.all([
  read("../app/api/tester-tips/sandbox/checkout/route.ts"),
  read("../lib/tester-tips/sandbox.ts"),
  read("../app/api/stripe/sandbox-webhook/route.ts"),
  read("../app/components/FeedbackUsefulness.tsx"),
]);

assert.match(checkout, /feeDiscoveryMode = !hasVerifiedAllowance/,
  "a missing verified rule must enter the explicit private sandbox discovery path");
assert.match(checkout, /const allowance = feeDiscoveryMode\s*\?\s*0/,
  "discovery mode must never invent or add a processing allowance");
assert.match(checkout, /fees_collector:\s*"stripe"/,
  "the sandbox Merchant account must use Stripe-collected processing fees");
assert.match(checkout, /STRIPE_SANDBOX_SECRET_KEY/,
  "sandbox operations must use a dedicated test-mode secret");
assert.match(checkout, /metadata\[fee_discovery_mode\]/,
  "the discovery mode must be auditable in Stripe metadata");
assert.match(sandboxClient, /!secret\.startsWith\("sk_test_/"?\)/,
  "sandbox calls must reject live-mode keys");
assert.match(sandboxClient, /stripeSandboxV1Get/,
  "fee evidence must be retrieved through a sandbox-only API helper");
assert.match(webhook, /balance_transactions\\/\$\{encodeURIComponent\(balanceTransactionId\)\}/,
  "the webhook must retrieve the actual connected-account BalanceTransaction");
assert.match(webhook, /sandbox\.fee_snapshot/,
  "the actual test-mode fee snapshot must be stored in the isolated sandbox events table");
assert.match(webhook, /requiresManualFxReview/,
  "cross-currency or possible FX fees must be flagged rather than guessed");
assert.match(usefulness, /Run sandbox fee-discovery test/,
  "the private sandbox UI must make the discovery-only test explicit");
assert.match(usefulness, /does not prove the final reimbursement flow/,
  "the UI must state that fee discovery is not final reimbursement validation");
assert.match(usefulness, /feeDiscoveryMode !== true/,
  "a missing pricing rule may only bypass the disabled quote gate in explicit sandbox discovery mode");

console.log("PASS private sandbox fee-discovery: test-key boundary, no invented allowance, connected-account Stripe fee snapshot, FX review, and explicit UI disclosure.");
