import RecoveryLinkHandler from "./RecoveryLinkHandler";

export const metadata = {
  title: "Reset password | Playtested",
  robots: { index: false },
  referrer: "no-referrer",
};

export default function AuthRecoveryPage() {
  return <RecoveryLinkHandler />;
}
