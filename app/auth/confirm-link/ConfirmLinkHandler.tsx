"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase";
import { getSafeNextPath } from "@/lib/auth-navigation";

function safePostConfirmationPath(value: string | null): string {
  if (!value) return "/";
  try {
    const redirect = new URL(value);
    if (redirect.origin !== window.location.origin || redirect.pathname !== "/auth/callback") return "/";
    return getSafeNextPath(redirect.searchParams.get("next"));
  } catch {
    return "/";
  }
}

export default function ConfirmLinkHandler() {
  const [tokenHash, setTokenHash] = useState("");
  const [nextPath, setNextPath] = useState("/");
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const url = new URL(window.location.href);
    setTokenHash(url.searchParams.get("token_hash") || "");
    setNextPath(safePostConfirmationPath(url.searchParams.get("redirect_to")));

    // Keep the one-time token out of the visible address bar and browser history.
    window.history.replaceState(null, "", "/auth/confirm-link");
    setReady(true);
  }, []);

  async function confirmEmail() {
    if (!ready || !tokenHash || busy) return;
    setBusy(true);
    setError("");

    try {
      const supabase = createClient();
      const { data, error: verificationError } = await supabase.auth.verifyOtp({
        token_hash: tokenHash,
        type: "signup",
      });

      if (verificationError || !data.user) {
        setError("This confirmation link is invalid, expired or already used. Request a fresh confirmation email and open the newest link.");
        setBusy(false);
        return;
      }

      const referralSlug = data.user.user_metadata?.streamer_referral_slug;
      if (typeof referralSlug === "string" && /^[a-z0-9][a-z0-9_-]{0,63}$/i.test(referralSlug)) {
        await supabase.rpc("record_streamer_signup", { p_slug: referralSlug.toLowerCase() });
      }

      window.location.replace(nextPath);
    } catch {
      setError("We couldn't confirm your email right now. Please try again or request a fresh confirmation email.");
      setBusy(false);
    }
  }

  return (
    <main className="min-h-screen bg-slate-950 px-4 py-16 text-white">
      <div className="mx-auto max-w-md">
        <Link href="/" className="text-2xl font-bold tracking-tight">Playtested<span className="text-emerald-400">.</span></Link>
        <section className="mt-10 space-y-5 rounded-2xl border border-slate-800 bg-slate-900 p-8">
          <div className="grid size-14 place-items-center rounded-full bg-emerald-400/15 text-3xl text-emerald-300" aria-hidden="true">✓</div>
          <h1 className="text-2xl font-bold">Confirm your email address</h1>
          <p className="text-sm leading-6 text-slate-300">Confirm your email to activate your Playtested account and join the community.</p>
          {!ready && <p role="status" className="text-sm text-slate-300">Preparing your secure confirmation...</p>}
          {ready && !tokenHash && <p role="alert" className="text-sm text-amber-200">This confirmation link is missing its one-time token. Request a fresh email from the sign-in page.</p>}
          {error && <p role="alert" className="rounded-lg border border-amber-300/30 bg-amber-300/5 p-3 text-sm text-amber-100">{error}</p>}
          <button type="button" onClick={() => void confirmEmail()} disabled={!ready || !tokenHash || busy} className="w-full rounded-lg bg-emerald-400 px-4 py-3 font-semibold text-slate-950 transition hover:bg-emerald-300 disabled:cursor-not-allowed disabled:opacity-60">
            {busy ? "Confirming..." : "Confirm my email address"}
          </button>
          <Link href="/login" className="block text-center text-sm font-semibold text-emerald-300 underline underline-offset-4">Back to sign in</Link>
        </section>
      </div>
    </main>
  );
}
