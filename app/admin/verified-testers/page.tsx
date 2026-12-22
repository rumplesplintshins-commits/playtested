import { notFound } from "next/navigation";
import SiteHeader from "@/app/components/SiteHeader";
import VerifiedTesterManager from "@/app/components/VerifiedTesterManager";
import { analyticsService, requireAdmin } from "@/lib/admin-server";

export const instant = false;

export default async function VerifiedTestersAdminPage() {
  const access = await requireAdmin();
  if (access.status !== 200) notFound();
  const client = analyticsService();
  if (!client) throw new Error("Admin database access is not configured.");

  const [{ data: profiles, error }, { data: verificationRows }, { data: userResult }] = await Promise.all([
    client.from("profiles").select("id,display_name,roles,tester_xp,completed_tests").contains("roles", ["tester"]).order("display_name"),
    client.from("tester_verifications").select("user_id,reason"),
    client.auth.admin.listUsers({ page: 1, perPage: 1000 }),
  ]);
  if (error) throw new Error("Unable to load tester accounts.");
  const emailById = new Map((userResult?.users ?? []).map(user => [user.id, user.email ?? ""]));
  const verifiedById = new Map((verificationRows ?? []).map(row => [row.user_id, row.reason ?? ""]));
  const testers = (profiles ?? []).map(profile => ({
    id: profile.id,
    name: profile.display_name || emailById.get(profile.id)?.split("@")[0] || "",
    email: emailById.get(profile.id) ?? "",
    testerXp: Number(profile.tester_xp ?? 0),
    completedTests: Number(profile.completed_tests ?? 0),
    verified: verifiedById.has(profile.id),
    reason: verifiedById.get(profile.id) ?? "",
  }));

  return (
    <main className="site-atmosphere-page min-h-screen text-white">
      <SiteHeader />
      <div className="mx-auto max-w-4xl px-5 py-10 sm:px-8 sm:py-14">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#77f29b]">Playtested administration</p>
        <h1 className="mt-3 text-3xl font-bold tracking-tight">Verified testers</h1>
        <p className="mt-3 max-w-2xl text-sm leading-6 text-zinc-400">Review tester accounts and manage who carries the Verified Tester badge.</p>
        <VerifiedTesterManager initialTesters={testers} />
      </div>
    </main>
  );
}
