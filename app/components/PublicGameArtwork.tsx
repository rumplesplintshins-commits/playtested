"use client";

import { useState } from "react";
import { catalogueThumbnail } from "@/lib/catalogue-thumbnail";

type Props = {
  src: string | null;
  title: string;
};

export default function PublicGameArtwork({ src, title }: Props) {
  const variants = src ? catalogueThumbnail(src) : null;
  const hasOptimisedVariant = Boolean(variants && variants.src !== src);
  const [source, setSource] = useState<"optimised" | "original" | "fallback">(
    src && hasOptimisedVariant ? "optimised" : "original"
  );

  if (!src || source === "fallback") {
    const message = src ? "Artwork unavailable" : "No game artwork supplied";

    return (
      <div
        role="img"
        aria-label={`${title} artwork unavailable`}
        className="flex aspect-video w-full items-center justify-center overflow-hidden rounded-lg border border-white/10 bg-gradient-to-br from-[#263b2d] via-[#172019] to-[#101411] px-6 text-center"
      >
        <div className="flex flex-col items-center">
          <svg
            aria-hidden="true"
            viewBox="0 0 48 48"
            className="h-12 w-12 text-emerald-200/45"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M15 15h18c5 0 8 3 9 8l2 9c.8 4-3 7-6 4l-5-5H15l-5 5c-3 3-7 0-6-4l2-9c1-5 4-8 9-8Z" />
            <path d="M16 22v9m-4.5-4.5h9M32 23h.01M37 28h.01" />
          </svg>
          <p className="mt-4 text-xl font-semibold text-zinc-100">{title}</p>
          <p className="mt-1 text-xs uppercase tracking-[0.18em] text-zinc-400">
            {message}
          </p>
        </div>
      </div>
    );
  }

  const imageProps =
    source === "optimised" && variants
      ? { src: variants.src, srcSet: variants.srcSet }
      : { src, srcSet: undefined };

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      {...imageProps}
      sizes="(max-width: 1024px) 100vw, 65vw"
      alt={`${title} artwork`}
      onError={() =>
        setSource((current) =>
          current === "optimised" ? "original" : "fallback"
        )
      }
      className="aspect-video w-full rounded-lg object-cover"
    />
  );
}
