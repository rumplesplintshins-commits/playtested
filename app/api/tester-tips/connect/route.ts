import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase-server";
import { createAdminClient, stripeV2Get, stripeV2Post } from "@/lib/tester-tips/server";
import { hasTrustedOrigin } from "@/lib/request-origin";
import { TESTER_TIP_PAYOUT_COUNTRIES } from "@/lib/tester-tips/supported-countries";
import { getStripeManagedMerchantPricing } from "@/lib/tester-tips/stripe-managed-merchant";

const ALLOWED_PAYOUT_COUNTRIES = new Set<string>(TESTER_TIP_PAYOUT_COUNTRIES);

const reply = (status: number, body: Record<string, unknown>) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

export async function POST(request: Request) {
  if (!hasTrustedOrigin(request)) return reply(403, { error: "Request origin could not be verified." });
  if (!request.headers.get("content-type")?.startsWith("application/json")) return reply(415, { error: "Expected JSON." });
  if (Number(request.headers.get("content-length") ?? 0) > 256) return reply(413, { error: "Request too large." });

  let country = "";
  try {
    const raw = await request.text();
    if (raw.length > 256) return reply(413, { error: "Request too large." });
    const body = JSON.parse(raw);
    country = typeof body?.country === "string" ? body.country.trim().toUpperCase() : "";
  } catch {
    return reply(400, { error: "Invalid request." });
  }
  if (!ALLOWED_PAYOUT_COUNTRIES.has(country)) return reply(400, { error: "Payout setup is not enabled for this country." });

  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return reply(401, { error: "Please sign in first." });

  const { data: profile, error: profileError } = await supabase
    .from("profiles").select("roles").eq("id", user.id).maybeSingle();
  if (profileError || !profile?.roles?.includes("tester")) {
    return reply(403, { error: "Tester access is required to set up payouts." });
  }

  if (!process.env.SUPABASE_SERVICE_ROLE_KEY || !process.env.STRIPE_SECRET_KEY) {
    return reply(503, { error: "Payout setup is not configured yet." });
  }

  const admin = createAdminClient();
  const { data: existingRows, error: lookupError } = await admin.rpc("tester_tip_get_standard_merchant_account", {
    p_tester_id: user.id,
  });
  if (lookupError) return reply(503, { error: "Unable to load payout setup." });
  const existing = existingRows?.[0] ?? null;

  try {
    let accountId = existing?.merchant_stripe_account_id as string | undefined;
    if (accountId) {
      const existingAccount = await stripeV2Get("core/accounts/" + encodeURIComponent(accountId), ["identity", "defaults"]);
      const managedPricing = getStripeManagedMerchantPricing(existingAccount);
      if (!managedPricing.ready) {
        return reply(409, { error: "Your saved Stripe account does not use Stripe-managed fee collection, Stripe-covered losses and the full Stripe dashboard. It cannot be converted in place. Please contact Playtested support so a correctly configured replacement account can be arranged. No payment has been started." });
      }
      const existingCountry = typeof existingAccount.identity?.country === "string" ? existingAccount.identity.country.toUpperCase() : "";
      if (!existingCountry) {
        return reply(409, { error: "Playtested could not verify the country on your saved Stripe account. Please contact support before continuing. No payment has been started." });
      }
      if (existingCountry !== country) {
        return reply(409, { error: "Your Stripe payout account is already registered in " + existingCountry + ". Stripe does not allow changing its country." });
      }
    }
    if (!accountId) {
      const account = await stripeV2Post("core/accounts", {
        contact_email: user.email,
        display_name: "Playtested tester",
        identity: { country: country.toLowerCase() },
        configuration: {
          merchant: { capabilities: { card_payments: { requested: true } } },
        },
        defaults: {
          responsibilities: {
            fees_collector: "stripe",
            losses_collector: "stripe",
          },
        },
        dashboard: "full",
        metadata: { playtested_user_id: user.id, playtested_account_purpose: "tester_tips" },
        include: ["configuration.merchant", "identity", "defaults", "requirements"],
      }, `playtested-tester-merchant-v2-${user.id}`);
      if (typeof account.id !== "string" || !account.id) throw new Error("Stripe did not return an account ID.");
      const createdCountry = typeof account.identity?.country === "string" ? account.identity.country.toUpperCase() : "";
      if (createdCountry !== country) {
        throw new Error("Stripe did not confirm the requested payout country on the new account. No payment has been started.");
      }
      const createdPricing = getStripeManagedMerchantPricing(account);
      if (!createdPricing.ready) {
        throw new Error("Stripe did not confirm Stripe-managed fee collection, Stripe-covered losses and the full Stripe dashboard on the new account. No payment has been started.");
      }
      accountId = account.id;
      const { error: saveError } = await admin.rpc("tester_tip_save_standard_merchant_account", {
        p_tester_id: user.id, p_stripe_account_id: accountId,
      });
      if (saveError) throw new Error("Unable to save your payout account. Please try again.");
    }

    const origin = request.headers.get("origin")!;
    const link = await stripeV2Post("core/account_links", {
      account: accountId,
      use_case: {
        type: "account_onboarding",
        account_onboarding: {
          return_url: `${origin}/account?stripe_connect=return`,
          refresh_url: `${origin}/account?stripe_connect=refresh`,
        },
      },
    });
    if (!link.url) throw new Error("Stripe did not return an onboarding link.");
    return reply(200, { url: link.url });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to start payout setup.";
    return reply(502, { error: message });
  }
}
