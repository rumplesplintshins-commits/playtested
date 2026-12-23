"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase";

const INITIAL_TESTER_ID = "1281af8d-0681-4f06-8cfa-9b045b39e883";
const CURRENCIES = [
  { code: "GBP", label: "GBP (£)" }, { code: "USD", label: "USD ($)" },
  { code: "EUR", label: "EUR (€)" },
];
const DURATIONS = [
  { minutes: 15, label: "15 minutes" },
  { minutes: 30, label: "30 minutes" },
  { minutes: 45, label: "45 minutes" },
  { minutes: 60, label: "1 hour" },
];

export default function TesterRateSettings() {
  const [visible, setVisible] = useState(false);
  const [amount, setAmount] = useState("5.00");
  const [currency, setCurrency] = useState("GBP");
  const [durationMinutes, setDurationMinutes] = useState(15);
  const [profileDescription, setProfileDescription] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    async function load() {
      const supabase = createClient();
      const { data: auth } = await supabase.auth.getUser();
      const user = auth.user;
      if (!user || user.id !== INITIAL_TESTER_ID) { if (active) setLoading(false); return; }
      const { data: saved } = await supabase.from("tester_rate_settings").select("rate_amount,currency,duration_minutes,profile_description").eq("user_id", user.id).maybeSingle();
      if (!active) return;
      // This preview is restricted to the exact initial tester account. The
      // database RLS policies independently require its verified tester row.
      setVisible(true);
      if (saved) {
        setAmount(Number(saved.rate_amount).toFixed(2));
        setCurrency(CURRENCIES.some((item) => item.code === saved.currency) ? saved.currency : "GBP");
        setDurationMinutes(DURATIONS.some((item) => item.minutes === saved.duration_minutes) ? saved.duration_minutes : 15);
        setProfileDescription(saved.profile_description ?? "");
      }
      setLoading(false);
    }
    void load();
    return () => { active = false; };
  }, []);

  async function saveRate() {
    const parsed = Number(amount);
    if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 10000) {
      setError("Enter a rate greater than zero and no more than 10,000."); setMessage(""); return;
    }
    if (profileDescription.length > 1000) {
      setError("Keep your tester profile to 1,000 characters or fewer."); setMessage(""); return;
    }
    if (!DURATIONS.some((item) => item.minutes === durationMinutes)) {
      setError("Choose a valid test duration."); setMessage(""); return;
    }
    setSaving(true); setError(""); setMessage("");
    const supabase = createClient();
    const { data: auth } = await supabase.auth.getUser();
    if (auth.user?.id !== INITIAL_TESTER_ID) {
      setError("This rate-setting preview is not available to this account."); setSaving(false); return;
    }
    const { error: saveError } = await supabase.from("tester_rate_settings").upsert({
      user_id: INITIAL_TESTER_ID, rate_amount: Math.round(parsed * 100) / 100,
      currency, duration_minutes: durationMinutes,
      profile_description: profileDescription.trim() || null,
      updated_at: new Date().toISOString(),
    }, { onConflict: "user_id" });
    if (saveError) setError(saveError.message || "Unable to save your rate.");
    else setMessage("Your rate, test duration and tester profile have been saved. Paid bookings are not enabled.");
    setSaving(false);
  }

  if (loading || !visible) return null;
  return (
    <section className="mt-6 rounded-2xl border border-[#77f29b]/25 bg-[#0d110f] p-5 sm:p-7">
      <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#77f29b]">Verified Tester</p>
      <h2 className="mt-2 text-xl font-semibold text-white">Set your testing rate</h2>
      <p className="mt-2 max-w-2xl text-sm leading-6 text-zinc-400">Choose the amount, currency, duration and introduction you would advertise to developers for a paid playtest. This is a private setup preview for your account. It does not accept bookings or payments.</p>
      <div className="mt-5 grid gap-4 sm:grid-cols-[1fr_1fr]">
        <label className="block text-sm font-medium text-zinc-300">Rate amount
          <input type="number" min="0.01" max="10000" step="0.01" inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} className="mt-2 w-full rounded-lg border border-white/15 bg-[#080b09] px-3 py-3 text-base text-white outline-none focus:border-[#77f29b]" />
        </label>
        <label className="block text-sm font-medium text-zinc-300">Currency
          <select value={currency} onChange={(event) => setCurrency(event.target.value)} className="mt-2 w-full rounded-lg border border-white/15 bg-[#080b09] px-3 py-3 text-base text-white outline-none focus:border-[#77f29b]">
            {CURRENCIES.map((item) => <option key={item.code} value={item.code}>{item.label}</option>)}
          </select>
        </label>
        <label className="block text-sm font-medium text-zinc-300 sm:col-span-2">Test duration
          <select value={durationMinutes} onChange={(event) => setDurationMinutes(Number(event.target.value))} className="mt-2 w-full rounded-lg border border-white/15 bg-[#080b09] px-3 py-3 text-base text-white outline-none focus:border-[#77f29b]">
            {DURATIONS.map((item) => <option key={item.minutes} value={item.minutes}>{item.label}</option>)}
          </select>
        </label>
      </div>
      <label className="mt-5 block text-sm font-medium text-zinc-300">Your tester profile
        <textarea value={profileDescription} onChange={(event) => setProfileDescription(event.target.value)} maxLength={1000} rows={5} placeholder="I’ve played RPGs for over a decade and competitive FPS games for even longer. I enjoy exploring games thoroughly, spotting bugs and explaining clearly what works well and what could be improved." className="mt-2 w-full resize-y rounded-lg border border-white/15 bg-[#080b09] px-3 py-3 text-sm leading-6 text-white outline-none placeholder:text-zinc-500 focus:border-[#77f29b]" />
        <span className="mt-1 block text-xs font-normal text-zinc-500">{profileDescription.length}/1,000 characters. Introduce your experience, favourite genres and the feedback developers can expect.</span>
      </label>
      <p className="mt-3 text-xs leading-5 text-zinc-500">Available rate currencies: GBP, USD and EUR. Your profile is saved for the future developer-facing tester listing; this private preview does not publish it yet.</p>
      <button type="button" onClick={saveRate} disabled={saving} className="mt-5 rounded-lg bg-[#77f29b] px-5 py-3 text-sm font-bold text-[#071009] transition hover:bg-[#8af6a8] disabled:opacity-50">{saving ? "Saving..." : "Save rate"}</button>
      {message && <p role="status" className="mt-3 text-sm text-[#77f29b]">{message}</p>}
      {error && <p role="alert" className="mt-3 text-sm text-red-400">{error}</p>}
    </section>
  );
}
