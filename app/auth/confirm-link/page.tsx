import { connection } from "next/server";
import ConfirmLinkHandler from "./ConfirmLinkHandler";

export const metadata = {
  title: "Confirm your Playtested account",
  robots: { index: false },
  referrer: "no-referrer",
};

// Email confirmation depends on a one-time token in request search params.
export const instant = false;

export default async function ConfirmEmailPage({
  searchParams,
}: {
  searchParams: Promise<{ token_hash?: string; redirect_to?: string }>;
}) {
  await connection();
  const params = await searchParams;
  return <ConfirmLinkHandler tokenHash={params.token_hash || ""} redirectTo={params.redirect_to || null} />;
}
