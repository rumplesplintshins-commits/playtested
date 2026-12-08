"use client";

import { startTransition, useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase";
import { CATEGORIES } from "@/app/components/FeaturedStreamerReactions";

type ReactionRow = { id: number; user_id: string; emoji: string };
type ReactionSummary = { emoji: string; count: number; mine: boolean };
const RECENT_KEY = "playtested-community-recent-emojis";

export default function CommunityPostReactions({ postId }: { postId: number }) {
  const router = useRouter();
  const [rows, setRows] = useState<ReactionRow[]>([]);
  const [userId, setUserId] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("recent");
  const [recent, setRecent] = useState<string[]>(() => {
    try {
      if (typeof window === "undefined") return [];
      const saved = window.localStorage.getItem(RECENT_KEY);
      return saved ? JSON.parse(saved).filter((item: unknown) => typeof item === "string").slice(0, 32) : [];
    } catch { return []; }
  });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    const supabase = createClient();
    const [{ data: auth }, { data, error }] = await Promise.all([
      supabase.auth.getUser(),
      supabase.from("community_post_reactions").select("id,user_id,emoji").eq("post_id", postId).order("created_at", { ascending: true }),
    ]);
    if (!error) setRows((data ?? []) as ReactionRow[]);
    setUserId(auth.user?.id ?? null);
  }, [postId]);

  useEffect(() => {
    let active = true;
    const supabase = createClient();
    Promise.all([
      supabase.auth.getUser(),
      supabase.from("community_post_reactions").select("id,user_id,emoji").eq("post_id", postId).order("created_at", { ascending: true }),
    ]).then(([auth, result]) => {
      if (!active) return;
      startTransition(() => {
        setUserId(auth.data.user?.id ?? null);
        if (!result.error) setRows((result.data ?? []) as ReactionRow[]);
      });
    });
    return () => { active = false; };
  }, [postId]);

  const summaries = useMemo<ReactionSummary[]>(() => {
    const map = new Map<string, ReactionSummary>();
    for (const row of rows) {
      const item = map.get(row.emoji) ?? { emoji: row.emoji, count: 0, mine: false };
      item.count += 1;
      if (row.user_id === userId) item.mine = true;
      map.set(row.emoji, item);
    }
    return [...map.values()].sort((a, b) => b.count - a.count || a.emoji.localeCompare(b.emoji));
  }, [rows, userId]);

  const allEmojis = useMemo(() => Array.from(new Map(CATEGORIES.flatMap((group) => group.emojis).map((item) => [item.emoji, item])).values()), []);
  const options = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (term) return allEmojis.filter((item) => item.name.toLowerCase().includes(term) || item.emoji.includes(term));
    if (category === "recent") return recent.map((emoji) => allEmojis.find((item) => item.emoji === emoji)).filter((item): item is NonNullable<typeof item> => Boolean(item));
    return CATEGORIES.find((group) => group.id === category)?.emojis ?? CATEGORIES[0].emojis;
  }, [allEmojis, category, recent, search]);

  async function toggle(emoji: string) {
    if (busy) return;
    if (!userId) {
      router.push("/login?next=" + encodeURIComponent("/community/" + postId));
      return;
    }
    setBusy(true);
    setMessage("");
    const existing = rows.find((row) => row.emoji === emoji && row.user_id === userId);
    const supabase = createClient();
    const result = existing
      ? await supabase.from("community_post_reactions").delete().eq("id", existing.id).eq("user_id", userId)
      : await supabase.from("community_post_reactions").insert({ post_id: postId, user_id: userId, emoji });
    if (result.error) setMessage(result.error.code === "23514" ? "This post has reached the maximum of 10 different reaction emojis." : "Your reaction could not be saved. Please try again.");
    else {
      const next = [emoji, ...recent.filter((item) => item !== emoji)].slice(0, 32);
      setRecent(next);
      try { window.localStorage.setItem(RECENT_KEY, JSON.stringify(next)); } catch { /* Optional. */ }
      await load();
    }
    setBusy(false);
  }

  const reactionLimitReached = summaries.length >= 10;

  return (
    <section className="mt-6" aria-label="Post reactions">
      <div className="flex flex-wrap items-center gap-2">
        {summaries.map((item) => (
          <button key={item.emoji} type="button" disabled={busy} onClick={() => void toggle(item.emoji)} aria-pressed={item.mine} title={item.mine ? "Remove your reaction" : "React"} className={`inline-flex min-h-9 items-center gap-2 rounded-xl border px-3 py-1.5 text-sm transition disabled:opacity-50 ${item.mine ? "border-[#77f29b]/70 bg-[#77f29b]/15 text-white" : "border-white/10 bg-white/[0.04] text-zinc-300 hover:border-[#77f29b]/40"}`}>
            <span className="text-lg">{item.emoji}</span><span className="text-xs font-semibold tabular-nums">{item.count}</span>
          </button>
        ))}
        <button type="button" onClick={() => setPickerOpen((value) => !value)} aria-expanded={pickerOpen} aria-label="Add a reaction" className="flex h-9 w-9 items-center justify-center rounded-xl border border-dashed border-[#77f29b]/40 text-lg text-[#77f29b] hover:bg-[#77f29b]/10">+</button>
      </div>
      {pickerOpen && (
        <div className="mt-3 overflow-hidden rounded-xl border border-white/10 bg-[#171b19] shadow-xl">
          <div className="border-b border-white/10 p-3">
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search emojis" aria-label="Search emojis" className="h-10 w-full rounded-lg border border-white/10 bg-[#090b0a] px-3 text-sm text-white outline-none focus:border-[#77f29b]/60" />
          </div>
          <div className="flex gap-1 overflow-x-auto border-b border-white/10 px-2 py-2">
            <button type="button" onClick={() => { setSearch(""); setCategory("recent"); }} title="Recently used" className={`rounded-lg px-3 py-2 ${category === "recent" && !search ? "bg-[#77f29b]/15" : "hover:bg-white/5"}`}>◷</button>
            {CATEGORIES.map((group) => <button key={group.id} type="button" title={group.label} onClick={() => { setSearch(""); setCategory(group.id); }} className={`rounded-lg px-3 py-2 text-lg ${category === group.id && !search ? "bg-[#77f29b]/15" : "hover:bg-white/5"}`}>{group.icon}</button>)}
          </div>
          <div className="grid max-h-56 grid-cols-8 gap-1 overflow-y-auto p-3 sm:grid-cols-10 md:grid-cols-12">
            {options.map((option) => {
              const alreadyUsed = summaries.some((item) => item.emoji === option.emoji);
              const disabled = busy || (reactionLimitReached && !alreadyUsed);
              return <button key={option.emoji} type="button" title={disabled && reactionLimitReached && !alreadyUsed ? "This post has reached its 10 reaction types limit" : option.name} aria-label={option.name} disabled={disabled} onClick={() => void toggle(option.emoji)} className="aspect-square rounded-lg text-2xl hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-30">{option.emoji}</button>;
            })}
            {options.length === 0 && <p className="col-span-full py-6 text-center text-xs text-zinc-500">No matching emojis.</p>}
          </div>
          <div className="flex items-center justify-between border-t border-white/10 p-2"><span className="text-[11px] text-zinc-500">{reactionLimitReached ? "Maximum of 10 different reactions reached" : "Choose a reaction"}</span><button type="button" onClick={() => setPickerOpen(false)} className="rounded-lg px-3 py-1.5 text-xs font-semibold text-[#77f29b] hover:bg-white/5">Done</button></div>
        </div>
      )}
      {message && <p role="status" className="mt-2 text-xs text-amber-200">{message}</p>}
    </section>
  );
}
