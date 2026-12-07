"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase";

type Reaction = {
  emoji: string;
  reaction_count: number;
  reacted_by_me: boolean;
};

const EMOJI_OPTIONS = [
  { emoji: "🔥", name: "fire hot lit" },
  { emoji: "❤️", name: "heart love" },
  { emoji: "💜", name: "purple heart love" },
  { emoji: "💚", name: "green heart love" },
  { emoji: "😂", name: "laugh crying funny" },
  { emoji: "🤣", name: "rofl rolling laugh" },
  { emoji: "💀", name: "skull dead funny" },
  { emoji: "👏", name: "clap applause" },
  { emoji: "🙌", name: "raised hands celebrate" },
  { emoji: "🎉", name: "party celebrate" },
  { emoji: "🎮", name: "game controller gaming" },
  { emoji: "👾", name: "alien monster gaming" },
  { emoji: "🚀", name: "rocket launch" },
  { emoji: "⭐", name: "star favourite" },
  { emoji: "✨", name: "sparkles shine" },
  { emoji: "💯", name: "hundred perfect" },
  { emoji: "🤯", name: "mind blown wow" },
  { emoji: "😍", name: "heart eyes love" },
  { emoji: "🥳", name: "party celebration" },
  { emoji: "😎", name: "cool sunglasses" },
  { emoji: "👀", name: "eyes watching" },
  { emoji: "🤝", name: "handshake respect" },
  { emoji: "💪", name: "strong muscle" },
  { emoji: "🏆", name: "trophy winner" },
  { emoji: "🎯", name: "target nailed it" },
  { emoji: "🫡", name: "salute respect" },
  { emoji: "🤘", name: "rock metal" },
  { emoji: "🐐", name: "goat greatest" },
  { emoji: "🐸", name: "frog" },
  { emoji: "🐉", name: "dragon" },
  { emoji: "👻", name: "ghost spooky" },
  { emoji: "🦇", name: "bat spooky" },
  { emoji: "☠️", name: "skull crossbones danger" },
  { emoji: "🍿", name: "popcorn watching" },
  { emoji: "☕", name: "coffee" },
  { emoji: "🍕", name: "pizza" },
  { emoji: "🌈", name: "rainbow" },
  { emoji: "💎", name: "diamond gem" },
  { emoji: "🧠", name: "brain smart" },
  { emoji: "🫶", name: "heart hands support" },
  { emoji: "🙏", name: "thanks please" },
  { emoji: "💥", name: "boom explosion" },
  { emoji: "⚡", name: "lightning energy" },
  { emoji: "🌟", name: "glowing star" },
  { emoji: "😈", name: "devil mischievous" },
  { emoji: "🤡", name: "clown" },
  { emoji: "🥶", name: "cold" },
  { emoji: "🤩", name: "star struck" },
  { emoji: "😱", name: "scream shocked" },
];

export default function FeaturedStreamerReactions({ slug }: { slug: string }) {
  const [reactions, setReactions] = useState<Reaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [busyEmoji, setBusyEmoji] = useState<string | null>(null);
  const [message, setMessage] = useState("");

  const selectedCount = reactions.filter((reaction) => reaction.reacted_by_me).length;
  const selectedEmojis = new Set(reactions.filter((reaction) => reaction.reacted_by_me).map((reaction) => reaction.emoji));

  const loadReactions = useCallback(async () => {
    const supabase = createClient();
    const { data, error } = await supabase.rpc("get_featured_streamer_reactions", { p_slug: slug });
    if (!error && data) setReactions(data as Reaction[]);
    setLoading(false);
  }, [slug]);

  useEffect(() => {
    let active = true;
    const supabase = createClient();
    void supabase.rpc("get_featured_streamer_reactions", { p_slug: slug }).then(({ data, error }) => {
      if (!active) return;
      if (!error && data) setReactions(data as Reaction[]);
      setLoading(false);
    });
    return () => { active = false; };
  }, [slug]);

  const filteredOptions = useMemo(() => {
    const term = search.trim().toLowerCase();
    return EMOJI_OPTIONS.filter((option) => !term || option.name.includes(term) || option.emoji.includes(term));
  }, [search]);

  async function toggleReaction(emoji: string) {
    if (busyEmoji) return;
    setBusyEmoji(emoji);
    setMessage("");
    const supabase = createClient();
    const { data: userResult } = await supabase.auth.getUser();
    if (!userResult.user) {
      setMessage("Log in to react to this streamer.");
      setBusyEmoji(null);
      return;
    }
    const { error } = await supabase.rpc("toggle_featured_streamer_reaction", {
      p_slug: slug,
      p_emoji: emoji,
    });
    if (error) {
      setMessage(error.message.includes("3 reactions") ? "You can choose up to 3 different reactions for this streamer." : error.message);
    } else {
      await loadReactions();
      setPickerOpen(false);
      setSearch("");
    }
    setBusyEmoji(null);
  }

  return (
    <section aria-label="Community reactions" className="mt-6 rounded-2xl border border-white/10 bg-black/20 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-white">Show some love</h3>
          <p className="mt-1 text-xs text-zinc-400">React to this streamer. Choose up to 3 different emojis.</p>
        </div>
        <span className="rounded-full border border-violet-300/20 bg-violet-400/10 px-2.5 py-1 text-[11px] font-semibold text-violet-200">
          {selectedCount}/3 selected
        </span>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        {reactions.map((reaction) => (
          <button
            key={reaction.emoji}
            type="button"
            onClick={() => void toggleReaction(reaction.emoji)}
            disabled={Boolean(busyEmoji)}
            aria-pressed={reaction.reacted_by_me}
            aria-label={`${reaction.emoji}, ${reaction.reaction_count} reactions${reaction.reacted_by_me ? ", your reaction" : ""}`}
            className={`inline-flex min-h-10 items-center gap-2 rounded-xl border px-3 py-2 text-sm transition disabled:cursor-wait disabled:opacity-60 ${reaction.reacted_by_me ? "border-violet-300/80 bg-violet-500/20 text-white shadow-[0_0_16px_rgba(167,139,250,0.12)]" : "border-white/10 bg-white/[0.04] text-zinc-200 hover:border-violet-300/40 hover:bg-white/[0.08]"}`}
          >
            <span className="text-lg leading-none">{reaction.emoji}</span>
            <span className="min-w-3 tabular-nums text-xs font-semibold">{reaction.reaction_count}</span>
          </button>
        ))}
        <button
          type="button"
          onClick={() => { setPickerOpen((open) => !open); setMessage(""); }}
          aria-expanded={pickerOpen}
          aria-label="Add a reaction"
          className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-dashed border-violet-300/40 bg-violet-500/[0.07] text-xl text-violet-200 transition hover:border-violet-200 hover:bg-violet-500/15"
        >
          +
        </button>
        {!loading && reactions.length === 0 && <span className="text-xs text-zinc-500">Be the first to react.</span>}
      </div>

      {pickerOpen && (
        <div className="mt-3 rounded-xl border border-violet-300/20 bg-[#111016] p-3 shadow-xl">
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs font-semibold uppercase tracking-wider text-zinc-300">Choose a reaction</p>
            <button type="button" onClick={() => setPickerOpen(false)} className="rounded-md px-2 py-1 text-xs text-zinc-400 hover:bg-white/10 hover:text-white">Close</button>
          </div>
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search emojis..."
            aria-label="Search emojis"
            className="mt-3 h-10 w-full rounded-lg border border-white/10 bg-black/30 px-3 text-sm text-white outline-none placeholder:text-zinc-500 focus:border-violet-300/60"
          />
          <div className="mt-3 grid max-h-48 grid-cols-7 gap-1.5 overflow-y-auto sm:grid-cols-10">
            {filteredOptions.map((option) => {
              const selected = selectedEmojis.has(option.emoji);
              const atLimit = selectedCount >= 3 && !selected;
              return (
                <button
                  key={option.emoji}
                  type="button"
                  title={option.name}
                  aria-label={option.name}
                  aria-pressed={selected}
                  disabled={atLimit || Boolean(busyEmoji)}
                  onClick={() => void toggleReaction(option.emoji)}
                  className={`flex aspect-square items-center justify-center rounded-lg text-2xl transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-30 ${selected ? "bg-violet-500/25 ring-1 ring-violet-300/70" : ""}`}
                >
                  {option.emoji}
                </button>
              );
            })}
            {filteredOptions.length === 0 && <p className="col-span-full py-4 text-center text-xs text-zinc-500">No matching emojis.</p>}
          </div>
          <p className="mt-2 text-[11px] text-zinc-500">You can use up to 3 reactions. Select one again to remove it.</p>
        </div>
      )}

      {message && <p role="status" className="mt-3 text-xs text-amber-200">{message}</p>}
      {loading && <p className="mt-3 text-xs text-zinc-500">Loading reactions...</p>}
    </section>
  );
}
