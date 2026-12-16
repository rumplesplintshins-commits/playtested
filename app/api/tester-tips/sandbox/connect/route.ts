import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/tester-tips/server";
import { stripeSandboxV2Get, stripeSandboxV2Post } from "@/lib/tester-tips/sandbox";
import { authenticateSandboxRequest, sandboxCorsHeaders, sandboxOptions } from "@/lib/tester-tips/sandbox-auth";
import { TESTER_TIP_PAYOUT_COUNTRIES } from "@/lib/tester-tips/supported-countries";
import { getStripeManagedMerchantPricing } from "@/lib/tester-tips/stripe-managed-merchant";
const TESTER_ID = "a4c98044-61ea-4999-a3cf-1d029a05bb32"; // Preview Development Supabase tester identity
const reply = (status: number, body: Record<string, unknown>, origin: string | null) => NextResponse.json(body, { status, headers: sandboxCorsHeaders(origin) });
export async function OPTIONS(request: Request) { return sandboxOptions(request); }
export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  const auth = await authenticateSandboxRequest(request);
  const user = auth.user;
  if (auth.error || !user) return reply(origin === "https://playtested.co.uk" ? 401 : 403, { error: auth.error ?? "Please sign in first." }, origin);
  if (user.id !== TESTER_ID) return reply(403, { error: "This private sandbox setup is restricted to the designated Tip Tester account." }, origin);
  let country = "";
  try { const body = await request.json(); country = typeof body?.country === "string" ? body.country.trim().toUpperCase() : ""; } catch { return reply(400, { error: "Invalid request." }, origin); }
  const allowed = new Set<string>(TESTER_TIP_PAYOUT_COUNTRIES);
  if (!allowed.has(country)) return reply(400, { error: "Choose a supported sandbox payout country." }, origin);
  try {
    const admin = createAdminClient();
    const { data: profile, error: profileError } = await admin.from("profiles").select("roles").eq("id", user.id).maybeSingle();
    if (profileError || !profile?.roles?.includes("tester")) return reply(403, { error: "Tester access is required." }, origin);
    const { data: existing, error: lookupError } = await admin.schema("playtested_studios")
      .from("tester_tip_sandbox_accounts").select("stripe_account_id,payout_country")
      .eq("tester_id", TESTER_ID).eq("payout_country", country).maybeSingle();
    if (lookupError) throw lookupError;
    let accountId = existing?.stripe_account_id as string | undefined;
    if (accountId) {
      const existingAccount = await stripeSandboxV2Get(
        "core/accounts/" + encodeURIComponent(accountId) + "?include[0]=identity&include[1]=defaults"
      );
      const existingCountry = typeof existingAccount.identity === "object" && existingAccount.identity !== null &&
        "country" in existingAccount.identity && typeof existingAccount.identity.country === "string"
        ? existingAccount.identity.country.toUpperCase() : "";
      if (existingCountry !== country) {
        return reply(409, { error: "The saved sandbox Stripe account country does not match the selected country. No payment has been started." }, origin);
      }
      if (!getStripeManagedMerchantPricing(existingAccount).ready) {
        return reply(409, { error: "The saved sandbox Stripe account does not use Stripe-managed fee collection, Stripe-covered losses and the full Stripe dashboard. It cannot be converted in place; a replacement test account is required. No payment has been started." }, origin);
      }
    } else {
      const account = await stripeSandboxV2Post("core/accounts", {
        contact_email: user.email, display_name: "Playtested Tip Tester (Sandbox)", identity: { country: country.toLowerCase() },
        configuration: { merchant: { capabilities: { card_payments: { requested: true } } } },
        defaults: { responsibilities: { fees_collector: "stripe", losses_collector: "stripe" } }, dashboard: "full",
        metadata: { playtested_user_id: TESTER_ID, playtested_account_purpose: "tester_tip_sandbox" },
        include: ["configuration.merchant", "identity", "defaults", "requirements"],
      }, "playtested-tip-sandbox-account-" + TESTER_ID + "-" + country);
      if (typeof account.id !== "string") throw new Error("Stripe did not return a sandbox account ID.");
      const createdCountry = typeof account.identity === "object" && account.identity !== null &&
        "country" in account.identity && typeof account.identity.country === "string"
        ? account.identity.country.toUpperCase() : "";
      if (createdCountry !== country) throw new Error("Stripe did not confirm the requested country on the new sandbox account.");
      if (!getStripeManagedMerchantPricing(account).ready) {
        throw new Error("Stripe did not confirm Stripe-managed fee collection, Stripe-covered losses and the full Stripe dashboard on the new sandbox account.");
      }
      accountId = account.id;
      const { error: saveError } = await admin.schema("playtested_studios").from("tester_tip_sandbox_accounts").insert({ tester_id: TESTER_ID, stripe_account_id: accountId, payout_country: country, account_status: "onboarding" });
      if (saveError) throw saveError;
    }
    if (!origin) return reply(400, { error: "Request origin is missing." }, origin);
    const link = await stripeSandboxV2Post("core/account_links", { account: accountId, use_case: { type: "account_onboarding", account_onboarding: { return_url: origin + "/account?tip_sandbox=onboarding-return", refresh_url: origin + "/account?tip_sandbox=onboarding-refresh" } } }, "playtested-tip-sandbox-onboarding-" + TESTER_ID + "-" + Date.now());
    if (typeof link.url !== "string") throw new Error("Stripe did not return an onboarding URL.");
    return reply(200, { url: link.url, country, sandbox: true }, origin);
  } catch (cause) {
    // Log safe Stripe/Supabase error details server-side for preview diagnosis.
    const diagnostic = cause instanceof Error ? cause.message : JSON.stringify(cause);
    console.error("[tester-tip-sandbox-connect] setup failed:", diagnostic);
    return reply(503, { error: cause instanceof Error ? cause.message : "Sandbox payout setup failed. Check server diagnostics." }, origin);
  }
}
