import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase-server";
import { analyticsService, requireAdmin } from "@/lib/admin-server";

export async function POST(request: Request) {
  const access = await requireAdmin();
  if (access.status !== 200) return NextResponse.json({ error: "Administrator access required." }, { status: 403 });

  const body = await request.json().catch(() => null);
  const userId = typeof body?.userId === "string" ? body.userId : "";
  const verified = body?.verified;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(userId) || typeof verified !== "boolean") {
    return NextResponse.json({ error: "A valid tester account and verification status are required." }, { status: 400 });
  }

  const client = analyticsService();
  if (!client) return NextResponse.json({ error: "Admin database access is not configured." }, { status: 500 });
  const authClient = await createClient();
  const { data: { user } } = await authClient.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in again and retry." }, { status: 401 });

  if (verified) {
    const { data: profile } = await client.from("profiles").select("id,roles").eq("id", userId).maybeSingle();
    if (!profile || !Array.isArray(profile.roles) || !profile.roles.includes("tester")) {
      return NextResponse.json({ error: "Only tester accounts can be verified." }, { status: 400 });
    }
    const { error } = await client.from("tester_verifications").upsert({
      user_id: userId,
      verified_by: user.id,
      reason: "Approved by Playtested admin",
    }, { onConflict: "user_id" });
    if (error) return NextResponse.json({ error: "Could not save tester verification." }, { status: 500 });
  } else {
    const { error } = await client.from("tester_verifications").delete().eq("user_id", userId);
    if (error) return NextResponse.json({ error: "Could not remove tester verification." }, { status: 500 });
  }

  return NextResponse.json({ success: true, verified });
}
