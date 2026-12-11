"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { Session } from "@supabase/supabase-js";
import PasswordSettings from "../../components/PasswordSettings";
import { createClient } from "@/lib/supabase";

type VerifyOtpResult = Awaited<ReturnType<ReturnType<typeof createClient>["auth"]["verifyOtp"]>>;

export default function RecoveryLinkHandler() {
  const verification = useRef<Promise<VerifyOtpResult> | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [checking, setChecking] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!verification.current) {
      const url = new URL(window.location.href);
      const tokenHash = url.searchParams.get("token_hash");

      // Remove the one-time token from browser history immediately. The request
      // continues using the captured value, but subsequent navigation/referrers
      // do not retain it in the visible URL.
      window.history.replaceState(null, "", "/auth/recovery");

      if (!tokenHash || tokenHash.length > 256 || /\s/.test(tokenHash)) {
        verification.current = Promise.resolve({
          data: { session: null, user: null },
          error: new Error("Missing or invalid recovery token."),
        } as VerifyOtpResult);
      } else {
        verification.current = createClient().auth.verifyOtp({
          token_hash: tokenHash,
          type: "recovery",
        });
      }
    }

    let active = true;
    void verification.current.then(({ data, error: verifyError }) => {
      if (!active) return;
      if (verifyError || !data.session || !data.user) {
        setError("This password-reset link is invalid, expired or already used. Request a fresh recovery email and open the newest link.");
      } else {
        setSession(data.session);
      }
      setChecking(false);
    }).catch(() => {
      if (!active) return;
      setError("We couldn't verify this password-reset link right now. Please request a fresh email and try again.");
      setChecking(false);
    });

    return () => { active = false; };
  }, []);

  return (
    <main className="mx-auto min-h-screen max-w-lg px-5 py-12">
      {session ? (
        <PasswordSettings mode="reset" initialRecoverySession={session} />
      ) : (
        <section className="space-y-4" aria-live="polite">
          <h1 className="text-2xl font-semibold">Reset password</h1>
          {checking && <p role="status" className="text-sm text-zinc-300">Verifying your secure Playtested link...</p>}
          {error && <p role="alert" className="rounded-lg bg-amber-300/10 p-3 text-sm text-amber-100">{error}</p>}
          {!checking && <Link className="inline-block text-sm text-emerald-300 underline underline-offset-4" href="/forgot-password">Request another recovery email</Link>}
        </section>
      )}
    </main>
  );
}
