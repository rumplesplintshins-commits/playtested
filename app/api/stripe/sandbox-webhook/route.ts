import { NextResponse } from "next/server";
import { createAdminClient, verifyStripeWebhook } from "@/lib/tester-tips/server";
import { stripeSandboxV1Get } from "@/lib/tester-tips/sandbox";

type RecordValue = Record<string, unknown>;
const isRecord = (value: unknown): value is RecordValue =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const asString = (value: unknown) => typeof value === "string" ? value : null;
const asInteger = (value: unknown) => Number.isSafeInteger(value) && Number(value) >= 0 ? Number(value) : null;

export async function POST(request: Request) {
  const secret = process.env.STRIPE_SANDBOX_WEBHOOK_SECRET;
  if (!secret || !secret.startsWith("whsec_")) {
    return NextResponse.json({ error: "Sandbox webhook is not configured." }, { status: 503 });
  }
  const rawBody = await request.text();
  if (rawBody.length > 1024 * 1024) return NextResponse.json({ error: "Payload too large." }, { status: 413 });
  if (!verifyStripeWebhook(rawBody, request.headers.get("stripe-signature"), secret)) {
    return NextResponse.json({ error: "Invalid sandbox webhook signature." }, { status: 400 });
  }

  try {
    const event = JSON.parse(rawBody) as RecordValue;
    if (typeof event.id !== "string" || typeof event.type !== "string" ||
        !isRecord(event.data) || !isRecord(event.data.object)) {
      return NextResponse.json({ error: "Invalid event." }, { status: 400 });
    }
    if (event.livemode !== false) {
      return NextResponse.json({ error: "Live-mode events are not accepted by the sandbox endpoint." }, { status: 400 });
    }

    const object = event.data.object;
    const eventType = event.type;
    const metadata = isRecord(object.metadata) ? object.metadata : {};
    const ledgerId = asString(metadata.tester_tip_sandbox_id);
    const paymentIntentId = asString(object.payment_intent) ??
      (isRecord(object.payment_intent) ? asString(object.payment_intent.id) : null);

    const admin = createAdminClient();

    // Account lifecycle events are kept in the isolated account table.
    if (eventType === "v2.core.account.updated" || eventType === "account.updated") {
      const accountId = asString(object.id);
      if (!accountId) return NextResponse.json({ received: true, ignored: true });
      const requirements = isRecord(object.requirements) ? object.requirements : {};
      const status = asString(object.status) ?? "updated";
      const { error } = await admin.schema("playtested_studios").from("tester_tip_sandbox_accounts")
        .update({
          account_status: status,
          details_submitted: requirements.disabled_reason == null,
          updated_at: new Date().toISOString(),
        }).eq("stripe_account_id", accountId);
      if (error) throw error;
      return NextResponse.json({ received: true });
    }

    const supportedLedgerEvents = new Set([
      "checkout.session.completed",
      "checkout.session.expired",
      "payment_intent.payment_failed",
      "charge.refunded",
      "charge.dispute.created",
      "charge.dispute.updated",
      "charge.dispute.closed",
    ]);
    if (!supportedLedgerEvents.has(eventType)) return NextResponse.json({ received: true, ignored: true });

    let query = admin.schema("playtested_studios").from("tester_tip_sandbox_ledger")
      .select("id,status,stripe_account_id,stripe_payment_intent_id,total_amount_pence,tip_amount_pence");
    if (ledgerId) query = query.eq("id", ledgerId);
    else if (paymentIntentId) query = query.eq("stripe_payment_intent_id", paymentIntentId);
    else return NextResponse.json({ received: true, ignored: true });

    const { data: ledger, error: lookupError } = await query.maybeSingle();
    if (lookupError) throw lookupError;
    if (!ledger) return NextResponse.json({ error: "Sandbox ledger record not found." }, { status: 404 });

    const connectedAccount = asString(event.account);
    if (connectedAccount && connectedAccount !== ledger.stripe_account_id) {
      return NextResponse.json({ error: "Event connected account does not match the sandbox ledger." }, { status: 400 });
    }

    const { error: eventError } = await admin.schema("playtested_studios").from("tester_tip_sandbox_events")
      .insert({ stripe_event_id: event.id, event_type: eventType, sandbox_ledger_id: ledger.id, payload: event });
    if (eventError && eventError.code !== "23505") throw eventError;

    const table = admin.schema("playtested_studios").from("tester_tip_sandbox_ledger");
    const now = new Date().toISOString();

    if (eventType === "checkout.session.completed" && object.payment_status === "paid") {
      const intent = paymentIntentId;
      const { error } = await table.update({
        status: "paid", stripe_payment_intent_id: intent, updated_at: now,
      }).eq("id", ledger.id).neq("status", "refunded");
      if (error) throw error;

      // Read the actual test-mode processing fee from the connected account's
      // balance transaction. This is evidence gathering only: no automatic
      // reimbursement or guessed FX adjustment is performed in sandbox.
      if (!intent) throw new Error("Paid sandbox Checkout is missing its PaymentIntent.");
      const accountId = ledger.stripe_account_id;
      const paymentIntent = await stripeSandboxV1Get(
        `payment_intents/${encodeURIComponent(intent)}`, accountId,
      );
      const latestChargeId = asString(paymentIntent.latest_charge);
      if (!latestChargeId) throw new Error("Stripe has not exposed the sandbox charge yet.");
      const charge = await stripeSandboxV1Get(
        `charges/${encodeURIComponent(latestChargeId)}`, accountId,
      );
      const balanceTransactionId = asString(charge.balance_transaction);
      if (!balanceTransactionId) throw new Error("Stripe has not exposed the sandbox balance transaction yet.");
      const balance = await stripeSandboxV1Get(
        `balance_transactions/${encodeURIComponent(balanceTransactionId)}`, accountId,
      );
      const chargeCurrency = asString(charge.currency)?.toLowerCase() ?? "";
      const settlementCurrency = asString(balance.currency)?.toLowerCase() ?? "";
      const processingFeeMinor = asInteger(balance.fee);
      if (!chargeCurrency || !settlementCurrency || processingFeeMinor === null) {
        throw new Error("Stripe returned incomplete sandbox fee details.");
      }
      const feeDetails = Array.isArray(balance.fee_details) ? balance.fee_details : [];
      const possibleFxFee = feeDetails.some(detail =>
        isRecord(detail) && (
          asString(detail.type) === "stripe_fx_fee" ||
          /currency conversion|\bfx fee\b|foreign exchange/i.test(asString(detail.description) ?? "")
        )
      );
      const paymentMethodDetails = isRecord(charge.payment_method_details) ? charge.payment_method_details : {};
      const cardDetails = isRecord(paymentMethodDetails.card) ? paymentMethodDetails.card : {};
      const actualCardCountry = asString(cardDetails.country)?.toUpperCase() ?? null;
      const paymentMetadata = isRecord(paymentIntent.metadata) ? paymentIntent.metadata : {};
      const estimatedCardCountry = asString(paymentMetadata.card_country_estimate)?.toUpperCase() ?? null;
      const feeSnapshot = {
        sandbox: true,
        feeDiscoveryMode: metadata.fee_discovery_mode === "true",
        stripeAccountId: accountId,
        paymentIntentId: intent,
        chargeId: latestChargeId,
        estimatedCardCountry,
        actualCardCountry,
        actualCardOriginMatchedEstimate: actualCardCountry && estimatedCardCountry
          ? actualCardCountry === estimatedCardCountry : null,
        cardBrand: asString(cardDetails.brand),
        cardFunding: asString(cardDetails.funding),
        chargeCurrency,
        settlementCurrency,
        processingFeeMinor,
        exchangeRate: typeof balance.exchange_rate === "number" ? balance.exchange_rate : null,
        feeDetails,
        requiresManualFxReview: possibleFxFee || chargeCurrency !== settlementCurrency,
        capturedAt: now,
      };
      const { error: snapshotError } = await admin.schema("playtested_studios")
        .from("tester_tip_sandbox_events")
        .insert({
          stripe_event_id: "sandbox_fee_snapshot_" + event.id,
          event_type: "sandbox.fee_snapshot",
          sandbox_ledger_id: ledger.id,
          payload: feeSnapshot,
        });
      if (snapshotError && snapshotError.code !== "23505") throw snapshotError;
    } else if (eventType === "checkout.session.expired") {
      const { error } = await table.update({ status: "expired", updated_at: now })
        .eq("id", ledger.id).in("status", ["pending", "checkout_created"]);
      if (error) throw error;
    } else if (eventType === "payment_intent.payment_failed") {
      const { error } = await table.update({ status: "failed", updated_at: now })
        .eq("id", ledger.id).in("status", ["pending", "checkout_created"]);
      if (error) throw error;
    } else if (eventType === "charge.refunded") {
      const refunded = asInteger(object.amount_refunded);
      if (refunded === null) return NextResponse.json({ error: "Refund event has no valid refunded amount." }, { status: 400 });
      const fullyRefunded = object.refunded === true || refunded >= Number(ledger.total_amount_pence);
      const { error } = await table.update({
        stripe_refund_amount_pence: refunded,
        status: fullyRefunded ? "refunded" : ledger.status,
        updated_at: now,
      }).eq("id", ledger.id);
      if (error) throw error;
    } else if (eventType.startsWith("charge.dispute.")) {
      const disputeId = asString(object.id);
      const disputeStatus = asString(object.status) ?? eventType.split(".").at(-1) ?? "unknown";
      const disputeAmount = asInteger(object.amount);
      const closedAsWon = eventType === "charge.dispute.closed" && disputeStatus === "won";
      const { error } = await table.update({
        status: closedAsWon ? "paid" : "disputed",
        stripe_dispute_id: disputeId,
        stripe_dispute_status: disputeStatus,
        stripe_dispute_amount_pence: disputeAmount,
        updated_at: now,
      }).eq("id", ledger.id).neq("status", "refunded");
      if (error) throw error;
    }

    return NextResponse.json({ received: true });
  } catch {
    return NextResponse.json({ error: "Sandbox webhook processing failed." }, { status: 500 });
  }
}
