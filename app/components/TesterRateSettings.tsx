"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase";
import { isAllowedSampleVideo } from "@/lib/sample-video-url";

const CURRENCIES = [
  { code: "GBP", label: "GBP (£)" },
  { code: "USD", label: "USD ($)" },
  { code: "EUR", label: "EUR (€)" },
];
const DURATIONS = [
  { minutes: 15, label: "15 minutes" },
  { minutes: 30, label: "30 minutes" },
  { minutes: 45, label: "45 minutes" },
  { minutes: 60, label: "1 hour" },
];
const TRAITS = [
  { key: "explorer", label: "Exploration", help: "Curiosity and discovering more of the game." },
  { key: "strategy", label: "Strategy", help: "Planning, tactics and problem-solving." },
  { key: "reflexes", label: "Reflexes", help: "Timing, reactions and precision." },
  { key: "awareness", label: "Awareness", help: "Reading situations and noticing what is happening around you." },
  { key: "systems", label: "Systems", help: "Understanding game mechanics, progression and how systems work together." },
] as const;

type TraitKey = (typeof TRAITS)[number]["key"];
type TraitRatings = Record<TraitKey, number>;
const DEFAULT_TRAITS: TraitRatings = {
  explorer: 5, strategy: 5, reflexes: 5, awareness: 5, systems: 5,
};

export default function TesterRateSettings() {
  const [visible, setVisible] = useState(false);
  const [amount, setAmount] = useState("5.00");
  const [currency, setCurrency] = useState("GBP");
  const [durationMinutes, setDurationMinutes] = useState(15);
  const [profileDescription, setProfileDescription] = useState("");
  const [sampleVideoUrl, setSampleVideoUrl] = useState("");
  const [traits, setTraits] = useState<TraitRatings>(DEFAULT_TRAITS);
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
      if (!user) { if (active) setLoading(false); return; }
      const { data: isVerified } = await supabase.rpc("get_my_verified_tester_status");
      if (!active) return;
      if (isVerified === true) {
        const { data: saved } = await supabase.from("tester_rate_settings").select(
          "rate_amount,currency,duration_minutes,profile_description,sample_video_url,trait_explorer,trait_systems,trait_reflexes,trait_story,trait_breaker"
        ).eq("user_id", user.id).maybeSingle();
        if (!active) return;
        setVisible(true);
        if (saved) {
          setAmount(Number(saved.rate_amount).toFixed(2));
          setCurrency(CURRENCIES.some((item) => item.code === saved.currency) ? saved.currency : "GBP");
          setDurationMinutes(DURATIONS.some((item) => item.minutes === saved.duration_minutes) ? saved.duration_minutes : 15);
          setProfileDescription(saved.profile_description ?? "");
          setSampleVideoUrl(saved.sample_video_url ?? "");
          setTraits({
            explorer: saved.trait_explorer ?? 5,
            strategy: saved.trait_systems ?? 5,
            reflexes: saved.trait_reflexes ?? 5,
            awareness: saved.trait_story ?? 5,
            systems: saved.trait_breaker ?? 5,
          });
        }
      }
      setLoading(false);
    }
    void load();
    return () => { active = false; };
  }, []);

  async function saveRate() {
    // Currency amounts must be entered to at most two decimal places.
    // Validate the original string so excess precision is rejected, never silently rounded.
    if (!/^\\d+(?:\\.\\d{1,2})?$/.test(amount)) {
      setError("Enter a valid rate with no more than 2 decimal places."); setMessage(""); return;
    }
    const parsed = Number(amount);
    if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 10000) {
      setError("Enter a rate greater than zero and no more than 10,000."); setMessage(""); return;
    }
    if (!CURRENCIES.some((item) => item.code === currency)) {
      setError("Choose a valid currency."); setMessage(""); return;
    }
    if (profileDescription.length > 1000) {
      setError("Keep your tester profile to 1,000 characters or fewer."); setMessage(""); return;
    }
    if (!DURATIONS.some((item) => item.minutes === durationMinutes)) {
      setError("Choose a valid test duration."); setMessage(""); return;
    }
    if (!isAllowedSampleVideo(sampleVideoUrl)) {
      setError("Use a valid HTTPS YouTube or Google Drive video link for your sample test."); setMessage(""); return;
    }
    if (Object.values(traits).some((rating) => !Number.isInteger(rating) || rating < 1 || rating > 10)) {
      setError("Each tester trait must be rated from 1 to 10."); setMessage(""); return;
    }

    setSaving(true); setError(""); setMessage("");
    const supabase = createClient();
    const { data: auth } = await supabase.auth.getUser();
    const userId = auth.user?.id;
    if (!userId) {
      setError("Please sign in again before saving your tester profile."); setSaving(false); return;
    }
    const { data: isVerified } = await supabase.rpc("get_my_verified_tester_status");
    if (isVerified !== true) {
      setError("Only verified testers can save a paid tester profile."); setSaving(false); return;
    }

    const { error: saveError } = await supabase.from("tester_rate_settings").upsert({
      user_id: userId,
      rate_amount: Math.round(parsed * 100) / 100,
      currency,
      duration_minutes: durationMinutes,
      profile_description: profileDescription.trim() || null,
      sample_video_url: sampleVideoUrl.trim() || null,
      trait_explorer: traits.explorer,
      trait_systems: traits.strategy,
      trait_reflexes: traits.reflexes,
      trait_story: traits.awareness,
      trait_breaker: traits.systems,
      updated_at: new Date().toISOString(),
    }, { onConflict: "user_id" });
    if (saveError) setError(saveError.message || "Unable to save your tester profile.");
    else setMessage("Your tester profile and rate have been saved. They are not yet shown in developer search, and paid bookings are not enabled.");
    setSaving(false);
  }

  if (loading || !visible) return null;

  return (
    <section className="mt-6 rounded-2xl border border-[#77f29b]/25 bg-[#0d110f] p-5 sm:p-7">
      <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#77f29b]">Verified Tester</p>
      <h2 className="mt-2 text-xl font-semibold text-white">Your paid tester profile</h2>
      <p className="mt-2 max-w-2xl text-sm leading-6 text-zinc-400">
        Set the rate and duration you would offer developers, introduce your testing experience and show an example of your gameplay feedback.
        Your public tester card will use your tester rank rather than your name or username.
      </p>

      <div className="mt-4 w-fit min-w-[150px] rounded-lg border border-amber-300/45 bg-[#080b09] px-4 py-2.5 text-center" aria-label="Developer rating status">
        <p className="text-xl leading-6 text-amber-300">—</p>
        <p className="mt-0.5 text-[9px] uppercase tracking-wider text-zinc-400">Dev rating</p>
        <p className="text-[11px] text-zinc-500">Not yet rated</p>
      </div>

      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <label className="block text-sm font-medium text-zinc-300">Rate amount
          <input type="text" inputMode="decimal" pattern="\\d+(\\.\\d{1,2})?" maxLength={8} value={amount}
            onChange={(event) => {
              const next = event.target.value;
              // Permit normal editing (including an empty field), but block a third decimal digit.
              if (/^\\d*(?:\\.\\d{0,2})?$/.test(next)) setAmount(next);
            }}
            aria-describedby="tester-rate-help"
            className="mt-2 w-full rounded-lg border border-white/15 bg-[#080b09] px-3 py-3 text-base text-white outline-none focus:border-[#77f29b]" />
          <span id="tester-rate-help" className="mt-1 block text-xs font-normal text-zinc-500">Enter an amount up to 2 decimal places (for example, 7.55).</span>
        </label>
        <label className="block text-sm font-medium text-zinc-300">Currency
          <select value={currency} onChange={(event) => setCurrency(event.target.value)}
            className="mt-2 w-full rounded-lg border border-white/15 bg-[#080b09] px-3 py-3 text-base text-white outline-none focus:border-[#77f29b]">
            {CURRENCIES.map((item) => <option key={item.code} value={item.code}>{item.label}</option>)}
          </select>
        </label>
        <label className="block text-sm font-medium text-zinc-300 sm:col-span-2">Test duration
          <select value={durationMinutes} onChange={(event) => setDurationMinutes(Number(event.target.value))}
            className="mt-2 w-full rounded-lg border border-white/15 bg-[#080b09] px-3 py-3 text-base text-white outline-none focus:border-[#77f29b]">
            {DURATIONS.map((item) => <option key={item.minutes} value={item.minutes}>{item.label}</option>)}
          </select>
        </label>
      </div>

      <div className="mt-7 border-t border-white/10 pt-6">
        <h3 className="text-sm font-semibold uppercase tracking-[0.14em] text-zinc-300">Player traits</h3>
        <p className="mt-1 text-xs leading-5 text-zinc-500">Rate your own strengths from 1 to 10. These are self-assessments, not Playtested scores.</p>
        <div className="mt-5 grid gap-x-8 gap-y-5 sm:grid-cols-2">
          {TRAITS.map((trait) => (
            <label key={trait.key} className="block">
              <span className="flex items-center justify-between gap-3 text-sm font-medium text-zinc-200">
                {trait.label}
                <span className="min-w-7 text-right font-mono text-[#79e9f5]">{traits[trait.key]}/10</span>
              </span>
              <input
                type="range"
                min={1}
                max={10}
                step={1}
                value={traits[trait.key]}
                onChange={(event) => setTraits((current) => ({ ...current, [trait.key]: Number(event.target.value) }))}
                aria-label={trait.label + " self-rating"}
                aria-valuetext={traits[trait.key] + " out of 10"}
                className="mt-3 h-6 w-full cursor-pointer accent-[#79e9f5] [touch-action:pan-y]"
              />
              <span className="mt-1 flex justify-between text-[11px] text-zinc-500"><span>1</span><span>10</span></span>
              <span className="mt-1 block text-xs leading-5 text-zinc-500">{trait.help}</span>
            </label>
          ))}
        </div>
      </div>

      <label className="mt-7 block text-sm font-medium text-zinc-300">Your tester introduction
        <textarea value={profileDescription} onChange={(event) => setProfileDescription(event.target.value)} maxLength={1000} rows={5}
          placeholder="I’ve played RPGs for over a decade and competitive FPS games for even longer. I enjoy exploring games thoroughly, spotting bugs and explaining clearly what works well and what could be improved."
          className="mt-2 w-full resize-y rounded-lg border border-white/15 bg-[#080b09] px-3 py-3 text-sm leading-6 text-white outline-none placeholder:text-zinc-500 focus:border-[#77f29b]" />
        <span className="mt-1 block text-xs font-normal text-zinc-500">{profileDescription.length}/1,000 characters. Mention your experience, favourite genres and the feedback developers can expect.</span>
      </label>

      <label className="mt-6 block text-sm font-medium text-zinc-300">Sample test video
        <input type="url" value={sampleVideoUrl} onChange={(event) => setSampleVideoUrl(event.target.value)}
          placeholder="https://www.youtube.com/... or https://drive.google.com/file/d/.../view"
          className="mt-2 w-full rounded-lg border border-white/15 bg-[#080b09] px-3 py-3 text-sm text-white outline-none placeholder:text-zinc-500 focus:border-[#77f29b]" />
        <span className="mt-1 block text-xs font-normal leading-5 text-zinc-500">Add a YouTube link or a Google Drive video share link. Make sure the Drive video is shared so anyone with the link can view it. Choose a video that demonstrates how you play and explain your feedback. Do not include private game keys or personal contact details.</span>
      </label>

      <div className="mt-6 rounded-xl border border-[#77f29b]/20 bg-[#77f29b]/[0.05] p-4">
        <p className="text-sm font-semibold text-[#9af6b1]">Payout method: PayPal</p>
        <p className="mt-1 text-xs leading-5 text-zinc-400">PayPal is the planned payout method for paid playtests. Paid bookings and PayPal payouts are not live yet. Existing optional tester tips continue to use Stripe.</p>
      </div>

      <button type="button" onClick={saveRate} disabled={saving}
        className="mt-5 rounded-lg bg-[#77f29b] px-5 py-3 text-sm font-bold text-[#071009] transition hover:bg-[#8af6a8] disabled:opacity-50">
        {saving ? "Saving..." : "Save tester profile"}
      </button>
      {message && <p role="status" className="mt-3 text-sm text-[#77f29b]">{message}</p>}
      {error && <p role="alert" className="mt-3 text-sm text-red-400">{error}</p>}
    </section>
  );
}
