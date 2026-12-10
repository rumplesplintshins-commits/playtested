import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, analyticsService } from "@/lib/admin-server";
import { encryptZohoToken, exchangeZohoCode, getZohoAccounts, updateZohoDisplayName } from "@/lib/zoho-mail/server";

export async function GET(request: NextRequest) {
  const { status } = await requireAdmin();
  if (status !== 200) return NextResponse.json({ error: "Administrator access required." }, { status });

  const expectedState = request.cookies.get("zoho_mail_oauth_state")?.value;
  const receivedState = request.nextUrl.searchParams.get("state");
  const code = request.nextUrl.searchParams.get("code");
  const error = request.nextUrl.searchParams.get("error");

  const redirect = (result: "connected" | "error") => {
    const response = NextResponse.redirect(new URL(`/admin?zoho=${result}`, "https://playtested.co.uk"));
    response.cookies.delete("zoho_mail_oauth_state");
    return response;
  };
  const jsonError = (message: string, statusCode: number) => {
    const response = NextResponse.json({ error: message }, { status: statusCode, headers: { "Cache-Control": "no-store" } });
    response.cookies.delete("zoho_mail_oauth_state");
    return response;
  };

  if (error) return redirect("error");
  if (!expectedState || !receivedState || expectedState !== receivedState || !code) {
    return jsonError("Zoho authorisation could not be verified. Please try again.", 400);
  }

  let stage = "token_exchange";
  try {
    const tokens = await exchangeZohoCode(code);
    stage = "mailbox_lookup";
    const accounts = await getZohoAccounts(tokens.access_token);
    const mailbox = accounts.find((account) => {
      const addresses = [
        account.primaryEmailAddress,
        ...(account.emailAddress ?? []).map((item) => item.mailId),
      ].filter((value): value is string => typeof value === "string");
      return addresses.some((address) => address.toLowerCase() === "support@playtested.co.uk");
    });
    if (!mailbox) {
      return jsonError("The authorised Zoho account did not contain support@playtested.co.uk.", 403);
    }

    stage = "sender_display_name";
    await updateZohoDisplayName(
      tokens.access_token,
      mailbox.accountId,
      "support@playtested.co.uk",
      "Playtested",
    );

    stage = "database_storage";
    const admin = analyticsService();
    if (!admin) throw new Error("Secure database storage is unavailable.");
    const encrypted = encryptZohoToken(tokens.refresh_token);
    const { error: saveError } = await admin.from("zoho_mail_connections").upsert({
      id: true,
      account_id: String(mailbox.accountId),
      email_address: "support@playtested.co.uk",
      refresh_token_ciphertext: encrypted.ciphertext,
      refresh_token_iv: encrypted.iv,
      refresh_token_tag: encrypted.tag,
      updated_at: new Date().toISOString(),
    }, { onConflict: "id" });
    if (saveError) throw saveError;

    return redirect("connected");
  } catch (caught) {
    const message = caught instanceof Error ? caught.message : "Unknown error";
    console.error("[zoho-oauth] callback failed", { stage, message });
    return jsonError("Zoho authorisation failed. No email has been sent.", 503);
  }
}
