import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/tester-tips/server";
import { stripeSandboxV1Post, stripeSandboxV2Get } from "@/lib/tester-tips/sandbox";
import { calculateTesterTipFeePence, testerTipCountrySurchargePence, type TesterTipFeeRule } from "@/lib/tester-tips/fees";
import { calculateTesterTipProcessingAllowancePence } from "@/lib/tester-tips/processing-allowance";
import { authenticateSandboxRequest, sandboxCorsHeaders, sandboxOptions } from "@/lib/tester-tips/sandbox-auth";
const DEVELOPER_ID = "1281af8d-0681-4f06-8cfa-9b045b39e883";
const TESTER_ID = "b229421a-2d31-455d-82c5-ab96cc72f2e9";
const FEEDBACK_ID = "c34faacc-5877-4ec6-93b4-b0ff67b62e80";
const reply = (status: number, body: Record<string, unknown>, origin: string | null) => NextResponse.json(body, { status, headers: sandboxCorsHeaders(origin) });
export async function OPTIONS(request: Request) { return sandboxOptions(request); }
export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  const auth = await authenticateSandboxRequest(request);
  const user = auth.user;
  if (auth.error || !user) return reply(origin === "https://playtested.co.uk" ? 401 : 403, { error: auth.error ?? "Please sign in first." }, origin);
  if (user.id !== DEVELOPER_ID) return reply(403, { error: "Private sandbox checkout is restricted to your developer account." }, origin);
  let amount = 0;
  let quoteOnly = false;
  try { const body = await request.json(); amount = Number(body?.tipAmountPence); quoteOnly = body?.quoteOnly === true; } catch { return reply(400, { error: "Invalid request." }, origin); }
  if (!Number.isSafeInteger(amount) || amount < 300 || amount > 3000) return reply(400, { error: "Choose a tip between £3 and £30." }, origin);
  try {
    const admin = createAdminClient();
    const { data: profile, error: profileError } = await admin.from("profiles").select("roles").eq("id", user.id).maybeSingle();
    if (profileError || !profile?.roles?.includes("developer")) return reply(403, { error: "Developer access is required." }, origin);
    const { data: test, error: testError } = await admin.from("community_game_tests")
      .select("id,playtest_id,tester_id,status,review_outcome,replacement_at,feedback_usefulness")
      .eq("id", FEEDBACK_ID).maybeSingle();
    if (testError || !test || test.tester_id !== TESTER_ID || test.status !== "reviewed" ||
        test.review_outcome !== "accepted" || test.replacement_at !== null || test.feedback_usefulness !== "useful") {
      return reply(409, { error: "The designated live feedback record is no longer eligible for sandbox testing." }, origin);
    }
    const { data: campaign, error: campaignError } = await admin.from("community_playtests")
      .select("developer_id,title").eq("id", test.playtest_id).maybeSingle();
    if (campaignError || campaign?.developer_id !== DEVELOPER_ID) return reply(403, { error: "The feedback does not belong to the designated developer." }, origin);
    const { data: account, error: accountError } = await admin.schema("playtested_studios")
      .from("tester_tip_sandbox_accounts").select("stripe_account_id,payout_country,account_status")
      .eq("tester_id", TESTER_ID).maybeSingle();
    if (accountError || !account?.stripe_account_id) return reply(409, { error: "Complete Tip Tester sandbox Stripe onboarding first." }, origin);
    const stripeAccount = await stripeSandboxV2Get("core/accounts/" + encodeURIComponent(account.stripe_account_id));
    const merchant = (stripeAccount.configuration as Record<string, any> | undefined)?.merchant;
    const cardStatus = merchant?.capabilities?.card_payments?.status;
    // This is a Merchant account taking direct charges; card_payments is
    // the v2 capability required before a sandbox Checkout can be created.
    if (cardStatus !== "active") return reply(409, { error: "The sandbox merchant account is not yet authorised for direct card payments." }, origin);
    const { data: rules, error: rulesError } = await admin.rpc("tester_tip_get_fee_rules");
    if (rulesError || !Array.isArray(rules) || rules.length === 0) return reply(503, { error: "The platform fee rules are not available." }, origin);
    const platformFee = calculateTesterTipFeePence(amount, rules as TesterTipFeeRule[], testerTipCountrySurchargePence(account.payout_country));
    if (quoteOnly) {
      const { data: quoteAllowanceRows, error: quoteAllowanceError } = await admin.rpc("tester_tip_get_processing_allowance_rule", {
        p_payout_country: account.payout_country, p_charge_currency: "gbp", p_card_origin: "unknown",
      });
      if (quoteAllowanceError) throw quoteAllowanceError;
      const quoteAllowanceRule = Array.isArray(quoteAllowanceRows) ? quoteAllowanceRows[0] : null;
      if (!quoteAllowanceRule || !String(quoteAllowanceRule.verification_reference ?? "").trim()) {
        return reply(200, { sandbox: true, feeVerificationPending: true, breakdown: {
          tipAmountPence: amount, platformFeePence: platformFee,
          processingFeeAllowancePence: null, totalAmountPence: null,
        } }, origin);
      }
    }
    const { data: allowanceRows, error: allowanceError } = await admin.rpc("tester_tip_get_processing_allowance_rule", {
      p_payout_country: account.payout_country, p_charge_currency: "gbp", p_card_origin: "unknown",
    });
    if (allowanceError) throw allowanceError;
    const allowanceRule = Array.isArray(allowanceRows) ? allowanceRows[0] : null;
    if (!allowanceRule || !String(allowanceRule.verification_reference ?? "").trim()) return reply(503, { error: "A verified processing allowance is not configured for this sandbox payout route. No payment has been started." }, origin);
    const allowance = calculateTesterTipProcessingAllowancePence(amount, platformFee, allowanceRule);
    const applicationFee = platformFee + allowance;
    const total = amount + applicationFee;
    if (quoteOnly) {
      return reply(200, { sandbox: true, breakdown: {
        tipAmountPence: amount, platformFeePence: platformFee,
        processingFeeAllowancePence: allowance, totalAmountPence: total,
      } }, origin);
    }
    const { data: existing, error: existingError } = await admin.schema("playtested_studios")
      .from("tester_tip_sandbox_ledger").select("id,status,stripe_checkout_session_id,tip_amount_pence,platform_fee_pence,processing_fee_allowance_pence,total_amount_pence")
      .eq("feedback_id", FEEDBACK_ID).maybeSingle();
    if (existingError) throw existingError;
    if (existing && ["paid","checkout_created"].includes(existing.status)) return reply(409, { error: "A sandbox tip already exists for this feedback. Use the existing test record or reset it after review." }, origin);
    if (existing) return reply(409, { error: "A previous sandbox attempt exists and needs reconciliation before retrying." }, origin);
    const { data: ledger, error: insertError } = await admin.schema("playtested_studios").from("tester_tip_sandbox_ledger").insert({
      feedback_id: FEEDBACK_ID, developer_id: DEVELOPER_ID, tester_id: TESTER_ID,
      stripe_account_id: account.stripe_account_id, tip_amount_pence: amount,
      platform_fee_pence: platformFee, processing_fee_allowance_pence: allowance,
      total_amount_pence: total, status: "pending", stripe_livemode: false,
    }).select("id").single();
    if (insertError || !ledger?.id) throw insertError ?? new Error("Could not create sandbox ledger record.");
    if (!origin) return reply(400, { error: "Request origin is missing." }, origin);
    const successUrl = new URL("/account?tip_sandbox=success", origin).toString();
    const cancelUrl = new URL("/account?tip_sandbox=cancelled", origin).toString();
    const values: Record<string,string> = {
      mode: "payment", "line_items[0][price_data][currency]": "gbp",
      "line_items[0][price_data][unit_amount]": String(amount),
      "line_items[0][price_data][product_data][name]": "Tester reward",
      "line_items[0][quantity]": "1",
      "line_items[1][price_data][currency]": "gbp",
      "line_items[1][price_data][unit_amount]": String(platformFee),
      "line_items[1][price_data][product_data][name]": "Playtested fee",
      "line_items[1][quantity]": "1",
      ...(allowance > 0 ? {
        "line_items[2][price_data][currency]": "gbp",
        "line_items[2][price_data][unit_amount]": String(allowance),
        "line_items[2][price_data][product_data][name]": "Estimated Stripe processing fee",
        "line_items[2][quantity]": "1",
      } : {}),
      "payment_intent_data[application_fee_amount]": String(applicationFee),
      "payment_intent_data[metadata][tester_tip_sandbox_id]": String(ledger.id),
      "metadata[tester_tip_sandbox_id]": String(ledger.id),
      "metadata[environment]": "sandbox",
      "success_url": successUrl, "cancel_url": cancelUrl,
    };
    if (allowance > 0) {
      values["line_items[2][price_data][currency]"] = "gbp";
      values["line_items[2][price_data][unit_amount]"] = String(allowance);
      values["line_items[2][price_data][product_data][name]"] = "Estimated Stripe processing fee";
      values["line_items[2][quantity]"] = "1";
    }
    const session = await stripeSandboxV1Post("checkout/sessions", values, "playtested-sandbox-checkout-" + ledger.id, account.stripe_account_id);
    if (typeof session.id !== "string" || typeof session.url !== "string" || session.livemode !== false) throw new Error("Stripe did not return a confirmed test-mode Checkout Session.");
    const { error: updateError } = await admin.schema("playtested_studios").from("tester_tip_sandbox_ledger")
      .update({ stripe_checkout_session_id: session.id, status: "checkout_created", updated_at: new Date().toISOString() }).eq("id", ledger.id);
    if (updateError) throw updateError;
    return reply(200, { url: session.url, sandbox: true, breakdown: { tipAmountPence: amount, platformFeePence: platformFee, processingFeeAllowancePence: allowance, totalAmountPence: total } }, origin);
  } catch (cause) {
    return reply(503, { error: cause instanceof Error ? cause.message : "Sandbox checkout could not be started." }, origin);
  }
}
