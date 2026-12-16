"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase";

export default function TesterPayoutSetup() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState<"checking" | "not_connected" | "pending" | "active" | "unavailable">("checking");
  const [tipTotals, setTipTotals] = useState<{ total: number; count: number } | null>(null);
  const [payoutCountry, setPayoutCountry] = useState("");
  const [accountCountry, setAccountCountry] = useState<string | null>(null);
  const [hasLegacyExpressAccount, setHasLegacyExpressAccount] = useState(false);
  const payoutCountries = [
    ["AT","Austria"],["BE","Belgium"],["BG","Bulgaria"],["HR","Croatia"],["CY","Cyprus"],
    ["CZ","Czechia"],["DK","Denmark"],["EE","Estonia"],["FI","Finland"],["FR","France"],
    ["DE","Germany"],["GI","Gibraltar"],["GR","Greece"],["HU","Hungary"],["IE","Ireland"],
    ["IT","Italy"],["LV","Latvia"],["LI","Liechtenstein"],["LT","Lithuania"],["LU","Luxembourg"],
    ["MT","Malta"],["NL","Netherlands"],["NO","Norway"],["PL","Poland"],["PT","Portugal"],
    ["RO","Romania"],["SK","Slovakia"],["SI","Slovenia"],["ES","Spain"],["SE","Sweden"],
    ["CH","Switzerland"],["GB","United Kingdom"],["US","United States"],["CA","Canada"],
  ];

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
      <div className="mt-4 rounded-lg border border-[#77f29b]/20 bg-[#77f29b]/[0.04] p-4">
        <p className="text-sm font-semibold text-[#aef8c2]">New Stripe account setup</p>
        <p className="mt-2 text-sm leading-6 text-zinc-300">
          Playtested now uses a new Stripe Merchant account with Stripe-managed pricing. Stripe is responsible for collecting payment-processing fees and covering connected-account negative balances. This replaces the old Express arrangement and is designed to avoid the £2 monthly active-account fee and platform per-payout fee.
        </p>
        <p className="mt-2 text-xs leading-5 text-zinc-400">
          Stripe may still charge its own transaction, currency-conversion or other applicable fees. Your existing Express account and past tip records are kept for history; they are not converted or deleted.
        </p>
      </div>
      <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="w-full max-w-xs">
          <label htmlFor="tester-payout-country" className="mb-2 block text-xs font-medium text-zinc-400">Country where your Stripe account is registered</label>
          {status === "not_connected" || status === "checking" ? (
            <select id="tester-payout-country" value={payoutCountry} onChange={event => setPayoutCountry(event.target.value)}
              disabled={busy || status === "checking"}
              className="w-full rounded-lg border border-white/10 bg-[#090b0a] px-3 py-3 text-sm text-white disabled:opacity-60">
              <option value="">Select your Stripe account country</option>
              {payoutCountries.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
            </select>
          ) : (
            <p className="rounded-lg border border-white/10 bg-[#090b0a] px-3 py-3 text-sm text-white">
              {payoutCountries.find(([code]) => code === (accountCountry ?? payoutCountry))?.[1] ?? accountCountry ?? "Stripe account country"}
            </p>
          )}
            <p className="mt-2 text-xs leading-5 text-zinc-500">Choose the country where you legally live or your business is registered for this Stripe account. Do not choose the country of the developer or the payment card. Stripe locks the account country after creation.</p>
      </div>
        <button type="button" onClick={() => void (status === "active" ? openStripeDashboard() : startSetup())} disabled={busy || status === "checking" || (status === "not_connected" && !payoutCountry)}
          className="rounded-lg bg-[#77f29b] px-5 py-3 text-sm font-bold text-[#071009] transition hover:bg-[#8af6a8] disabled:cursor-wait disabled:opacity-50">
          {busy ? "Opening Stripe..." : status === "checking" ? "Checking Stripe..." : status === "pending" ? "Continue Stripe setup" : status === "active" ? "Manage Stripe Account" : "Set up Stripe payouts"}
        </button>
      </div>
      {status === "active" && <p role="status" className="mt-3 text-sm text-[#77f29b]">Your Stripe account can receive tester tips.</p>}
      {status === "pending" && <p role="status" className="mt-3 text-sm text-amber-200">Stripe still needs information or payout activation before your account can receive tips. Complete the secure setup, then return here to check again.</p>}
      {status === "checking" && <p className="mt-3 text-xs text-zinc-500">Checking Stripe account status...</p>}
      {error && <p role="alert" className="mt-3 text-sm text-red-300">{error}</p>}
      <p className="mt-3 text-xs leading-5 text-zinc-500">Stripe determines eligibility and payout timing. You must complete its verification before tips can be sent.</p>
    </section>
  );
}
