import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase-server";
import { createAdminClient } from "@/lib/tester-tips/server";
import { stripeSandboxV2Get, stripeSandboxV2Post } from "@/lib/tester-tips/sandbox";
import { hasTrustedOrigin } from "@/lib/request-origin";
export const dynamic = "force-dynamic";
const TESTER_ID = "b229421a-2d31-455d-82c5-ab96cc72f2e9";
const reply = (status: number, body: Record<string, unknown>) => NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
export async function POST(request: Request) {
  if (!hasTrustedOrigin(request)) return reply(403, { error: "Request origin could not be verified." });
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return reply(401, { error: "Please sign in first." });
  if (user.id !== TESTER_ID) return reply(403, { error: "This private sandbox setup is restricted to the designated Tip Tester account." });
  let country = "";
  try { const body = await request.json(); country = typeof body?.country === "string" ? body.country.trim().toUpperCase() : ""; } catch { return reply(400, { error: "Invalid request." }); }
  const allowed = new Set(["GB","US","CA","AT","BE","BG","HR","CY","CZ","DK","EE","FI","FR","DE","GR","HU","IE","IT","LV","LT","LU","MT","NL","NO","PL","PT","RO","SK","SI","ES","SE"]);
  if (!allowed.has(country)) return reply(400, { error: "Choose a supported sandbox payout country." });
  try {
    const admin = createAdminClient();
    const { data: profile, error: profileError } = await admin.from("profiles").select("roles").eq("id", user.id).maybeSingle();
    if (profileError || !profile?.roles?.includes("tester")) return reply(403, { error: "Tester access is required." });
    const { data: existing, error: lookupError } = await admin.schema("playtested_studios").from("tester_tip_sandbox_accounts").select("stripe_account_id,payout_country").eq("tester_id", TESTER_ID).maybeSingle();
    if (lookupError) throw lookupError;
    let accountId = existing?.stripe_account_id as string | undefined;
    if (accountId && existing?.payout_country !== country) return reply(409, { error: "A sandbox account already exists for a different country. Stripe account country cannot be changed." });
    if (accountId) await stripeSandboxV2Get("core/accounts/" + encodeURIComponent(accountId));
    else {
      const account = await stripeSandboxV2Post("core/accounts", {
        contact_email: user.email, display_name: "Playtested Tip Tester (Sandbox)", identity: { country: country.toLowerCase() },
        configuration: { merchant: { capabilities: { card_payments: { requested: true } } } },
        defaults: { responsibilities: { fees_collector: "stripe", losses_collector: "stripe" } }, dashboard: "full",
        metadata: { playtested_user_id: TESTER_ID, playtested_account_purpose: "tester_tip_sandbox" },
        include: ["configuration.merchant", "identity", "defaults", "requirements"],
      }, "playtested-tip-sandbox-account-" + TESTER_ID);
      if (typeof account.id !== "string") throw new Error("Stripe did not return a sandbox account ID.");
      accountId = account.id;
      const { error: saveError } = await admin.schema("playtested_studios").from("tester_tip_sandbox_accounts").insert({ tester_id: TESTER_ID, stripe_account_id: accountId, payout_country: country, account_status: "onboarding" });
      if (saveError) throw saveError;
    }
    const origin = request.headers.get("origin");
    if (!origin) return reply(400, { error: "Request origin is missing." });
    const link = await stripeSandboxV2Post("core/account_links", { account: accountId, use_case: { type: "account_onboarding", account_onboarding: { return_url: origin + "/account?tip_sandbox=onboarding-return", refresh_url: origin + "/account?tip_sandbox=onboarding-refresh" } } }, "playtested-tip-sandbox-onboarding-" + TESTER_ID + "-" + Date.now());
    if (typeof link.url !== "string") throw new Error("Stripe did not return an onboarding URL.");
    return reply(200, { url: link.url, country, sandbox: true });
  } catch (cause) { return reply(503, { error: cause instanceof Error ? cause.message : "Sandbox payout setup failed." }); }
}
