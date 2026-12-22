import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/admin-server";
import Guide from "@/app/components/OrganicGuide";

export const instant = false;
export const metadata = {
  title: "Tester guide to Playtested | Playtested",
  description: "How to become a Verified Tester, complete a trial and prepare to set your own paid playtesting rate.",
  robots: { index: false, follow: false, noarchive: true },
};

export default async function PrivateTesterGuidePage() {
  const access = await requireAdmin();
  if (access.status !== 200) notFound();

  return (
    <Guide
      path="/guides/testers"
      eyebrow="Tester guide · Private preview"
      title="Become a Verified Tester"
      intro="Playtested values testers who take their time, follow the brief and give developers honest, useful feedback. This guide explains the trial and the planned route to setting your own rate."
    >
      <section>
        <h2>Start with community playtesting</h2>
        <p>You can discover available games in Tester Hub, choose a game that interests you and follow the instructions provided by the developer. Community playtesting remains available separately from the planned paid service.</p>
        <p>Developers may optionally send tips for particularly useful feedback. Tips are voluntary and are not guaranteed payment for taking part.</p>
      </section>

      <section>
        <h2>Complete your trial</h2>
        <p>To be considered for Verified Tester status, complete a trial test and submit the requested feedback together with a full, uninterrupted gameplay recording covering the entire allocated playtime.</p>
        <p>Choose a game you can run, check that you can record it properly and read the brief before you begin. Your recording should show the complete session, not a short highlight or selected clip.</p>
      </section>

      <section>
        <h2>How your trial is reviewed</h2>
        <p>Playtested reviews the gameplay recording, whether you followed the instructions and the quality and usefulness of your feedback. We look for clear observations, specific examples and constructive suggestions.</p>
        <p>You do not need to praise a game to pass. Honest criticism is welcome. Approval is based on the quality of the work and following the brief, not on giving a positive score.</p>
        <p>Completing a trial does not automatically guarantee approval. If approved, you receive the <strong>Verified Tester</strong> badge on your account and in Tester Hub.</p>
      </section>

      <section>
        <h2>Set your own rate once verified</h2>
        <p>Verified Testers will be able to set their own advertised rate for paid playtests. The rate-setting control will only be available to accounts that Playtested has approved and verified.</p>
        <p>You will choose a rate and a supported currency. This is important for an international tester community: rates should not be forced into GBP when a supported local currency is more appropriate. The available currencies will depend on the countries and currencies supported by the payment provider.</p>
        <p>Before publishing a rate, you will be shown how it appears to developers. You should set a fair amount that reflects the expected session length, recording requirement and feedback work.</p>
      </section>

      <section>
        <h2>What a paid playtest requires</h2>
        <ul>
          <li>Read and follow the test brief.</li>
          <li>Record the full, uninterrupted allocated playtime.</li>
          <li>Submit all requested feedback and supporting evidence.</li>
          <li>Be clear, specific and constructive.</li>
          <li>Do not submit a partial recording or claim work you did not complete.</li>
        </ul>
        <p>A paid session will only count as complete when the agreed requirements have been met and the required recording and feedback have been submitted. Payment rules and review arrangements will be made clear before paid testing launches.</p>
      </section>

      <section>
        <h2>When will paid testing be available?</h2>
        <p>Paid testing, tester-set rates and payment processing are still being prepared. The trial and verification process is being designed ahead of launch, but setting a rate in this preview does not create a booking or guarantee earnings.</p>
        <p>Existing community playtesting and optional tips continue separately.</p>
      </section>
    </Guide>
  );
}
