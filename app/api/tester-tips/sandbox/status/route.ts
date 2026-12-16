import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/tester-tips/server";
import { stripeSandboxV2Get } from "@/lib/tester-tips/sandbox";
import { getStripeAccountUserRequirementsDue } from "@/lib/tester-tips/stripe-account-requirements";
import { authenticateSandboxRequest, sandboxCorsHeaders, sandboxOptions } from "@/lib/tester-tips/sandbox-auth";
import { TESTER_TIP_PAYOUT_COUNTRIES } from "@/lib/tester-tips/supported-countries";
import { getStripeManagedMerchantPricing } from "@/lib/tester-tips/stripe-managed-merchant";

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
    const allowed = new Set<string>(TESTER_TIP_PAYOUT_COUNTRIES);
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

    const { feesCollector, lossesCollector, dashboard, ready: stripePricingModelReady } =
      getStripeManagedMerchantPricing(account);

    // Accounts v2 requirements are structured entries. Do not use legacy
    // Accounts v1 currently_due/payouts_enabled fields to gate a v2 Merchant
    // direct-charge account. For this model, Stripe's v2 card_payments
    // capability is the payment-readiness signal; user-action requirements
    // and immutable responsibility settings are checked separately.
    const due = getStripeAccountUserRequirementsDue(account);
    if (due === null) throw new Error("Stripe returned an unexpected Accounts v2 requirements response.");
    const detailsSubmitted = due.length === 0;
    const payoutsEnabled = null;
    const accountReady = cardPaymentsStatus === "active" && stripePricingModelReady &&
      detailsSubmitted && countryMatches;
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
      defaultCurrency: null,
      outstandingRequirementCount: due.length,
    }, origin);
  } catch (cause) {
    const diagnostic = cause instanceof Error ? cause.message : "Sandbox account verification failed.";
    console.error("[tester-tip-sandbox-status] verification failed:", diagnostic);
    return reply(503, { error: "Unable to verify the Stripe test account directly. Check preview diagnostics." }, origin);
  }
}
