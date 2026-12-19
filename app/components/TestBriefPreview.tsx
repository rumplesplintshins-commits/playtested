"use client";

import { useId, useRef } from "react";

export default function TestBriefPreview({ instructions }: { instructions: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const headingId = useId();
  const text = instructions.trim() || "No additional testing instructions provided.";
  const compactText = text.replace(/\s+/g, " ");
  const characters = Array.from(compactText);
  const truncated = characters.length > 200;
  const preview = truncated ? `${characters.slice(0, 200).join("").trimEnd()}…` : compactText;

  return (
    <section aria-label="Testing objectives" className="mt-3 min-w-0 shrink-0">
      <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500">Testing objectives</p>
      <div className="relative mt-2 h-20 overflow-hidden">
        <p className="line-clamp-4 max-h-20 overflow-hidden break-words text-sm leading-5 text-zinc-300 [overflow-wrap:anywhere]">{preview}</p>
        {truncated && <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 h-6 bg-linear-to-t from-[#111512] to-transparent" />}
      </div>
      <button type="button" onClick={() => dialog.current?.showModal()} className="mt-2 inline-flex items-center rounded-lg border border-[#77f29b]/20 bg-[#77f29b]/[0.04] px-3 py-1.5 text-sm font-medium text-[#b9f9ca] transition hover:border-[#77f29b]/40 hover:bg-[#77f29b]/10 focus-visible:outline-2 focus-visible:outline-[#77f29b]">
        View full objectives
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={headingId}
        onClick={(event) => {
          if (event.target === event.currentTarget) dialog.current?.close();
        }}
        className="fixed inset-0 m-auto max-h-[85dvh] w-[calc(100%_-_2rem)] max-w-2xl overflow-y-auto rounded-2xl border border-[#77f29b]/25 bg-[#101612] p-0 text-zinc-200 shadow-2xl backdrop:bg-black/75 backdrop:backdrop-blur-md"
      >
        <div className="border-b border-[#77f29b]/15 bg-gradient-to-r from-[#14271b] to-[#111814] px-5 py-4 sm:px-6">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <span className="inline-flex items-center rounded-full border border-[#77f29b]/25 bg-[#77f29b]/10 px-3 py-1 text-[10px] font-bold uppercase tracking-[0.14em] text-[#b9f9ca]">
                Testing brief
              </span>
              <h4 id={headingId} className="mt-3 text-lg font-semibold text-white">
                Testing objectives
              </h4>
            </div>
            <button
              type="button"
              onClick={() => dialog.current?.close()}
              aria-label="Close testing objectives"
              className="min-h-10 shrink-0 rounded-lg border border-white/15 bg-white/[0.03] px-3 py-2 text-sm font-semibold text-zinc-200 transition hover:border-white/25 hover:bg-white/[0.07] focus-visible:outline-2 focus-visible:outline-[#77f29b]"
            >
              Close
            </button>
          </div>
        </div>
        <div className="px-5 py-5 sm:px-6 sm:py-6">
          <p className="whitespace-pre-wrap break-words rounded-xl border border-white/10 bg-black/20 p-4 text-sm leading-7 text-zinc-200 [overflow-wrap:anywhere]">
            {text}
          </p>
        </div>
      </dialog>
    </section>
  );
}
