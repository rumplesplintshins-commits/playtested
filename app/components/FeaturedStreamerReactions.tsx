"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase";

type Reaction = { emoji: string; reaction_count: number; reacted_by_me: boolean };
type EmojiOption = { emoji: string; name: string };
export type Category = { id: string; label: string; icon: string; emojis: EmojiOption[] };
const make = (items: string): EmojiOption[] => {
  const seen = new Set<string>();
  return items.trim().split(/\s+(?=\S+\|)/).filter(Boolean).flatMap((item) => {
    const [emoji, ...words] = item.split("|");
    if (!emoji || seen.has(emoji)) return [];
    seen.add(emoji);
    return [{ emoji, name: words.join(" ") }];
  });
};
export const CATEGORIES: Category[] = [
  { id: "smileys", label: "Smileys & emotion", icon: "😀", emojis: make(`
😀|grinning face 😃|big eyes smile 😄|smiling eyes 😁|beaming 😆|laugh squint 😅|sweat smile 🤣|rofl 😂|joy tears 🙂|slight smile 🙃|upside down 😉|wink 😊|blush 😇|angel 🥰|love hearts 😍|heart eyes 🤩|star struck 😘|kiss 😋|yum 😜|tongue 🤪|zany 🤗|hug 🤭|giggle 🫢|gasp 🫣|peek 🤫|shush 🤔|thinking 🫡|salute 🤐|zip mouth 🤨|raised eyebrow 😐|neutral 😏|smirk 🙄|eye roll 😬|grimace 😌|relieved 😴|sleep 😷|mask 🤒|sick 🤢|nauseated 🤮|vomit 🥵|hot 🥶|cold 🥴|woozy 🤯|mind blown 🤠|cowboy 🥳|party 😎|cool 🤓|nerd 😕|confused 😟|worried 🙁|sad 😮|surprised 😳|flushed 🥺|pleading 🥹|tears 😢|cry 😭|sob 😱|scream 😤|triumph 😡|angry 🤬|swearing 😈|devil 💀|skull ☠️|crossbones 💩|poop 🤡|clown 👻|ghost 👽|alien 👾|space invader 🤖|robot 🎃|pumpkin 😺|cat smile 🙈|see no evil 🙉|hear no evil 🙊|speak no evil 💋|kiss mark 💯|hundred perfect 💥|boom 💫|dizzy 💦|sweat 💨|dash 💬|speech bubble 💤|zzz
`) },
  { id: "people", label: "People & body", icon: "👋", emojis: make(`
👋|wave hello 🤚|raised back hand 🖐️|hand ✋|raised hand 🖖|vulcan salute 👌|ok 🤌|pinched fingers 🤏|pinch ✌️|peace victory 🤞|crossed fingers 🫰|finger heart 🤟|love you 🤘|rock on 🤙|call me 👈|point left 👉|point right 👆|point up 👇|point down 🫵|point at you 👍|thumbs up like 👎|thumbs down ✊|fist 👊|fist bump 🤛|left fist 🤜|right fist 👏|clap applause 🙌|celebrate 🫶|heart hands 👐|open hands 🤲|palms up 🤝|handshake 🙏|thanks pray 💅|nail polish 🤳|selfie 💪|muscle strong 🦾|robot arm 🦿|robot leg 🧠|brain 🫀|heart anatomy 🦷|tooth 👀|eyes 👁️|eye 👅|tongue 👄|mouth 👶|baby 👦|boy 👧|girl 🧑|person 👨|man 👩|woman 👴|old man 👵|old woman 🧑‍💻|technologist 🧑‍🎤|singer 🧑‍🚀|astronaut 🧑‍🔬|scientist 🕵️|detective 💃|dancer 🕺|dancing 🧘|meditation 🏃|running 🚶|walking 🧗|climbing 🏋️|weightlifting 🤸|gymnastics 🏄|surfing 🏊|swimming 🚴|cycling
`) },
  { id: "animals", label: "Animals & nature", icon: "🐻", emojis: make(`
🐶|dog 🐱|cat 🐭|mouse 🐹|hamster 🐰|rabbit 🦊|fox 🐻|bear 🐼|panda 🐨|koala 🐯|tiger 🦁|lion 🐮|cow 🐷|pig 🐸|frog 🐵|monkey 🐔|chicken 🐧|penguin 🐦|bird 🦆|duck 🦅|eagle 🦉|owl 🦇|bat 🐺|wolf 🦄|unicorn 🐝|bee 🦋|butterfly 🐌|snail 🐞|ladybug 🐜|ant 🕷️|spider 🐢|turtle 🐍|snake 🦎|lizard 🦖|t rex 🦕|dinosaur 🐙|octopus 🦑|squid 🦀|crab 🐠|tropical fish 🐟|fish 🐬|dolphin 🐳|whale 🦈|shark 🐊|crocodile 🦓|zebra 🦍|gorilla 🐘|elephant 🦒|giraffe 🦘|kangaroo 🦙|llama 🐐|goat 🦌|deer 🦝|raccoon 🦥|sloth 🌵|cactus 🌲|evergreen 🌳|tree 🌴|palm tree 🌱|seedling 🌿|herb 🍀|luck 🍁|maple leaf 🌷|tulip 🌹|rose 🌸|cherry blossom 🌻|sunflower 🌞|sun face 🌙|moon ⭐|star 🌟|glowing star ✨|sparkles ⚡|lightning ☄️|comet 🔥|fire 🌈|rainbow ☀️|sun 🌧️|rain ❄️|snowflake 🌊|wave
`) },
  { id: "food", label: "Food & drink", icon: "🍔", emojis: make(`
🍏|green apple 🍎|red apple 🍐|pear 🍊|orange 🍋|lemon 🍌|banana 🍉|watermelon 🍇|grapes 🍓|strawberry 🫐|blueberries 🍒|cherries 🍑|peach 🥭|mango 🍍|pineapple 🥝|kiwi 🍅|tomato 🍆|aubergine 🥑|avocado 🥦|broccoli 🥒|cucumber 🌶️|chilli 🌽|corn 🥕|carrot 🧄|garlic 🧅|onion 🥔|potato 🥐|croissant 🥯|bagel 🍞|bread 🧀|cheese 🥚|egg 🥞|pancakes 🥓|bacon 🥩|steak 🍗|chicken leg 🌭|hot dog 🍔|burger 🍟|fries 🍕|pizza 🥪|sandwich 🌮|taco 🌯|burrito 🥗|salad 🍝|spaghetti 🍜|ramen 🍣|sushi 🍱|bento 🥟|dumpling 🍚|rice 🍦|ice cream 🍨|dessert 🧁|cupcake 🍰|cake 🎂|birthday cake 🍭|lollipop 🍬|candy 🍫|chocolate 🍿|popcorn 🍩|doughnut 🍪|cookie 🥛|milk ☕|coffee 🫖|teapot 🍵|tea 🧃|juice 🧋|bubble tea 🥤|soft drink 🍺|beer 🍻|cheers 🥂|toast 🍷|wine 🍸|cocktail 🍹|tropical drink 🧊|ice
`) },
  { id: "activities", label: "Activities", icon: "⚽", emojis: make(`
⚽|football soccer 🏀|basketball 🏈|american football ⚾|baseball 🎾|tennis 🏐|volleyball 🏉|rugby 🎱|pool billiards 🏓|ping pong 🏸|badminton 🏒|hockey 🥍|lacrosse 🏏|cricket 🥅|goal net ⛳|golf 🎣|fishing 🥊|boxing 🥋|martial arts 🛹|skateboard ⛸️|ice skate 🎿|ski 🏂|snowboard 🏋️|weightlifting 🤼|wrestling 🤸|gymnastics 🏄|surfing 🏊|swimming 🚴|cycling 🎮|video game gaming controller 🕹️|joystick 🎲|dice ♟️|chess 🧩|puzzle 🧸|teddy bear 🪩|disco ball 🎯|target 🎳|bowling 🎭|performing arts 🎨|art 🎤|microphone 🎧|headphones 🎷|saxophone 🎸|guitar 🎹|piano 🎺|trumpet 🎻|violin 🥁|drum 🎬|movie 🎟️|ticket 🏆|trophy 🥇|gold medal 🥈|silver medal 🥉|bronze medal 🎉|party popper 🎊|confetti 🎈|balloon 🎁|gift 🎃|halloween 🎆|fireworks
`) },
  { id: "travel", label: "Travel & places", icon: "🚗", emojis: make(`
🚗|car 🚕|taxi 🚙|suv 🚌|bus 🏎️|race car 🚓|police car 🚑|ambulance 🚒|fire engine 🚚|truck 🚜|tractor 🛵|scooter 🏍️|motorcycle 🚲|bicycle 🚁|helicopter ✈️|airplane 🛫|departure 🛬|arrival 🚀|rocket 🛰️|satellite 🚢|ship ⛵|sailboat ⚓|anchor 🗺️|world map 🗽|statue liberty 🏰|castle 🎡|ferris wheel 🎢|roller coaster 🏖️|beach 🏝️|island 🏜️|desert 🌋|volcano ⛰️|mountain 🏕️|camping ⛺|tent 🏠|house 🏡|house garden 🏢|office 🏥|hospital 🏨|hotel 🏫|school 🏭|factory ⛪|church 🕌|mosque 🌃|night city 🌅|sunrise 🌉|bridge 🌌|milky way
`) },
  { id: "objects", label: "Objects", icon: "💡", emojis: make(`
⌚|watch 📱|phone 💻|laptop ⌨️|keyboard 🖥️|desktop 🖱️|mouse 🖨️|printer 📷|camera 📸|camera flash 🎥|video camera 📞|telephone 🔋|battery 🪫|low battery 💡|light bulb 🔦|flashlight 🕯️|candle 💸|money flying 💵|dollar 💷|pound 💶|euro 💰|money bag 💳|credit card 🪙|coin 💎|diamond 🧰|toolbox 🔧|wrench 🪛|screwdriver 🔨|hammer ⚙️|gear 🧲|magnet 🧪|test tube 🧬|dna 🔬|microscope 🔭|telescope 💊|pill 🩹|bandage 🚪|door 🪞|mirror 🛏️|bed 🛋️|sofa 🪑|chair 🚿|shower 🛁|bathtub 🧹|broom 🧺|basket 🧻|toilet paper 🧼|soap 🫧|bubbles 🪥|toothbrush 🛒|shopping cart 🪄|magic wand 📚|books 📖|book 📝|memo ✏️|pencil 🖊️|pen 📌|pushpin ✂️|scissors 🔒|lock 🔓|unlock 🔑|key 🛡️|shield ⚔️|crossed swords 👑|crown 🎩|top hat 🧢|cap 🥾|boot 👟|sneaker 💍|ring 🎒|backpack
`) },
  { id: "symbols", label: "Symbols", icon: "💯", emojis: make(`
❤️|red heart 🧡|orange heart 💛|yellow heart 💚|green heart 💙|blue heart 💜|purple heart 🖤|black heart 🤍|white heart 🤎|brown heart 🩷|pink heart 🩵|light blue heart 🩶|grey heart 💔|broken heart 💕|two hearts 💞|revolving hearts 💓|beating heart 💗|growing heart 💖|sparkling heart 💘|heart arrow 💝|heart gift ☮️|peace ✝️|cross ☪️|star crescent 🕉️|om ☯️|yin yang ⚛️|atom ♈|aries ♉|taurus ♊|gemini ♋|cancer ♌|leo ♍|virgo ♎|libra ♏|scorpio ♐|sagittarius ♑|capricorn ♒|aquarius ♓|pisces ❌|cross mark ⭕|circle 🛑|stop ⛔|prohibited 🚫|no entry ❗|exclamation ❓|question ‼️|double exclamation ⁉️|interrobang ⚠️|warning ♻️|recycling ✅|check mark ☑️|checkbox ✔️|check ❎|cross button ➕|plus ➖|minus ➗|divide ✖️|multiply 🔴|red circle 🟠|orange circle 🟡|yellow circle 🟢|green circle 🔵|blue circle 🟣|purple circle ⚫|black circle ⚪|white circle ⭐|star 🌟|glowing star ✨|sparkles 🔔|bell 🔕|bell off 🔊|volume 🔇|muted 📣|megaphone 🔒|lock 🔓|unlock
`) },
  { id: "flags", label: "Flags", icon: "🏁", emojis: make(`
🏁|chequered flag 🚩|red flag 🎌|crossed flags 🏴|black flag 🏳️|white flag 🏳️‍🌈|rainbow flag 🏳️‍⚧️|transgender flag 🏴‍☠️|pirate flag 🇬🇧|United Kingdom UK Britain 🇺🇸|United States USA 🇨🇦|Canada 🇦🇺|Australia 🇳🇿|New Zealand 🇮🇪|Ireland 🇫🇷|France 🇩🇪|Germany 🇮🇹|Italy 🇪🇸|Spain 🇵🇹|Portugal 🇳🇱|Netherlands 🇧🇪|Belgium 🇨🇭|Switzerland 🇦🇹|Austria 🇸🇪|Sweden 🇳🇴|Norway 🇩🇰|Denmark 🇫🇮|Finland 🇵🇱|Poland 🇺🇦|Ukraine 🇷🇺|Russia 🇯🇵|Japan 🇰🇷|South Korea 🇨🇳|China 🇮🇳|India 🇧🇷|Brazil 🇲🇽|Mexico 🇦🇷|Argentina 🇿🇦|South Africa 🇹🇷|Turkey 🇬🇷|Greece 🇮🇸|Iceland 🇨🇿|Czechia 🇭🇷|Croatia 🇮🇩|Indonesia 🇵🇭|Philippines 🇸🇬|Singapore 🇹🇭|Thailand 🇸🇦|Saudi Arabia 🇦🇪|United Arab Emirates 🇪🇬|Egypt 🇳🇬|Nigeria 🇯🇲|Jamaica
`) },
];

const RECENT_KEY = "playtested-featured-streamer-recent-emojis";

export default function FeaturedStreamerReactions({ slug }: { slug: string }) {
  const [reactions, setReactions] = useState<Reaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [activeCategory, setActiveCategory] = useState("recent");
  const [recentEmojis, setRecentEmojis] = useState<string[]>(() => {
    try {
      if (typeof window === "undefined") return [];
      const stored = window.localStorage.getItem(RECENT_KEY);
      return stored ? JSON.parse(stored).filter((item: unknown) => typeof item === "string").slice(0, 32) : [];
    } catch { return []; }
  });
  const [busyEmoji, setBusyEmoji] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const selectedCount = reactions.filter((r) => r.reacted_by_me).length;
  const selectedEmojis = new Set(reactions.filter((r) => r.reacted_by_me).map((r) => r.emoji));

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

  const allEmojis = useMemo(() => Array.from(new Map(CATEGORIES.flatMap((category) => category.emojis).map((item) => [item.emoji, item])).values()), []);
  const recentOptions = useMemo(() => recentEmojis.map((emoji) => allEmojis.find((item) => item.emoji === emoji) ?? { emoji, name: "recent emoji" }), [allEmojis, recentEmojis]);
  const filteredOptions = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (term) return allEmojis.filter((item) => item.name.toLowerCase().includes(term) || item.emoji.includes(term));
    if (activeCategory === "recent") return recentOptions.length ? recentOptions : CATEGORIES[0].emojis.slice(0, 32);
    return CATEGORIES.find((category) => category.id === activeCategory)?.emojis ?? CATEGORIES[0].emojis;
  }, [activeCategory, allEmojis, recentOptions, search]);

  function rememberEmoji(emoji: string) {
    setRecentEmojis((current) => {
      const next = [emoji, ...current.filter((item) => item !== emoji)].slice(0, 32);
      try { window.localStorage.setItem(RECENT_KEY, JSON.stringify(next)); } catch { /* Optional. */ }
      return next;
    });
  }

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
    const { error } = await supabase.rpc("toggle_featured_streamer_reaction", { p_slug: slug, p_emoji: emoji });
    if (error) {
      setMessage(error.message.includes("3 reactions") ? "You can choose up to 3 different reactions for this streamer." : error.message);
    } else {
      rememberEmoji(emoji);
      await loadReactions();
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
        <span className="rounded-full border border-violet-300/20 bg-violet-400/10 px-2.5 py-1 text-[11px] font-semibold text-violet-200">{selectedCount}/3 selected</span>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        {reactions.map((reaction) => (
          <button key={reaction.emoji} type="button" onClick={() => void toggleReaction(reaction.emoji)} disabled={Boolean(busyEmoji)} aria-pressed={reaction.reacted_by_me} aria-label={`${reaction.emoji}, ${reaction.reaction_count} reactions${reaction.reacted_by_me ? ", your reaction" : ""}`} className={`inline-flex min-h-10 items-center gap-2 rounded-xl border px-3 py-2 text-sm transition disabled:opacity-60 ${reaction.reacted_by_me ? "border-violet-300/80 bg-violet-500/20 text-white" : "border-white/10 bg-white/[0.04] text-zinc-200 hover:border-violet-300/40"}`}>
            <span className="text-lg leading-none">{reaction.emoji}</span><span className="min-w-3 tabular-nums text-xs font-semibold">{reaction.reaction_count}</span>
          </button>
        ))}
        <button type="button" onClick={() => { setPickerOpen((open) => !open); setMessage(""); }} aria-expanded={pickerOpen} aria-label="Add a reaction" className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-dashed border-violet-300/40 bg-violet-500/[0.07] text-xl text-violet-200 hover:bg-violet-500/15">+</button>
        {!loading && reactions.length === 0 && <span className="text-xs text-zinc-500">Be the first to react.</span>}
      </div>

      {pickerOpen && (
        <div className="mt-3 overflow-hidden rounded-xl border border-violet-300/20 bg-[#17161c] shadow-xl">
          <div className="flex flex-col gap-2 border-b border-white/10 p-3 sm:flex-row sm:items-center">
            <div className="relative min-w-0 flex-1">
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400"><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></svg>
              <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search emojis" aria-label="Search emojis" className="h-10 w-full rounded-lg border border-white/10 bg-[#0d0c11] pl-9 pr-3 text-sm text-white outline-none placeholder:text-zinc-500 focus:border-violet-300/70" />
            </div>
            <button type="button" onClick={() => { setSearch(""); setActiveCategory("recent"); }} className="h-10 shrink-0 rounded-lg border border-white/10 px-3 text-xs font-semibold text-zinc-300 hover:bg-white/10">Reset</button>
            <button type="button" onClick={() => setPickerOpen(false)} aria-label="Close emoji picker" className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-lg text-zinc-400 hover:bg-white/10 hover:text-white sm:inline-flex">×</button>
          </div>
          <div className="flex gap-1 overflow-x-auto border-b border-white/10 px-2 py-2" role="tablist" aria-label="Emoji categories">
            <button type="button" role="tab" aria-selected={!search && activeCategory === "recent"} onClick={() => { setSearch(""); setActiveCategory("recent"); }} title="Frequently used" className={`flex h-9 min-w-9 items-center justify-center rounded-lg px-2 text-lg ${!search && activeCategory === "recent" ? "bg-violet-500/25 text-white" : "text-zinc-400 hover:bg-white/10"}`}>◷</button>
            {CATEGORIES.map((category) => <button key={category.id} type="button" role="tab" aria-selected={!search && activeCategory === category.id} onClick={() => { setSearch(""); setActiveCategory(category.id); }} title={category.label} className={`flex h-9 min-w-9 items-center justify-center rounded-lg px-2 text-lg ${!search && activeCategory === category.id ? "bg-violet-500/25 text-white" : "text-zinc-400 hover:bg-white/10"}`}>{category.icon}</button>)}
          </div>
          <div className="flex items-center justify-between px-3 pt-3">
            <p className="text-xs font-semibold text-zinc-300">{search ? `Search results for “${search}”` : activeCategory === "recent" ? "Frequently used" : CATEGORIES.find((category) => category.id === activeCategory)?.label}</p>
            <span className="text-[10px] text-zinc-500">{filteredOptions.length} emojis</span>
          </div>
          <div className="grid max-h-64 grid-cols-8 gap-1 overflow-y-auto p-3 sm:grid-cols-10 md:grid-cols-12">
            {filteredOptions.map((option) => {
              const selected = selectedEmojis.has(option.emoji);
              const atLimit = selectedCount >= 3 && !selected;
              return <button key={option.emoji} type="button" title={option.name} aria-label={option.name} aria-pressed={selected} disabled={atLimit || Boolean(busyEmoji)} onClick={() => void toggleReaction(option.emoji)} className={`flex aspect-square min-w-0 items-center justify-center rounded-lg text-[25px] leading-none transition hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-violet-300 disabled:cursor-not-allowed disabled:opacity-30 ${selected ? "bg-violet-500/25 ring-1 ring-violet-300/70" : ""}`}>{option.emoji}</button>;
            })}
            {filteredOptions.length === 0 && <p className="col-span-full py-8 text-center text-xs text-zinc-500">No matching emojis. Try another search.</p>}
          </div>
          <div className="flex items-center justify-between gap-3 border-t border-white/10 px-3 py-2.5">
            <p className="text-[10px] text-zinc-500">Choose up to 3 reactions. Select one again to remove it.</p>
            <button type="button" onClick={() => setPickerOpen(false)} className="rounded-md px-2 py-1 text-xs font-semibold text-violet-200 hover:bg-violet-500/15">Done</button>
          </div>
        </div>
      )}
      {message && <p role="status" className="mt-3 text-xs text-amber-200">{message}</p>}
      {loading && <p className="mt-3 text-xs text-zinc-500">Loading reactions...</p>}
    </section>
  );
}
