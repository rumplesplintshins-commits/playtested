import ConfirmLinkHandler from "./ConfirmLinkHandler";

export const metadata = {
  title: "Confirm your Playtested account",
  robots: { index: false },
  referrer: "no-referrer",
};

export default function ConfirmEmailPage() {
  return <ConfirmLinkHandler />;
}
