import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase-server";
import { requireAdmin } from "@/lib/admin-server";
import { createAdminClient, stripePostForm, stripeV1Get } from "@/lib/tester-tips/server";
import { availableApplicationFeeRefund, convertBalanceFeeToChargeMinorUnits } from "@/lib/tester-tips/processing-fee";
import { hasTrustedOrigin } from "@/lib/request-origin";

type JsonRecord = Record<string, unknown>;
const headers = { "Cache-Control": "private, no-store" };
const reply = (status: number, body: JsonRecord) => NextResponse.json(body, { status, headers });
const isRecord = (value: unknown): value is JsonRecord =>
  typeof value === "object" && value !== null && !Array.isArray(value);

async function requireAdminUser() {
  const { status } = await requireAdmin();
  if (status !== 200) return { response: reply(status, { error: "Administrator access required." }) };
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) return { response: reply(401, { error: "Please sign in again." }) };
  return { user };
}

export async function POST(request: Request) {
  if (!hasTrustedOrigin(request)) return reply(403, { error: "Request origin could not be verified." });
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    return reply(415, { error: "Expected JSON." });
  }

  let tipId = "";
  try {
    const raw = await request.text();
    if (raw.length > 256) return reply(413, { error: "Request too large." });
    const body: unknown = JSON.parse(raw);
    if (!isRecord(body) || typeof body.tipId !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.tipId)) {
      return reply(400, { error: "A valid tip ID is required." });
    }
    tipId = body.tipId;
  } catch {
    return reply(400, { error: "Invalid request." });
  }

  const context = await requireAdminUser();
  if ("response" in context) return context.response;

  try {
    const admin = createAdminClient();
    const { data: tip, error: tipError } = await admin
      .schema("playtested_studios")
      .from("tester_tips")
      .select("id,status,tip_amount_pence,platform_fee_pence,total_amount_pence,currency,stripe_checkout_session_id,stripe_payment_intent_id,stripe_charge_id,stripe_connected_account_id,actual_processing_fee_pence,stripe_processing_fee_refund_pence")
      .eq("id", tipId)
      .maybeSingle();

    if (tipError || !tip) return reply(404, { error: "Tip record not found." });
    if (tip.status !== "checkout_created" && tip.status !== "paid") {
      return reply(409, { error: "Only a paid or previously created Checkout tip can be reconciled." });
    }
    if (!tip.stripe_checkout_session_id || !tip.stripe_connected_account_id ||
        tip.tip_amount_pence <= 0 || tip.platform_fee_pence < 0 ||
        tip.total_amount_pence !== tip.tip_amount_pence + tip.platform_fee_pence ||
        String(tip.currency).toLowerCase() !== "gbp") {
      return reply(409, { error: "Tip ledger details are incomplete or inconsistent." });
    }

    const connectedAccountId = tip.stripe_connected_account_id as string;
    const session = await stripeV1Get(
      `checkout/sessions/${encodeURIComponent(tip.stripe_checkout_session_id)}`, connectedAccountId,
    );
    const sessionMetadata = isRecord(session.metadata) ? session.metadata : {};
    const sessionPaymentIntent = typeof session.payment_intent === "string" ? session.payment_intent : null;
    if (session.status !== "complete" || session.payment_status !== "paid" ||
        Number(session.amount_total) !== tip.total_amount_pence ||
        String(session.currency).toLowerCase() !== "gbp" ||
        session.client_reference_id !== tip.id ||
        sessionMetadata.tester_tip_id !== tip.id ||
        Number(sessionMetadata.tip_amount_pence) !== tip.tip_amount_pence ||
        Number(sessionMetadata.platform_fee_pence) !== tip.platform_fee_pence ||
        !sessionPaymentIntent) {
      return reply(409, { error: "Stripe Checkout does not exactly match this tip ledger. No changes were made." });
    }

    const paymentIntent = await stripeV1Get(
      `payment_intents/${encodeURIComponent(sessionPaymentIntent)}`, connectedAccountId,
    );
    const paymentMetadata = isRecord(paymentIntent.metadata) ? paymentIntent.metadata : {};
    const latestCharge = typeof paymentIntent.latest_charge === "string" ? paymentIntent.latest_charge
      : isRecord(paymentIntent.latest_charge) && typeof paymentIntent.latest_charge.id === "string"
        ? paymentIntent.latest_charge.id : null;
    if (paymentIntent.status !== "succeeded" || Number(paymentIntent.amount) !== tip.total_amount_pence ||
        String(paymentIntent.currency).toLowerCase() !== "gbp" ||
        paymentMetadata.tester_tip_id !== tip.id || !latestCharge) {
      return reply(409, { error: "Stripe PaymentIntent does not exactly match this paid tip. No changes were made." });
    }

    const charge = await stripeV1Get(`charges/${encodeURIComponent(latestCharge)}`, connectedAccountId);
    const chargePaymentIntent = typeof charge.payment_intent === "string" ? charge.payment_intent : null;
    const balanceTransactionId = typeof charge.balance_transaction === "string" ? charge.balance_transaction
      : isRecord(charge.balance_transaction) && typeof charge.balance_transaction.id === "string"
        ? charge.balance_transaction.id : null;
    const applicationFeeId = typeof charge.application_fee === "string" ? charge.application_fee
      : isRecord(charge.application_fee) && typeof charge.application_fee.id === "string"
        ? charge.application_fee.id : null;

    if (charge.paid !== true || Number(charge.amount) !== tip.total_amount_pence ||
        String(charge.currency).toLowerCase() !== "gbp" ||
        chargePaymentIntent !== sessionPaymentIntent ||
        Number(charge.application_fee_amount) !== tip.platform_fee_pence ||
        !balanceTransactionId || !applicationFeeId) {
      return reply(409, { error: "Stripe Charge does not match the tip amount, application fee or PaymentIntent. No changes were made." });
    }

    const balanceTransaction = await stripeV1Get(
      `balance_transactions/${encodeURIComponent(balanceTransactionId)}`, connectedAccountId,
    );
    if (!Array.isArray(balanceTransaction.fee_details)) {
      return reply(502, { error: "Stripe did not return itemised processing fees. No refund was attempted." });
    }
    const settlementCurrency = typeof balanceTransaction.currency === "string"
      ? balanceTransaction.currency.toLowerCase() : "";
    const feeDetails = balanceTransaction.fee_details.filter((detail: unknown) =>
      isRecord(detail) && detail.type === "stripe_fee",
    );
    if (feeDetails.length === 0) {
      return reply(502, { error: "Stripe returned no itemised stripe_fee entry. No refund was attempted." });
    }
    let settlementFee = 0;
    for (const detail of feeDetails) {
      if (!isRecord(detail)) continue;
      const amount = Number(detail.amount);
      if (!Number.isSafeInteger(amount) || amount < 0 ||
          String(detail.currency).toLowerCase() !== settlementCurrency) {
        return reply(502, { error: "Stripe returned an invalid processing-fee breakdown. No refund was attempted." });
      }
      settlementFee += amount;
    }
    const actualFeePence = convertBalanceFeeToChargeMinorUnits(
      settlementFee, settlementCurrency, "gbp", balanceTransaction.exchange_rate,
    );
    if (!Number.isSafeInteger(actualFeePence) || actualFeePence < 0) {
      return reply(502, { error: "Stripe returned an invalid converted processing fee. No refund was attempted." });
    }

    const applicationFee = await stripeV1Get(`application_fees/${encodeURIComponent(applicationFeeId)}`);
    if (applicationFee.charge !== latestCharge ||
        Number(applicationFee.amount) !== tip.platform_fee_pence ||
        String(applicationFee.currency).toLowerCase() !== "gbp") {
      return reply(409, { error: "The platform application fee does not match this tip. No refund was attempted." });
    }
    const applicationFeeAmount = Number(applicationFee.amount);
    const alreadyRefunded = Number(applicationFee.amount_refunded ?? 0);
    if (!Number.isSafeInteger(alreadyRefunded) || alreadyRefunded < 0 || alreadyRefunded > applicationFeeAmount) {
      return reply(502, { error: "Stripe returned an invalid application-fee refund balance." });
    }

    const refunds: unknown[] = [];
    let startingAfter: string | null = null;
    let complete = false;
    for (let page = 0; page < 100; page += 1) {
      const query = new URLSearchParams({ limit: "100" });
      if (startingAfter) query.set("starting_after", startingAfter);
      const refundPage = await stripeV1Get(
        `application_fees/${encodeURIComponent(applicationFeeId)}/refunds?${query.toString()}`,
      );
      if (!Array.isArray(refundPage.data) || typeof refundPage.has_more !== "boolean") {
        return reply(502, { error: "Stripe returned an invalid application-fee refund history." });
      }
      refunds.push(...refundPage.data);
      if (!refundPage.has_more) { complete = true; break; }
      const last = refundPage.data.at(-1);
      if (!isRecord(last) || typeof last.id !== "string" || last.id === startingAfter) {
        return reply(502, { error: "Stripe returned an incomplete application-fee refund history." });
      }
      startingAfter = last.id;
    }
    if (!complete) return reply(409, { error: "Refund history exceeds the safe reconciliation limit." });

    const matchingRefunds = refunds.filter((refund: unknown) => isRecord(refund) &&
      isRecord(refund.metadata) &&
      refund.metadata.tester_tip_id === tip.id &&
      refund.metadata.purpose === "tester_tip_processing_fee_offset");
    if (matchingRefunds.length > 1) {
      return reply(409, { error: "Multiple matching processing-fee refunds already exist. Manual review is required." });
    }

    let refundPence = 0;
    let refundId: string | null = null;
    if (matchingRefunds.length === 1 && isRecord(matchingRefunds[0])) {
      const existing = matchingRefunds[0];
      refundPence = Number(existing.amount);
      refundId = typeof existing.id === "string" ? existing.id : null;
      if (!refundId || !Number.isSafeInteger(refundPence) || refundPence < 0 || refundPence > actualFeePence) {
        return reply(409, { error: "Existing processing-fee refund does not match the verified fee." });
      }
    } else {
      refundPence = availableApplicationFeeRefund(actualFeePence, applicationFeeAmount, alreadyRefunded);
      if (refundPence > 0) {
        const refund = await stripePostForm(
          `application_fees/${encodeURIComponent(applicationFeeId)}/refunds`,
          {
            amount: String(refundPence),
            "metadata[tester_tip_id]": tip.id,
            "metadata[purpose]": "tester_tip_processing_fee_offset",
          },
          `playtested-tip-processing-fee-offset-${tip.id}`,
        );
        if (typeof refund.id !== "string" || Number(refund.amount) !== refundPence) {
          return reply(502, { error: "Stripe did not confirm the expected application-fee refund." });
        }
        refundId = refund.id;
      }
    }

    if (tip.status !== "paid") {
      const { error: paidError } = await admin.rpc("tester_tip_mark_paid", {
        p_tip_id: tip.id,
        p_session_id: tip.stripe_checkout_session_id,
        p_payment_intent_id: sessionPaymentIntent,
      });
      if (paidError) throw paidError;
    }

    const { error: recordError } = await admin.rpc("tester_tip_record_processing_fee_refund", {
      p_tip_id: tip.id,
      p_charge_id: latestCharge,
      p_actual_processing_fee_pence: actualFeePence,
      p_refund_pence: refundPence,
      p_refund_id: refundId,
    });
    if (recordError) throw recordError;

    return reply(200, {
      success: true,
      tipId: tip.id,
      paymentVerified: true,
      tipAmountPence: tip.tip_amount_pence,
      platformFeePence: tip.platform_fee_pence,
      totalAmountPence: tip.total_amount_pence,
      chargeId: latestCharge,
      applicationFeeId,
      actualProcessingFeePence: actualFeePence,
      processingFeeRefundPence: refundPence,
      refundId,
      message: refundPence === actualFeePence
        ? "Payment verified and the exact Stripe processing fee was reimbursed from the application fee."
        : "Payment verified. The available application fee limited the processing-fee reimbursement; manual review is required.",
    });
  } catch {
    return reply(502, { error: "Stripe tip reconciliation failed. No further payment was taken. Check the Stripe and application records before retrying." });
  }
}
