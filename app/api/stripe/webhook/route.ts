import { NextResponse } from "next/server";
import { createAdminClient, stripeV1Get, verifyStripeWebhook } from "@/lib/tester-tips/server";

type JsonRecord = Record<string, unknown>;
function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function POST(request: Request) {
  const rawBody = await request.text();
  if (rawBody.length > 1024 * 1024) return NextResponse.json({ error: "Payload too large." }, { status: 413 });

  // Parse only to select the expected endpoint secret. No event data is acted on
  // until its signature has been verified with that event family's own secret.
  let event: JsonRecord;
  try {
    const parsed: unknown = JSON.parse(rawBody);
    if (!isRecord(parsed) || typeof parsed.type !== "string") throw new Error("Invalid event");
    event = parsed;
  } catch {
    return NextResponse.json({ error: "Invalid event payload." }, { status: 400 });
  }

  const eventDataForRouting = isRecord(event.data) ? event.data : {};
  const eventObjectForRouting = isRecord(eventDataForRouting.object) ? eventDataForRouting.object : {};
  const eventMetadataForRouting = isRecord(eventObjectForRouting.metadata) ? eventObjectForRouting.metadata : {};
  const isPlatformUnlockEvent = typeof eventMetadataForRouting.developer_reciprocity_unlock_id === "string";
  const webhookSecret = isPlatformUnlockEvent
    ? process.env.STRIPE_RECIPROCITY_TEST_WEBHOOK_SECRET
    : event.type === "application_fee.created"
      ? process.env.STRIPE_WEBHOOK_SECRET
      : process.env.STRIPE_CONNECT_WEBHOOK_SECRET;
  if (!webhookSecret) {
    return NextResponse.json({ error: "Webhook is not configured." }, { status: 503 });
  }
  const signature = request.headers.get("stripe-signature");
  if (!verifyStripeWebhook(rawBody, signature, webhookSecret)) {
    return NextResponse.json({ error: "Invalid Stripe signature." }, { status: 400 });
  }

  try {
    const admin = createAdminClient();
    const data = isRecord(event.data) ? event.data : {};
    const object = isRecord(data.object) ? data.object : {};
    const metadata = isRecord(object.metadata) ? object.metadata : {};
    const metadataTipId = typeof metadata.tester_tip_id === "string" ? metadata.tester_tip_id : null;
    const metadataUnlockId = typeof metadata.developer_reciprocity_unlock_id === "string"
      ? metadata.developer_reciprocity_unlock_id : null;
    const objectId = typeof object.id === "string" ? object.id : null;
    const paymentIntentId = typeof object.payment_intent === "string"
      ? object.payment_intent
      : object.object === "payment_intent" ? objectId : null;
    const connectedAccountId = typeof event.account === "string" ? event.account : undefined;



    // application_fee.created is intentionally informational only. Stripe Connect
    // bills processing, FX and Radar fees to the platform in this configuration;
    // never refund the application fee to the tester to offset those platform costs.

    if (event.type === "checkout.session.completed" && object.payment_status === "paid" && metadataUnlockId && objectId) {
      const { error } = await admin.rpc("complete_developer_reciprocity_unlock_payment", {
        p_unlock_id: metadataUnlockId, p_session_id: objectId, p_payment_intent_id: paymentIntentId,
      });
      if (error) throw error;
    } else if (event.type === "checkout.session.expired" && metadataUnlockId && objectId) {
      const { error } = await admin.rpc("expire_developer_reciprocity_unlock_payment", {
        p_unlock_id: metadataUnlockId, p_session_id: objectId, p_status: "expired",
      });
      if (error) throw error;
    } else if (event.type === "checkout.session.async_payment_failed" && metadataUnlockId && objectId) {
      const { error } = await admin.rpc("expire_developer_reciprocity_unlock_payment", {
        p_unlock_id: metadataUnlockId, p_session_id: objectId, p_status: "failed",
      });
      if (error) throw error;
    } else if (event.type === "checkout.session.completed" && object.payment_status === "paid" && metadataTipId && objectId) {
      const { error } = await admin.rpc("tester_tip_mark_paid", {
        p_tip_id: metadataTipId, p_session_id: objectId, p_payment_intent_id: paymentIntentId,
      });
      if (error) throw error;
    } else if (event.type === "checkout.session.expired" && metadataTipId) {
      if (!objectId || !connectedAccountId) throw new Error("Expired Checkout event is missing its Session or connected account.");
      const { error } = await admin.rpc("tester_tip_mark_expired", {
        p_tip_id: metadataTipId, p_session_id: objectId, p_connected_account_id: connectedAccountId,
      });
      if (error) throw error;
    } else if (event.type === "payment_intent.payment_failed" && metadataTipId) {
      const { error } = await admin.rpc("tester_tip_mark_failed", { p_tip_id: metadataTipId });
      if (error) throw error;
    } else if ((event.type === "charge.refunded" || event.type === "charge.dispute.created") && paymentIntentId && objectId) {
      // Stripe does not guarantee event delivery order. Resolve the tip from PaymentIntent
      // metadata so refunds/disputes can be recorded even before checkout.session.completed.
      let tipId = metadataTipId;
      if (!tipId) {
        const paymentIntent = await stripeV1Get(
          `payment_intents/${encodeURIComponent(paymentIntentId)}`, connectedAccountId,
        );
        const paymentMetadata = isRecord(paymentIntent.metadata) ? paymentIntent.metadata : {};
        tipId = typeof paymentMetadata.tester_tip_id === "string" ? paymentMetadata.tester_tip_id : null;
      }
      if (tipId && event.type === "charge.refunded") {
        const customerRefundedPence = Number(object.amount_refunded ?? 0);
        if (!Number.isSafeInteger(customerRefundedPence) || customerRefundedPence <= 0) {
          return NextResponse.json({ received: true });
        }
        const { error } = await admin.rpc("tester_tip_mark_refund", {
          p_tip_id: tipId, p_payment_intent_id: paymentIntentId, p_charge_id: objectId,
          p_refunded_amount_pence: customerRefundedPence,
          p_charge_amount_pence: Number(object.amount ?? 0),
        });
        if (error) throw error;
      } else if (tipId && event.type === "charge.dispute.created") {
        // A dispute event's object ID is dp_..., not the underlying charge ID.
        const disputeChargeId = typeof object.charge === "string"
          ? object.charge
          : isRecord(object.charge) && typeof object.charge.id === "string" ? object.charge.id : null;
        if (!disputeChargeId) throw new Error("Dispute is missing its underlying charge ID.");
        const { error } = await admin.rpc("tester_tip_mark_disputed", {
          p_tip_id: tipId, p_payment_intent_id: paymentIntentId, p_charge_id: disputeChargeId,
        });
        if (error) throw error;
      }
    }

    return NextResponse.json({ received: true });
  } catch {
    // A non-2xx response makes Stripe retry delivery; never acknowledge a failed ledger write.
    return NextResponse.json({ error: "Webhook processing failed." }, { status: 500 });
  }
}
