import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/admin-server";
import Guide from "@/app/components/OrganicGuide";

export const instant = false;
export const metadata = {
  title: "Testers: Before You Accept a Paid Playtest | Playtested",
  description: "What Playtested expects before you accept paid testing work, including full-session video recording, useful feedback and Verified Tester requirements.",
  robots: { index: false, follow: false, noarchive: true },
};

export default async function PrivateTesterGuidePage() {
  const access = await requireAdmin();
  if (access.status !== 200) notFound();

  return (
    <Guide
      path="/guides/testers"
      eyebrow="Tester guide · Before paid work"
      title="Testers: Before You Accept a Paid Playtest"
      intro="Before accepting paid work, understand what developers will expect, how your feedback will be assessed and why a complete gameplay recording is essential."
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
        <h2>Example of a full gameplay recording: Metaware</h2>
        <p>Watch this example of a complete gameplay session to understand the kind of recording that should accompany paid work. It is provided as a recording example, not as a template for the written feedback itself.</p>
        <p><a className="font-medium text-[#77f29b] underline underline-offset-4" href="https://drive.google.com/file/d/1MY2SCQ3riYyVKEQXowa4estdVSFgsUdL/view" target="_blank" rel="noopener noreferrer">Watch the Metaware full gameplay recording in Google Drive ↗</a></p>
        <p>Your own recording must cover your entire allocated session continuously, with clear gameplay footage and enough context for the developer to understand what happened. Do not submit only highlights or a shortened clip.</p>
      </section>

      <section>
        <h2>An example of useful feedback: Sit back Saga</h2>
        <p>The Sit back Saga feedback is a good example of the level of care and detail we want testers to aim for. It is a useful written-feedback reference: explain what happened during the session, give specific examples, describe what worked or caused difficulty, and make practical suggestions the developer can act on.</p>
        <p>This example is being referenced for the quality of its feedback only. It does not include a gameplay recording. Paid work has an additional requirement: you must provide a full recording of the session.</p>
      </section>

      <section>
        <h2>What a paid playtest requires</h2>
        <ul>
          <li>Read and follow the test brief.</li>
          <li>Record the entire allocated session from beginning to end. The recording must be continuous and complete, not highlights, selected clips or a partial session.</li>
          <li>Submit the complete video recording and all requested written feedback and supporting evidence.</li>
          <li>Be clear, specific and constructive.</li>
          <li>Do not submit a partial recording or claim work you did not complete.</li>
        </ul>
        <p>A paid session will only count as complete when the full-session recording and all agreed feedback have been submitted and meet the brief. If you cannot record the entire session, do not accept that paid booking. Payment and review arrangements will be shown before you commit.</p>
      </section>

      <section>
        <h2>When will paid testing be available?</h2>
        <p>Paid testing, tester-set rates and payment processing are still being prepared. The trial and verification process is being designed ahead of launch, but setting a rate in this preview does not create a booking or guarantee earnings.</p>
        <p>Existing community playtesting and optional tips continue separately.</p>
      </section>
    </Guide>
  );
}
