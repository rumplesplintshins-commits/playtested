import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin-server";
import { createAdminClient, stripeV1Get } from "@/lib/tester-tips/server";

type JsonRecord = Record<string, unknown>;
const isRecord = (value: unknown): value is JsonRecord =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const safeInteger = (value: unknown): number | null => typeof value === "number" && Number.isSafeInteger(value) ? value : null;
const stripeId = (value: unknown): string | null =>
  typeof value === "string" ? value : isRecord(value) && typeof value.id === "string" ? value.id : null;
const reply = (status: number, body: JsonRecord) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

export async function GET(request: Request) {
  const { status } = await requireAdmin();
  if (status !== 200) return reply(status, { error: "Administrator access required." });

  const tipId = new URL(request.url).searchParams.get("tipId") ?? "";
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(tipId)) {
    return reply(400, { error: "A valid tester-tip ID is required." });
  }

  try {
    const admin = createAdminClient();
    const { data: tip, error } = await admin.schema("playtested_studios").from("tester_tips")
      .select("id,status,stripe_payment_intent_id,stripe_charge_id")
      .eq("id", tipId)
      .maybeSingle();
    if (error) throw error;
    if (!tip) return reply(404, { error: "Tester-tip record was not found." });
    if (!["paid", "refunded", "partially_refunded", "disputed"].includes(String(tip.status))) {
      return reply(409, { error: "Stripe evidence is available only for a settled tip." });
    }
    const paymentIntentId = typeof tip.stripe_payment_intent_id === "string" ? tip.stripe_payment_intent_id : null;
    if (!paymentIntentId) return reply(409, { error: "This tip has no stored Stripe PaymentIntent reference." });

    // Historical destination charges were created on the platform account.
    // Retrieve them without a Stripe-Account header; this endpoint is read-only.
    const intent = await stripeV1Get(`payment_intents/${encodeURIComponent(paymentIntentId)}`);
    const metadata = isRecord(intent.metadata) ? intent.metadata : {};
    if (metadata.tester_tip_id !== tipId) {
      return reply(409, { error: "The Stripe PaymentIntent metadata does not match this tester-tip record." });
    }
    const latestChargeId = stripeId(intent.latest_charge) ?? tip.stripe_charge_id;
    if (!latestChargeId) return reply(409, { error: "Stripe has not exposed a Charge for this PaymentIntent yet." });

    const charge = await stripeV1Get(`charges/${encodeURIComponent(latestChargeId)}`);
    if (stripeId(charge.payment_intent) !== paymentIntentId) {
      return reply(409, { error: "The Stripe Charge does not belong to the stored PaymentIntent." });
    }
    const balanceTransactionId = stripeId(charge.balance_transaction);
    if (!balanceTransactionId) return reply(409, { error: "The Stripe Charge has no BalanceTransaction yet." });
    const balance = await stripeV1Get(`balance_transactions/${encodeURIComponent(balanceTransactionId)}`);

    const applicationFeeId = stripeId(charge.application_fee);
    const applicationFee = applicationFeeId
      ? await stripeV1Get(`application_fees/${encodeURIComponent(applicationFeeId)}`)
      : null;
    const feeDetails = Array.isArray(balance.fee_details) ? balance.fee_details.filter(isRecord) : [];
    const destination = isRecord(intent.transfer_data) ? stripeId(intent.transfer_data.destination) : null;
    const transferId = stripeId(charge.transfer);

    return reply(200, {
      readOnly: true,
      accountFlow: destination || transferId ? "platform_destination_charge" : "platform_charge",
      paymentIntent: {
        id: paymentIntentId,
        status: typeof intent.status === "string" ? intent.status : null,
        amount: Number.isSafeInteger(intent.amount) ? intent.amount : null,
        currency: typeof intent.currency === "string" ? intent.currency.toLowerCase() : null,
      },
      charge: {
        id: latestChargeId,
        amount: Number.isSafeInteger(charge.amount) ? charge.amount : null,
        amountRefunded: Number.isSafeInteger(charge.amount_refunded) ? charge.amount_refunded : null,
        currency: typeof charge.currency === "string" ? charge.currency.toLowerCase() : null,
        balanceTransactionId,
        destinationAccountId: destination,
        transferId,
      },
      balanceTransaction: {
        id: balanceTransactionId,
        amount: Number.isSafeInteger(balance.amount) ? balance.amount : null,
        fee: Number.isSafeInteger(balance.fee) ? balance.fee : null,
        net: Number.isSafeInteger(balance.net) ? balance.net : null,
        currency: typeof balance.currency === "string" ? balance.currency.toLowerCase() : null,
        exchangeRate: typeof balance.exchange_rate === "number" ? balance.exchange_rate : null,
        feeDetails: feeDetails.map(item => ({
          type: typeof item.type === "string" ? item.type : null,
          amount: Number.isSafeInteger(item.amount) ? item.amount : null,
          currency: typeof item.currency === "string" ? item.currency.toLowerCase() : null,
          description: typeof item.description === "string" ? item.description : null,
        })),
      },
      applicationFee: applicationFee ? {
        id: applicationFeeId,
        amount: Number.isSafeInteger(applicationFee.amount) ? applicationFee.amount : null,
        amountRefunded: Number.isSafeInteger(applicationFee.amount_refunded) ? applicationFee.amount_refunded : null,
        currency: typeof applicationFee.currency === "string" ? applicationFee.currency.toLowerCase() : null,
        balanceTransactionId: stripeId(applicationFee.balance_transaction),
      } : null,
    });
  } catch {
    return reply(503, { error: "Stripe evidence could not be retrieved. Check the Stripe API connection and payment references." });
  }
}
