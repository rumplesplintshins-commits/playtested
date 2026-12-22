import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/admin-server";
import Guide from "@/app/components/OrganicGuide";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "How much does indie game playtesting cost? | Playtested",
  description: "A practical breakdown of paid indie game playtesting costs and the proposed Playtested pricing model.",
  robots: { index: false, follow: false, noarchive: true },
};

export default async function PrivatePlaytestCostGuidePage() {
  const access = await requireAdmin();
  if (access.status !== 200) notFound();

  return (
    <Guide
      path="/guides/playtest-cost"
      eyebrow="Developer guide · Private preview"
      title="How much does indie game playtesting cost?"
      intro="A clear look at what paid playtesting costs, what the tester receives and how a simple, transparent price can help independent developers get useful feedback without surprises."
    >
      <section>
        <h2>What does a paid playtest cost?</h2>
        <p>A paid playtest gives an independent player time to try your game and report what they experience. The right price depends on the length of the session, the detail you ask for and the experience of the tester.</p>
        <p>For a straightforward starting point, this guide uses a proposed $3 tester reward for a standard paid session. Testers would be able to set their own rates once approved for paid testing.</p>
      </section>

      <section>
        <h2>Where your money goes on Playtested</h2>
        <p>The proposed model is deliberately simple: the developer pays the tester's advertised reward, plus a flat $1 Playtested platform fee.</p>
        <div className="not-prose my-6 overflow-hidden rounded-2xl border border-[#77f29b]/25 bg-[#101713]">
          <div className="border-b border-white/10 p-5">
            <p className="text-sm text-zinc-400">Example paid playtest</p>
            <p className="mt-1 text-4xl font-bold text-white">$4.00 <span className="text-base font-medium text-zinc-400">total</span></p>
            <p className="mt-1 text-sm text-zinc-400">What the developer pays</p>
          </div>
          <div className="space-y-3 p-5 text-sm">
            <div className="flex items-center justify-between gap-4"><span className="text-zinc-300">Tester reward</span><strong className="text-white">$3.00</strong></div>
            <div className="flex items-center justify-between gap-4"><span className="text-zinc-300">Playtested platform fee</span><strong className="text-[#77f29b]">$1.00</strong></div>
            <div className="border-t border-white/10 pt-3 text-zinc-400">Any payment-provider processing charge would be deducted from the tester's reward, subject to the final payment method and country-specific fees.</div>
          </div>
        </div>
        <p>The platform fee is shown before the developer pays. There are no percentage calculations for developers to work out and no hidden platform charge added afterwards.</p>
      </section>

      <section>
        <h2>What does the tester receive?</h2>
        <p>The tester chooses or agrees to a reward before accepting a paid session. Under this proposed arrangement, the payment-provider fee is deducted from that reward, so the final amount received may be slightly lower than the advertised rate.</p>
        <p>We will show the tester the expected payout and any applicable deductions before they accept a paid test. Exact deductions depend on the payment provider, the tester's country and the currency used.</p>
      </section>

      <section>
        <h2>Why keep the platform fee flat?</h2>
        <ul>
          <li><strong>Easy to understand.</strong> A $1 fee is simple to explain and calculate.</li>
          <li><strong>Fairer choice for testers.</strong> Approved testers can set their own advertised rates.</li>
          <li><strong>Predictable for developers.</strong> The total is the tester's rate plus $1.</li>
          <li><strong>Sustainable for Playtested.</strong> The platform earns a clear fee for arranging and supporting each completed paid test.</li>
        </ul>
      </section>

      <section>
        <h2>What makes a playtest worth paying for?</h2>
        <p>A useful session should have a clear brief, an agreed time commitment and feedback that helps the developer make a decision. A tester should explain what they tried, where they became confused, what worked well and what they would improve.</p>
        <p>Playtested reviews submitted feedback before it is shared with the developer. Payment should be tied to the agreed work and completion criteria, not a promise of positive feedback.</p>
      </section>

      <section>
        <h2>Is this pricing live yet?</h2>
        <p>This page is a private preview of the proposed paid playtesting model. Paid testing, tester-set rates and PayPal payment handling are not being advertised as available through this page yet. The final fees, supported countries, payout process and eligibility rules must be confirmed before launch.</p>
        <p>Existing Playtested tips are separate and are not changed by this proposal.</p>
      </section>

      <section>
        <h2>Questions developers ask</h2>
        <h3>Will I know the total before paying?</h3>
        <p>Yes. The intended checkout will show the tester's reward and the $1 Playtested fee as separate line items before the developer confirms payment.</p>
        <h3>Can testers choose their own rates?</h3>
        <p>That is the proposed approach for testers who have been reviewed and approved by Playtested. Rates and eligibility rules will be published before the feature launches.</p>
        <h3>Does the $1 fee include payment processing?</h3>
        <p>No. The $1 is the proposed Playtested platform fee. Payment-provider fees are separate and the final payout mechanics need to be confirmed for each supported country.</p>
      </section>

      <aside className="not-prose rounded-xl border border-white/10 bg-[#101311] p-5">
        <h2 className="text-lg font-semibold text-white">Explore Playtested</h2>
        <p className="mt-2 text-sm leading-6 text-zinc-300">Discover indie games, learn about playtesting or find out how to become a tester.</p>
        <div className="mt-4 flex flex-wrap gap-4 text-sm">
          <Link className="text-[#77f29b] underline" href="/find-playtesters">For developers</Link>
          <Link className="text-[#77f29b] underline" href="/become-a-playtester">For testers</Link>
          <Link className="text-[#77f29b] underline" href="/playtesting">What is playtesting?</Link>
        </div>
      </aside>
    </Guide>
  );
}
