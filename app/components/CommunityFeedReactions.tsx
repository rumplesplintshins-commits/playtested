"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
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
    setUserId(auth.user?.id ?? null);
    if (!result.error) setRows((result.data ?? []) as Reaction[]);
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
  const [category, setCategory] = useState("recent");
  const [search, setSearch] = useState("");
  const [recent, setRecent] = useState<string[]>([]);
  if (!context) return null;
  const { rows, userId, toggle } = context;
  const summaries = new Map<string, { count: number; mine: boolean }>();
  rows.filter(row => row.post_id === postId).forEach(row => {
    const item = summaries.get(row.emoji) ?? { count: 0, mine: false };
    item.count += 1; if (row.user_id === userId) item.mine = true;
    summaries.set(row.emoji, item);
  });
  const emojis = Array.from(new Map(CATEGORIES.flatMap(group => group.emojis).map(item => [item.emoji, item])).values());
  const term = search.trim().toLowerCase();
  const options = term ? emojis.filter(item => item.name.toLowerCase().includes(term) || item.emoji.includes(term))
    : category === "recent" ? recent.map(emoji => emojis.find(item => item.emoji === emoji)).filter((item): item is NonNullable<typeof item> => Boolean(item))
    : CATEGORIES.find(group => group.id === category)?.emojis ?? CATEGORIES[0].emojis;
  function openPicker() {
    try { const saved = JSON.parse(window.localStorage.getItem(RECENT_KEY) || "[]"); setRecent(Array.isArray(saved) ? saved.filter((item: unknown) => typeof item === "string").slice(0,32) : []); } catch { setRecent([]); }
    setOpen(value => !value);
  }
  return <div className="mt-4">
    <div className="flex flex-wrap items-center gap-2">
      {[...summaries.entries()].sort((a,b) => b[1].count-a[1].count).map(([emoji,item]) =>
        <button key={emoji} type="button" onClick={() => void toggle(postId,emoji)} aria-pressed={item.mine} title={item.mine ? "Remove your reaction" : "React"} className={`inline-flex min-h-8 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-sm transition ${item.mine ? "border-[#77f29b]/70 bg-[#77f29b]/15 text-white" : "border-white/10 bg-white/[0.04] text-zinc-300 hover:border-[#77f29b]/40"}`}>
          <span>{emoji}</span><span className="text-xs font-semibold tabular-nums">{item.count}</span>
        </button>)}
      <button type="button" onClick={openPicker} aria-expanded={open} aria-label="Add a reaction" className="flex h-8 w-8 items-center justify-center rounded-lg border border-dashed border-[#77f29b]/40 text-lg text-[#77f29b] hover:bg-[#77f29b]/10">+</button>
    </div>
    {open && <div className="mt-2 max-w-sm overflow-hidden rounded-xl border border-white/10 bg-[#171b19] shadow-xl">
      <div className="p-2"><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search emojis" aria-label="Search emojis" className="h-9 w-full rounded-lg border border-white/10 bg-[#090b0a] px-3 text-sm text-white outline-none focus:border-[#77f29b]/60" /></div>
      <div className="flex gap-1 overflow-x-auto border-y border-white/10 px-2 py-1">
        <button type="button" onClick={() => {setSearch("");setCategory("recent");}} className="rounded-lg px-2 py-1">◷</button>
        {CATEGORIES.map(group => <button key={group.id} type="button" title={group.label} onClick={() => {setSearch("");setCategory(group.id);}} className={`rounded-lg px-2 py-1 text-lg ${category===group.id&&!search?"bg-[#77f29b]/15":""}`}>{group.icon}</button>)}
      </div>
      <div className="grid max-h-44 grid-cols-8 gap-1 overflow-y-auto p-2">
        {options.map(option => <button key={option.emoji} type="button" title={option.name} aria-label={option.name} onClick={() => void toggle(postId,option.emoji)} className="aspect-square rounded-lg text-xl hover:bg-white/10">{option.emoji}</button>)}
        {!options.length && <p className="col-span-full py-4 text-center text-xs text-zinc-500">No matching emojis.</p>}
      </div>
      <div className="flex justify-end border-t border-white/10 p-2"><button type="button" onClick={() => setOpen(false)} className="rounded-lg px-3 py-1 text-xs font-semibold text-[#77f29b]">Done</button></div>
    </div>}
  </div>;
}
