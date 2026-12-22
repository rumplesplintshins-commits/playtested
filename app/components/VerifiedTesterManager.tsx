"use client";

import { useState } from "react";

// Admin-only controls for granting and revoking the Verified Tester marker.
type Tester = {
  id: string;
  name: string;
  email: string;
  testerXp: number;
  completedTests: number;
  verified: boolean;
  reason: string;
};

export default function VerifiedTesterManager({ initialTesters }: { initialTesters: Tester[] }) {
  const [testers, setTesters] = useState(initialTesters);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState("");

  async function setVerification(tester: Tester, verified: boolean) {
    setBusyId(tester.id);
    setNotice("");
    try {
      const response = await fetch("/api/admin/verified-testers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: tester.id, verified }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not update verification.");
      setTesters(current => current.map(item => item.id === tester.id
        ? { ...item, verified, reason: verified ? "Approved by Playtested admin" : "" }
        : item));
      setNotice(verified ? "Tester verified." : "Verification removed.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not update verification.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="mt-8 space-y-4">
      <div className="rounded-xl border border-white/10 bg-[#0d110f] p-4 sm:p-5">
        <p className="text-sm leading-6 text-zinc-300">Verified testers are personally approved by Playtested. The badge is separate from rank and XP. Only administrators can grant or remove it.</p>
        {notice && <p role="status" className="mt-3 text-sm text-[#77f29b]">{notice}</p>}
      </div>
      <div className="space-y-3">
        {testers.map(tester => (
          <article key={tester.id} className="flex flex-col gap-3 rounded-xl border border-white/10 bg-[#0d110f] p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-semibold text-white">{tester.name || "Unnamed tester"}</h2>
                {tester.verified && <span className="inline-flex items-center gap-1 rounded-md border border-emerald-300/30 bg-emerald-300/10 px-2 py-1 text-xs font-semibold text-emerald-200"><span aria-hidden="true">✓</span> Verified Tester</span>}
              </div>
              <p className="mt-1 break-all text-xs text-zinc-400">{tester.email || tester.id}</p>
              <p className="mt-1 text-xs text-zinc-500">{tester.testerXp.toLocaleString()} XP · {tester.completedTests} completed tests</p>
            </div>
            <button type="button" disabled={busyId === tester.id} onClick={() => void setVerification(tester, !tester.verified)} className={`w-full shrink-0 rounded-lg border px-4 py-2.5 text-sm font-semibold transition disabled:opacity-50 sm:w-auto ${tester.verified ? "border-red-300/25 text-red-200 hover:bg-red-300/10" : "border-emerald-300/30 text-emerald-200 hover:bg-emerald-300/10"}`}>
              {busyId === tester.id ? "Saving…" : tester.verified ? "Remove verification" : "Verify tester"}
            </button>
          </article>
        ))}
        {testers.length === 0 && <p className="rounded-xl border border-white/10 p-5 text-sm text-zinc-400">No tester accounts found.</p>}
      </div>
    </section>
  );
}
