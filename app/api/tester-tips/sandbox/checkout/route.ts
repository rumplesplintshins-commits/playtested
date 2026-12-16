import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/tester-tips/server";
import { stripeSandboxV1Get, stripeSandboxV1Post, stripeSandboxV2Get } from "@/lib/tester-tips/sandbox";
import { loadTesterTipSettlementCurrency } from "@/lib/tester-tips/settlement-currency";
import { calculateTesterTipFeePence, testerTipCountrySurchargePence, type TesterTipFeeRule } from "@/lib/tester-tips/fees";
import { calculateTesterTipProcessingAllowancePence, calculateTesterTipEstimatedStripeCostPence } from "@/lib/tester-tips/processing-allowance";
import { MINIMUM_PLATFORM_RETAINED_PENCE } from "@/lib/tester-tips/processing-fee";
import { getTesterTipCardOriginPricingGroup, type TesterTipCardCountryEstimate } from "@/lib/tester-tips/card-origin";
import { authenticateSandboxRequest, sandboxCorsHeaders, sandboxOptions } from "@/lib/tester-tips/sandbox-auth";
import { TESTER_TIP_PAYOUT_COUNTRIES } from "@/lib/tester-tips/supported-countries";
const DEVELOPER_ID = "64acc8c1-c78d-47b8-b1d7-4fd9ac6e89d9"; // Preview Development developer identity
const TESTER_ID = "a4c98044-61ea-4999-a3cf-1d029a05bb32"; // Preview Development tester identity
const FEEDBACK_ID = "899de923-42bf-4388-89bd-62d85afbed2f"; // Preview-only accepted feedback fixture
const SANDBOX_PAYOUT_COUNTRIES = new Set<string>(TESTER_TIP_PAYOUT_COUNTRIES);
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
  let cardCountry: TesterTipCardCountryEstimate = "GB";
  let payoutCountry = "";
  let requestedReturnUrl = "";
  try {
    const body = await request.json();
    amount = Number(body?.tipAmountPence);
    quoteOnly = body?.quoteOnly === true;
    payoutCountry = typeof body?.payoutCountry === "string" ? body.payoutCountry.trim().toUpperCase() : "";
    requestedReturnUrl = typeof body?.returnUrl === "string" ? body.returnUrl : "";
    if (!SANDBOX_PAYOUT_COUNTRIES.has(payoutCountry)) {
      return reply(400, { error: "Choose the tester's Stripe sandbox payout country explicitly." }, origin);
    }
    // USD/CAD sandbox charging is deliberately blocked until GBP source tips
    // are converted with a persisted FX quote and platform-side application-fee
    // settlement is reconciled in GBP. Charging the same minor-unit number in
    // another currency would silently change the tester's reward.
    if (payoutCountry === "US" || payoutCountry === "CA") {
      return reply(503, {
        error: "USD and CAD sandbox payments are temporarily blocked while currency conversion and platform FX reconciliation are completed. No payment has been started. UK GBP sandbox testing remains available.",
      }, origin);
    }
    if (body?.cardCountry !== undefined) {
      if (!["GB","FR","US","CA"].includes(body.cardCountry)) {
        return reply(400, { error: "Choose UK, EEA / Europe, United States or Canada as the card region." }, origin);
      }
      cardCountry = body.cardCountry as TesterTipCardCountryEstimate;
    }
  } catch { return reply(400, { error: "Invalid request." }, origin); }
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
      .eq("tester_id", TESTER_ID).eq("payout_country", payoutCountry).maybeSingle();
    if (accountError || !account?.stripe_account_id) {
      return reply(409, {
        error: "There is no tester Stripe test account set up in " + payoutCountry +
          ". To test a card issued there, keep the tester payout account set to an active country and select " +
          payoutCountry + " in the separate card-country field. To test a tester account based in " +
          payoutCountry + ", complete sandbox onboarding for that country first.",
      }, origin);
    }
    const stripeAccount = await stripeSandboxV2Get("core/accounts/" + encodeURIComponent(account.stripe_account_id) + "?include[0]=configuration.merchant&include[1]=identity&include[2]=defaults&include[3]=requirements");
    const merchant = (stripeAccount.configuration as Record<string, any> | undefined)?.merchant;
    const cardStatus = merchant?.capabilities?.card_payments?.status;
    // This is a Merchant account taking direct charges; card_payments is
    // the v2 capability required before a sandbox Checkout can be created.
    if (cardStatus !== "active") return reply(409, { error: "The sandbox merchant account is not yet authorised for direct card payments. No payment has been started." }, origin);
    const accountDefaults = stripeAccount.defaults as Record<string, unknown> | undefined;
    const responsibilities = accountDefaults?.responsibilities as Record<string, unknown> | undefined;
    const feesCollector = responsibilities?.fees_collector;
    const lossesCollector = responsibilities?.losses_collector;
    const dashboard = stripeAccount.dashboard;
    const accountCountry = (stripeAccount.identity as Record<string, unknown> | undefined)?.country;
    if (feesCollector !== "stripe" || lossesCollector !== "stripe" || dashboard !== "full") {
      return reply(409, { error: "This sandbox account is not configured for Stripe-managed pricing, Stripe-covered losses and the full Stripe dashboard. No payment has been started." }, origin);
    }
    if (typeof accountCountry !== "string" || accountCountry.toUpperCase() !== account.payout_country) {
      return reply(409, { error: "The Stripe account country does not match the selected sandbox country. No payment has been started." }, origin);
    }
    // Local-currency private sandbox corridors: US/USD and Canada/CAD.
    // Other payout countries remain on the existing GBP path and continue
    // to fail closed when their settlement currency differs.
    const chargeCurrency = account.payout_country === "US" ? "usd"
      : account.payout_country === "CA" ? "cad" : "gbp";
    const settlement = await loadTesterTipSettlementCurrency(
      account.stripe_account_id, stripeSandboxV1Get, chargeCurrency,
    );
    const settlementCurrency = settlement.settlementCurrency;
    const { data: rules, error: rulesError } = await admin.rpc("tester_tip_get_fee_rules");
    if (rulesError || !Array.isArray(rules) || rules.length === 0) return reply(503, { error: "The platform fee rules are not available." }, origin);
    const minimumPlatformRetainedMinor = chargeCurrency === "usd" ? 160
      : chargeCurrency === "cad" ? 200 : MINIMUM_PLATFORM_RETAINED_PENCE;
    const scheduledPlatformFee = calculateTesterTipFeePence(amount, rules as TesterTipFeeRule[], testerTipCountrySurchargePence(account.payout_country));
    // Sandbox-only local-currency margins: USD retains at least $1.60 plus
    // a $0.20 buffer; CAD retains at least C$2.00 plus C$0.25 buffer.
    // These test-only floors do not change live fee rules.
    const sandboxBufferMinor = chargeCurrency === "usd" ? 20 : chargeCurrency === "cad" ? 25 : 0;
    const platformFee = Math.max(scheduledPlatformFee, minimumPlatformRetainedMinor + sandboxBufferMinor);
    if (platformFee < MINIMUM_PLATFORM_RETAINED_PENCE || platformFee < minimumPlatformRetainedMinor) return reply(503, { error: "The calculated Playtested fee is below the configured minimum. No checkout was created." }, origin);
    const cardOrigin = getTesterTipCardOriginPricingGroup(account.payout_country, cardCountry);
    const { data: allowanceRows, error: allowanceError } = await admin.rpc("tester_tip_get_processing_allowance_rule", {
      p_payout_country: account.payout_country, p_charge_currency: chargeCurrency,
      p_settlement_currency: settlementCurrency, p_card_origin: cardOrigin,
    });
    if (allowanceError) throw allowanceError;
    const allowanceRule = Array.isArray(allowanceRows) ? allowanceRows[0] : null;
    const verificationReference = typeof allowanceRule?.verification_reference === "string"
      ? allowanceRule.verification_reference.trim()
      : "";
    const hasAccountVerification =
      /^(ACCOUNT_VERIFIED|STRIPE_SUPPORT_CASE):\d{4}-\d{2}-\d{2}:.+$/.test(verificationReference);
    const hasVerifiedAllowance = allowanceRule?.enabled === true && hasAccountVerification;
    // Public list-price estimates may be used only by this isolated test-mode
    // route. They remain disabled in the shared rules table, so the live quote
    // route cannot use them as account-verified production pricing.
    const hasSandboxOnlyEstimate = allowanceRule?.enabled === false &&
      verificationReference.startsWith("SANDBOX_ONLY:");
    const hasSandboxAllowance = hasVerifiedAllowance || hasSandboxOnlyEstimate;

    // A checkout without a conservative, explicit estimate cannot protect
    // the retained Playtested amount. Fail closed rather than offering a
    // zero-cost discovery quote that could underprice the transaction.
    if (!hasSandboxAllowance) {
      return reply(503, {
        error: "A verified sandbox processing estimate is not configured for this tester account and card country. No checkout has been created.",
      }, origin);
    }
    const feeDiscoveryMode = chargeCurrency === "cad";
    // Validate that the configured conservative allowance can cover this
    // route, but do not add it to the Playtested fee. The developer sees and
    // pays the estimated Stripe cost once as a separate line item below.
    // Actual Stripe fees are reconciled against the BalanceTransaction.
    calculateTesterTipProcessingAllowancePence(amount, platformFee, allowanceRule, {
      allowSandboxOnlyReference: hasSandboxOnlyEstimate,
    });
    const playtestedFee = platformFee;
    const estimatedStripeCost = calculateTesterTipEstimatedStripeCostPence(amount, playtestedFee, allowanceRule);
    const applicationFee = playtestedFee + estimatedStripeCost;
    const total = amount + applicationFee;

    if (quoteOnly) {
      return reply(200, { sandbox: true, payoutCountry: account.payout_country, feeVerificationPending: feeDiscoveryMode,
        feeDiscoveryMode, cardCountryEstimate: cardCountry, cardOriginPricingGroup: cardOrigin,
        breakdown: {
          currency: chargeCurrency.toUpperCase(), chargeCurrency: chargeCurrency.toUpperCase(),
          tipAmountPence: amount, platformFeePence: playtestedFee,
          estimatedStripeCostPence: estimatedStripeCost, processingFeeAllowancePence: estimatedStripeCost, totalAmountPence: total, settlementCurrency: settlementCurrency.toUpperCase(),
          currencyConversionRequired: settlement.currencyConversionRequired,
        } }, origin);
    }

    // CAD domestic is enabled only as a discovery payment. The webhook captures
    // the platform application-fee BalanceTransaction and holds all refund legs
    // for manual review. No CAD payment can be automatically reimbursed yet.
    // The webhook automatically reconciles only when charge, settlement and
    // ledger currencies are identical. Other cross-currency corridors remain blocked.
    if (settlement.currencyConversionRequired) {
      return reply(409, {
        error: "This sandbox payment is blocked because the tester's Stripe account settles in " +
          settlementCurrency.toUpperCase() + " while the sandbox charge uses " + chargeCurrency.toUpperCase() +
          ". Cross-currency fee reconciliation and both refund legs are not yet verified. No payment has been started.",
      }, origin);
    }
    const { data: existing, error: existingError } = await admin.schema("playtested_studios")
      .from("tester_tip_sandbox_ledger")
      .select("id,status,processing_reconciliation_status")
      .eq("feedback_id", FEEDBACK_ID)
      .eq("stripe_account_id", account.stripe_account_id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (existingError) throw existingError;
    if (existing && ["pending","checkout_created"].includes(existing.status)) {
      return reply(409, { error: "A sandbox checkout is already active for this feedback and tester account. Complete or expire it before starting another test." }, origin);
    }
    const previousPaidAttemptIsStillProcessing = existing &&
      ["paid","partially_refunded","refunded","disputed"].includes(existing.status) &&
      existing.processing_reconciliation_status === "pending";
    if (previousPaidAttemptIsStillProcessing ||
        (existing && ["pending","checkout_created"].includes(existing.processing_reconciliation_status))) {
      return reply(409, { error: "The previous sandbox payment is still being reconciled. Wait for the webhook to finish before starting another test." }, origin);
    }
    // This route is restricted to the private Stripe test-mode fixture. Keep
    // every completed/manual-review attempt in the ledger, but permit the
    // developer to start another isolated test after a prior attempt has
    // reached manual_review. This is deliberately not mirrored in live
    // checkout, where the one-paid-tip-per-feedback database constraint wins.
    const { data: ledger, error: insertError } = await admin.schema("playtested_studios").from("tester_tip_sandbox_ledger").insert({
      feedback_id: FEEDBACK_ID, developer_id: DEVELOPER_ID, tester_id: TESTER_ID,
      stripe_account_id: account.stripe_account_id, currency: chargeCurrency,
      minimum_platform_retained_minor: minimumPlatformRetainedMinor,
      tip_amount_pence: amount,
      platform_fee_pence: playtestedFee, processing_fee_allowance_pence: estimatedStripeCost,
      total_amount_pence: total, estimated_card_country: cardCountry,
      estimated_settlement_currency: settlementCurrency,
      status: "pending", stripe_livemode: false,
    }).select("id").single();
    if (insertError?.code === "23505") {
      return reply(409, { error: "Another sandbox checkout was started at the same time. Refresh the feedback page before trying again." }, origin);
    }
    if (insertError || !ledger?.id) throw insertError ?? new Error("Could not create sandbox ledger record.");
    if (!origin) return reply(400, { error: "Request origin is missing." }, origin);
    // Return the developer to the feedback page they tipped from, not the
    // account settings page. Accept only a same-origin relative application
    // path supplied by the authenticated preview UI.
    let returnUrl = new URL("/my-games", origin);
    if (requestedReturnUrl.startsWith("/") && !requestedReturnUrl.startsWith("//")) {
      try {
        const candidate = new URL(requestedReturnUrl, origin);
        if (candidate.origin === origin && !candidate.pathname.startsWith("/api/")) {
          returnUrl = candidate;
        }
      } catch { /* Use the safe My Games fallback. */ }
    }
    const successUrl = new URL(returnUrl.toString());
    successUrl.searchParams.set("tip_sandbox", "success");
    const cancelUrl = new URL(returnUrl.toString());
    cancelUrl.searchParams.set("tip_sandbox", "cancelled");
    const values: Record<string,string> = {
      mode: "payment", "line_items[0][price_data][currency]": chargeCurrency,
      "line_items[0][price_data][unit_amount]": String(amount),
      "line_items[0][price_data][product_data][name]": "Tester reward",
      "line_items[0][quantity]": "1",
      "line_items[1][price_data][currency]": chargeCurrency,
      "line_items[1][price_data][unit_amount]": String(playtestedFee),
      "line_items[1][price_data][product_data][name]": "Playtested fee",
      "line_items[1][quantity]": "1",
      "line_items[2][price_data][currency]": chargeCurrency,
      "line_items[2][price_data][unit_amount]": String(estimatedStripeCost),
      "line_items[2][price_data][product_data][name]": "Estimated Stripe costs",
      "line_items[2][price_data][product_data][description]": "Estimated payment processing and currency-conversion costs. Any unused amount is returned after Stripe confirms the actual fee.",
      "line_items[2][quantity]": "1",
      "payment_intent_data[application_fee_amount]": String(applicationFee),
      "payment_intent_data[metadata][tester_tip_sandbox_id]": String(ledger.id),
      "payment_intent_data[metadata][fee_discovery_mode]": feeDiscoveryMode ? "true" : "false",
      "payment_intent_data[metadata][card_country_estimate]": cardCountry,
      "payment_intent_data[metadata][card_origin_pricing_group]": cardOrigin,
      "payment_intent_data[metadata][settlement_currency_estimate]": settlementCurrency,
      "payment_intent_data[metadata][charge_currency]": chargeCurrency,
      "metadata[tester_tip_sandbox_id]": String(ledger.id),
      "metadata[fee_discovery_mode]": feeDiscoveryMode ? "true" : "false",
      "metadata[environment]": "sandbox",
      "metadata[card_country_estimate]": cardCountry,
      "metadata[card_origin_pricing_group]": cardOrigin,
      "metadata[settlement_currency_estimate]": settlementCurrency,
      "metadata[charge_currency]": chargeCurrency,
      "success_url": successUrl.toString(), "cancel_url": cancelUrl.toString(),
    };
    const session = await stripeSandboxV1Post("checkout/sessions", values, "playtested-sandbox-checkout-" + ledger.id, account.stripe_account_id);
    if (typeof session.id !== "string" || typeof session.url !== "string" || session.livemode !== false) throw new Error("Stripe did not return a confirmed test-mode Checkout Session.");
    const { error: updateError } = await admin.schema("playtested_studios").from("tester_tip_sandbox_ledger")
      .update({ stripe_checkout_session_id: session.id, status: "checkout_created", updated_at: new Date().toISOString() }).eq("id", ledger.id);
    if (updateError) throw updateError;
    return reply(200, { url: session.url, sandbox: true, payoutCountry: account.payout_country, feeDiscoveryMode,
      cardCountryEstimate: cardCountry, cardOriginPricingGroup: cardOrigin,
      chargeCurrency: chargeCurrency.toUpperCase(), currency: chargeCurrency.toUpperCase(),
      settlementCurrency: settlementCurrency.toUpperCase(), currencyConversionRequired: settlement.currencyConversionRequired,
      breakdown: { currency: chargeCurrency.toUpperCase(), chargeCurrency: chargeCurrency.toUpperCase(),
        tipAmountPence: amount, platformFeePence: playtestedFee,
        estimatedStripeCostPence: estimatedStripeCost, processingFeeAllowancePence: estimatedStripeCost, totalAmountPence: total } }, origin);
  } catch (cause) {
    return reply(503, { error: cause instanceof Error ? cause.message : "Sandbox checkout could not be started." }, origin);
  }
}
