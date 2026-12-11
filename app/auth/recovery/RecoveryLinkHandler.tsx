"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { Session } from "@supabase/supabase-js";
import PasswordSettings from "../../components/PasswordSettings";
import { createClient } from "@/lib/supabase";

export default function RecoveryLinkHandler({ tokenHash }: { tokenHash: string }) {
  const [session, setSession] = useState<Session | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submitting = useRef(false);

  useEffect(() => {
    // Do not consume a recovery token on page load: mail security scanners may
    // prefetch links. Verification happens only after the user clicks Continue.
    // The token is read by the server page, not copied into client state.
    window.history.replaceState(null, "", "/auth/recovery");
  }, []);

  async function continueToReset() {
    if (!tokenHash || busy || session || submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError("");

    try {
      const { data, error: verifyError } = await createClient().auth.verifyOtp({
        token_hash: tokenHash,
        type: "recovery",
      });

      if (verifyError || !data.session || !data.user) {
        setError("This password-reset link is invalid, expired or already used. Request a fresh recovery email and open the newest link.");
      } else {
        setSession(data.session);
      }
    } catch {
      setError("We couldn't verify this password-reset link right now. Please request a fresh email and try again.");
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  if (session) {
    return <PasswordSettings mode="reset" initialRecoverySession={session} />;
  }

  return (
    <section className="space-y-4" aria-live="polite">
      <h1 className="text-2xl font-semibold">Reset password</h1>
      <p className="text-sm leading-6 text-zinc-300">Continue to verify your secure Playtested recovery link. You will then be able to choose a new password.</p>
      {!tokenHash && <p role="alert" className="rounded-lg bg-amber-300/10 p-3 text-sm text-amber-100">This recovery link is missing its one-time token. Request a fresh recovery email.</p>}
      {error && <p role="alert" className="rounded-lg bg-amber-300/10 p-3 text-sm text-amber-100">{error}</p>}
      <button type="button" onClick={() => void continueToReset()} disabled={!tokenHash || busy} className="rounded-lg border border-emerald-300/40 px-4 py-3 text-sm font-semibold text-emerald-200 disabled:opacity-50">
        {busy ? "Verifying..." : "Continue to reset password"}
      </button>
      <div className="flex flex-wrap gap-4 text-sm">
        <Link className="text-emerald-300 underline underline-offset-4" href="/forgot-password">Request another recovery email</Link>
        <Link className="text-emerald-300 underline underline-offset-4" href="/login">Back to login</Link>
      </div>
    </section>
  );
}
