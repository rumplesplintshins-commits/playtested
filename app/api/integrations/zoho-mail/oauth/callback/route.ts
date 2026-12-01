import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, analyticsService } from "@/lib/admin-server";
import { encryptZohoToken, exchangeZohoCode, getZohoAccounts } from "@/lib/zoho-mail/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const { status } = await requireAdmin();
  if (status !== 200) return NextResponse.json({ error: "Administrator access required." }, { status });

  const expectedState = request.cookies.get("zoho_mail_oauth_state")?.value;
  const receivedState = request.nextUrl.searchParams.get("state");
  const code = request.nextUrl.searchParams.get("code");
  const error = request.nextUrl.searchParams.get("error");
  const response = NextResponse.redirect(new URL("/admin?zoho=error", request.url));
  response.cookies.delete("zoho_mail_oauth_state");

  if (error) return response;
  if (!expectedState || !receivedState || expectedState !== receivedState || !code) {
    return NextResponse.json({ error: "Zoho authorisation could not be verified. Please try again." }, { status: 400 });
  }

  try {
    const tokens = await exchangeZohoCode(code);
    const accounts = await getZohoAccounts(tokens.access_token);
    const mailbox = accounts.find((account) => {
      const addresses = [
        account.primaryEmailAddress,
        ...(account.emailAddress ?? []).map((item) => item.mailId),
      ].filter((value): value is string => typeof value === "string");
      return addresses.some((address) => address.toLowerCase() === "support@playtested.co.uk");
    });
    if (!mailbox) {
      return NextResponse.json({ error: "The authorised Zoho account did not contain support@playtested.co.uk." }, { status: 403 });
    }

    const admin = analyticsService();
    if (!admin) throw new Error("Secure database storage is unavailable.");
    const encrypted = encryptZohoToken(tokens.refresh_token);
    const { error: saveError } = await admin.from("zoho_mail_connections").upsert({
      id: true,
      account_id: String(mailbox.accountId),
      email_address: mailbox.emailAddress,
      refresh_token_ciphertext: encrypted.ciphertext,
      refresh_token_iv: encrypted.iv,
      refresh_token_tag: encrypted.tag,
      updated_at: new Date().toISOString(),
    }, { onConflict: "id" });
    if (saveError) throw saveError;

    return NextResponse.redirect(new URL("/admin?zoho=connected", request.url));
  } catch {
    return NextResponse.json({ error: "Zoho authorisation failed. No email has been sent." }, { status: 503 });
  }
}
