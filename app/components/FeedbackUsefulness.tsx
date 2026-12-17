"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase";
import { TESTER_TIP_PAYOUT_COUNTRY_GROUPS } from "@/lib/tester-tips/supported-countries";
import { showToast } from "./ToastHost";

export type FeedbackUsefulnessValue = "useful" | "not_useful" | null;
type Usefulness = Exclude<FeedbackUsefulnessValue, null>;

type UsefulnessRow = {
  usefulness: Usefulness | null;
  marked_at: string | null;
};
type UsefulnessRequest = {
  testId: string;
  prefetched: boolean;
  initialRating: FeedbackUsefulnessValue;
  onRatingChange?: (testId: string, value: FeedbackUsefulnessValue) => void;
};
type TipStatus = { status:string; tip_amount_pence:number; paid_at:string|null };
type UsefulnessState = {
  request: UsefulnessRequest;
  value: Usefulness | null;
  loading: boolean;
  error: string;
};

const gbpFormatter = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" });
const formatGbp = (amountPence: number) => gbpFormatter.format(amountPence / 100);
const formatMinorCurrency = (amountMinor: number, currency: string) =>
  new Intl.NumberFormat(currency.toUpperCase() === "USD" ? "en-US" : currency.toUpperCase() === "CAD" ? "en-CA" : "en-GB", {
    style: "currency", currency: currency.toUpperCase(),
  }).format(amountMinor / 100);

export default function FeedbackUsefulness({ testId, onRatingChange, initialRating = null, prefetched = false }: {
  testId: string;
  onRatingChange?: (testId: string, value: FeedbackUsefulnessValue) => void;
  initialRating?: FeedbackUsefulnessValue;
  prefetched?: boolean;
}) {
  const request = useMemo(() => ({testId, prefetched, initialRating, onRatingChange}), [testId, prefetched, initialRating, onRatingChange]);
  const [feedbackState, setFeedbackState] = useState<UsefulnessState>(() => ({
    request,
    value: prefetched ? initialRating : null,
    loading: !prefetched,
    error: "",
  }));
  const matchesRequest = feedbackState.request === request;
  const value = matchesRequest ? feedbackState.value : prefetched ? initialRating : null;
  const loading = matchesRequest ? feedbackState.loading : !prefetched;
  const error = matchesRequest ? feedbackState.error : "";
  const [busy, setBusy] = useState(false);
  const [reasonOpen, setReasonOpen] = useState(false);
  const [reasonDraft, setReasonDraft] = useState("");
  const [notice, setNotice] = useState("");
  const [tipOpen, setTipOpen] = useState(false);
  const [tipAmount, setTipAmount] = useState("10.00");
  const [cardCountryEstimate, setCardCountryEstimate] = useState("GB");
  const [customTipSelected, setCustomTipSelected] = useState(false);
  const [tipQuote, setTipQuote] = useState<{tipAmountPence:number;platformFeePence:number;processingFeeAllowancePence:number|null;estimatedStripeCostPence?:number;applicationFeeAmountPence?:number;totalAmountPence:number|null;processingFeePolicy?:string;feeVerificationPending?:boolean;feeDiscoveryMode?:boolean;settlementCurrency?:string;currencyConversionRequired?:boolean;currency?:string;chargeCurrency?:string}|null>(null);
  // Show the dedicated sandbox flow only on the single preview fixture.
  // The sandbox API independently authenticates and enforces the designated
  // developer identity before returning a quote or creating any Checkout.
  const privateSandboxAllowed = testId === "899de923-42bf-4388-89bd-62d85afbed2f";
  const [privateSandboxMode, setPrivateSandboxMode] = useState(false);
  const [sandboxPayoutCountry, setSandboxPayoutCountry] = useState("GB");
  const [sandboxCardCountry, setSandboxCardCountry] = useState<"GB" | "FR" | "US" | "CA">("GB");
  const [tipQuoteBusy, setTipQuoteBusy] = useState(false);
  const [tipCheckoutBusy, setTipCheckoutBusy] = useState(false);
  const [sandboxRefundAuditBusy, setSandboxRefundAuditBusy] = useState(false);
  const [sandboxRefundAuditResult, setSandboxRefundAuditResult] = useState<{
    retainedAfterTesterRefundGbpMinor?: number;
    minimumMarginVerified?: boolean;
    refundAmountMinor?: number;
    refundCurrency?: string;
    developerRefundVerified?: boolean;
    connectedTesterNetAfterReconciliationMinor?: number;
    error?: string;
  } | null>(null);
  const [tipError, setTipError] = useState("");
  const [tipStatus,setTipStatus]=useState<TipStatus|null>(null);
  const [tipStatusLoading,setTipStatusLoading]=useState(true);
  const [tipStatusError,setTipStatusError]=useState("");
  const sandboxDisplayCurrency = sandboxPayoutCountry === "US" ? "USD" : sandboxPayoutCountry === "CA" ? "CAD" : "GBP";
  const tipDisplayCurrency = privateSandboxMode ? (tipQuote?.currency ?? sandboxDisplayCurrency) : "GBP";
  const formatTipAmount = (minor: number) => formatMinorCurrency(minor, tipDisplayCurrency);

  useEffect(() => {
    const url = new URL(window.location.href);
    const result = url.searchParams.get("tip_sandbox");
    if (result !== "success" && result !== "cancelled") return;
    showToast(
      result === "success" ? "Your tip payment was successful. Stripe is confirming the final costs." : "Your sandbox checkout was cancelled.",
      result === "success" ? "success" : "info",
    );
    url.searchParams.delete("tip_sandbox");
    window.history.replaceState(window.history.state, "", url.toString());
  }, []);

  async function refreshTipStatus(){
    const {data,error}=await createClient().rpc("get_developer_tester_tip",{p_test_id:testId});
    if(error){setTipStatusError("Tip payment status could not be checked. Refresh before trying again.");return;}
    const row=Array.isArray(data)?data[0]:null;
    setTipStatus(row&&typeof row.status==="string"?row as TipStatus:null);
    setTipStatusError("");
    if(row?.status==="paid")setTipOpen(false);
  }

  useEffect(()=>{
    let active=true;
    const load=async()=>{
      const {data,error}=await createClient().rpc("get_developer_tester_tip",{p_test_id:testId});
      if(!active)return;
      if(error){setTipStatusError("Tip payment status could not be checked. Refresh before trying again.");setTipStatusLoading(false);return;}
      const row=Array.isArray(data)?data[0]:null;
      setTipStatus(row&&typeof row.status==="string"?row as TipStatus:null);
      setTipStatusError("");setTipStatusLoading(false);
    };
    void load();
    const timer=window.setInterval(()=>{
      if(tipStatus?.status==="pending"||tipStatus?.status==="checkout_created"||tipStatus?.status==="payment_failed")void refreshTipStatus();
    },3000);
    return()=>{active=false;window.clearInterval(timer);};
  },[testId,tipStatus?.status]);

  async function loadTipQuote() {
    const parsed = Number(tipAmount);
    const pence = Math.round(parsed * 100);
    if (!Number.isFinite(parsed) || !Number.isSafeInteger(pence) || pence < 300 || pence > 3000 || Math.abs(parsed * 100 - pence) > 0.000001) {
      setTipError("Enter a tip between " + formatMinorCurrency(300, privateSandboxMode ? sandboxDisplayCurrency : "GBP") +
        " and " + formatMinorCurrency(3000, privateSandboxMode ? sandboxDisplayCurrency : "GBP") + ".");
      return;
    }
    setTipQuoteBusy(true); setTipError(""); setTipQuote(null);
    try {
      if (privateSandboxMode) {
        const { data: authData, error: authError } = await createClient().auth.getSession();
        const token = authData.session?.access_token;
        if (authError || !token) throw new Error("Your live Playtested session could not be verified. Please sign in again.");
        const response = await fetch("https://playtested-preview.onrender.com/api/tester-tips/sandbox/checkout", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
          body: JSON.stringify({ tipAmountPence: pence, quoteOnly: true, payoutCountry: sandboxPayoutCountry, cardCountry: sandboxCardCountry }),
        });
        const data = await response.json().catch(() => ({}));
        const breakdown = data?.breakdown;
        if (!response.ok || data?.sandbox !== true || !breakdown ||
            !Number.isSafeInteger(breakdown.tipAmountPence) ||
            !Number.isSafeInteger(breakdown.platformFeePence) ||
            (breakdown.processingFeeAllowancePence !== null && !Number.isSafeInteger(breakdown.processingFeeAllowancePence)) ||
            !Number.isSafeInteger(breakdown.estimatedStripeCostPence) ||
            (breakdown.totalAmountPence !== null && !Number.isSafeInteger(breakdown.totalAmountPence))) {
          throw new Error(data.error || "Unable to calculate the private sandbox quote.");
        }
        setTipQuote({
          tipAmountPence: breakdown.tipAmountPence,
          platformFeePence: breakdown.platformFeePence,
          processingFeeAllowancePence: breakdown.processingFeeAllowancePence,
          estimatedStripeCostPence: Number.isSafeInteger(breakdown.estimatedStripeCostPence) ? breakdown.estimatedStripeCostPence : undefined,
          totalAmountPence: breakdown.totalAmountPence,
          feeVerificationPending: data.feeVerificationPending === true,
          feeDiscoveryMode: data.feeDiscoveryMode === true,
          settlementCurrency: typeof breakdown.settlementCurrency === "string" ? breakdown.settlementCurrency.toUpperCase() : undefined,
          currency: typeof breakdown.currency === "string" ? breakdown.currency.toUpperCase() : "GBP",
          chargeCurrency: typeof breakdown.chargeCurrency === "string" ? breakdown.chargeCurrency.toUpperCase() : undefined,
          currencyConversionRequired: breakdown.currencyConversionRequired === true,
        });
      } else {
        const response = await fetch("/api/tester-tips/quote?tipAmountPence=" + pence + "&testId=" + encodeURIComponent(testId) + "&cardCountry=" + encodeURIComponent(cardCountryEstimate), { cache: "no-store" });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || "Unable to calculate the fee.");
        setTipQuote({ ...data, settlementCurrency: typeof data.settlementCurrency === "string" ? data.settlementCurrency.toUpperCase() : undefined, currencyConversionRequired: data.currencyConversionRequired === true });
      }
    } catch (cause) {
      setTipError(cause instanceof Error ? cause.message : "Unable to calculate the fee.");
    } finally { setTipQuoteBusy(false); }
  }

  async function startTipCheckout() {
    const recovering = tipStatus?.status === "pending" || tipStatus?.status === "checkout_created" || tipStatus?.status === "payment_failed";
    const amountPence = recovering ? tipStatus.tip_amount_pence : tipQuote?.tipAmountPence;
    if (!amountPence || tipCheckoutBusy) return;
    setTipCheckoutBusy(true); setTipError("");
    try {
      let response: Response;
      if (privateSandboxMode) {
        const { data: authData, error: authError } = await createClient().auth.getSession();
        const token = authData.session?.access_token;
        if (authError || !token) throw new Error("Your live Playtested session could not be verified. Please sign in again.");
        response = await fetch("https://playtested-preview.onrender.com/api/tester-tips/sandbox/checkout", {
          method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
          body: JSON.stringify({
            tipAmountPence: amountPence,
            payoutCountry: sandboxPayoutCountry,
            cardCountry: sandboxCardCountry,
            returnUrl: window.location.pathname + window.location.search + window.location.hash,
          }),
        });
      } else {
        response = await fetch("/api/tester-tips/checkout", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ testId, tipAmountPence: amountPence, cardCountryEstimate, returnUrl: window.location.pathname + window.location.search + window.location.hash }),
        });
      }
      const data = await response.json().catch(() => ({}));
      if (!response.ok || typeof data.url !== "string" || (privateSandboxMode && data.sandbox !== true)) throw new Error(data.error || "Unable to start checkout.");
      window.location.assign(data.url);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Unable to start checkout.";
      setTipError(message);
      if (recovering) setTipStatusError(message);
      setTipCheckoutBusy(false);
    }
  }

  async function runSandboxRefundAudit(currency: "USD" | "CAD") {
    if (!privateSandboxMode || !["US", "CA"].includes(sandboxPayoutCountry) ||
        sandboxPayoutCountry !== currency || sandboxRefundAuditBusy) return;
    setSandboxRefundAuditBusy(true);
    setSandboxRefundAuditResult(null);
    setTipError("");
    try {
      const { data: authData, error: authError } = await createClient().auth.getSession();
      const token = authData.session?.access_token;
      if (authError || !token) throw new Error("Your Playtested session could not be verified. Please sign in again.");
      const response = await fetch("https://playtested-preview.onrender.com/api/tester-tips/sandbox/platform-refund-audit", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
        body: JSON.stringify({ confirm: true, currency: currency.toLowerCase() }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || data.sandbox !== true) {
        throw new Error(typeof data.error === "string" ? data.error : "The sandbox refund audit could not be completed.");
      }
      setSandboxRefundAuditResult({
        retainedAfterTesterRefundGbpMinor: Number.isSafeInteger(data.retainedAfterTesterRefundGbpMinor)
          ? data.retainedAfterTesterRefundGbpMinor : undefined,
        minimumMarginVerified: data.minimumMarginVerified === true,
        refundAmountMinor: Number.isSafeInteger(data.refundAmountMinor) ? data.refundAmountMinor : undefined,
        refundCurrency: typeof data.refundCurrency === "string" ? data.refundCurrency : undefined,
        developerRefundVerified: data.developerRefundVerified === true,
        connectedTesterNetAfterReconciliationMinor: Number.isSafeInteger(data.connectedTesterNetAfterReconciliationMinor)
          ? data.connectedTesterNetAfterReconciliationMinor : undefined,
      });
    } catch (cause) {
      setSandboxRefundAuditResult({
        error: cause instanceof Error ? cause.message : "The sandbox refund audit could not be completed.",
      });
    } finally {
      setSandboxRefundAuditBusy(false);
    }
  }

  function updateFeedbackState(patch: Partial<UsefulnessState>) {
    setFeedbackState(previous => {
      const current = previous.request === request
        ? previous
        : {request, value:prefetched ? initialRating : null, loading:!prefetched, error:""};
      return {...current, ...patch, request};
    });
  }

  // A successful campaign-level batch prefetch completely avoids per-report calls.
  // If that RPC fails, fall back to the previous individual reader.
  useEffect(() => {
    if (request.prefetched) return;
    let active = true;
    const supabase = createClient();

    void Promise.resolve(supabase.rpc("get_test_feedback_usefulness_for_developer", { p_test_id: request.testId }))
      .then(({ data, error }) => {
        if (!active) return;
        if (error) {
          setFeedbackState({request,value:null,loading:false,error:"Feedback rating unavailable."});
          request.onRatingChange?.(request.testId, null);
        } else {
          const rows = (data ?? []) as UsefulnessRow[];
          const savedValue = rows[0]?.usefulness ?? null;
          setFeedbackState({request,value:savedValue,loading:false,error:""});
          request.onRatingChange?.(request.testId, savedValue);
        }
      })
      .catch(() => {
        if (!active) return;
        setFeedbackState({request,value:null,loading:false,error:"Feedback rating unavailable."});
        request.onRatingChange?.(request.testId, null);
      });

    return () => {
      active = false;
    };
  }, [request]);

  async function mark(next: Usefulness, explanation?: string) {
    if (loading || busy) return;
    const trimmed = explanation?.trim() ?? "";
    if (next === "not_useful" && (trimmed.length < 10 || trimmed.length > 500)) {
      updateFeedbackState({error:"Please explain why this feedback wasn't useful (10–500 characters)."});
      return;
    }
    setBusy(true);
    updateFeedbackState({error:""});
    setNotice("");
    try {
      const {data, error: failure} = await createClient().rpc("mark_test_feedback_usefulness", {
        p_test_id: testId, p_usefulness: next, p_reason: next === "not_useful" ? trimmed : null
      });
      if (failure) {
        updateFeedbackState({error:failure.message || "Could not save feedback rating."});
        showToast("Could not save feedback rating", "error");
        return;
      }
      const confirmedValue = (data as Usefulness | null) ?? next;
      updateFeedbackState({value:confirmedValue,error:""});
      onRatingChange?.(testId, confirmedValue);
      setReasonOpen(false);
      setReasonDraft("");
      setNotice(next === "not_useful" ? "Saved. Your explanation was sent privately to administrators." : "Feedback marked as useful.");
      showToast(next === "useful" ? "Feedback marked as useful" : "Feedback marked as not useful");
    } catch {
      updateFeedbackState({error:"Could not save feedback rating. Please try again."});
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-4 border-t border-white/10 pt-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-zinc-200">
            Was this feedback useful?
          </p>
          <p className="mt-1 text-xs leading-5 text-zinc-500">
            You earn +10 Developer XP once per accepted feedback review. Useful also awards the tester +5 XP once; Not useful awards no tester XP. Rating changes never repeat either reward.
          </p>
        </div>

        {tipStatus?.paid_at ? (
          <div className="rounded-lg border border-[#77f29b]/25 bg-[#77f29b]/[0.045] px-3 py-2 text-xs font-semibold text-[#aef8c2]" role="status">
            <span className="inline-flex items-center gap-2"><span aria-hidden="true">✓</span> Tipped {formatGbp(tipStatus.tip_amount_pence)}</span>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2" aria-label="Feedback usefulness">
            <button
              type="button"
              disabled={loading || busy || tipStatusLoading || Boolean(tipStatusError)}
              aria-pressed={value === "useful"}
              onClick={() => void mark("useful")}
              className={`rounded-lg border px-3 py-2 text-xs font-semibold transition disabled:cursor-wait disabled:opacity-60 ${
                value === "useful"
                  ? "border-[#77f29b]/55 bg-[#77f29b]/12 text-[#aef8c2]"
                  : "border-white/15 text-zinc-300 hover:border-[#77f29b]/35 hover:text-white"
              }`}
            >
              Useful
            </button>
            <button
              type="button"
              disabled={loading || busy || tipStatusLoading || Boolean(tipStatusError)}
              aria-pressed={value === "not_useful"}
              onClick={() => { updateFeedbackState({error:""}); setNotice(""); setReasonOpen(true); }}
              className={`rounded-lg border px-3 py-2 text-xs font-semibold transition disabled:cursor-wait disabled:opacity-60 ${
                value === "not_useful"
                  ? "border-amber-300/45 bg-amber-300/[0.08] text-amber-100"
                  : "border-white/15 text-zinc-300 hover:border-white/30 hover:text-white"
              }`}
            >
              Not useful
            </button>
          </div>
        )}
      </div>

      {reasonOpen && !loading && !tipStatus?.paid_at && (
        <form onSubmit={(event) => {event.preventDefault();void mark("not_useful", reasonDraft);}}
          className="mt-3 min-w-0 space-y-3 rounded-lg border border-amber-300/25 bg-amber-300/[0.035] p-3 sm:p-4">
          <label htmlFor={"feedback-reason-" + testId} className="block text-sm font-semibold leading-6 text-amber-100">
            Can you explain why this wasn&apos;t useful feedback?
          </label>
          <textarea
            id={"feedback-reason-" + testId} required minLength={10} maxLength={500} rows={3}
            value={reasonDraft}
            onChange={(event) => {setReasonDraft(event.target.value);updateFeedbackState({error:""});}}
            placeholder="For example, the feedback didn't address the testing objectives or provide enough detail to act on."
            aria-describedby={"feedback-reason-counter-" + testId}
            className="block w-full min-w-0 resize-y rounded-lg border border-white/20 bg-[#0d120f] p-3 text-sm leading-6 text-zinc-100 outline-none placeholder:text-zinc-500 focus:border-amber-300/70 focus:ring-1 focus:ring-amber-300/35"
          />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p id={"feedback-reason-counter-" + testId} className="text-xs text-zinc-400">10–500 characters required · {reasonDraft.length}/500</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={busy} onClick={() => {setReasonOpen(false);setReasonDraft("");updateFeedbackState({error:""});}} className="rounded-lg border border-white/20 px-3 py-2 text-xs font-semibold text-zinc-200 hover:border-white/40">Cancel</button>
              <button type="submit" disabled={busy || reasonDraft.trim().length < 10 || reasonDraft.trim().length > 500} className="rounded-lg border border-[#77f29b]/35 bg-[#77f29b] px-3 py-2 text-xs font-bold text-[#07120b] disabled:cursor-not-allowed disabled:opacity-40">Submit feedback</button>
            </div>
          </div>
        </form>
      )}
      {value === "useful" && !loading && (
        tipStatusLoading ? <p className="mt-4 text-xs text-zinc-400">Checking tip history...</p> :
        tipStatusError ? <p role="alert" className="mt-4 text-xs text-amber-200">{tipStatusError}</p> :
        tipStatus?.paid_at ? (
          <div className="mt-4 rounded-lg border border-[#77f29b]/25 bg-[#77f29b]/[0.045] p-4">
            <p className="text-base font-bold text-[#aef8c2]">{formatGbp(tipStatus.tip_amount_pence)} Tip sent!</p>
            <p className="mt-2 text-sm leading-6 text-zinc-200">Thank you for recognising this tester&apos;s contribution.</p>
            <p className="mt-1 text-sm leading-6 text-zinc-400">Your support rewards useful feedback, helps great testers stay engaged and makes the Playtested community stronger.</p>
            <p className="mt-2 text-xs text-zinc-500">Payment completed{tipStatus.paid_at ? " · " + new Date(tipStatus.paid_at).toLocaleString() : ""}.{tipStatus.status === "refunded" ? " This tip was later refunded." : tipStatus.status === "partially_refunded" ? " This tip was partially refunded." : tipStatus.status === "disputed" ? " This payment is under dispute." : ""}</p>
          </div>
        ) : tipStatus?.status === "pending" || tipStatus?.status === "checkout_created" || tipStatus?.status === "payment_failed" ? (
          <div className="mt-4 rounded-lg border border-amber-300/20 bg-amber-300/[0.035] p-3">
            <p className="text-sm font-semibold text-amber-100">{tipStatus.status === "payment_failed" ? "Tip payment needs resolution" : "Tip payment processing"}</p>
            <p className="mt-1 text-xs leading-5 text-zinc-400">{tipStatus.status === "payment_failed" ? "Stripe reported a failed payment, but the checkout may still be open. We're checking its final status; another tip cannot be started yet." : "We're confirming the payment with Stripe. Another tip cannot be started for this feedback while it is being checked."}</p>
            <button type="button" onClick={()=>void refreshTipStatus()} className="mt-2 text-xs font-semibold text-[#aef8c2]">Check payment status</button>
            <button type="button" disabled={tipCheckoutBusy} onClick={()=>void startTipCheckout()} className="ml-4 mt-2 text-xs font-semibold text-[#aef8c2] disabled:opacity-50">Resume secure checkout</button>
          </div>
        ) : (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#77f29b]/15 bg-[#77f29b]/[0.025] p-3">
            <div>
              <p className="text-sm font-semibold text-zinc-200">Keep great testers coming back</p>
              <p className="mt-1 text-xs leading-5 text-zinc-400">Recognising useful feedback helps great testers stay engaged and keeps the Playtested community active.</p>
              <p className="mt-1 text-xs leading-5 text-zinc-500">Completely optional. Your tester stays anonymous and receives the full tip.</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => { setPrivateSandboxMode(privateSandboxAllowed); setTipAmount("10.00"); setCustomTipSelected(false); setTipOpen(true); setTipQuote(null); setTipError(""); }}
                className="rounded-lg border border-[#77f29b]/30 bg-[#77f29b]/10 px-3 py-2 text-xs font-semibold text-[#aef8c2] transition hover:bg-[#77f29b]/15">
                Send a tip
              </button>
            </div>
          </div>
        )
      )}

      {tipOpen && !tipStatusLoading && !tipStatusError && !tipStatus?.paid_at && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/75 p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !tipCheckoutBusy) setTipOpen(false); }}>
          <section role="dialog" aria-modal="true" aria-labelledby={"tip-dialog-title-" + testId} className="max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto rounded-2xl border border-[#77f29b]/25 bg-[#0d110f] p-5 shadow-2xl sm:p-6">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 id={"tip-dialog-title-" + testId} className="text-lg font-bold text-white">Recognise great feedback</h3>
                <p className="mt-1 text-sm leading-5 text-zinc-300">Good testers put time and effort into helping you improve your game. A tip is a simple way to thank them and encourage great testers to keep supporting indie developers on Playtested.</p>
              </div>
              <button type="button" onClick={() => setTipOpen(false)} disabled={tipCheckoutBusy} aria-label="Close tip dialog" title="Close" className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/10 text-zinc-400 transition hover:border-white/20 hover:bg-white/5 hover:text-white disabled:cursor-not-allowed disabled:opacity-50">
                <svg aria-hidden="true" viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                  <path d="m5 5 10 10M15 5 5 15" />
                </svg>
              </button>
            </div>
            {privateSandboxMode && (
              <div className="mt-5">
                <label htmlFor={"sandbox-payout-country-" + testId} className="block text-xs font-semibold text-zinc-300">
                  Tester&apos;s Stripe payout account country
                </label>
                <select
                  id={"sandbox-payout-country-" + testId}
                  value={sandboxPayoutCountry}
                  onChange={(event) => {
                    setSandboxPayoutCountry(event.target.value);
                    setTipQuote(null);
                    setTipError("");
                  }}
                  disabled={tipQuoteBusy || tipCheckoutBusy}
                  className="mt-2 w-full rounded-lg border border-white/15 bg-[#090b0a] px-3 py-3 text-sm text-white"
                >
                  {TESTER_TIP_PAYOUT_COUNTRY_GROUPS.map(group => (
                    <optgroup key={group.label} label={group.label}>
                      {group.countries.map(([code, name]) => (
                        <option key={code} value={code}>{name}</option>
                      ))}
                    </optgroup>
                  ))}
                </select>
                <p className="mt-1 text-xs leading-5 text-zinc-500">
                  Choose the tester&apos;s actual Stripe connected-account country here. Card issuing region is selected separately below.
                </p>
                <div className="mt-4">
                <label htmlFor={"sandbox-card-country-" + testId} className="block text-xs font-semibold text-zinc-300">
                  Country or region where your payment card was issued
                </label>
                <select
                  id={"sandbox-card-country-" + testId}
                  value={sandboxCardCountry}
                  onChange={(event) => {
                    setSandboxCardCountry(event.target.value as "GB" | "FR" | "US" | "CA");
                    setTipQuote(null);
                    setTipError("");
                  }}
                  disabled={tipQuoteBusy || tipCheckoutBusy}
                  className="mt-2 w-full rounded-lg border border-white/15 bg-[#090b0a] px-3 py-3 text-sm text-white"
                >
                  <option value="GB">United Kingdom</option>
                  <option value="FR">EEA / Europe</option>
                  <option value="US">United States</option>
                  <option value="CA">Canada</option>
                </select>
                <p className="mt-1 text-xs leading-5 text-zinc-500">
                  {sandboxCardCountry === "GB"
                    ? "UK card rates vary: standard cards are 1.5% + 20p and premium cards are 2.8% + 20p. This estimate uses the higher premium rate; any unused amount is returned after payment."
                    : "This estimates the selected region. Stripe confirms the actual card country and fee after payment."}
                </p>

                </div>
              </div>
            )}
            {!privateSandboxMode && (
              <div className="mt-4">
                <label htmlFor={"tip-card-country-" + testId} className="block text-xs font-semibold text-zinc-300">
                  Country or region where your payment card was issued
                </label>
                <select
                  id={"tip-card-country-" + testId}
                  value={cardCountryEstimate}
                  onChange={(event) => { setCardCountryEstimate(event.target.value); setTipQuote(null); setTipError(""); }}
                  disabled={tipCheckoutBusy}
                  className="mt-2 h-11 w-full rounded-lg border border-white/15 bg-[#090b0a] px-3 text-sm text-white outline-none focus:border-[#77f29b] disabled:opacity-50"
                >
                  <option value="GB">United Kingdom</option>
                  <option value="FR">EEA / Europe</option>
                  <option value="US">United States</option>
                  <option value="CA">Canada</option>
                </select>
                <p className="mt-1 text-xs leading-5 text-zinc-500">{cardCountryEstimate === "GB"
                  ? "UK card rates vary: standard cards are 1.5% + 20p and premium cards are 2.8% + 20p. This estimate uses the higher premium rate; any unused amount is returned after payment."
                  : "This estimates the selected region. Stripe confirms the actual card country and fee after payment."}</p>
              </div>
            )}
            <p className="mt-5 text-xs font-semibold text-zinc-300">Choose a tip amount</p>
            <div className="mt-2 grid grid-cols-4 gap-2">
              {[5, 10, 15].map((amount) => (
                <button key={amount} type="button" aria-pressed={!customTipSelected && Number(tipAmount) === amount}
                  onClick={() => { setTipAmount(amount.toFixed(2)); setCustomTipSelected(false); setTipQuote(null); setTipError(""); }}
                  className={"rounded-lg border px-2 py-3 text-sm font-semibold transition " + (!customTipSelected && Number(tipAmount) === amount ? "border-[#77f29b] bg-[#77f29b]/10 text-[#aef8c2]" : "border-white/15 text-zinc-300 hover:border-[#77f29b]/50")}>
                  {formatMinorCurrency(amount * 100, privateSandboxMode ? sandboxDisplayCurrency : "GBP").replace(/\.00$/, "")}
                </button>
              ))}
              <button type="button" aria-pressed={customTipSelected}
                onClick={() => { setCustomTipSelected(true); setTipQuote(null); setTipError(""); }}
                className={"rounded-lg border px-2 py-3 text-xs font-semibold transition " + (customTipSelected ? "border-[#77f29b] bg-[#77f29b]/10 text-[#aef8c2]" : "border-white/15 text-zinc-300 hover:border-[#77f29b]/50")}>
                Custom tip
              </button>
            </div>
            {customTipSelected && (
              <>
                <label className="mt-3 block text-xs font-semibold text-zinc-300" htmlFor={"tip-amount-" + testId}>Custom amount ({formatMinorCurrency(300, privateSandboxMode ? sandboxDisplayCurrency : "GBP")}–{formatMinorCurrency(3000, privateSandboxMode ? sandboxDisplayCurrency : "GBP")})</label>
                <div className="mt-2 flex h-11 min-w-0 items-center gap-2 rounded-lg border border-white/15 bg-[#090b0a] px-3 transition focus-within:border-[#77f29b] focus-within:ring-1 focus-within:ring-[#77f29b]/30">
                  <span aria-hidden="true" className="shrink-0 text-sm tabular-nums text-zinc-400">{privateSandboxMode && (sandboxDisplayCurrency === "USD" || sandboxDisplayCurrency === "CAD") ? "$" : "\u00A3"}</span>
                  <input id={"tip-amount-" + testId} type="number" min="3" max="30" step="0.01" value={tipAmount}
                    onChange={(event) => { setTipAmount(event.target.value); setTipQuote(null); setTipError(""); }}
                    className="h-full min-w-0 flex-1 bg-transparent text-right text-sm tabular-nums text-white outline-none" />
                </div>
              </>
            )}
            <button type="button" onClick={() => void loadTipQuote()} disabled={tipQuoteBusy || tipCheckoutBusy}
              className="mt-3 w-full rounded-lg border border-white/15 px-4 py-2.5 text-sm font-semibold text-zinc-200 hover:bg-white/5 disabled:opacity-50">
              {tipQuoteBusy ? "Calculating..." : "Calculate total"}
            </button>
            {tipQuote && (
              <div className="mt-4 space-y-2 rounded-lg border border-white/10 bg-[#090b0a] p-4 text-sm">
                <div className="flex justify-between gap-3 text-zinc-300"><span>{privateSandboxMode && tipQuote.feeDiscoveryMode ? "Target tester tip" : "Tester receives"}</span><span className="shrink-0 tabular-nums">{formatTipAmount(tipQuote.tipAmountPence)}</span></div>
                <div className="flex justify-between gap-3 text-zinc-300"><span>Estimated Stripe costs</span><span className="shrink-0 tabular-nums">{tipQuote.estimatedStripeCostPence == null ? "Awaiting estimate" : formatTipAmount(tipQuote.estimatedStripeCostPence)}</span></div>
                <div className="flex justify-between gap-3 text-zinc-300"><span>Playtested fee</span><span className="shrink-0 tabular-nums">{formatTipAmount(tipQuote.platformFeePence)}</span></div>
                {tipQuote.settlementCurrency && <div className="text-xs text-zinc-500">Sandbox charge: {tipQuote.currency ?? "GBP"}. Tester account settles in {tipQuote.settlementCurrency}{tipQuote.currencyConversionRequired ? " (currency conversion required)" : " (no settlement conversion expected)"}.</div>}
                {privateSandboxMode && tipQuote.currencyConversionRequired && (
                  <p role="alert" className="rounded-md border border-amber-500/30 bg-amber-500/5 p-3 text-xs leading-5 text-amber-200">
                    Sandbox payment blocked: this tester account settles in {tipQuote.settlementCurrency}, but the sandbox charge uses {tipQuote.currency ?? "GBP"}. The cross-currency Stripe fee and matching tester/developer refunds are not yet verified end to end. No payment will be started.
                  </p>
                )}
                <div className="flex justify-between gap-3 border-t border-white/10 pt-2 font-bold text-white"><span>Total you pay</span><span className="shrink-0 tabular-nums">{tipQuote.totalAmountPence == null ? "Awaiting verification" : formatTipAmount(tipQuote.totalAmountPence)}</span></div>
                <p className="border-t border-white/10 pt-2 text-xs leading-5 text-zinc-400">You pay the tester tip, the Playtested fee and the estimated Stripe costs. We use the Stripe-reported fee after payment to reimburse the tester so they receive the full tip. Any unused Stripe estimate is returned to you. Playtested covers any shortfall.</p>
              </div>
            )}
            {tipError && <p role="alert" className="mt-3 text-xs text-red-300">{tipError}</p>}
            {privateSandboxMode && (sandboxPayoutCountry === "CA" || sandboxPayoutCountry === "US") && (
              <div className="mt-5 space-y-2 rounded-lg border border-amber-400/20 bg-amber-400/[0.04] p-4">
                <p className="text-sm font-semibold text-amber-100">
                  {sandboxPayoutCountry === "CA" ? "Canadian sandbox refund verification" : "US sandbox settlement audit"}
                </p>
                <p className="text-xs leading-5 text-zinc-400">
                  {sandboxPayoutCountry === "CA"
                    ? "Creates the recorded tester reimbursement in Stripe test mode, then reads the actual GBP platform debit and any separate Stripe FX fees. It does not issue a developer refund or affect live payments."
                    : "Read-only audit of the already-completed US tester reimbursement and developer allowance return. It retrieves their actual platform GBP fee/refund BalanceTransactions and does not create any new refund."}
                </p>
                <button type="button" onClick={() => void runSandboxRefundAudit(sandboxPayoutCountry === "US" ? "USD" : "CAD")}
                  disabled={sandboxRefundAuditBusy}
                  className="w-full rounded-lg border border-amber-300/30 px-4 py-2.5 text-sm font-semibold text-amber-100 hover:bg-amber-300/10 disabled:opacity-50">
                  {sandboxRefundAuditBusy
                    ? "Verifying Stripe records..."
                    : sandboxPayoutCountry === "CA" ? "Verify Canadian sandbox refund" : "Audit existing US sandbox refunds"}
                </button>
                {sandboxRefundAuditResult?.error && <p role="alert" className="text-xs text-red-300">{sandboxRefundAuditResult.error}</p>}
                {sandboxRefundAuditResult && !sandboxRefundAuditResult.error && (
                  <p role="status" className="text-xs leading-5 text-zinc-300">
                    Verified {formatMinorCurrency(sandboxRefundAuditResult.refundAmountMinor ?? 0, sandboxRefundAuditResult.refundCurrency ?? (sandboxPayoutCountry === "CA" ? "CAD" : "USD"))} tester reimbursement. Actual platform amount retained after the refund: {formatMinorCurrency(sandboxRefundAuditResult.retainedAfterTesterRefundGbpMinor ?? 0, "GBP")}. {sandboxRefundAuditResult.minimumMarginVerified ? "The £1.00 minimum is verified for this transaction." : "The £1.00 minimum was not met. Keep this corridor blocked."} {sandboxRefundAuditResult.connectedTesterNetAfterReconciliationMinor !== undefined
                      ? "Connected account net after all refunds: " + formatMinorCurrency(sandboxRefundAuditResult.connectedTesterNetAfterReconciliationMinor, sandboxPayoutCountry === "US" ? "USD" : "CAD") + "."
                      : ""}
                    {sandboxRefundAuditResult.developerRefundVerified ? "The developer unused-allowance refund was also verified." : "No developer refund was issued by this audit."}
                  </p>
                )}
              </div>
            )}
            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button type="button" onClick={() => setTipOpen(false)} disabled={tipCheckoutBusy} className="rounded-lg border border-white/15 px-4 py-2.5 text-sm font-semibold text-zinc-300 hover:bg-white/5 disabled:opacity-50">Cancel</button>
              <button type="button" onClick={() => void startTipCheckout()} disabled={!tipQuote || (privateSandboxMode && Boolean(tipQuote.feeVerificationPending) && tipQuote.feeDiscoveryMode !== true) || (privateSandboxMode && tipQuote.currencyConversionRequired === true) || tipCheckoutBusy}
                className="rounded-lg bg-[#77f29b] px-4 py-2.5 text-sm font-bold text-[#071009] hover:bg-[#8af6a8] disabled:cursor-not-allowed disabled:opacity-40">
                {tipCheckoutBusy ? "Opening checkout..." : privateSandboxMode && tipQuote?.currencyConversionRequired ? "Cross-currency test blocked" : "Continue to secure checkout"}
              </button>
            </div>
          </section>
        </div>
      )}
      {error && <p role="alert" className="mt-2 text-xs text-red-200">{error}</p>}
      {notice && <p role="status" className="mt-2 text-xs text-emerald-200">{notice}</p>}
    </div>
  );
}
