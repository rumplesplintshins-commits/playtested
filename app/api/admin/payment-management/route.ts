import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-server";
import { createAdminClient } from "@/lib/tester-tips/server";

const headers = { "Cache-Control": "private, no-store" };
const reply = (status: number, body: Record<string, unknown>) =>
  NextResponse.json(body, { status, headers });

const pence = (value: unknown) => {
  const amount = Number(value ?? 0);
  return Number.isSafeInteger(amount) && amount >= 0 ? amount : 0;
};

export async function GET() {
  const { status } = await requireAdmin();
  if (status !== 200) return reply(status, { error: "Administrator access required." });

  try {
    const admin = createAdminClient();
    const [tipsResult, rulesResult, accountsResult] = await Promise.all([
      admin.schema("playtested_studios").from("tester_tips")
        .select("id,status,created_at,tip_amount_pence,platform_fee_pence,processing_fee_allowance_pence,application_fee_amount_pence,actual_processing_fee_pence,actual_fx_fee_pence,actual_unclassified_fee_pence,actual_unclassified_fee_settlement_minor,stripe_processing_fee_refund_pence,processing_fee_shortfall_pence,processing_fee_reconciliation_status,stripe_card_country,stripe_card_country_recorded_at")
        .order("created_at", { ascending: false })
        .limit(5000),
      admin.schema("playtested_studios").from("tester_tip_processing_allowance_rules")
        .select("id,payout_country,charge_currency,settlement_currency,card_origin,processing_rate_bps,processing_fixed_pence,fx_rate_bps,fx_fixed_pence,enabled,verification_reference,updated_at")
        .order("payout_country", { ascending: true })
        .order("card_origin", { ascending: true }),
      admin.schema("playtested_studios").from("tester_stripe_accounts")
        .select("tester_id,merchant_stripe_account_id,standard_merchant_stripe_account_id,standard_merchant_status"),
    ]);

    if (tipsResult.error) throw tipsResult.error;
    if (rulesResult.error) throw rulesResult.error;
    if (accountsResult.error) throw accountsResult.error;

    const tips = tipsResult.data ?? [];
    const accounts = accountsResult.data ?? [];
    const legacyAccounts = accounts.filter(row => Boolean(row.merchant_stripe_account_id));
    const standardActiveAccounts = accounts.filter(row => row.standard_merchant_status === "active" && Boolean(row.standard_merchant_stripe_account_id));
    const standardPendingAccounts = accounts.filter(row => Boolean(row.standard_merchant_stripe_account_id) && row.standard_merchant_status !== "active");
    const legacyAwaitingMigration = legacyAccounts.filter(row => !row.standard_merchant_stripe_account_id || row.standard_merchant_status !== "active");
    const settled = tips.filter(row => ["paid", "refunded", "partially_refunded", "disputed"].includes(row.status));
    const sum = (rows: typeof tips, field: string) =>
      rows.reduce((total, row) => total + pence((row as Record<string, unknown>)[field]), 0);
    const actualKnown = settled.filter(row => row.actual_processing_fee_pence !== null);
    const pendingReconciliation = settled.filter(row =>
      !["reconciled", "shortfall"].includes(String(row.processing_fee_reconciliation_status ?? "not_started")),
    );

    return reply(200, {
      summary: {
        recordedTips: tips.length,
        settledTips: settled.length,
        pendingTips: tips.filter(row => row.status === "pending" || row.status === "checkout_created").length,
        tipRewardsPence: sum(settled, "tip_amount_pence"),
        platformFeesPence: sum(settled, "platform_fee_pence"),
        processingContributionsPence: sum(settled, "processing_fee_allowance_pence"),
        actualProcessingFeesPence: sum(actualKnown, "actual_processing_fee_pence"),
        actualFxFeesPence: sum(actualKnown, "actual_fx_fee_pence"),
        actualUnclassifiedFeesPence: sum(actualKnown, "actual_unclassified_fee_pence"),
        actualTotalStripeFeesPence: sum(actualKnown, "actual_processing_fee_pence") +
          sum(actualKnown, "actual_fx_fee_pence") + sum(actualKnown, "actual_unclassified_fee_pence"),
        testerReimbursementsPence: sum(settled, "stripe_processing_fee_refund_pence"),
        processingShortfallsPence: sum(settled, "processing_fee_shortfall_pence"),
        unreconciledTips: pendingReconciliation.length,
        feeDataComplete: actualKnown.length === settled.length,
        totalTesterAccounts: accounts.length,
        legacyAccounts: legacyAccounts.length,
        legacyAwaitingMigration: legacyAwaitingMigration.length,
        standardActiveAccounts: standardActiveAccounts.length,
        standardPendingAccounts: standardPendingAccounts.length,
        limited: tips.length === 5000,
      },
      recent: tips.slice(0, 25).map(row => ({
        id: row.id,
        status: row.status,
        createdAt: row.created_at,
        cardIssuingCountry: row.stripe_card_country ?? null,
        cardIssuingCountryRecordedAt: row.stripe_card_country_recorded_at ?? null,
        tipAmountPence: pence(row.tip_amount_pence),
        platformFeePence: pence(row.platform_fee_pence),
        processingContributionPence: pence(row.processing_fee_allowance_pence),
        actualProcessingFeePence: row.actual_processing_fee_pence === null ? null : pence(row.actual_processing_fee_pence),
        actualFxFeePence: row.actual_processing_fee_pence === null ? null : pence(row.actual_fx_fee_pence),
        actualUnclassifiedFeePence: row.actual_processing_fee_pence === null ? null : pence(row.actual_unclassified_fee_pence),
        actualTotalStripeFeePence: row.actual_processing_fee_pence === null ? null
          : pence(row.actual_processing_fee_pence) + pence(row.actual_fx_fee_pence) + pence(row.actual_unclassified_fee_pence),
        testerReimbursementPence: pence(row.stripe_processing_fee_refund_pence),
        shortfallPence: pence(row.processing_fee_shortfall_pence),
        reconciliationStatus: row.processing_fee_reconciliation_status ?? "not_started",
      })),
      rules: (rulesResult.data ?? []).map(rule => ({
        id: rule.id,
        payoutCountry: rule.payout_country,
        chargeCurrency: rule.charge_currency,
        settlementCurrency: rule.settlement_currency,
        cardOrigin: rule.card_origin,
        processingRateBps: rule.processing_rate_bps,
        processingFixedPence: rule.processing_fixed_pence,
        fxRateBps: rule.fx_rate_bps,
        fxFixedPence: rule.fx_fixed_pence,
        enabled: rule.enabled,
        verified: Boolean(rule.verification_reference?.trim()),
        updatedAt: rule.updated_at,
      })),
    });
  } catch {
    return reply(503, { error: "Payment management data could not be loaded. Check the payment ledger and pricing-rule migrations." });
  }
}
