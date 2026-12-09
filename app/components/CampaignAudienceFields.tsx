"use client";

import { useEffect } from "react";
import { createClient } from "@/lib/supabase";

export type AudienceAvailability = { key: string; available: boolean; message: string };

export function audienceSelectionKey(rank: number, genre: string, restricted: boolean) {
  return JSON.stringify([rank, genre, restricted]);
}

/**
 * Keeps the Tester Hub availability gate in sync with the game's own listing
 * genre. This intentionally renders no controls or status copy: developers
 * cannot choose a different campaign genre from the listing.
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
                : "There are currently no testers available for this game's genre.",
          };
        } catch {
          value = {
            key,
            available: false,
            message: "Tester availability could not be checked. Retry before publishing.",
          };
        }

        if (active) onAvailability?.(value);
      })();
    }, 200);

    return () => {
      active = false;
      window.clearTimeout(timeout);
    };
  }, [key, genre, onAvailability, enabled]);

  return null;
}
