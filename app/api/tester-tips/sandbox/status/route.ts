import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/tester-tips/server";
import { stripeSandboxV1Get, stripeSandboxV2Get } from "@/lib/tester-tips/sandbox";
import { authenticateSandboxRequest, sandboxCorsHeaders, sandboxOptions } from "@/lib/tester-tips/sandbox-auth";

const TESTER_ID = "a4c98044-61ea-4999-a3cf-1d029a05bb32";
type JsonRecord = Record<string, unknown>;
const isRecord = (value: unknown): value is JsonRecord =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const reply = (status: number, body: JsonRecord, origin: string | null) =>
  NextResponse.json(body, { status, headers: sandboxCorsHeaders(origin) });

export async function OPTIONS(request: Request) { return sandboxOptions(request); }

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  const auth = await authenticateSandboxRequest(request);
  const user = auth.user;
  if (auth.error || !user) return reply(401, { error: auth.error ?? "Please sign in first." }, origin);
  if (user.id !== TESTER_ID) return reply(403, { error: "This private sandbox setup is restricted to the designated Tip Tester account." }, origin);

  let country = "GB";
  try {
    const body = await request.json().catch(() => ({}));
    country = typeof body?.country === "string" ? body.country.trim().toUpperCase() : "GB";
    const allowed = new Set(["GB","US","CA","AT","BE","BG","HR","CY","CZ","DK","EE","FI","FR","DE","GI","GR","HU","IE","IT","LV","LI","LT","LU","MT","NL","NO","PL","PT","RO","SK","SI","ES","SE","CH"]);
    if (!allowed.has(country)) return reply(400, { error: "Choose a supported sandbox payout country." }, origin);

    const admin = createAdminClient();
    const { data: existing, error: lookupError } = await admin.schema("playtested_studios")
      .from("tester_tip_sandbox_accounts")
      .select("stripe_account_id,payout_country")
      .eq("tester_id", TESTER_ID)
      .eq("payout_country", country)
      .maybeSingle();
    if (lookupError) throw lookupError;
    if (!existing?.stripe_account_id) {
      return reply(404, {
        sandbox: true, country, accountStatus: "not_connected",
        cardPaymentsActive: false, stripePricingModelReady: false,
        detailsSubmitted: false, payoutsEnabled: false,
        accountReady: false, outstandingRequirementCount: null,
      }, origin);
    }

    // Use Accounts v2 for the live capability and responsibility checks.
    const account = await stripeSandboxV2Get(
      "core/accounts/" + encodeURIComponent(existing.stripe_account_id) +
      "?include[0]=configuration.merchant&include[1]=identity&include[2]=defaults&include[3]=requirements"
    );
    const configuration = isRecord(account.configuration) ? account.configuration : {};
    const merchant = isRecord(configuration.merchant) ? configuration.merchant : {};
    const capabilities = isRecord(merchant.capabilities) ? merchant.capabilities : {};
    const cardPayments = isRecord(capabilities.card_payments) ? capabilities.card_payments : {};
    const cardPaymentsStatus = typeof cardPayments.status === "string" ? cardPayments.status : "pending";
    const identity = isRecord(account.identity) ? account.identity : {};
    const identityCountry = typeof identity.country === "string" ? identity.country.toUpperCase() : "";
    const countryMatches = identityCountry === country;

    const defaults = isRecord(account.defaults) ? account.defaults : {};
    const responsibilities = isRecord(defaults.responsibilities) ? defaults.responsibilities : {};
    const feesCollector = typeof responsibilities.fees_collector === "string" ? responsibilities.fees_collector : "unknown";
    const lossesCollector = typeof responsibilities.losses_collector === "string" ? responsibilities.losses_collector : "unknown";
    const controller = isRecord(account.controller) ? account.controller : {};
    const stripeDashboard = isRecord(controller.stripe_dashboard) ? controller.stripe_dashboard : {};
    const dashboard = typeof account.dashboard === "string"
      ? account.dashboard
      : typeof stripeDashboard.type === "string" ? stripeDashboard.type : "unknown";
    const stripePricingModelReady =
      feesCollector === "stripe" && lossesCollector === "stripe" && dashboard === "full";

    // V1 compatibility fields are used only for descriptive onboarding/payout
    // indicators. The v2 card_payments capability above remains the payment gate.
    const legacyAccount = await stripeSandboxV1Get(
      "accounts/" + encodeURIComponent(existing.stripe_account_id),
    );
    const detailsSubmitted = legacyAccount.details_submitted === true;
    const payoutsEnabled = legacyAccount.payouts_enabled === true;
    const requirements = isRecord(legacyAccount.requirements) ? legacyAccount.requirements : {};
    const due = [
      ...(Array.isArray(requirements.currently_due) ? requirements.currently_due : []),
      ...(Array.isArray(requirements.past_due) ? requirements.past_due : []),
      ...(Array.isArray(requirements.pending_verification) ? requirements.pending_verification : []),
    ];
    const accountReady = cardPaymentsStatus === "active" && stripePricingModelReady &&
      detailsSubmitted && payoutsEnabled && countryMatches;
    const accountStatus = accountReady ? "active"
      : !stripePricingModelReady ? "misconfigured"
      : cardPaymentsStatus === "restricted" ? "restricted" : "pending";

    const { error: updateError } = await admin.schema("playtested_studios")
      .from("tester_tip_sandbox_accounts")
      .update({
        account_status: accountStatus,
        details_submitted: detailsSubmitted,
        updated_at: new Date().toISOString(),
      })
      .eq("tester_id", TESTER_ID)
      .eq("stripe_account_id", existing.stripe_account_id);
    if (updateError) throw updateError;

    return reply(200, {
      sandbox: true,
      country: existing.payout_country,
      stripeCountry: identityCountry || null,
      accountStatus,
      cardPaymentsActive: cardPaymentsStatus === "active",
      stripePricingModelReady,
      feeCollector: feesCollector,
      lossesCollector,
      dashboard,
      detailsSubmitted,
      payoutsEnabled,
      countryMatches,
      accountReady,
      defaultCurrency: typeof legacyAccount.default_currency === "string"
        ? legacyAccount.default_currency.toUpperCase() : null,
      outstandingRequirementCount: due.length,
    }, origin);
  } catch (cause) {
    const diagnostic = cause instanceof Error ? cause.message : "Sandbox account verification failed.";
    console.error("[tester-tip-sandbox-status] verification failed:", diagnostic);
    return reply(503, { error: "Unable to verify the Stripe test account directly. Check preview diagnostics." }, origin);
  }
}
