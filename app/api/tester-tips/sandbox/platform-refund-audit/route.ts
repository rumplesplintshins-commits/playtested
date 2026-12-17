import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/tester-tips/server";
import {
  stripeSandboxV1Get,
  stripeSandboxV1Post,
  stripeSandboxSecret,
} from "@/lib/tester-tips/sandbox";
import {
  authenticateSandboxRequest,
  sandboxCorsHeaders,
  sandboxOptions,
} from "@/lib/tester-tips/sandbox-auth";

const DEVELOPER_ID = "64acc8c1-c78d-47b8-b1d7-4fd9ac6e89d9";
const TESTER_ID = "a4c98044-61ea-4999-a3cf-1d029a05bb32";
const FEEDBACK_ID = "899de923-42bf-4388-89bd-62d85afbed2f";
const AUDIT_TARGETS = {
  usd: { ledgerId: "6739ac70-669d-4e3f-8ada-d2ffeac346cb", payoutCountry: "US", mode: "read_only" },
  cad: { ledgerId: "dccd6bc2-3c01-42eb-b8b3-fc57e1b63fb2", payoutCountry: "CA", mode: "tester_refund" },
} as const;
const MINIMUM_RETAINED_GBP_MINOR = 100;

type RecordValue = Record<string, unknown>;
const isRecord = (value: unknown): value is RecordValue =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const asString = (value: unknown) => typeof value === "string" ? value : null;
const asId = (value: unknown) => asString(value) ?? (isRecord(value) ? asString(value.id) : null);
const asNonNegative = (value: unknown) =>
  Number.isSafeInteger(value) && Number(value) >= 0 ? Number(value) : null;
const asSigned = (value: unknown) =>
  Number.isSafeInteger(value) ? Number(value) : null;
const reply = (status: number, body: Record<string, unknown>, origin: string | null) =>
  NextResponse.json(body, { status, headers: sandboxCorsHeaders(origin) });

function verifiedConnectedBalanceTransaction(value: unknown, expectedType: string, expectedCurrency: string) {
  const row = isRecord(value) ? value : null;
  if (!row) throw new Error("Stripe did not return the connected-account BalanceTransaction.");
  const amount = asSigned(row.amount);
  const fee = asNonNegative(row.fee);
  const net = asSigned(row.net);
  const currency = asString(row.currency)?.toLowerCase() ?? "";
  const type = asString(row.type) ?? "";
  if (amount === null || fee === null || net === null || currency !== expectedCurrency ||
      type !== expectedType || net !== amount - fee) {
    throw new Error("The connected-account BalanceTransaction is incomplete or does not match the charge currency.");
  }
  return {
    id: asString(row.id), amount, fee, net, currency,
    feeDetails: Array.isArray(row.fee_details) ? row.fee_details.filter(isRecord) : [],
    exchangeRate: typeof row.exchange_rate === "number" && Number.isFinite(row.exchange_rate)
      ? row.exchange_rate : null,
  };
}

function verifiedBalanceTransaction(value: unknown, expectedType: string) {
  const row = isRecord(value) ? value : null;
  if (!row) throw new Error("Stripe did not return the platform BalanceTransaction.");
  const amount = asSigned(row.amount);
  const fee = asNonNegative(row.fee);
  const net = asSigned(row.net);
  const currency = asString(row.currency)?.toLowerCase() ?? "";
  const type = asString(row.type) ?? "";
  if (amount === null || fee === null || net === null || currency !== "gbp" ||
      type !== expectedType || net !== amount - fee) {
    throw new Error("The platform BalanceTransaction is incomplete or is not a verified GBP entry.");
  }
  return {
    id: asString(row.id),
    amount,
    fee,
    net,
    currency,
    exchangeRate: typeof row.exchange_rate === "number" && Number.isFinite(row.exchange_rate)
      ? row.exchange_rate : null,
    feeDetails: Array.isArray(row.fee_details) ? row.fee_details.filter(isRecord) : [],
    source: asId(row.source),
  };
}

async function getRefundFxTransactions(refundId: string, connectedAccountId?: string) {
  const rows: RecordValue[] = [];
  let startingAfter = "";
  for (let page = 0; page < 5; page += 1) {
    const query = new URLSearchParams({ type: "stripe_fx_fee", source: refundId, limit: "100" });
    if (startingAfter) query.set("starting_after", startingAfter);
    const response = await stripeSandboxV1Get("balance_transactions?" + query.toString(), connectedAccountId);
    const data = Array.isArray(response.data) ? response.data.filter(isRecord) : [];
    rows.push(...data);
    if (response.has_more !== true) return rows;
    const lastId = asString(data.at(-1)?.id);
    if (!lastId) throw new Error("Stripe FX refund-fee pagination could not be verified.");
    startingAfter = lastId;
  }
  throw new Error("Stripe returned too many FX fee entries to verify safely.");
}

export async function OPTIONS(request: Request) {
  return sandboxOptions(request);
}

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  const auth = await authenticateSandboxRequest(request);
  if (auth.error || !auth.user) return reply(origin === "https://playtested.co.uk" ? 401 : 403,
    { error: auth.error ?? "Please sign in first." }, origin);
  if (auth.user.id !== DEVELOPER_ID) {
    return reply(403, { error: "Sandbox refund verification is restricted to the designated developer account." }, origin);
  }

  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    return reply(415, { error: "Expected JSON confirmation." }, origin);
  }
  if (Number(request.headers.get("content-length") ?? 0) > 128) {
    return reply(413, { error: "Request too large." }, origin);
  }
  let confirmed = false;
  let requestedCurrency = "";
  try {
    const raw = await request.text();
    if (raw.length > 128) return reply(413, { error: "Request too large." }, origin);
    const body: unknown = JSON.parse(raw);
    confirmed = isRecord(body) && body.confirm === true;
    requestedCurrency = isRecord(body) && typeof body.currency === "string"
      ? body.currency.trim().toLowerCase() : "";
  } catch {
    return reply(400, { error: "Invalid confirmation request." }, origin);
  }
  if (!confirmed || !(requestedCurrency in AUDIT_TARGETS)) {
    return reply(400, { error: "Choose USD or CAD and explicitly confirm the sandbox audit." }, origin);
  }

  const target = AUDIT_TARGETS[requestedCurrency as keyof typeof AUDIT_TARGETS];
  const isCadRefundAction = target.mode === "tester_refund";

  try {
    // This route never falls back to STRIPE_SECRET_KEY or a live-mode key.
    stripeSandboxSecret();
    const admin = createAdminClient();
    const { data: ledger, error: ledgerError } = await admin.schema("playtested_studios")
      .from("tester_tip_sandbox_ledger")
      .select("id,feedback_id,developer_id,tester_id,stripe_account_id,stripe_payment_intent_id,currency,status,stripe_livemode,tip_amount_pence,platform_fee_pence,processing_fee_allowance_pence,total_amount_pence,actual_processing_fee_pence,actual_fx_fee_pence,actual_unclassified_fee_pence,stripe_card_country,stripe_application_fee_id,stripe_application_fee_refund_id,stripe_developer_refund_id,application_fee_refund_pence,tester_reimbursement_status,developer_allowance_refund_pence,developer_allowance_refund_status,processing_reconciliation_status,platform_fee_balance_transaction_id,platform_fee_settlement_currency,platform_fee_settlement_amount_minor,platform_fee_settlement_fee_minor,platform_fee_settlement_net_minor,platform_fee_net_gbp_minor,platform_fee_refund_status")
      .eq("id", target.ledgerId).maybeSingle();
    if (ledgerError || !ledger) throw new Error("The designated sandbox ledger record could not be loaded.");

    if (ledger.id !== target.ledgerId || ledger.feedback_id !== FEEDBACK_ID ||
        ledger.developer_id !== DEVELOPER_ID || ledger.tester_id !== TESTER_ID ||
        ledger.status !== "paid" || ledger.stripe_livemode !== false ||
        ledger.currency !== requestedCurrency || !ledger.stripe_account_id || !ledger.stripe_payment_intent_id) {
      return reply(409, { error: "The designated sandbox payment is not in the expected test-mode state. No refund was created." }, origin);
    }

    const processingFee = asNonNegative(ledger.actual_processing_fee_pence);
    const fxFee = asNonNegative(ledger.actual_fx_fee_pence);
    const unclassifiedFee = asNonNegative(ledger.actual_unclassified_fee_pence ?? 0);
    if (processingFee === null || fxFee === null || unclassifiedFee !== 0 ||
        processingFee + fxFee <= 0) {
      return reply(409, { error: "The Stripe fee breakdown is incomplete or contains unclassified fees. No refund was created." }, origin);
    }

    const applicationFeeId = asString(ledger.stripe_application_fee_id);
    if (!applicationFeeId) return reply(409, { error: "The platform ApplicationFee ID is missing." }, origin);
    const accountId = String(ledger.stripe_account_id);
    const paymentIntent = await stripeSandboxV1Get(
      "payment_intents/" + encodeURIComponent(String(ledger.stripe_payment_intent_id)), accountId,
    );
    const paymentMetadata = isRecord(paymentIntent.metadata) ? paymentIntent.metadata : {};
    if (paymentIntent.livemode !== false || paymentMetadata.tester_tip_sandbox_id !== target.ledgerId) {
      return reply(409, { error: "The Stripe PaymentIntent does not match this test-mode ledger." }, origin);
    }
    const chargeId = asId(paymentIntent.latest_charge);
    if (!chargeId) return reply(409, { error: "The sandbox PaymentIntent has no Charge." }, origin);
    const charge = await stripeSandboxV1Get("charges/" + encodeURIComponent(chargeId), accountId);
    if (charge.livemode !== false || asId(charge.payment_intent) !== String(ledger.stripe_payment_intent_id) ||
        asId(charge.application_fee) !== applicationFeeId ||
        asString(charge.currency)?.toLowerCase() !== requestedCurrency ||
        asNonNegative(charge.amount) !== asNonNegative(ledger.total_amount_pence)) {
      return reply(409, { error: "The Stripe Charge does not match the sandbox ledger." }, origin);
    }
    const paymentMethodDetails = isRecord(charge.payment_method_details) ? charge.payment_method_details : {};
    const cardDetails = isRecord(paymentMethodDetails.card) ? paymentMethodDetails.card : {};
    const actualCardCountry = asString(cardDetails.country)?.toUpperCase() ?? "";
    if (!/^[A-Z]{2}$/.test(actualCardCountry) ||
        actualCardCountry !== asString(ledger.stripe_card_country)?.toUpperCase()) {
      return reply(409, { error: "The actual Stripe card country does not match the saved ledger evidence." }, origin);
    }

    const applicationFee = await stripeSandboxV1Get("application_fees/" + encodeURIComponent(applicationFeeId));
    const expectedApplicationFee = Number(ledger.platform_fee_pence) + Number(ledger.processing_fee_allowance_pence);
    if (applicationFee.livemode !== false || asId(applicationFee.charge) !== chargeId ||
        asString(applicationFee.currency)?.toLowerCase() !== requestedCurrency ||
        asNonNegative(applicationFee.amount) !== expectedApplicationFee) {
      return reply(409, { error: "The platform ApplicationFee does not match the recorded pricing." }, origin);
    }

    let connectedChargeBalance: ReturnType<typeof verifiedConnectedBalanceTransaction> | null = null;
    if (!isCadRefundAction) {
      const connectedChargeBalanceId = asId(charge.balance_transaction);
      if (!connectedChargeBalanceId) {
        return reply(409, { error: "The existing USD connected Charge has no BalanceTransaction reference. This audit remains read-only." }, origin);
      }
      const rawConnectedChargeBalance = await stripeSandboxV1Get(
        "balance_transactions/" + encodeURIComponent(connectedChargeBalanceId), accountId,
      );
      connectedChargeBalance = verifiedConnectedBalanceTransaction(rawConnectedChargeBalance, "charge", requestedCurrency);
      if (connectedChargeBalance.id !== connectedChargeBalanceId ||
          connectedChargeBalance.amount !== Number(ledger.total_amount_pence)) {
        return reply(409, { error: "The USD connected Charge BalanceTransaction does not match the recorded amount." }, origin);
      }
      const stripeFeeDetails = connectedChargeBalance.feeDetails
        .filter(detail => detail.type === "stripe_fee" && asString(detail.currency)?.toLowerCase() === requestedCurrency)
        .reduce((total, detail) => total + (asNonNegative(detail.amount) ?? -1), 0);
      const applicationFeeDetails = connectedChargeBalance.feeDetails
        .filter(detail => detail.type === "application_fee" && asString(detail.currency)?.toLowerCase() === requestedCurrency)
        .reduce((total, detail) => total + (asNonNegative(detail.amount) ?? -1), 0);
      if (stripeFeeDetails !== processingFee + fxFee + unclassifiedFee ||
          applicationFeeDetails !== expectedApplicationFee ||
          connectedChargeBalance.fee !== stripeFeeDetails + applicationFeeDetails) {
        return reply(409, { error: "The connected Charge BalanceTransaction does not itemise the actual Stripe fee and ApplicationFee exactly." }, origin);
      }
      const chargeFxFees = await getRefundFxTransactions(chargeId, accountId);
      if (chargeFxFees.length !== 0) {
        return reply(409, { error: "A separate connected Charge FX fee exists and is not part of the saved zero-FX USD reconciliation." }, origin);
      }
    }

    let refundAmount: number;
    let feeRefundId = asString(ledger.stripe_application_fee_refund_id);
    if (isCadRefundAction) {
      refundAmount = processingFee + fxFee;
      if (asNonNegative(ledger.application_fee_refund_pence) !== 0 &&
          asNonNegative(ledger.application_fee_refund_pence) !== refundAmount) {
        return reply(409, { error: "The saved CAD tester reimbursement amount conflicts with the actual processing fee." }, origin);
      }
    } else {
      // USD is read-only: both the tester reimbursement and the developer's
      // unused-allowance return already succeeded in the original sandbox test.
      refundAmount = asNonNegative(ledger.application_fee_refund_pence) ?? 0;
      const expectedUnusedAllowance = Math.max(0, Number(ledger.processing_fee_allowance_pence) - processingFee - fxFee - unclassifiedFee);
      if (!feeRefundId || refundAmount !== processingFee + fxFee ||
          refundAmount <= 0 || ledger.tester_reimbursement_status !== "succeeded" ||
          ledger.developer_allowance_refund_status !== "succeeded" ||
          !asString(ledger.stripe_developer_refund_id) ||
          (asNonNegative(ledger.developer_allowance_refund_pence) ?? 0) !== expectedUnusedAllowance ||
          expectedUnusedAllowance <= 0) {
        return reply(409, { error: "The existing USD tester and developer refund records are not complete. This audit is read-only and will not create new refunds." }, origin);
      }
    }

    const originalBalanceTransactionId = asId(applicationFee.balance_transaction);
    if (!originalBalanceTransactionId ||
        (ledger.platform_fee_balance_transaction_id &&
          originalBalanceTransactionId !== ledger.platform_fee_balance_transaction_id)) {
      return reply(409, { error: "The original platform ApplicationFee BalanceTransaction reference does not match the ledger." }, origin);
    }
    const originalBalanceRaw = await stripeSandboxV1Get(
      "balance_transactions/" + encodeURIComponent(originalBalanceTransactionId),
    );
    const originalBalance = verifiedBalanceTransaction(originalBalanceRaw, "application_fee");
    if (!originalBalance.id || originalBalance.id !== originalBalanceTransactionId ||
        originalBalance.amount <= 0 || originalBalance.net <= 0) {
      return reply(409, { error: "The original platform ApplicationFee BalanceTransaction is not a positive credit." }, origin);
    }

    if (isCadRefundAction && !feeRefundId) {
      const refundsResponse = await stripeSandboxV1Get(
        "application_fees/" + encodeURIComponent(applicationFeeId) + "/refunds?limit=100",
      );
      const refunds = Array.isArray(refundsResponse.data) ? refundsResponse.data.filter(isRecord) : [];
      if (refundsResponse.has_more === true) {
        return reply(409, { error: "The ApplicationFee has more refunds than can be verified in one pass. No new refund was created." }, origin);
      }
      const matching = refunds.filter(refund => {
        const metadata = isRecord(refund.metadata) ? refund.metadata : {};
        return metadata.tester_tip_sandbox_id === target.ledgerId &&
          metadata.purpose === "tester_processing_fee_reimbursement";
      });
      const unrelated = refunds.filter(refund => !matching.includes(refund));
      if (matching.length > 1 || unrelated.length > 0) {
        return reply(409, { error: "The ApplicationFee already has an unrelated or ambiguous refund. Manual review is required." }, origin);
      }
      if (matching.length === 1) feeRefundId = asString(matching[0].id);
      else if ((asNonNegative(applicationFee.amount_refunded) ?? 0) !== 0) {
        return reply(409, { error: "The ApplicationFee shows refunded value without a matching sandbox reimbursement record." }, origin);
      } else {
        const refund = await stripeSandboxV1Post(
          "application_fees/" + encodeURIComponent(applicationFeeId) + "/refunds",
          {
            amount: String(refundAmount),
            "metadata[tester_tip_sandbox_id]": target.ledgerId,
            "metadata[purpose]": "tester_processing_fee_reimbursement",
          },
          "playtested-sandbox-tester-fee-audit-" + target.ledgerId,
        );
        feeRefundId = asString(refund.id);
        if (!feeRefundId || asNonNegative(refund.amount) !== refundAmount ||
            asString(refund.currency)?.toLowerCase() !== requestedCurrency || asId(refund.fee) !== applicationFeeId) {
          throw new Error("Stripe did not confirm the exact tester reimbursement refund.");
        }
      }
      if (!feeRefundId) throw new Error("Stripe did not return the ApplicationFee refund ID.");
    }

    if (!feeRefundId) throw new Error("Stripe did not return the tester ApplicationFee refund ID.");
    const resolvedFeeRefundId = feeRefundId;
    const feeRefund = await stripeSandboxV1Get(
      "application_fees/" + encodeURIComponent(applicationFeeId) +
      "/refunds/" + encodeURIComponent(resolvedFeeRefundId),
    );
    if (asString(feeRefund.id) !== feeRefundId || asId(feeRefund.fee) !== applicationFeeId ||
        asNonNegative(feeRefund.amount) !== refundAmount ||
        asString(feeRefund.currency)?.toLowerCase() !== requestedCurrency) {
      return reply(409, { error: "The ApplicationFee refund does not match the recorded tester reimbursement." }, origin);
    }
    const refreshedApplicationFee = await stripeSandboxV1Get(
      "application_fees/" + encodeURIComponent(applicationFeeId),
    );
    if (asNonNegative(refreshedApplicationFee.amount_refunded) !== refundAmount) {
      return reply(409, {
        error: "Stripe's parent ApplicationFee refund total does not match the exact tester reimbursement. Reconciliation remains manual.",
      }, origin);
    }

    const updatePending = async () => {
      const { error } = await admin.schema("playtested_studios").from("tester_tip_sandbox_ledger")
        .update({
          stripe_application_fee_refund_id: feeRefundId,
          application_fee_refund_pence: refundAmount,
          tester_reimbursement_status: "pending",
          platform_fee_refund_status: "pending",
          processing_reconciliation_status: isCadRefundAction ? "manual_review" : ledger.processing_reconciliation_status,
          updated_at: new Date().toISOString(),
        }).eq("id", target.ledgerId);
      if (error) throw error;
    };

    const feeRefundBalanceTransactionId = asId(feeRefund.balance_transaction);
    if (!feeRefundBalanceTransactionId) {
      await updatePending();
      return reply(202, {
        sandbox: true, currency: requestedCurrency.toUpperCase(), refundStatus: "pending",
        refundId: feeRefundId,
        message: "Stripe has not yet attached the platform refund BalanceTransaction. Refresh this audit after it posts; no second refund will be created.",
      }, origin);
    }
    const refundBalanceRaw = await stripeSandboxV1Get(
      "balance_transactions/" + encodeURIComponent(feeRefundBalanceTransactionId),
    );
    const refundBalance = verifiedBalanceTransaction(refundBalanceRaw, "application_fee_refund");
    if (!refundBalance.id || refundBalance.id !== feeRefundBalanceTransactionId ||
        refundBalance.source !== feeRefundId || refundBalance.amount >= 0 || refundBalance.net >= 0) {
      return reply(409, { error: "The tester reimbursement BalanceTransaction is not a verified platform debit. Reconciliation remains manual." }, origin);
    }

    const fxRows = await getRefundFxTransactions(resolvedFeeRefundId);
    const fxTransactions = fxRows.map(row => verifiedBalanceTransaction(row, "stripe_fx_fee"));
    if (fxTransactions.some(row => !row.id || row.source !== resolvedFeeRefundId || row.net >= 0)) {
      return reply(409, { error: "A separate Stripe FX refund-fee transaction could not be matched to the tester reimbursement." }, origin);
    }

    let developerRefundVerified = false;
    let connectedDeveloperRefundBalance: ReturnType<typeof verifiedConnectedBalanceTransaction> | null = null;
    let connectedTesterNetAfterReconciliation: number | null = null;
    if (!isCadRefundAction) {
      const developerRefundId = String(ledger.stripe_developer_refund_id);
      const developerRefund = await stripeSandboxV1Get("refunds/" + encodeURIComponent(developerRefundId), accountId);
      const developerRefundMetadata = isRecord(developerRefund.metadata) ? developerRefund.metadata : {};
      if (developerRefund.livemode !== false ||
          asNonNegative(developerRefund.amount) !== Number(ledger.developer_allowance_refund_pence) ||
          asString(developerRefund.currency)?.toLowerCase() !== requestedCurrency ||
          asId(developerRefund.charge) !== chargeId ||
          asString(developerRefund.status) !== "succeeded" ||
          developerRefundMetadata.tester_tip_sandbox_id !== target.ledgerId) {
        return reply(409, { error: "The existing USD developer unused-allowance refund could not be verified. This audit will not create or replace it." }, origin);
      }
      const developerRefundBalanceId = asId(developerRefund.balance_transaction);
      if (!developerRefundBalanceId) {
        return reply(409, { error: "The existing USD developer refund has no connected BalanceTransaction reference." }, origin);
      }
      const rawDeveloperRefundBalance = await stripeSandboxV1Get(
        "balance_transactions/" + encodeURIComponent(developerRefundBalanceId), accountId,
      );
      connectedDeveloperRefundBalance = verifiedConnectedBalanceTransaction(rawDeveloperRefundBalance, "refund", requestedCurrency);
      if (connectedDeveloperRefundBalance.id !== developerRefundBalanceId ||
          connectedDeveloperRefundBalance.amount !== -Number(ledger.developer_allowance_refund_pence) ||
          connectedDeveloperRefundBalance.net >= 0) {
        return reply(409, { error: "The existing USD developer refund BalanceTransaction does not match its saved refund record." }, origin);
      }
      if (!connectedChargeBalance) throw new Error("The connected USD charge BalanceTransaction was not verified.");
      connectedTesterNetAfterReconciliation =
        connectedChargeBalance.net + refundAmount + connectedDeveloperRefundBalance.net;
      if (connectedTesterNetAfterReconciliation !== Number(ledger.tip_amount_pence)) {
        return reply(409, {
          error: "The existing USD charge, tester reimbursement and developer unused-allowance refund do not reconcile to the full tester tip.",
        }, origin);
      }
      developerRefundVerified = true;
    }

    const retainedGbp = originalBalance.currency === "gbp" && refundBalance.currency === "gbp"
      ? originalBalance.net + refundBalance.net + fxTransactions.reduce((total, row) => total + row.net, 0)
      : null;
    const marginVerified = retainedGbp !== null && retainedGbp >= MINIMUM_RETAINED_GBP_MINOR;
    const now = new Date().toISOString();
    const patch: RecordValue = {
      stripe_application_fee_id: applicationFeeId,
      stripe_application_fee_refund_id: feeRefundId,
      application_fee_refund_pence: refundAmount,
      tester_reimbursement_status: "succeeded",
      platform_fee_balance_transaction_id: originalBalance.id,
      platform_fee_settlement_currency: originalBalance.currency,
      platform_fee_settlement_amount_minor: originalBalance.amount,
      platform_fee_settlement_fee_minor: originalBalance.fee,
      platform_fee_settlement_net_minor: originalBalance.net,
      platform_fee_settlement_exchange_rate: originalBalance.exchangeRate,
      platform_fee_settlement_fee_details: originalBalance.feeDetails,
      platform_fee_net_gbp_minor: originalBalance.currency === "gbp" ? originalBalance.net : null,
      platform_fee_refund_status: "succeeded",
      platform_fee_refund_balance_transaction_id: refundBalance.id,
      platform_fee_refund_settlement_currency: refundBalance.currency,
      platform_fee_refund_amount_minor: refundBalance.amount,
      platform_fee_refund_fee_minor: refundBalance.fee,
      platform_fee_refund_net_minor: refundBalance.net,
      platform_fee_refund_exchange_rate: refundBalance.exchangeRate,
      platform_fee_refund_fee_details: refundBalance.feeDetails,
      platform_fee_refund_fx_balance_transactions: fxTransactions,
      platform_fee_retained_after_tester_refund_gbp_minor: retainedGbp,
      platform_fee_refund_verified_at: now,
      processing_reconciliation_status: marginVerified && !isCadRefundAction && developerRefundVerified
        ? "reconciled" : "manual_review",
      updated_at: now,
    };
    if (isCadRefundAction) {
      patch.developer_allowance_refund_pence = 0;
      patch.developer_allowance_refund_status = "not_required";
    } else if (connectedChargeBalance && connectedDeveloperRefundBalance &&
        connectedTesterNetAfterReconciliation !== null) {
      patch.connected_charge_balance_transaction_id = connectedChargeBalance.id;
      patch.connected_charge_balance_currency = connectedChargeBalance.currency;
      patch.connected_charge_balance_amount_minor = connectedChargeBalance.amount;
      patch.connected_charge_balance_fee_minor = connectedChargeBalance.fee;
      patch.connected_charge_balance_net_minor = connectedChargeBalance.net;
      patch.connected_charge_balance_fee_details = connectedChargeBalance.feeDetails;
      patch.connected_developer_refund_balance_transaction_id = connectedDeveloperRefundBalance.id;
      patch.connected_developer_refund_balance_currency = connectedDeveloperRefundBalance.currency;
      patch.connected_developer_refund_balance_amount_minor = connectedDeveloperRefundBalance.amount;
      patch.connected_developer_refund_balance_fee_minor = connectedDeveloperRefundBalance.fee;
      patch.connected_developer_refund_balance_net_minor = connectedDeveloperRefundBalance.net;
      patch.connected_tester_net_after_reconciliation_minor = connectedTesterNetAfterReconciliation;
    }
    const { error: saveError } = await admin.schema("playtested_studios").from("tester_tip_sandbox_ledger")
      .update(patch).eq("id", target.ledgerId);
    if (saveError) throw saveError;

    const actualCorridor = target.payoutCountry + " payout / " + actualCardCountry + "-issued card";
    const resultNote = marginVerified
      ? isCadRefundAction
        ? "This CAD sample leaves at least £1.00 after the tester reimbursement. The row remains in manual review until a genuinely Canada-issued card and the wider CAD corridor are verified."
        : "The original USD tester and developer refund legs and the actual platform GBP refund debit have been verified. This confirms the recorded US domestic sandbox sample only; live prices and production readiness remain unverified."
      : "The actual platform amount retained after the tester reimbursement is below £1.00 or could not be expressed in GBP. Do not enable this corridor.";
    return reply(200, {
      sandbox: true,
      currency: requestedCurrency.toUpperCase(),
      auditMode: target.mode,
      corridor: actualCorridor,
      refundStatus: "succeeded",
      refundId: feeRefundId,
      refundAmountMinor: refundAmount,
      refundCurrency: requestedCurrency.toUpperCase(),
      refundBalanceTransaction: {
        id: refundBalance.id, amountMinor: refundBalance.amount, feeMinor: refundBalance.fee,
        netMinor: refundBalance.net, currency: refundBalance.currency.toUpperCase(),
        exchangeRate: refundBalance.exchangeRate,
      },
      separateFxFees: fxTransactions.map(row => ({
        id: row.id, amountMinor: row.amount, feeMinor: row.fee,
        netMinor: row.net, currency: row.currency.toUpperCase(),
      })),
      originalPlatformNetGbpMinor: originalBalance.currency === "gbp" ? originalBalance.net : null,
      retainedAfterTesterRefundGbpMinor: retainedGbp,
      minimumRetainedGbpMinor: MINIMUM_RETAINED_GBP_MINOR,
      minimumMarginVerified: marginVerified,
      developerRefundVerified,
      connectedChargeNetMinor: connectedChargeBalance?.net ?? null,
      connectedDeveloperRefundNetMinor: connectedDeveloperRefundBalance?.net ?? null,
      connectedTesterNetAfterReconciliationMinor: connectedTesterNetAfterReconciliation,
      developerAllowanceRefundMinor: asNonNegative(ledger.developer_allowance_refund_pence) ?? 0,
      reconciliationStatus: patch.processing_reconciliation_status,
      note: resultNote,
    }, origin);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Sandbox refund verification failed.";
    return reply(503, { sandbox: true, error: message, noLiveStripeOperations: true }, origin);
  }
}
