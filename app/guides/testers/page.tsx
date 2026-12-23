import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/admin-server";
import Guide from "@/app/components/OrganicGuide";

export const instant = false;
export const metadata = {
  title: "Testers: Before You Become Eligible for Paid Playtests | Playtested",
  description: "What Playtested expects before you accept paid testing work, including full-session video recording, useful feedback and Verified Tester requirements.",
  robots: { index: false, follow: false, noarchive: true },
};

export default async function PrivateTesterGuidePage() {
  const access = await requireAdmin();
  if (access.status !== 200) notFound();

  return (
    <Guide
      path="/guides/testers"
      eyebrow="Tester guide · Paid playtest eligibility"
      title="Testers: Before You Become Eligible for Paid Playtests"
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
        <p><strong>How PayPal fees affect your payment:</strong> When paid bookings launch, your advertised rate is the amount agreed for completing the playtest. PayPal processing fees will be deducted from the payment, so the amount you receive in your PayPal account may be lower than your set rate. The exact fee can vary depending on the payment and relevant PayPal charges. Please take this into account when choosing your rate.</p>
      </section>

      <section>
        <h2>Example of a full gameplay recording: Metaware</h2>
        <p>Watch this example of a complete gameplay session to understand the kind of recording that should accompany paid work. It is provided as a recording example, not as a template for the written feedback itself.</p>
        <p><a className="font-medium text-[#77f29b] underline underline-offset-4" href="https://drive.google.com/file/d/1MY2SCQ3riYyVKEQXowa4estdVSFgsUdL/view" target="_blank" rel="noopener noreferrer">Watch the Metaware full gameplay recording in Google Drive ↗</a></p>
        <p>Your own recording must cover your entire allocated session continuously, with clear gameplay footage and enough context for the developer to understand what happened. Do not submit only highlights or a shortened clip.</p>
      </section>

      <section>
        <h2>Example of useful feedback: Sitback Saga</h2>
        <p>This is real feedback submitted for Sitback Saga on Playtested. It was accepted and received a 100/100 feedback quality score. It combines an overall impression with specific examples, honest frustrations and practical improvement ideas.</p>
        <div className="mt-5 space-y-4 rounded-xl border border-white/10 bg-[#0d110f] p-4 sm:p-5">
          <div className="flex flex-wrap gap-3 text-sm"><span className="rounded-full border border-[#77f29b]/25 bg-[#77f29b]/10 px-3 py-1 font-semibold text-[#b9f9ca]">Accepted feedback</span><span className="rounded-full border border-white/10 px-3 py-1 text-zinc-300">Feedback quality: 100/100</span></div>
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-lg bg-white/[0.035] p-3"><p className="text-xs text-zinc-500">Overall</p><p className="mt-1 text-xl font-semibold text-white">8/10</p></div>
            <div className="rounded-lg bg-white/[0.035] p-3"><p className="text-xs text-zinc-500">Gameplay</p><p className="mt-1 text-xl font-semibold text-white">8/10</p></div>
            <div className="rounded-lg bg-white/[0.035] p-3"><p className="text-xs text-zinc-500">Performance</p><p className="mt-1 text-xl font-semibold text-white">9/10</p></div>
          </div>
          <div><h3 className="font-semibold text-white">Overall impression</h3><p className="mt-2 text-sm leading-6 text-zinc-300">“Overall, very nice game to play, very casual and you can focus on inventory management while the game plays. It had a nice learning curve and wasn’t difficult which is great as a new player. Keep going, this game is great!”</p></div>
          <div><h3 className="font-semibold text-white">What worked well</h3><ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-6 text-zinc-300">
            <li>Animations were great; entering dungeons and climbing ladders were very nice touches. Smooth animations overall.</li><li>Music was fantastic.</li><li>The Deckard Cain reference was amazing.</li><li>Cooldown logos and the skill tree were complex enough while still being easy to start with.</li><li>Mining and smashing boxes was fun.</li><li>Shrines were great, and the hover-over text clearly explained the duration.</li><li>The mini-games were a really nice touch.</li>
          </ul></div>
          <div><h3 className="font-semibold text-white">Frustrations and difficulties</h3><ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-6 text-zinc-300">
            <li>Skills were confusing; the tester was not sure whether abilities such as Cleave could be used.</li><li>A message could explain when the player does not have enough gold to level up a skill.</li><li>Some images were missing from the skill trees.</li>
          </ul></div>
          <div><h3 className="font-semibold text-white">Suggested improvements</h3><ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-6 text-zinc-300">
            <li>Add difficulty modes such as Normal, Nightmare and Hell.</li><li>Add key bindings for usable spells, such as Lightning Bolt.</li><li>Show boss or next-target information above the Combat Log when hovering.</li><li>Add a unique sound or event when defeating a boss.</li><li>Consider different biomes, such as desert and snow, if these are not already included in other acts.</li><li>Add more classes and allow players to switch characters and level new characters during a playthrough.</li>
          </ul></div>
          <div><h3 className="font-semibold text-white">Bugs observed</h3><p className="mt-2 text-sm leading-6 text-zinc-300">“Overall it was pretty smooth actually, I didn’t encounter any real bugs, only observed some images missing from skill trees.”</p></div>
        </div>
        <p className="mt-4 text-sm leading-6 text-zinc-400">Notice how the feedback is specific and balanced. It explains what the tester enjoyed, identifies actual points of confusion and gives the developer concrete ideas to consider. You do not need to invent bugs or criticise a game just to provide useful feedback.</p>
      </section>

      <section>
        <h2>What a paid playtest requires</h2>
        <ul>
          <li>Read the developer&apos;s test brief before starting and follow its instructions throughout the session.</li>
          <li>Address the developer&apos;s specific questions directly in your written feedback. Answer every question clearly, using examples from your session where possible. Do not skip questions or replace the requested answers with general impressions.</li>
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
      <section className="not-prose my-8 rounded-2xl border border-[#77f29b]/25 bg-[#0d1711] p-5 text-center sm:p-7">
        <h2 className="text-xl font-semibold text-white">Ready to start your trial?</h2>
        <p className="mx-auto mt-2 max-w-xl text-sm leading-6 text-zinc-400">Head to Tester Hub to browse available community playtests. Choose a game you can access, follow its brief and submit thoughtful feedback. Your trial must include a complete gameplay recording.</p>
        <a href="/tester" aria-label="Go to Tester Hub" className="mt-5 inline-flex min-h-12 min-w-[190px] items-center justify-center rounded-lg bg-[#77f29b] px-6 py-3 transition hover:bg-[#91f7ad] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#77f29b]"><span className="!inline-block !text-sm !font-bold !leading-5 !text-[#071009]" style={{ color: "#071009", fontSize: "14px", lineHeight: "20px", opacity: 1 }}>Go to Tester Hub</span></a>
      </section>
    </Guide>
  );
}
