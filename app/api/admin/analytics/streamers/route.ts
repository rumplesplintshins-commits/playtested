import { NextResponse } from "next/server";
import { analyticsService, requireAdmin } from "@/lib/admin-server";

export async function GET() {
  const headers = { "Cache-Control": "private, no-store" };
  const { status } = await requireAdmin();
  if (status !== 200) return NextResponse.json({ error: "Administrator access required." }, { status, headers });
  const client = analyticsService();
  if (!client) return NextResponse.json({ error: "Streamer analytics are not configured." }, { status: 503, headers });
  const { data, error } = await client.rpc("get_admin_streamer_referrals");
  return NextResponse.json(error ? { error: "Streamer analytics could not be loaded." } : data, { status: error ? 503 : 200, headers });
}
