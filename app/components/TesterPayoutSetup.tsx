"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase";
import { TESTER_TIP_PAYOUT_COUNTRY_GROUPS } from "@/lib/tester-tips/supported-countries";

export default function TesterPayoutSetup() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState<"checking" | "not_connected" | "pending" | "active" | "unavailable">("checking");
  const [tipTotals, setTipTotals] = useState<{ total: number; count: number } | null>(null);
  const [payoutCountry, setPayoutCountry] = useState("GB");
  const [accountCountry, setAccountCountry] = useState<string | null>(null);
  const [hasLegacyExpressAccount, setHasLegacyExpressAccount] = useState(false);
  const [sandboxPayoutCountry, setSandboxPayoutCountry] = useState("US");
  const [sandboxTester, setSandboxTester] = useState(false);
  const [sandboxBusy, setSandboxBusy] = useState(false);
  const [sandboxError, setSandboxError] = useState("");
  const [sandboxStatus, setSandboxStatus] = useState<"checking" | "not_connected" | "active" | "pending" | "unavailable">("checking");
  const [sandboxRequirements, setSandboxRequirements] = useState<number | null>(null);
  const payoutCountries: Array<[string, string]> = TESTER_TIP_PAYOUT_COUNTRY_GROUPS.flatMap(group =>
    group.countries.map(([code, name]) => [code, name] as [string, string])
  );

  // This component is deployed on the isolated preview branch. Show the
  // sandbox controls there; the server endpoint independently enforces the
  // designated tester ID and validates the signed-in Supabase token.
  useEffect(() => {
    let mounted = true;
    void createClient().auth.getUser().then(({ data }) => {
      if (mounted) setSandboxTester(data.user?.id === "a4c98044-61ea-4999-a3cf-1d029a05bb32");
    }).catch(() => {
      if (mounted) setSandboxTester(false);
    });
    return () => { mounted = false; };
  }, []);

  useEffect(() => {
    let mounted = true;
    let checkingSandbox = false;
    async function refreshSandboxStatus() {
      if (checkingSandbox) return;
      checkingSandbox = true;
      try {
        setSandboxStatus("checking");
        const { data: { session } } = await createClient().auth.getSession();
        if (!session?.access_token || session.user.id !== "a4c98044-61ea-4999-a3cf-1d029a05bb32") {
          if (mounted) setSandboxTester(false);
          return;
        }
        setSandboxTester(true);
        const response = await fetch("https://playtested-preview.onrender.com/api/tester-tips/sandbox/status", {
          method: "POST",
          headers: { "Authorization": "Bearer " + session.access_token, "Content-Type": "application/json" },
          body: JSON.stringify({ country: sandboxPayoutCountry }),
          cache: "no-store",
        });
        const data = await response.json().catch(() => ({}));
        if (!mounted) return;
        if (!response.ok) {
          setSandboxStatus(response.status === 404 ? "not_connected" : "unavailable");
          return;
        }
        setSandboxStatus(data.accountReady === true ? "active" : "pending");
        setSandboxRequirements(Number.isSafeInteger(data.outstandingRequirementCount) ? data.outstandingRequirementCount : null);
        if (data.accountReady === true) {
          setSandboxError("");
        } else if (data.stripePricingModelReady !== true) {
          setSandboxError("The account does not yet confirm Stripe-managed fee collection, Stripe-covered losses and the full Stripe dashboard. Sandbox checkout is blocked.");
        } else if (data.countryMatches !== true) {
          setSandboxError("The connected Stripe account country does not match the selected sandbox country.");
        } else if (Number.isSafeInteger(data.outstandingRequirementCount) && data.outstandingRequirementCount > 0) {
          setSandboxError("Stripe still has " + data.outstandingRequirementCount + " user-action requirement(s) outstanding. Continue the hosted onboarding to complete them.");
        } else if (data.cardPaymentsActive !== true) {
          setSandboxError("Stripe has not activated card payments for this account yet. Check the hosted onboarding and Stripe verification status.");
        } else {
          setSandboxError("Stripe has not confirmed account readiness. Country, capability and pricing checks must all pass before checkout is enabled.");
        }
      } catch {
        if (mounted) setSandboxStatus("unavailable");
      } finally {
        checkingSandbox = false;
      }
    }
    void refreshSandboxStatus();
    const handleFocus = () => { void refreshSandboxStatus(); };
    const handleVisibility = () => { if (document.visibilityState === "visible") void refreshSandboxStatus(); };
    window.addEventListener("focus", handleFocus);
    window.addEventListener("pageshow", handleFocus);
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      mounted = false;
      window.removeEventListener("focus", handleFocus);
      window.removeEventListener("pageshow", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [sandboxPayoutCountry]);

  useEffect(() => {
    let mounted = true;
    void createClient().rpc("get_my_tester_tip_totals").then(({ data, error }) => {
      if (!mounted || error) return;
      const row = Array.isArray(data) ? data[0] : null;
      if (!row) return;
      const total = Number(row.total_tip_amount_pence);
      const count = Number(row.tip_count);
      if (Number.isSafeInteger(total) && total >= 0 && Number.isSafeInteger(count) && count >= 0) {
        setTipTotals({ total, count });
      }
    });
    return () => { mounted = false; };
  }, []);

  useEffect(() => {
    if (window.location.hash !== "#tester-payouts") return;

    window.requestAnimationFrame(() => {
      document.getElementById("tester-payouts")?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    });
  }, []);

  useEffect(() => {
    let mounted = true;
    let checking = false;

    async function refreshStatus() {
      if (checking) return;
      checking = true;
      try {
        const response = await fetch("/api/tester-tips/connect/status", { cache: "no-store" });
        const data = await response.json().catch(() => ({}));
        if (!mounted) return;
        if (!response.ok) { setStatus("unavailable"); return; }
        if (!data.connected) {
          setAccountCountry(null);
          setHasLegacyExpressAccount(data.hasLegacyExpressAccount === true);
          setStatus("not_connected");
          return;
        }
        setHasLegacyExpressAccount(false);
        if (typeof data.country === "string") { setAccountCountry(data.country); setPayoutCountry(data.country); }
        setStatus(data.ready === true ? "active" : "pending");
      } catch {
        if (mounted) setStatus("unavailable");
      } finally {
        checking = false;
      }
    }

    void refreshStatus();
    const handleFocus = () => { void refreshStatus(); };
    const handleVisibility = () => {
      if (document.visibilityState === "visible") void refreshStatus();
    };
    window.addEventListener("focus", handleFocus);
    window.addEventListener("pageshow", handleFocus);
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      mounted = false;
      window.removeEventListener("focus", handleFocus);
      window.removeEventListener("pageshow", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, []);

  async function startSetup() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/tester-tips/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ country: payoutCountry }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || typeof data.url !== "string") {
        throw new Error(typeof data.error === "string" ? data.error : "Unable to start payout setup.");
      }
      window.location.assign(data.url);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to start payout setup.");
      setBusy(false);
    }
  }

  async function startSandboxSetup() {
    if (sandboxBusy) return;
    setSandboxBusy(true); setSandboxError("");
    try {
      const { data: { session } } = await createClient().auth.getSession();
      if (!session?.access_token) throw new Error("Please sign in again before starting sandbox payout setup.");
      const response = await fetch("https://playtested-preview.onrender.com/api/tester-tips/sandbox/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": "Bearer " + session.access_token },
        body: JSON.stringify({ country: sandboxPayoutCountry }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || typeof data.url !== "string") throw new Error(data.error || "Unable to start sandbox payout setup.");
      window.location.assign(data.url);
    } catch (cause) {
      setSandboxError(cause instanceof Error ? cause.message : "Unable to start sandbox payout setup.");
      setSandboxBusy(false);
    }
  }

  async function openStripeDashboard() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/tester-tips/connect/dashboard", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || typeof data.url !== "string") {
        throw new Error(typeof data.error === "string" ? data.error : "Unable to open your Stripe dashboard.");
      }
      window.location.assign(data.url);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to open your Stripe dashboard.");
      setBusy(false);
    }
  }

  return (
    <section id="tester-payouts" className="mt-8 scroll-mt-8 rounded-2xl border border-[#77f29b]/20 bg-[#0d110f] p-5 sm:p-7">
      <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#77f29b]">Tester rewards</p>
      <h2 className="mt-2 text-lg font-semibold text-white">Set up tip payouts</h2>
      {tipTotals && <div className="mt-4 rounded-lg border border-[#77f29b]/20 bg-[#77f29b]/[0.04] p-4"><p className="text-xs font-medium text-zinc-400">Playtested tips received</p><p className="mt-1 text-2xl font-bold text-[#aef8c2]">{new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" }).format(tipTotals.total / 100)}</p><p className="mt-1 text-xs text-zinc-500">{tipTotals.count} {tipTotals.count === 1 ? "paid tip" : "paid tips"} through Playtested. This is separate from your overall Stripe balance and payout schedule.</p></div>}
      <p className="mt-2 max-w-2xl text-sm leading-6 text-zinc-400">
        Connect a Stripe account to receive tips from developers when they find your accepted feedback particularly useful. Stripe securely collects your identity and bank details. Your personal details are not shown to the developer.
      </p>
      {hasLegacyExpressAccount && status === "not_connected" && (
        <div className="mt-4 rounded-lg border border-amber-300/25 bg-amber-300/[0.06] p-4">
          <p className="text-sm font-semibold text-amber-100">A new Stripe setup is required</p>
          <p className="mt-2 text-sm leading-6 text-zinc-300">
            Your existing Stripe Express account cannot be converted in place. To receive new Playtested tips, create a new Stripe account using the secure setup below. Your existing Express account and historical Playtested tip records are not deleted.
          </p>
        </div>
      )}
      <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="w-full max-w-xs">
          <label htmlFor="tester-payout-country" className="mb-2 block text-xs font-medium text-zinc-400">Payout country</label>
          {status === "not_connected" || status === "checking" ? (
            <select id="tester-payout-country" value={payoutCountry} onChange={event => setPayoutCountry(event.target.value)}
              disabled={busy || status === "checking"}
              className="w-full rounded-lg border border-white/10 bg-[#090b0a] px-3 py-3 text-sm text-white disabled:opacity-60">
              {TESTER_TIP_PAYOUT_COUNTRY_GROUPS.map(group => (
                <optgroup key={group.label} label={group.label}>
                  {group.countries.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
                </optgroup>
              ))}
            </select>
          ) : (
            <p className="rounded-lg border border-white/10 bg-[#090b0a] px-3 py-3 text-sm text-white">
              {payoutCountries.find(([code]) => code === (accountCountry ?? payoutCountry))?.[1] ?? accountCountry ?? "Stripe account country"}
            </p>
          )}
        </div>
        <button type="button" onClick={() => void (status === "active" ? openStripeDashboard() : startSetup())} disabled={busy || status === "checking"}
          className="rounded-lg bg-[#77f29b] px-5 py-3 text-sm font-bold text-[#071009] transition hover:bg-[#8af6a8] disabled:cursor-wait disabled:opacity-50">
          {busy ? "Opening Stripe..." : status === "checking" ? "Checking Stripe..." : status === "pending" ? "Continue Stripe setup" : status === "active" ? "Manage Stripe Account" : "Set up Stripe payouts"}
        </button>
      </div>
      {sandboxTester && (
        <div className="mt-6 rounded-xl border border-amber-300/30 bg-amber-300/[0.035] p-4">
          <p className="text-xs font-bold uppercase tracking-wide text-amber-200">Private Stripe sandbox setup</p>
          <p className="mt-1 text-xs leading-5 text-zinc-300">For this Tip Tester account only. Choose a country to create a separate Stripe test-mode account. This does not change your normal payout connection or production Stripe account.</p>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end">
            <div className="w-full max-w-xs">
              <label htmlFor="sandbox-payout-country" className="mb-1 block text-xs font-medium text-zinc-400">Sandbox payout country</label>
              <select id="sandbox-payout-country" value={sandboxPayoutCountry}
                onChange={event => setSandboxPayoutCountry(event.target.value)}
                disabled={sandboxBusy}
                className="w-full rounded-lg border border-white/10 bg-[#090b0a] px-3 py-2.5 text-sm text-white disabled:opacity-60">
                {TESTER_TIP_PAYOUT_COUNTRY_GROUPS.map(group => (
                <optgroup key={group.label} label={group.label}>
                  {group.countries.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
                </optgroup>
              ))}
              </select>
            </div>
            <button type="button" onClick={() => void startSandboxSetup()} disabled={sandboxBusy}
              className="rounded-lg border border-amber-200/40 px-4 py-2.5 text-xs font-semibold text-amber-100 disabled:opacity-50">
              {sandboxBusy ? "Opening sandbox onboarding..." : "Set up sandbox Stripe account"}
            </button>
          </div>
          <p role="status" className="mt-2 text-xs text-amber-100">
            {sandboxStatus === "checking" ? "Checking the selected country\u2019s Stripe test account directly..." :
              sandboxStatus === "active" ? "Stripe confirms card payments and payouts are active, with Stripe-managed fees and Stripe-covered losses. Sandbox checkout is ready." :
              sandboxStatus === "not_connected" ? "No sandbox account has been created for this country yet. Choose Set up sandbox Stripe account to begin." :
              sandboxStatus === "pending" ? "Stripe account setup or required pricing responsibilities are not yet verified for this country." :
              "Unable to verify the Stripe test account at the moment."}
            {sandboxRequirements !== null && sandboxRequirements > 0 ? " Outstanding Stripe requirements: " + sandboxRequirements + "." : ""}
          </p>
          {sandboxError && <p role="alert" className="mt-1 text-xs text-amber-200">{sandboxError}</p>}
        </div>
      )}
      {status === "active" && <p role="status" className="mt-3 text-sm text-[#77f29b]">Your Stripe account can receive tester tips.</p>}
      {status === "pending" && <p role="status" className="mt-3 text-sm text-amber-200">Stripe still needs information or payout activation before your account can receive tips. Complete the secure setup, then return here to check again.</p>}
      {status === "checking" && <p className="mt-3 text-xs text-zinc-500">Checking Stripe account status...</p>}
      {error && <p role="alert" className="mt-3 text-sm text-red-300">{error}</p>}
      <p className="mt-3 text-xs leading-5 text-zinc-500">Stripe determines eligibility and payout timing. You must complete its verification before tips can be sent.</p>
    </section>
  );
}
