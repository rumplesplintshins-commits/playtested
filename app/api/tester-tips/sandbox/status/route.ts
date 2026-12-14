import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/tester-tips/server";
import { stripeSandboxV2Get } from "@/lib/tester-tips/sandbox";
import { authenticateSandboxRequest, sandboxCorsHeaders, sandboxOptions } from "@/lib/tester-tips/sandbox-auth";

const TESTER_ID = "a4c98044-61ea-4999-a3cf-1d029a05bb32";
const reply = (status: number, body: Record<string, unknown>, origin: string | null) =>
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
    if (!existing?.stripe_account_id) return reply(404, { sandbox: true, country, accountStatus: "not_connected", cardPaymentsActive: false, outstandingRequirementCount: null }, origin);

    const account = await stripeSandboxV2Get(
      "core/accounts/" + encodeURIComponent(existing.stripe_account_id) +
      "?include[0]=configuration.merchant&include[1]=requirements"
    );
    const configuration = account.configuration && typeof account.configuration === "object"
      ? account.configuration as Record<string, unknown> : {};
    const merchant = configuration.merchant && typeof configuration.merchant === "object"
      ? configuration.merchant as Record<string, unknown> : {};
    const capabilities = merchant.capabilities && typeof merchant.capabilities === "object"
      ? merchant.capabilities as Record<string, unknown> : {};
    const cardPayments = capabilities.card_payments && typeof capabilities.card_payments === "object"
      ? capabilities.card_payments as Record<string, unknown> : {};
    const capabilityStatus = typeof cardPayments.status === "string" ? cardPayments.status : "pending";
    const requirements = account.requirements && typeof account.requirements === "object"
      ? account.requirements as Record<string, unknown> : {};
    const entries = Array.isArray(requirements.entries) ? requirements.entries : [];
    const detailsSubmitted = capabilityStatus === "active";

    const { error: updateError } = await admin.schema("playtested_studios")
      .from("tester_tip_sandbox_accounts")
      .update({
        account_status: capabilityStatus,
        details_submitted: detailsSubmitted,
        updated_at: new Date().toISOString(),
      })
      .eq("tester_id", TESTER_ID)
      .eq("stripe_account_id", existing.stripe_account_id);
    if (updateError) throw updateError;

    return reply(200, {
      sandbox: true,
      country: existing.payout_country,
      accountStatus: capabilityStatus,
      cardPaymentsActive: capabilityStatus === "active",
      outstandingRequirementCount: entries.length,
    }, origin);
  } catch (cause) {
    const diagnostic = cause instanceof Error ? cause.message : "Sandbox account verification failed.";
    console.error("[tester-tip-sandbox-status] verification failed:", diagnostic);
    return reply(503, { error: "Unable to verify the Stripe test account directly. Check preview diagnostics." }, origin);
  }
}
