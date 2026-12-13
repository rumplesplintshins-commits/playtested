import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase-server";
import { createAdminClient, stripeV2Get } from "@/lib/tester-tips/server";
import { calculateTesterTipFeePence, testerTipCountrySurchargePence } from "@/lib/tester-tips/fees";
import { calculateTesterTipProcessingAllowancePence } from "@/lib/tester-tips/processing-allowance";

export async function GET(request: Request) {
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });

  const params = new URL(request.url).searchParams;
  const amount = params.get("tipAmountPence") ?? "";
  const testId = params.get("testId") ?? "";
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(testId)) return NextResponse.json({ error: "Invalid feedback reference." }, { status: 400 });
  if (!/^\d+$/.test(amount)) return NextResponse.json({ error: "Enter a valid tip amount." }, { status: 400 });
  const tipAmountPence = Number(amount);
  if (!Number.isSafeInteger(tipAmountPence) || tipAmountPence < 300 || tipAmountPence > 3000) {
    return NextResponse.json({ error: "Choose a tip between £3 and £30." }, { status: 400 });
  }
  try {
    const admin = createAdminClient();
    const { data: test, error: testError } = await admin.from("community_game_tests").select("tester_id").eq("id", testId).maybeSingle();
    if (testError || !test) throw new Error("Feedback was not found.");
    const { data: payoutRows, error: payoutError } = await admin.rpc("tester_tip_get_merchant_account", { p_tester_id: test.tester_id });
    if (payoutError) throw payoutError;
    const accountId = payoutRows?.[0]?.merchant_stripe_account_id as string | undefined;
    if (!accountId) throw new Error("The tester must finish Stripe payout setup before a tip can be quoted.");
    const stripeAccount = await stripeV2Get(`core/accounts/${encodeURIComponent(accountId)}`, ["identity"]);
    const country = typeof stripeAccount.identity?.country === "string" ? stripeAccount.identity.country.toUpperCase() : "";
    if (!country) throw new Error("The tester payout country could not be confirmed.");
    const countrySurchargePence = testerTipCountrySurchargePence(country);
    const { data: rules, error: rulesError } = await admin.rpc("tester_tip_get_fee_rules");
    if (rulesError) throw rulesError;
    const platformFeePence = calculateTesterTipFeePence(tipAmountPence, rules ?? [], countrySurchargePence);
    const { data: allowanceRows, error: allowanceError } = await admin.rpc("tester_tip_get_processing_allowance_rule", {
      p_payout_country: country, p_charge_currency: "gbp", p_card_origin: "unknown",
    });
    if (allowanceError) throw allowanceError;
    const allowanceRule = Array.isArray(allowanceRows) ? allowanceRows[0] : null;
    if (!allowanceRule) {
      return NextResponse.json(
        { error: "Stripe processing pricing has not been verified for this tester payout route." },
        { status: 503, headers: { "Cache-Control": "private, no-store" } },
      );
    }
    const processingFeeAllowancePence = calculateTesterTipProcessingAllowancePence(
      tipAmountPence, platformFeePence, allowanceRule,
    );
    const applicationFeeAmountPence = platformFeePence + processingFeeAllowancePence;
    const totalAmountPence = tipAmountPence + applicationFeeAmountPence;
    return NextResponse.json({
      tipAmountPence,
      platformFeePence,
      processingFeeAllowancePence,
      applicationFeeAmountPence,
      totalAmountPence,
      countrySurchargePence,
      payoutCountry: country,
      chargeCurrency: "GBP",
      cardOriginPricing: "unknown",
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : "Unable to calculate the tip.";
    return NextResponse.json({ error: message }, { status: 400, headers: { "Cache-Control": "private, no-store" } });
  }
}
