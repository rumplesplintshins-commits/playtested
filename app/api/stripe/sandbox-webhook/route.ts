import { NextResponse } from "next/server";
import { createAdminClient, verifyStripeWebhook } from "@/lib/tester-tips/server";
import { stripeSandboxV1Get, stripeSandboxV1Post } from "@/lib/tester-tips/sandbox";
import {
  calculateSandboxFeeReconciliation,
  extractSandboxStripeFeeBreakdown,
} from "@/lib/tester-tips/sandbox-processing-reconciliation";

type RecordValue = Record<string, unknown>;
const isRecord = (value: unknown): value is RecordValue =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const asString = (value: unknown) => typeof value === "string" ? value : null;
const asInteger = (value: unknown) => Number.isSafeInteger(value) && Number(value) >= 0 ? Number(value) : null;
const asStripeId = (value: unknown) => asString(value) ?? (isRecord(value) ? asString(value.id) : null);

export async function POST(request: Request) {
  const accountSecret = process.env.STRIPE_SANDBOX_WEBHOOK_SECRET;
  const connectSecret = process.env.STRIPE_SANDBOX_CONNECT_WEBHOOK_SECRET;
  const secrets = [accountSecret, connectSecret].filter(
    (value): value is string => typeof value === "string" && value.startsWith("whsec_"),
  );
  if (secrets.length === 0) {
    return NextResponse.json({ error: "Sandbox webhook is not configured." }, { status: 503 });
  }
  const rawBody = await request.text();
  if (rawBody.length > 1024 * 1024) return NextResponse.json({ error: "Payload too large." }, { status: 413 });
  const signature = request.headers.get("stripe-signature");
  if (!secrets.some(secret => verifyStripeWebhook(rawBody, signature, secret))) {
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
      .select("id,status,stripe_account_id,stripe_payment_intent_id,currency,minimum_platform_retained_minor,total_amount_pence,tip_amount_pence,platform_fee_pence,processing_fee_allowance_pence,estimated_card_country,actual_processing_fee_pence,actual_fx_fee_pence,application_fee_refund_pence,developer_allowance_refund_pence,processing_shortfall_pence,stripe_application_fee_id,stripe_application_fee_refund_id,stripe_developer_refund_id,tester_reimbursement_status,developer_allowance_refund_status,processing_reconciliation_status");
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
      if (!intent) throw new Error("Paid sandbox Checkout is missing its PaymentIntent.");
      const accountId = ledger.stripe_account_id;
      const { error: paidError } = await table.update({
        status: "paid", stripe_payment_intent_id: intent,
        processing_reconciliation_status: "pending", updated_at: now,
      }).eq("id", ledger.id).neq("status", "refunded");
      if (paidError) throw paidError;

      // Stripe can briefly expose Checkout as paid before the connected
      // Charge and BalanceTransaction are readable. Retry this short
      // consistency window inside the webhook before returning 500; Stripe
      // will also retry the event if the transaction remains unavailable.
      let paymentIntent: RecordValue | null = null;
      let charge: RecordValue | null = null;
      let balance: RecordValue | null = null;
      let latestChargeId: string | null = null;
      let balanceTransactionId: string | null = null;
      const retryDelaysMs = [0, 500, 1_000, 2_000, 4_000];
      for (const delayMs of retryDelaysMs) {
        if (delayMs > 0) await new Promise(resolve => setTimeout(resolve, delayMs));
        paymentIntent = await stripeSandboxV1Get(
          `payment_intents/${encodeURIComponent(intent)}`, accountId,
        );
        latestChargeId = asStripeId(paymentIntent.latest_charge);
        if (!latestChargeId) continue;
        charge = await stripeSandboxV1Get(
          `charges/${encodeURIComponent(latestChargeId)}`, accountId,
        );
        balanceTransactionId = asStripeId(charge.balance_transaction);
        if (!balanceTransactionId) continue;
        balance = await stripeSandboxV1Get(
          `balance_transactions/${encodeURIComponent(balanceTransactionId)}`, accountId,
        );
        break;
      }
      if (!paymentIntent || !latestChargeId || !charge) throw new Error("Stripe has not exposed the sandbox charge after bounded retries; webhook retry required.");
      if (!balanceTransactionId || !balance) throw new Error("Stripe has not exposed the sandbox balance transaction after bounded retries; webhook retry required.");
      const chargeCurrency = asString(charge.currency)?.toLowerCase() ?? "";
      const settlementCurrency = asString(balance.currency)?.toLowerCase() ?? "";
      const balanceFeeMinor = asInteger(balance.fee);
      const connectedChargeNetSettlementMinor = asInteger(balance.net);
      const feeDetails = Array.isArray(balance.fee_details) ? balance.fee_details.filter(isRecord) : [];
      const exchangeRate = typeof balance.exchange_rate === "number" ? balance.exchange_rate : null;
      if (!chargeCurrency || !settlementCurrency || balanceFeeMinor === null || connectedChargeNetSettlementMinor === null) {
        throw new Error("Stripe returned incomplete sandbox fee details.");
      }

      const ledgerCurrency = asString(ledger.currency)?.toLowerCase() ?? "gbp";
      const currencyMismatch = chargeCurrency !== ledgerCurrency || settlementCurrency !== ledgerCurrency;
      // For a domestic same-currency sandbox charge, Stripe's actual fees are
      // already expressed in the ledger currency. Unexpected FX remains blocked.
      const feeBreakdown = extractSandboxStripeFeeBreakdown({
        feeDetails, chargeCurrency, settlementCurrency, exchangeRate, totalBalanceFeeMinor: balanceFeeMinor,
      });
      const paymentMethodDetails = isRecord(charge.payment_method_details) ? charge.payment_method_details : {};
      const cardDetails = isRecord(paymentMethodDetails.card) ? paymentMethodDetails.card : {};
      const rawCardCountry = asString(cardDetails.country)?.toUpperCase() ?? null;
      const actualCardCountry = rawCardCountry && /^[A-Z]{2}$/.test(rawCardCountry) ? rawCardCountry : null;
      const paymentMetadata = isRecord(paymentIntent.metadata) ? paymentIntent.metadata : {};
      const rawEstimatedCountry = asString(paymentMetadata.card_country_estimate)?.toUpperCase() ??
        asString(ledger.estimated_card_country)?.toUpperCase() ?? null;
      const estimatedCardCountry = rawEstimatedCountry && /^[A-Z]{2}$/.test(rawEstimatedCountry)
        ? rawEstimatedCountry : null;
      const applicationFeeId = asStripeId(charge.application_fee) ?? asString(ledger.stripe_application_fee_id);
      const actualProcessingFeePence = feeBreakdown.actualProcessingFeePence;
      const actualFxFeePence = feeBreakdown.actualFxFeePence;
      const actualUnclassifiedFeePence = feeBreakdown.actualUnclassifiedFeePence;
      const actualTotalCostPence = actualProcessingFeePence + actualFxFeePence + actualUnclassifiedFeePence;
      const applicationFee = applicationFeeId
        ? await stripeSandboxV1Get(`application_fees/${encodeURIComponent(applicationFeeId)}`)
        : null;
      const platformApplicationFeeBalanceTransactionId = applicationFee
        ? asStripeId(applicationFee.balance_transaction) : null;
      const platformApplicationFeeBalance = platformApplicationFeeBalanceTransactionId
        ? await stripeSandboxV1Get(`balance_transactions/${encodeURIComponent(platformApplicationFeeBalanceTransactionId)}`)
        : null;
      const platformApplicationFeeBalanceCurrency = platformApplicationFeeBalance
        ? asString(platformApplicationFeeBalance.currency)?.toLowerCase() ?? null : null;
      const platformApplicationFeeBalanceAmountMinor = platformApplicationFeeBalance
        ? asInteger(platformApplicationFeeBalance.amount) : null;
      const platformApplicationFeeBalanceFeeMinor = platformApplicationFeeBalance
        ? asInteger(platformApplicationFeeBalance.fee) : null;
      const platformApplicationFeeBalanceNetMinor = platformApplicationFeeBalance
        ? asInteger(platformApplicationFeeBalance.net) : null;
      const platformApplicationFeeBalanceFeeDetails = platformApplicationFeeBalance &&
        Array.isArray(platformApplicationFeeBalance.fee_details)
        ? platformApplicationFeeBalance.fee_details.filter(isRecord) : [];
      const platformApplicationFeeExchangeRate = platformApplicationFeeBalance &&
        typeof platformApplicationFeeBalance.exchange_rate === "number"
        ? platformApplicationFeeBalance.exchange_rate : null;
      const allowancePence = asInteger(ledger.processing_fee_allowance_pence) ?? 0;
      const platformFeePence = asInteger(ledger.platform_fee_pence) ?? 0;
      const minimumPlatformRetainedMinor = asInteger(ledger.minimum_platform_retained_minor) ??
        (ledgerCurrency === "usd" ? 160 : ledgerCurrency === "cad" ? 200 : 100);
      const plan = calculateSandboxFeeReconciliation(
        actualTotalCostPence, allowancePence, platformFeePence, minimumPlatformRetainedMinor,
      );
      let processingStatus: "pending" | "reconciled" | "manual_review" = "pending";
      let testerStatus: "pending" | "succeeded" | "manual_review" | "not_required" = "pending";
      let developerStatus: "pending" | "succeeded" | "manual_review" | "not_required" = "pending";
      let applicationFeeRefundId = asString(ledger.stripe_application_fee_refund_id);
      let developerRefundId = asString(ledger.stripe_developer_refund_id);
      let applicationFeeRefundPence = 0;
      let developerAllowanceRefundPence = 0;
      let manualReviewReason = feeBreakdown.manualReviewReason;

      if (ledgerCurrency === "usd" || ledgerCurrency === "cad") {
        processingStatus = "manual_review"; testerStatus = "manual_review"; developerStatus = "manual_review";
        manualReviewReason = ledgerCurrency.toUpperCase() +
          " domestic sandbox discovery payment: Stripe fee and platform application-fee settlement are captured for inspection; no automatic refunds or reimbursements are permitted until the GBP-equivalent platform margin and both refund legs are verified.";
      } else if (currencyMismatch || feeBreakdown.requiresManualFxReview) {
        processingStatus = "manual_review"; testerStatus = "manual_review"; developerStatus = "manual_review";
        manualReviewReason = currencyMismatch
          ? "The Stripe charge or settlement currency does not match the sandbox ledger currency."
          : feeBreakdown.manualReviewReason;
      } else if (!plan.canReconcileAutomatically) {
        processingStatus = "manual_review"; testerStatus = "manual_review"; developerStatus = "manual_review";
        manualReviewReason = "Automatic reimbursement would reduce the Playtested service margin below its configured minimum."; 
      } else if (!applicationFeeId) {
        processingStatus = "manual_review"; testerStatus = "manual_review"; developerStatus = "manual_review";
        manualReviewReason = "Stripe did not return the direct-charge application fee ID."; 
      } else {
        if (!applicationFee) throw new Error("Stripe did not return the application-fee record.");
        const feeAmount = asInteger(applicationFee.amount);
        const feeRefunded = asInteger(applicationFee.amount_refunded) ?? 0;
        const applicationFeeCurrency = asString(applicationFee.currency)?.toLowerCase() ?? "";
        const chargeAmount = asInteger(charge.amount);
        const chargeRefunded = asInteger(charge.amount_refunded) ?? 0;
        const expectedApplicationFee = platformFeePence + allowancePence;
        const expectedChargeAmount = asInteger(ledger.total_amount_pence);
        const platformNetAfterTesterReimbursement = platformApplicationFeeBalanceNetMinor !== null
          ? platformApplicationFeeBalanceNetMinor - plan.applicationFeeRefundPence : null;
        const platformSettlementUnsafe = !platformApplicationFeeBalance ||
          platformApplicationFeeBalanceCurrency !== "gbp" ||
          platformApplicationFeeBalanceAmountMinor === null ||
          platformApplicationFeeBalanceFeeMinor === null ||
          platformApplicationFeeBalanceNetMinor === null ||
          platformApplicationFeeBalanceAmountMinor !== expectedApplicationFee ||
          platformApplicationFeeBalanceNetMinor !==
            platformApplicationFeeBalanceAmountMinor - platformApplicationFeeBalanceFeeMinor ||
          platformNetAfterTesterReimbursement === null ||
          platformNetAfterTesterReimbursement < minimumPlatformRetainedMinor;
        if (platformSettlementUnsafe) {
          processingStatus = "manual_review"; testerStatus = "manual_review"; developerStatus = "manual_review";
          manualReviewReason = "The platform application-fee BalanceTransaction does not prove at least the configured minimum retained GBP margin after tester reimbursement.";
        } else if (feeAmount === null || chargeAmount === null || expectedChargeAmount === null ||
            feeAmount !== expectedApplicationFee || chargeAmount !== expectedChargeAmount ||
            applicationFeeCurrency !== ledgerCurrency || chargeCurrency !== ledgerCurrency ||
            settlementCurrency !== ledgerCurrency ||
            feeRefunded > feeAmount || chargeRefunded > chargeAmount ||
            (!applicationFeeRefundId && feeAmount - feeRefunded < plan.applicationFeeRefundPence) ||
            (!developerRefundId && chargeAmount - chargeRefunded < plan.developerAllowanceRefundPence)) {
          processingStatus = "manual_review"; testerStatus = "manual_review"; developerStatus = "manual_review";
          manualReviewReason = "Stripe charge/application-fee amounts or refund capacity do not match the sandbox ledger."; 
        } else {
          applicationFeeRefundPence = plan.applicationFeeRefundPence;
          developerAllowanceRefundPence = plan.developerAllowanceRefundPence;
          if (applicationFeeRefundPence === 0) {
            testerStatus = "not_required";
          } else if (!applicationFeeRefundId) {
            const feeRefund = await stripeSandboxV1Post(
              `application_fees/${encodeURIComponent(applicationFeeId)}/refunds`,
              {
                amount: String(applicationFeeRefundPence),
                "metadata[tester_tip_sandbox_id]": String(ledger.id),
                "metadata[purpose]": "tester_processing_fee_reimbursement",
              },
              `playtested-sandbox-tester-fee-${ledger.id}`,
            );
            applicationFeeRefundId = asString(feeRefund.id);
            if (!applicationFeeRefundId || asInteger(feeRefund.amount) !== applicationFeeRefundPence) {
              throw new Error("Stripe did not confirm the exact tester reimbursement amount.");
            }
            testerStatus = asString(feeRefund.status) === "pending" ? "pending" : "succeeded";
            const { error: saveTesterRefundError } = await table.update({
              stripe_application_fee_id: applicationFeeId,
              stripe_application_fee_refund_id: applicationFeeRefundId,
              application_fee_refund_pence: applicationFeeRefundPence,
              tester_reimbursement_status: testerStatus,
              actual_processing_fee_pence: actualProcessingFeePence,
              actual_fx_fee_pence: actualFxFeePence,
              stripe_card_country: actualCardCountry,
              estimated_card_country: estimatedCardCountry,
              updated_at: new Date().toISOString(),
            }).eq("id", ledger.id);
            if (saveTesterRefundError) throw saveTesterRefundError;
          } else {
            testerStatus = asString(ledger.tester_reimbursement_status) === "pending" ? "pending" : "succeeded";
          }

          if (developerAllowanceRefundPence === 0) {
            developerStatus = "not_required";
          } else if (!developerRefundId) {
            const developerRefund = await stripeSandboxV1Post(
              `charges/${encodeURIComponent(latestChargeId)}/refunds`,
              {
                amount: String(developerAllowanceRefundPence),
                refund_application_fee: "false",
                "metadata[tester_tip_sandbox_id]": String(ledger.id),
                "metadata[purpose]": "sandbox_unused_allowance_return",
              },
              `playtested-sandbox-unused-allowance-${ledger.id}`,
              accountId,
            );
            developerRefundId = asString(developerRefund.id);
            if (!developerRefundId || asInteger(developerRefund.amount) !== developerAllowanceRefundPence) {
              throw new Error("Stripe did not confirm the exact developer allowance refund amount.");
            }
            developerStatus = asString(developerRefund.status) === "pending" ? "pending" : "succeeded";
            const { error: saveDeveloperRefundError } = await table.update({
              stripe_developer_refund_id: developerRefundId,
              developer_allowance_refund_pence: developerAllowanceRefundPence,
              developer_allowance_refund_status: developerStatus,
              updated_at: new Date().toISOString(),
            }).eq("id", ledger.id);
            if (saveDeveloperRefundError) throw saveDeveloperRefundError;
          } else {
            developerStatus = asString(ledger.developer_allowance_refund_status) === "pending" ? "pending" : "succeeded";
          }
          processingStatus = testerStatus === "pending" || developerStatus === "pending" ? "pending" : "reconciled";
        }
      }

      if (processingStatus === "reconciled") {
        const calculatedTesterNetPence =
          connectedChargeNetSettlementMinor + applicationFeeRefundPence - developerAllowanceRefundPence;
        if (calculatedTesterNetPence !== Number(ledger.tip_amount_pence)) {
          processingStatus = "manual_review";
          testerStatus = "manual_review";
          developerStatus = "manual_review";
          manualReviewReason = "The connected-account Stripe balance does not reconcile to the full tester reward."; 
        }
      }

      const ledgerPatch = {
        stripe_application_fee_id: applicationFeeId,
        stripe_application_fee_refund_id: applicationFeeRefundId,
        stripe_developer_refund_id: developerRefundId,
        actual_processing_fee_pence: actualProcessingFeePence,
        actual_fx_fee_pence: actualFxFeePence,
        stripe_card_country: actualCardCountry,
        estimated_card_country: estimatedCardCountry,
        application_fee_refund_pence: applicationFeeRefundPence,
        developer_allowance_refund_pence: developerAllowanceRefundPence,
        processing_shortfall_pence: plan.platformShortfallPence,
        platform_fee_absorbed_pence: plan.platformFeeAbsorbedPence,
        platform_fee_retained_pence: plan.platformFeeRetainedPence,
        actual_processing_fee_settlement_minor: feeBreakdown.actualProcessingFeeSettlementMinor,
        actual_fx_fee_settlement_minor: feeBreakdown.actualFxFeeSettlementMinor,
        actual_unclassified_fee_settlement_minor: feeBreakdown.actualUnclassifiedFeeSettlementMinor,
        actual_unclassified_fee_pence: actualUnclassifiedFeePence,
        platform_fee_balance_transaction_id: platformApplicationFeeBalanceTransactionId,
        platform_fee_settlement_currency: platformApplicationFeeBalanceCurrency,
        platform_fee_settlement_amount_minor: platformApplicationFeeBalanceAmountMinor,
        platform_fee_settlement_fee_minor: platformApplicationFeeBalanceFeeMinor,
        platform_fee_settlement_net_minor: platformApplicationFeeBalanceNetMinor,
        platform_fee_settlement_exchange_rate: platformApplicationFeeExchangeRate,
        platform_fee_settlement_fee_details: platformApplicationFeeBalanceFeeDetails,
        platform_fee_net_gbp_minor: platformApplicationFeeBalanceCurrency === "gbp"
          ? platformApplicationFeeBalanceNetMinor : null,
        fee_settlement_currency: feeBreakdown.settlementCurrency,
        fee_exchange_rate: exchangeRate,
        tester_reimbursement_status: testerStatus,
        developer_allowance_refund_status: developerStatus,
        processing_reconciliation_status: processingStatus,
        updated_at: new Date().toISOString(),
      };
      const { error: reconciliationSaveError } = await table.update(ledgerPatch).eq("id", ledger.id);
      if (reconciliationSaveError) throw reconciliationSaveError;

      const feeSnapshot = {
        sandbox: true,
        stripeAccountId: accountId,
        paymentIntentId: intent,
        chargeId: latestChargeId,
        balanceTransactionId,
        platformApplicationFeeBalanceTransactionId,
        platformApplicationFeeBalanceCurrency,
        platformApplicationFeeBalanceAmountMinor,
        platformApplicationFeeBalanceFeeMinor,
        platformApplicationFeeBalanceNetMinor,
        platformApplicationFeeBalanceFeeDetails,
        platformApplicationFeeExchangeRate,
        estimatedCardCountry,
        actualCardCountry,
        actualCardOriginMatchedEstimate: actualCardCountry && estimatedCardCountry
          ? actualCardCountry === estimatedCardCountry : null,
        cardBrand: asString(cardDetails.brand),
        cardFunding: asString(cardDetails.funding),
        chargeCurrency,
        settlementCurrency,
        balanceTransactionTotalFeeMinor: balanceFeeMinor,
        connectedChargeNetBeforeReconciliationSettlementMinor: connectedChargeNetSettlementMinor,
        connectedTesterNetAfterReconciliationSettlementMinor: processingStatus === "reconciled"
          ? connectedChargeNetSettlementMinor + applicationFeeRefundPence - developerAllowanceRefundPence
          : null,
        actualProcessingFeePence,
        actualFxFeePence,
        actualUnclassifiedFeePence,
        actualTotalCostPence,
        actualProcessingFeeSettlementMinor: feeBreakdown.actualProcessingFeeSettlementMinor,
        actualFxFeeSettlementMinor: feeBreakdown.actualFxFeeSettlementMinor,
        actualUnclassifiedFeeSettlementMinor: feeBreakdown.actualUnclassifiedFeeSettlementMinor,
        exchangeRate,
        feeDetails,
        requiresManualFxReview: feeBreakdown.requiresManualFxReview,
        manualReviewReason,
        applicationFeeId,
        applicationFeeRefundId,
        applicationFeeRefundPence,
        developerRefundId,
        developerAllowanceRefundPence,
        platformShortfallPence: plan.platformShortfallPence,
        platformFeeAbsorbedPence: plan.platformFeeAbsorbedPence,
        platformFeeRetainedPence: plan.platformFeeRetainedPence,
        minimumPlatformRetainedPence: 100,
        testerReimbursementStatus: testerStatus,
        developerAllowanceRefundStatus: developerStatus,
        processingReconciliationStatus: processingStatus,
        expectedTesterNetRewardPence: processingStatus === "reconciled" ? ledger.tip_amount_pence : null,
        capturedAt: new Date().toISOString(),
      };
      const { error: snapshotError } = await admin.schema("playtested_studios")
        .from("tester_tip_sandbox_events")
        .upsert({
          stripe_event_id: "sandbox_fee_snapshot_" + event.id,
          event_type: "sandbox.fee_snapshot",
          sandbox_ledger_id: ledger.id,
          payload: feeSnapshot,
        }, { onConflict: "stripe_event_id" });
      if (snapshotError) throw snapshotError;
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
  } catch (cause) {
    const diagnostic = cause instanceof Error ? cause.message : "Unknown sandbox webhook failure.";
    console.error("[tester-tip-sandbox-webhook] reconciliation failed:", diagnostic);
    return NextResponse.json({ error: "Sandbox webhook processing failed." }, { status: 500 });
  }
}
