"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase";

export type AudienceAvailability = { key: string; available: boolean; message: string };

export function audienceSelectionKey(rank: number, genre: string, restricted: boolean) {
  return JSON.stringify([rank, genre, restricted]);
}

/**
 * Keeps the Tester Hub availability gate aligned with the game's own listing
 * genre. It deliberately has no genre selector or success copy.
 */
export function CampaignAudienceAvailabilityCheck({
  genre,
  onAvailability,
  enabled = true,
}: {
  enabled?: boolean;
  onAvailability?: (value: AudienceAvailability) => void;
  genre: string;
}) {
  const key = audienceSelectionKey(0, genre, false);
  const [result, setResult] = useState<AudienceAvailability | null>(null);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!enabled) return;

    let active = true;
    const timeout = window.setTimeout(() => {
      void (async () => {
        let value: AudienceAvailability;

        try {
          const { data, error } = await createClient().rpc("get_testing_audience_availability", {
            p_minimum_rank: 0,
            p_testing_genre: genre || null,
            p_genre_restricted: false,
          });

          value = {
            key,
            available: !error && data === true,
            message: error
              ? "Tester availability could not be checked. Retry before publishing."
              : data === true
                ? ""
                : "No testers are currently available for this game's genre. Try again later or save this campaign as a draft.",
          };
        } catch {
          value = {
            key,
            available: false,
            message: "Tester availability could not be checked. Retry before publishing.",
          };
        }

        if (active) {
          setResult(value);
          onAvailability?.(value);
        }
      })();
    }, 200);

    return () => {
      active = false;
      window.clearTimeout(timeout);
    };
  }, [key, genre, onAvailability, enabled, retry]);

  if (!enabled || result?.key !== key || result.available) return null;

  return (
    <div role="status" className="mt-3 rounded-lg border border-amber-300/25 bg-amber-300/[0.04] p-3 text-sm text-amber-100">
      <p>{result.message}</p>
      <button
        type="button"
        onClick={() => setRetry((value) => value + 1)}
        className="mt-2 rounded border border-amber-200/25 px-3 py-1.5 text-xs font-semibold text-amber-100 hover:bg-amber-200/10"
      >
        Check again
      </button>
    </div>
  );
}
