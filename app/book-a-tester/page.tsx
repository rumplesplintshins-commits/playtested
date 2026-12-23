import { redirect, notFound } from "next/navigation";
import SiteHeader from "@/app/components/SiteHeader";
import { createClient } from "@/lib/supabase-server";
import { createAdminClient } from "@/lib/tester-tips/server";
import { testerRankPresentation } from "@/lib/tester-rank";

export const instant = false;
export const metadata = { title: "Book a Tester | Playtested", robots: { index: false, follow: false, noarchive: true } };

const OWNER_EMAIL = "rumplesplintshins@gmail.com";
const TRAITS = [
  ["Exploration","trait_explorer"],["Strategy","trait_systems"],["Reflexes","trait_reflexes"],
  ["Awareness","trait_story"],["Systems","trait_breaker"],
] as const;

export default async function BookATesterPage() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/book-a-tester");
  if (user.email?.toLowerCase() !== OWNER_EMAIL) notFound();
  const { data: verified } = await supabase.rpc("get_my_verified_tester_status");
  if (verified !== true) return <main className="site-atmosphere-page min-h-screen text-white"><SiteHeader/><div className="mx-auto max-w-3xl px-5 py-16"><h1 className="text-2xl font-bold">Book a Tester</h1><p className="mt-3 text-zinc-400">Your account needs verified tester access before its profile can appear here.</p></div></main>;
  const admin = createAdminClient();
  const [{ data: profile }, { data: rankValue }, { data: stripeRows }, { data: directoryStatsValue, error: directoryStatsError }, { data: preferences }] = await Promise.all([
    supabase.from("tester_rate_settings").select("rate_amount,currency,duration_minutes,profile_description,sample_video_url,trait_explorer,trait_systems,trait_reflexes,trait_story,trait_breaker").eq("user_id",user.id).maybeSingle(),
    admin.rpc("tester_rank", { p_user: user.id }),
    admin.rpc("tester_tip_get_merchant_account", { p_tester_id: user.id }),
    admin.rpc("get_verified_tester_directory_stats", { p_tester_id: user.id }),
    supabase.from("profiles").select("preferred_genres").eq("id", user.id).maybeSingle(),
  ]);
  const preferredGenres = Array.isArray(preferences?.preferred_genres)
    ? preferences.preferred_genres.filter((genre): genre is string => typeof genre === "string" && genre.trim().length > 0)
    : [];
  const rank = testerRankPresentation(typeof rankValue === "number" ? rankValue : null);
  const directoryStats = !directoryStatsError && directoryStatsValue && typeof directoryStatsValue === "object"
    ? directoryStatsValue as { free_tests?: unknown; paid_tests?: unknown }
    : null;
  const freeTests = typeof directoryStats?.free_tests === "number" && Number.isFinite(directoryStats.free_tests)
    ? Math.max(0, Math.trunc(directoryStats.free_tests))
    : null;
  const paidTests = typeof directoryStats?.paid_tests === "number" && Number.isFinite(directoryStats.paid_tests)
    ? Math.max(0, Math.trunc(directoryStats.paid_tests))
    : null;
  const hasStripeTips = Boolean(stripeRows?.[0]?.merchant_stripe_account_id);
  if (!profile) return <main className="site-atmosphere-page min-h-screen text-white"><SiteHeader/><div className="mx-auto max-w-3xl px-5 py-16"><h1 className="text-2xl font-bold">Book a Tester</h1><p className="mt-3 text-zinc-400">Save your verified tester profile and rate in Account first. It will appear here once saved.</p><a className="mt-5 inline-flex rounded-lg bg-emerald-400 px-4 py-2 font-semibold text-black" href="/account">Set up tester profile</a></div></main>;
  const currency = profile.currency === "GBP" ? "£" : profile.currency === "EUR" ? "€" : "$";
  const rate = Number(profile.rate_amount);
  const formattedRate = Number.isInteger(rate) ? String(rate) : rate.toFixed(2);
  return <main className="site-atmosphere-page min-h-screen text-white"><SiteHeader/><div className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
    <p className="text-xs font-bold uppercase tracking-[.2em] text-emerald-300">Verified tester directory · Private preview</p>
    <h1 className="mt-2 text-3xl font-bold">Choose a playtester</h1>
    <p className="mt-2 text-sm text-zinc-400">Review the tester&apos;s experience, strengths and advertised rate. Booking and payment are not enabled yet.</p>
    <article className="mt-7 overflow-hidden rounded-2xl border border-emerald-300/25 bg-[#10141c] p-5 sm:p-7">
      <div className="flex flex-wrap items-start gap-4">
        <div className="flex size-20 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-black/40 text-3xl">🎮</div>
        <div className="min-w-0 flex-1"><h2 className="text-xl font-semibold">{rank.label}</h2><div className="mt-2 flex flex-wrap gap-2"><span className="rounded border border-emerald-300 px-2 py-1 text-xs font-bold tracking-wider text-emerald-300">VERIFIED</span><span className="rounded border border-pink-400 px-2 py-1 text-xs font-bold tracking-wider text-pink-300">100% HUMAN</span></div></div>
        <div className="ml-auto text-right"><p className="text-3xl font-bold text-cyan-300">{currency}{formattedRate}</p><p className="text-xs uppercase tracking-widest text-zinc-500">per test</p><p className="mt-1 text-xs text-zinc-400">{profile.duration_minutes} minutes</p></div>
      </div>
      <div className="mt-6 grid grid-cols-3 gap-2"><div className="rounded-lg border border-amber-300/50 bg-black/30 p-3 text-center"><p className="text-2xl text-amber-300">—</p><p className="text-[10px] uppercase tracking-wider text-zinc-400">Dev rating</p><p className="text-xs text-zinc-500">Not yet rated</p></div><div className="rounded-lg border border-white/10 bg-black/30 p-3 text-center"><p className="text-2xl text-cyan-300">{freeTests ?? "—"}</p><p className="text-[10px] uppercase tracking-wider text-zinc-400">Free tests</p>{freeTests === null && <p className="text-xs text-amber-200">Count unavailable</p>}</div><div className="rounded-lg border border-white/10 bg-black/30 p-3 text-center"><p className="text-2xl text-cyan-300">{paidTests ?? "—"}</p><p className="text-[10px] uppercase tracking-wider text-zinc-400">Paid tests</p>{paidTests === null && <p className="text-xs text-amber-200">Count unavailable</p>}</div></div>
      <section className="mt-6"><p className="mb-3 text-xs uppercase tracking-[.18em] text-zinc-500">Preferred genres</p>{preferredGenres.length > 0 ? <div className="flex flex-wrap gap-2">{preferredGenres.map((genre) => <span key={genre} className="rounded-full border border-cyan-300/25 bg-cyan-300/[.07] px-3 py-1.5 text-xs font-semibold text-cyan-100">{genre}</span>)}</div> : <p className="text-sm text-zinc-500">No preferred genres selected.</p>}</section>
      <div className="mt-6"><p className="mb-3 text-xs uppercase tracking-[.18em] text-zinc-500">Player traits · self-rated</p><div className="space-y-3">{TRAITS.map(([label,key])=>{const value=Number(profile[key]??5);return <div key={key} className="grid grid-cols-[88px_minmax(0,1fr)_24px] items-center gap-3 text-sm"><span className="text-zinc-300">{label}</span><div className="h-2 overflow-hidden rounded bg-slate-700"><div className="h-full rounded bg-cyan-400" style={{width:`${value*10}%`}}/></div><span className="text-right text-cyan-200">{value}</span></div>})}</div></div>
      {profile.profile_description&&<p className="mt-6 whitespace-pre-wrap text-sm italic leading-7 text-zinc-300">“{profile.profile_description}”</p>}
      {profile.sample_video_url&&<a href={profile.sample_video_url} target="_blank" rel="noopener noreferrer" className="mt-5 inline-flex rounded-lg border border-cyan-300/40 px-4 py-2 text-sm font-semibold text-cyan-200">Watch sample test ↗</a>}
      <div className="mt-6 border-t border-white/10 pt-4 text-sm text-zinc-400">Gets paid by <strong className="text-zinc-200">PayPal{hasStripeTips ? ", Stripe (tips)" : ""}</strong></div>
      <button type="button" disabled aria-disabled="true" className="mt-5 inline-flex w-full cursor-not-allowed items-center justify-center rounded-lg bg-emerald-300 px-5 py-3 text-sm font-bold text-[#071009] opacity-90 sm:w-auto">Book a Tester</button>
      <div className="mt-5 rounded-lg border border-amber-300/20 bg-amber-300/[.05] px-4 py-3 text-sm text-amber-100">Booking is not enabled yet. This private preview is for checking your tester profile and directory layout.</div>
    </article>
  </div></main>;
}
