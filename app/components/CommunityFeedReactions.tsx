"use client";

import React, { createContext, startTransition, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase";
import { CATEGORIES } from "@/app/components/FeaturedStreamerReactions";

type Reaction = { id: number; post_id: number; user_id: string; emoji: string };
type ContextValue = { rows: Reaction[]; userId: string | null; toggle: (postId: number, emoji: string) => Promise<void> };
const FeedReactionsContext = createContext<ContextValue | null>(null);
const RECENT_KEY = "playtested-community-recent-emojis";

export function CommunityFeedReactionsProvider({ postIds, children }: { postIds: number[]; children: React.ReactNode }) {
  const [rows, setRows] = useState<Reaction[]>([]);
  const [userId, setUserId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  const refresh = useCallback(async () => {
    const supabase = createClient();
    const [{ data: auth }, result] = await Promise.all([
      supabase.auth.getUser(),
      postIds.length ? supabase.from("community_post_reactions").select("id,post_id,user_id,emoji").in("post_id", postIds) : Promise.resolve({ data: [], error: null })
    ]);
    startTransition(() => {
      setUserId(auth.user?.id ?? null);
      if (!result.error) setRows((result.data ?? []) as Reaction[]);
    });
  }, [postIds]);

  useEffect(() => { void refresh(); }, [refresh]);

  const toggle = useCallback(async (postId: number, emoji: string) => {
    if (busy) return;
    if (!userId) { router.push("/login?next=" + encodeURIComponent("/community")); return; }
    setBusy(true);
    const existing = rows.find(row => row.post_id === postId && row.user_id === userId && row.emoji === emoji);
    const supabase = createClient();
    const result = existing
      ? await supabase.from("community_post_reactions").delete().eq("id", existing.id).eq("user_id", userId)
      : await supabase.from("community_post_reactions").insert({ post_id: postId, user_id: userId, emoji });
    if (!result.error) {
      try {
        const saved = JSON.parse(window.localStorage.getItem(RECENT_KEY) || "[]");
        const recent = [emoji, ...(Array.isArray(saved) ? saved.filter((item: unknown) => item !== emoji && typeof item === "string") : [])].slice(0, 32);
        window.localStorage.setItem(RECENT_KEY, JSON.stringify(recent));
      } catch { /* Optional preference only. */ }
      await refresh();
    }
    setBusy(false);
  }, [busy, userId, rows, router, refresh]);

  const value = useMemo(() => ({ rows, userId, toggle }), [rows, userId, toggle]);
  return <FeedReactionsContext.Provider value={value}>{children}</FeedReactionsContext.Provider>;
}

export function CommunityFeedReactionBar({ postId }: { postId: number }) {
  const context = useContext(FeedReactionsContext);
  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState("smileys");
  const [search, setSearch] = useState("");
  const [recent, setRecent] = useState<string[]>([]);
  const [showAllReactions, setShowAllReactions] = useState(false);
  const pickerRef = React.useRef<HTMLDivElement>(null);
  const { rows, userId, toggle } = context ?? { rows: [], userId: null, toggle: async () => {} };

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !pickerRef.current?.contains(event.target)) setOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  if (!context) return null;
  const summaries = new Map<string, { count: number; mine: boolean }>();
  rows.filter(row => row.post_id === postId).forEach(row => {
    const item = summaries.get(row.emoji) ?? { count: 0, mine: false };
    item.count += 1;
    if (row.user_id === userId) item.mine = true;
    summaries.set(row.emoji, item);
  });
  const emojis = Array.from(new Map(CATEGORIES.flatMap(group => group.emojis).map(item => [item.emoji, item])).values());
  const term = search.trim().toLowerCase();
  const reactionLimitReached = summaries.size >= 10;
  const options = term
    ? emojis.filter(item => item.name.toLowerCase().includes(term) || item.emoji.includes(term))
    : category === "recent"
      ? recent.map(emoji => emojis.find(item => item.emoji === emoji)).filter((item): item is NonNullable<typeof item> => Boolean(item))
      : CATEGORIES.find(group => group.id === category)?.emojis ?? CATEGORIES[0].emojis;

  function openPicker() {
    if (open) {
      setOpen(false);
      return;
    }
    try {
      const saved = JSON.parse(window.localStorage.getItem(RECENT_KEY) || "[]");
      setRecent(Array.isArray(saved) ? saved.filter((item: unknown) => typeof item === "string").slice(0, 32) : []);
    } catch { setRecent([]); }
    setSearch("");
    setCategory("smileys");
    setOpen(true);
  }

  const sortedReactions = [...summaries.entries()].sort((a,b) => b[1].count-a[1].count || a[0].localeCompare(b[0]));
  const visibleReactions = showAllReactions ? sortedReactions : sortedReactions.slice(0, 4);
  const hiddenReactionCount = Math.max(0, sortedReactions.length - 4);

  return <div className="relative mt-4" ref={pickerRef} onClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
    <div className="flex flex-wrap items-center gap-2">
      {visibleReactions.map(([emoji,item]) =>
        <button key={emoji} type="button" onClick={() => void toggle(postId,emoji)} aria-pressed={item.mine} title={item.mine ? "Remove your reaction" : "React"} className={`inline-flex min-h-8 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-sm transition ${item.mine ? "border-[#77f29b]/70 bg-[#77f29b]/15 text-white" : "border-white/10 bg-white/[0.04] text-zinc-300 hover:border-[#77f29b]/40"}`}>
          <span>{emoji}</span><span className="text-xs font-semibold tabular-nums">{item.count}</span>
        </button>)}
      {hiddenReactionCount > 0 && <button type="button" onClick={() => setShowAllReactions(value => !value)} aria-expanded={showAllReactions} className="inline-flex min-h-8 items-center rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1 text-xs font-semibold text-zinc-400 transition hover:border-[#77f29b]/40 hover:text-[#77f29b]">{showAllReactions ? "Show less" : "+" + hiddenReactionCount + " more"}</button>}
      <button type="button" onClick={openPicker} aria-expanded={open} aria-label={open ? "Close emoji picker" : "Add a reaction"} className="flex h-8 w-8 items-center justify-center rounded-lg border border-dashed border-[#77f29b]/40 text-lg text-[#77f29b] hover:bg-[#77f29b]/10">{open ? "×" : "+"}</button>
    </div>
    {open && <div role="dialog" aria-label="Choose a reaction" className="absolute left-0 z-30 mt-2 w-[min(22rem,calc(100vw-3rem))] overflow-hidden rounded-xl border border-white/10 bg-[#171b19] shadow-2xl">
      <div className="border-b border-white/10 p-3">
        <div className="mb-2 flex items-center justify-between">
          <span className="text-xs font-semibold text-zinc-200">Choose an emoji</span>
          <span className="text-[11px] text-zinc-500">Click outside or press Esc to close</span>
        </div>
        <input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search all emojis..." aria-label="Search emojis" className="h-9 w-full rounded-lg border border-white/10 bg-[#090b0a] px-3 text-sm text-white outline-none focus:border-[#77f29b]/60" />
      </div>
      <div className="grid grid-cols-5 gap-1 border-b border-white/10 p-2">
        <button type="button" onClick={() => {setSearch("");setCategory("recent");}} className={`flex flex-col items-center gap-1 rounded-lg px-1 py-2 text-[10px] ${category==="recent"&&!search?"bg-[#77f29b]/15 text-[#77f29b]":"text-zinc-400 hover:bg-white/5"}`}><span className="text-base">◷</span>Recent</button>
        {CATEGORIES.map(group => <button key={group.id} type="button" title={group.label} onClick={() => {setSearch("");setCategory(group.id);}} className={`flex flex-col items-center gap-1 rounded-lg px-1 py-2 text-[10px] ${category===group.id&&!search?"bg-[#77f29b]/15 text-[#77f29b]":"text-zinc-400 hover:bg-white/5"}`}><span className="text-base">{group.icon}</span><span className="max-w-full truncate">{group.label.split(" & ")[0]}</span></button>)}
      </div>
      <div className="grid max-h-52 grid-cols-8 gap-1 overflow-y-auto p-2">
        {options.map(option => {
          const alreadyUsed = summaries.has(option.emoji);
          const disabled = reactionLimitReached && !alreadyUsed;
          return <button key={option.emoji} type="button" title={disabled ? "This post has reached its 10 reaction types limit" : option.name} aria-label={option.name} disabled={disabled} onClick={() => void toggle(postId,option.emoji)} className="aspect-square rounded-lg text-xl transition hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#77f29b]/60 disabled:cursor-not-allowed disabled:opacity-30">{option.emoji}</button>;
        })}
        {!options.length && <p className="col-span-full py-5 text-center text-xs text-zinc-500">{category==="recent"&&!term?"Your recently used emojis will appear here.":"No matching emojis."}</p>}
      </div>
      <div className="flex items-center justify-between border-t border-white/10 px-3 py-2">
        <span className="text-[11px] text-zinc-500">{reactionLimitReached ? "Maximum of 10 different reactions reached" : term ? `${options.length} matches` : category==="recent" ? "Recently used" : CATEGORIES.find(group => group.id===category)?.label}</span>
        <button type="button" onClick={() => setOpen(false)} className="rounded-lg px-3 py-1.5 text-xs font-semibold text-[#77f29b] transition hover:bg-[#77f29b]/10">Done</button>
      </div>
    </div>}
  </div>;
}
