"use client";

import { createPortal } from "react-dom";
import { useEffect, useState } from "react";

export default function SubmitNextSteps() {
  const [target, setTarget] = useState<HTMLElement | null>(null);

  useEffect(() => {
    let mountPoint: HTMLDivElement | null = null;
    let oldPanel: HTMLElement | null = null;
    let oldPanelDisplay = "";

    const mount = () => {
      const form = document.querySelector("form");
      if (!form) return false;

      const gameDetailsHeading = Array.from(form.querySelectorAll("h2")).find(
        (heading) => heading.textContent?.trim() === "1. Game details"
      );
      const gameDetailsSection = gameDetailsHeading?.closest("section");
      const oldHeading = Array.from(form.querySelectorAll("h3")).find(
        (heading) => heading.textContent?.trim() === "What happens next?"
      );

      if (!gameDetailsSection?.parentElement || !oldHeading?.parentElement) {
        return false;
      }

      if (!mountPoint) {
        mountPoint = document.createElement("div");
        mountPoint.dataset.submitNextStepsMount = "true";
        gameDetailsSection.parentElement.insertBefore(
          mountPoint,
          gameDetailsSection
        );
      }

      oldPanel = oldHeading.parentElement as HTMLElement;
      oldPanelDisplay = oldPanel.style.display;
      oldPanel.style.display = "none";
      setTarget(mountPoint);
      return true;
    };

    const observer = new MutationObserver(() => {
      if (mount()) observer.disconnect();
    });

    if (!mount()) {
      observer.observe(document.body, { childList: true, subtree: true });
    }

    return () => {
      observer.disconnect();
      mountPoint?.remove();
      if (oldPanel) oldPanel.style.display = oldPanelDisplay;
    };
  }, []);

  if (!target) return null;

  const steps = [
    [
      "01",
      "Submit your game",
      "Add your game details and submit them to Playtested for approval.",
    ],
    [
      "02",
      "Get approved",
      "Once approved, your game appears in the catalogue and in My Games.",
    ],
    [
      "03",
      "Start a playtest",
      "Open the game in My Games and select Start Playtest to set up your playtest campaign.",
    ],
  ] as const;

  return createPortal(
    <div className="mb-6 rounded-2xl border border-[#77f29b]/20 bg-[#0d120f] p-4 shadow-xl shadow-black/20 sm:p-5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.22em] text-[#77f29b]">
            HOW IT WORKS
          </p>
          <h2 className="mt-1 text-lg font-bold text-white">
            From submission to playtest
          </h2>
        </div>
        <p className="text-xs text-zinc-500">Three simple steps</p>
      </div>

      <div className="mt-5 grid gap-3 md:grid-cols-3">
        {steps.map(([number, title, description], index) => (
          <div
            key={number}
            className="relative rounded-xl border border-white/10 bg-black/20 p-4"
          >
            <div className="flex items-center gap-3">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#77f29b]/30 bg-[#77f29b]/10 font-mono text-xs font-bold text-[#77f29b]">
                {number}
              </span>
              <h3 className="font-semibold text-zinc-100">{title}</h3>
            </div>
            <p className="mt-3 text-sm leading-6 text-zinc-400">
              {description}
            </p>
            {index < 2 && (
              <span className="absolute -right-[11px] top-1/2 z-10 hidden -translate-y-1/2 bg-[#0d120f] px-1 font-mono text-sm text-[#77f29b]/50 md:block">
                →
              </span>
            )}
          </div>
        ))}
      </div>

      <div className="mt-4 flex gap-3 rounded-xl border border-white/10 bg-white/[0.025] px-4 py-3">
        <span className="mt-0.5 text-[#77f29b]">✓</span>
        <p className="text-xs leading-5 text-zinc-400">
          <strong className="font-semibold text-zinc-200">
            Submitting your game doesn’t automatically start a playtest.
          </strong>{" "}
          You’ll create your playtest campaign after the game has been approved.
        </p>
      </div>

      <div className="mt-3 flex gap-3 rounded-xl border border-[#77f29b]/15 bg-[#77f29b]/[0.035] px-4 py-3">
        <span className="mt-0.5 text-[#77f29b]" aria-hidden="true">✉</span>
        <p className="text-xs leading-5 text-zinc-300">
          Reviews can take up to 24 hours. We’ll email you once your game has
          been approved.
        </p>
      </div>
    </div>,
    target
  );
}
