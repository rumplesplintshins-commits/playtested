import { connection } from "next/server";
import RecoveryLinkHandler from "./RecoveryLinkHandler";

export const metadata = {
  title: "Reset password | Playtested",
  robots: { index: false },
  referrer: "no-referrer",
};

// Password recovery depends on a one-time token in request search params.
export const instant = false;

export default async function AuthRecoveryPage({
  searchParams,
}: {
  searchParams: Promise<{ token_hash?: string }>;
}) {
  await connection();
  const params = await searchParams;
  return (
    <main className="mx-auto min-h-screen max-w-lg px-5 py-12">
      <RecoveryLinkHandler tokenHash={params.token_hash || ""} />
    </main>
  );
}
