import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/admin-server";
import Guide from "@/app/components/OrganicGuide";

export const instant = false;
export const metadata = {
  title: "Developer guide to Playtested | Playtested",
  description: "How to submit an indie game, receive useful community feedback and use paid playtesting when it becomes available.",
  robots: { index: false, follow: false, noarchive: true },
};

export default async function PrivateDeveloperGuidePage() {
  const access = await requireAdmin();
  if (access.status !== 200) notFound();

  return (
    <Guide
      path="/guides/developers"
      eyebrow="Developer guide · Private preview"
      title="Get meaningful feedback on your game"
      intro="Playtested helps independent developers put their games in front of players, understand their experience and improve their next build. Here is what to expect, from community testing to the planned paid option."
    >
      <section>
        <h2>Start by submitting your game</h2>
        <p>Submit your playable PC, Steam or browser game through Playtested as you do today. Include a clear description, access instructions and the areas where you would value feedback.</p>
        <p>Your game becomes available through the existing community process. Testers can discover it and choose to take part, but a submission does not guarantee that a tester will claim or complete a playtest.</p>
        <p>There is no guaranteed free playtest. Community testing depends on tester interest and availability.</p>
      </section>

      <section>
        <h2>What feedback can you receive?</h2>
        <p>Testers are asked to report what they experienced, not simply whether they liked the game. Depending on the test, feedback can cover gameplay, clarity, difficulty, performance, bugs, frustrations, the strongest parts of the experience and the improvements that would make the biggest difference.</p>
        <p>Useful criticism matters just as much as praise. Playtested encourages honest feedback, including when a tester would not continue playing or recommend the game.</p>
      </section>

      <section>
        <h2>Tips are already available</h2>
        <p>Developers can optionally tip testers for particularly useful feedback through the existing Playtested tipping system. Tips are voluntary and separate from the planned paid playtesting service. A tip is not a booking fee and does not guarantee a test.</p>
      </section>

      <section>
        <h2>A real example: Metaware</h2>
        <p>Here is an example of feedback from a completed Metaware playtest. It demonstrates the level of detail and honesty developers can receive, including what worked, what frustrated the player and practical suggestions for improvement.</p>
        <div className="not-prose my-5 rounded-xl border border-[#77f29b]/20 bg-[#101713] p-4">
          <p className="text-sm font-semibold text-[#77f29b]">Metaware · Example playtest feedback</p>
          <p className="mt-3 text-sm text-zinc-400">Overall score</p>
          <p className="text-3xl font-bold text-white">4/10</p>
          <p className="mt-3 text-sm leading-6 text-zinc-200">“The dice rolling was pretty cool but did not happen often enough. I like the fact you can add your own responses to the dialogue and it would respond accordingly. The map is pretty well made.”</p>
          <p className="mt-3 text-xs font-semibold uppercase tracking-wide text-amber-200">Frustrations</p>
          <p className="mt-1 text-sm leading-6 text-zinc-300">The tester wanted to find useful inventory items earlier, switch equipment and discover gear that could influence dice rolls.</p>
          <p className="mt-3 text-xs font-semibold uppercase tracking-wide text-sky-200">Suggested improvements</p>
          <ul className="mt-1 list-disc space-y-1 pl-5 text-sm leading-6 text-zinc-300">
            <li>Add spoken dialogue and background audio to make longer sessions more engaging.</li>
            <li>Expand the map with more varied environments and show places already visited.</li>
            <li>Make navigation actions clearer and ensure that choosing “Go” has an understandable result.</li>
            <li>Review visual consistency where images appear pasted over the environment.</li>
          </ul>
          <p className="mt-3 text-sm leading-6 text-zinc-200">“I do not think I could see myself playing this for much longer as it got quite repetitive. If you make some of these changes, I think it would add more playability.”</p>
        </div>
        <div className="not-prose my-5 overflow-hidden rounded-2xl border border-[#77f29b]/20 bg-gradient-to-br from-[#12251a] via-[#0d1711] to-[#080d0a]">
          <div className="flex flex-col items-center px-5 py-8 text-center sm:px-8 sm:py-10">
            <span className="mb-4 inline-flex h-14 w-14 items-center justify-center rounded-full border border-[#77f29b]/40 bg-[#77f29b]/10 text-[#77f29b]" aria-hidden="true">
              <svg viewBox="0 0 24 24" className="ml-1 h-6 w-6 fill-current" focusable="false">
                <path d="M8 5.5v13l10-6.5z" />
              </svg>
            </span>
            <p className="text-base font-semibold text-white">Metaware · Full gameplay recording</p>
            <p className="mt-2 max-w-sm text-sm leading-6 text-zinc-400">Watch the complete session alongside the feedback above. The recording opens in Google Drive with its full-size video controls.</p>
            <a
              className="mt-6 inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-[#77f29b] px-5 py-3 text-sm font-semibold text-[#07110a] transition hover:bg-[#9af8b3] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#77f29b]"
              href="https://drive.google.com/file/d/1MY2SCQ3riYyVKEQXowa4estdVSFgsUdL/view"
              target="_blank"
              rel="noopener noreferrer"
            >
              <svg viewBox="0 0 24 24" className="h-4 w-4 fill-none stroke-current" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M7 17 17 7M7 7h10v10" />
              </svg>
              Watch full recording
            </a>
            <p className="mt-3 text-xs text-zinc-500">Opens in a new tab · No account needed if the link is publicly accessible</p>
          </div>
        </div>
      </section>

      <section>
        <h2>Paid playtesting is planned</h2>
        <p>Playtested is preparing an additional paid option. Developers will be able to review eligible Verified Testers, see their advertised rates and choose whether to book a tester for a defined session.</p>
        <p>Paid testing will be separate from community playtesting and tips. It will not replace the existing submission process. Paid bookings, availability, payment and cancellation terms will be explained before the service launches.</p>
      </section>

      <section>
        <h2>Book a tester</h2>
        <p>Direct booking is planned for the paid playtesting launch. It is not available yet, so submitting a game through the existing process remains the way to invite community interest.</p>
        <div className="not-prose mt-4 rounded-lg border border-white/10 bg-white/[0.03] px-4 py-3 text-center text-sm font-semibold text-zinc-500">Book a tester · Coming with paid playtesting</div>
      </section>
    </Guide>
  );
}
