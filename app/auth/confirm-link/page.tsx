import ConfirmLinkHandler from "./ConfirmLinkHandler";

export const metadata = {
  title: "Confirm your Playtested account",
  robots: { index: false },
  referrer: "no-referrer",
};

export default async function ConfirmEmailPage({
  searchParams,
}: {
  searchParams: Promise<{ token_hash?: string; redirect_to?: string }>;
}) {
  const params = await searchParams;
  return <ConfirmLinkHandler tokenHash={params.token_hash || ""} redirectTo={params.redirect_to || null} />;
}
