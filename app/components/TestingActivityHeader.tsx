"use client";

import { useMemo, useState } from "react";
import { activityArtworkProxy, safeActivityImage } from "@/lib/testing-activity";
import DeveloperUsefulnessBadge from "./DeveloperUsefulnessBadge";

function ActivityArtwork({ candidates }: { candidates: string[] }) {
  const [attemptIndex, setAttemptIndex] = useState(0);
  const [retryCount, setRetryCount] = useState(0);
  const displaySrc = candidates[attemptIndex] ?? null;
  const requestSrc = displaySrc
    ? retryCount === 0
      ? displaySrc
      : `${displaySrc}${displaySrc.includes("?") ? "&" : "?"}pt_retry=${retryCount}`
    : null;

  return (
    <div className="w-28 shrink-0 overflow-hidden rounded-lg border border-white/10 bg-black/20">
      {displaySrc ? (
        <img
          key={displaySrc}
          src={requestSrc ?? undefined}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => {
            if (retryCount < 2) {
              setRetryCount((count) => count + 1);
              return;
            }
            setRetryCount(0);
            setAttemptIndex((index) => Math.min(index + 1, candidates.length));
          }}
          className="aspect-video w-full object-contain"
        />
      ) : (
        <span className="flex aspect-video items-center justify-center px-2 text-center text-xs text-zinc-500">
          Artwork unavailable
        </span>
      )}
    </div>
  );
}

export default function TestingActivityHeader({
  title,
  developer,
  image,
  fallbackImage,
  usefulness,
  status,
  usefulOnly = false,
}: {
  title: string;
  developer?: string | null;
  image?: string | null;
  fallbackImage?: string | null;
  usefulness?: string | null;
  status: string;
  usefulOnly?: boolean;
}) {
  const src = safeActivityImage(image);
  const proxySrc = activityArtworkProxy(image);
  const fallbackSrc = safeActivityImage(fallbackImage);
  const fallbackProxySrc = activityArtworkProxy(fallbackImage);
  const candidates = useMemo(
    () =>
      Array.from(
        new Set(
          [src, proxySrc, fallbackSrc, fallbackProxySrc].filter(
            (value): value is string => Boolean(value),
          ),
        ),
      ),
    [src, proxySrc, fallbackSrc, fallbackProxySrc],
  );
  const candidateKey = candidates.join("\u0000");

  return (
    <div className="flex min-w-0 flex-col gap-3 sm:flex-row">
      <ActivityArtwork key={candidateKey} candidates={candidates} />
      <div className="min-w-0 flex-1">
        <h3 className="break-words font-semibold">{title}</h3>
        {developer && (
          <p className="mt-1 break-words text-sm text-zinc-400">By {developer}</p>
        )}
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <span className="rounded-full border border-white/15 px-2.5 py-1 text-xs text-zinc-300">
            {status}
          </span>
          {(!usefulOnly || usefulness === "useful") && (
            <DeveloperUsefulnessBadge value={usefulness} />
          )}
        </div>
      </div>
    </div>
  );
}
