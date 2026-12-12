import type { Metadata } from "next";
import { publicMetadata } from "@/lib/seo";
import SiteHeader from "../components/SiteHeader";
import FeaturedStreamerProgress from "../components/FeaturedStreamerProgress";
import FeaturedStreamerReactions from "../components/FeaturedStreamerReactions";

const artwork = (streamer: "dukeofspook" | "sunf1tch") => ({
  avatar: `/api/streamer-artwork/avatar?streamer=${streamer}`,
  banner: `/api/streamer-artwork/banner?streamer=${streamer}`,
});

export const metadata: Metadata = publicMetadata(
  "Featured Streamers | Playtested",
  "Meet streamers in the Playtested community, discover the games they play and visit their channels.",
  "/featured-streamers"
);

export default function FeaturedStreamersPage() {
  return (
    <main className="site-atmosphere-page min-h-screen text-zinc-100">
      <SiteHeader />
      <section className="mx-auto mb-8 w-full max-w-7xl px-4 pt-10 sm:px-6 sm:pt-14">
        <p className="mb-3 text-sm font-semibold uppercase tracking-[0.2em] text-[#77f29b]">Playtested community</p>
        <h1 className="font-[family-name:var(--font-display)] text-4xl font-bold tracking-wide text-white sm:text-5xl">Featured Streamers</h1>
        <p className="mt-4 text-base leading-7 text-zinc-300 sm:text-lg">
          Meet creators from the Playtested community, discover the games they enjoy and head over to their channels to watch.
        </p>
      </section>

      <article className="mx-auto w-full max-w-7xl px-4 sm:px-6">
      <div className="overflow-hidden rounded-2xl border border-[#77f29b]/70 bg-gradient-to-br from-[#101a14] via-[#0c110e] to-[#100b18] shadow-[0_0_35px_rgba(119,242,155,0.06)]">
        <div className="p-5 sm:p-8">
          <div className="flex flex-col gap-6 sm:flex-row sm:items-center">
            <div className="relative mx-auto aspect-square w-40 shrink-0 overflow-hidden rounded-2xl border-2 border-violet-500 sm:mx-0 sm:w-48">
              <img
                src={artwork("dukeofspook").avatar}
                alt="Duke of Spook Twitch profile picture"
                className="h-full w-full object-contain"
                referrerPolicy="no-referrer"
              />
            </div>
            <div className="min-w-0">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-violet-500/50 bg-violet-500/15 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-violet-200">
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
                  <path d="m2 7 5 5 5-7 5 7 5-5-2 13H4L2 7Z" />
                  <path d="M8 21h8" />
                </svg>
                Featured streamer
              </span>
              <h2 className="mt-3 font-[family-name:var(--font-display)] text-3xl font-bold text-white sm:text-4xl">Duke of Spook</h2>
              <p className="mt-3 max-w-3xl text-base leading-7 text-zinc-300">
                Just a loot goblin who likes to play games and chat. I mainly play looter shooters, but I like a variety of games.
              </p>
            </div>
          </div>

          <FeaturedStreamerProgress slug="dukeofspook" />

          <div className="mt-7 overflow-hidden rounded-xl border border-violet-500/60">
            <div className="relative aspect-[2.5/1] w-full">
              <img
                src={artwork("dukeofspook").banner}
                alt="Duke of Spook Twitch channel banner"
                className="h-full w-full object-cover"
                referrerPolicy="no-referrer"
              />
            </div>
          </div>

          <FeaturedStreamerReactions slug="dukeofspook" />

          <div className="mt-6 flex flex-col gap-4 border-t border-white/10 pt-6 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="font-semibold text-white">Find Duke of Spook on Twitch</p>
              <p className="mt-1 text-sm text-zinc-400">twitch.tv/thedukeof_spook</p>
            </div>
            <a
              href="https://www.twitch.tv/thedukeof_spook"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-violet-600 px-5 py-3 text-sm font-bold text-white transition hover:bg-violet-500 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-violet-300"
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5 fill-current"><path d="M4.5 2 2 6.5V21h5v2h3l2-2h4l6-6V2H4.5Zm15.2 12-3.5 3.5h-4l-2 2v-2H6V4h13.7v10ZM15 7h2v5h-2V7Zm-5 0h2v5h-2V7Z" /></svg>
              Watch Duke of Spook on Twitch
              <span aria-hidden="true">↗</span>
            </a>
          </div>
        </div>
      </div>

      <div className="mt-6 overflow-hidden rounded-2xl border border-[#77f29b]/70 bg-gradient-to-br from-[#101a14] via-[#0c110e] to-[#100b18] shadow-[0_0_35px_rgba(119,242,155,0.06)]">
        <div className="p-5 sm:p-8">
          <div className="flex flex-col gap-6 sm:flex-row sm:items-center">
            <div className="relative mx-auto aspect-square w-40 shrink-0 overflow-hidden rounded-2xl border-2 border-violet-500 sm:mx-0 sm:w-48">
              <img
                src={artwork("sunf1tch").avatar}
                alt="Sunnie (sunf1tch) Twitch profile picture"
                className="h-full w-full object-contain"
                referrerPolicy="no-referrer"
              />
            </div>
            <div className="min-w-0">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-violet-500/50 bg-violet-500/15 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-violet-200">
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
                  <path d="m2 7 5 5 5-7 5 7 5-5-2 13H4L2 7Z" />
                  <path d="M8 21h8" />
                </svg>
                Featured streamer
              </span>
              <h2 className="mt-3 font-[family-name:var(--font-display)] text-3xl font-bold text-white sm:text-4xl">Sunnie | sunf1tch</h2>
              <p className="mt-3 max-w-3xl text-base leading-7 text-zinc-300">
                Canadian indie horror creator exploring psychological horror, atmospheric indie games and smaller independent releases. Sunnie also hosts What Lurks North, a podcast exploring Canadian folklore, hauntings and all things wonderfully weird.
              </p>
            </div>
          </div>

          <FeaturedStreamerProgress slug="sunf1tch" />

          <div className="mt-7 overflow-hidden rounded-xl border border-violet-500/60">
            <div className="relative aspect-[2.5/1] w-full">
              <img
                src={artwork("sunf1tch").banner}
                alt="Sunnie (sunf1tch) Twitch channel banner"
                className="h-full w-full object-cover"
                referrerPolicy="no-referrer"
              />
            </div>
          </div>

          <FeaturedStreamerReactions slug="sunf1tch" />

          <div className="mt-6 flex flex-col gap-4 border-t border-white/10 pt-6 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="font-semibold text-white">Find Sunnie on Twitch</p>
              <p className="mt-1 text-sm text-zinc-400">twitch.tv/sunf1tch</p>
            </div>
            <a
              href="https://www.twitch.tv/sunf1tch"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-violet-600 px-5 py-3 text-sm font-bold text-white transition hover:bg-violet-500 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-violet-300"
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5 fill-current"><path d="M4.5 2 2 6.5V21h5v2h3l2-2h4l6-6V2H4.5Zm15.2 12-3.5 3.5h-4l-2 2v-2H6V4h13.7v10ZM15 7h2v5h-2V7Zm-5 0h2v5h-2V7Z" /></svg>
              Watch Sunnie on Twitch
              <span aria-hidden="true">↗</span>
            </a>
          </div>
        </div>
      </div>

      <div className="mt-6 rounded-2xl border border-dashed border-violet-300/30 bg-gradient-to-r from-violet-500/[0.045] via-white/[0.015] to-emerald-400/[0.035] px-6 py-9 sm:px-10 sm:py-11">
        <div className="mx-auto flex max-w-3xl flex-col items-center text-center">
          <span className="mb-3 inline-flex items-center rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.2em] text-zinc-400">
            Next featured streamer
          </span>
          <h2 className="font-[family-name:var(--font-display)] text-2xl font-bold text-white sm:text-3xl">The next creator goes here.</h2>
          <p className="mt-2 max-w-xl text-sm leading-6 text-zinc-400">
            A new Playtested streamer profile will be featured here soon.
          </p>
          <div className="mt-5 flex items-center gap-2 text-xs font-medium text-zinc-500">
            <span className="h-px w-8 bg-violet-300/30" />
            <span className="h-1.5 w-1.5 rounded-full bg-violet-300/60" />
            <span className="h-px w-8 bg-violet-300/30" />
          </div>
        </div>
      </div>
      </article>

      <section className="mx-auto mt-8 mb-12 w-full max-w-7xl rounded-2xl px-4 sm:px-6 border border-white/10 bg-white/[0.025] p-6 sm:flex sm:items-center sm:justify-between sm:gap-8 sm:p-8">
        <div>
          <h2 className="font-[family-name:var(--font-display)] text-2xl font-bold text-white">Are you a streamer?</h2>
          <p className="mt-2 max-w-2xl leading-6 text-zinc-300">Stream indie games, playtest new builds and help more developers get feedback. Want to be featured on Playtested? Get in touch.</p>
        </div>
        <a href="mailto:support@playtested.co.uk?subject=Featured%20Streamer%20Enquiry" className="mt-5 inline-flex shrink-0 items-center gap-2 text-sm font-semibold text-[#77f29b] transition hover:text-white focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#77f29b] sm:mt-0">Get in touch about being featured <span aria-hidden="true">↗</span></a>
      </section>
    </main>
  );
}
