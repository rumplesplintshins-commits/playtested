"use client";

import type { ReactNode } from "react";

function linkLabel(rawUrl: string) {
  try {
    const url = new URL(rawUrl);
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    if (host === "playtested.co.uk" || host.endsWith(".playtested.co.uk")) return "Playtested link";
    if (host === "roblox.com" || host.endsWith(".roblox.com")) return "Play on Roblox";
    if (host === "store.steampowered.com" || host === "steamcommunity.com") return "View on Steam";
    if (host === "itch.io" || host.endsWith(".itch.io")) return "View on itch.io";
    return "Open link";
  } catch {
    return "Open link";
  }
}

function renderLinkedText(text: string): ReactNode[] {
  const urlPattern = /https?:\/\/[^\s<>"']+/gi;
  const nodes: ReactNode[] = [];
  let cursor = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = urlPattern.exec(text)) !== null) {
    let rawUrl = match[0];
    const trailing = rawUrl.match(/[),.!?;:]+$/)?.[0] ?? "";
    if (trailing) rawUrl = rawUrl.slice(0, -trailing.length);
    if (!rawUrl) continue;

    if (match.index > cursor) nodes.push(text.slice(cursor, match.index));
    let safeUrl: URL | null = null;
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol === "https:" || parsed.protocol === "http:") safeUrl = parsed;
    } catch {
      safeUrl = null;
    }

    nodes.push(safeUrl ? (
      <a
        key={key++}
        href={safeUrl.toString()}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`${linkLabel(rawUrl)} (opens in a new tab)`}
        className="my-1 inline-flex max-w-full items-center gap-2 rounded-lg border border-[#77f29b]/25 bg-[#77f29b]/[0.07] px-3 py-1.5 text-sm font-semibold text-[#9bffb5] transition hover:border-[#77f29b]/50 hover:bg-[#77f29b]/[0.12] hover:text-white"
      >
        <span>{linkLabel(rawUrl)}</span>
        <span aria-hidden="true" className="text-xs opacity-70">↗</span>
      </a>
    ) : match[0]);
    if (trailing) nodes.push(trailing);
    cursor = match.index + match[0].length;
  }

  if (cursor < text.length) nodes.push(text.slice(cursor));
  return nodes;
}

function getSafeLinks(body: string) {
  const matches = body.match(/https?:\/\/[^\s<>"']+/gi) ?? [];
  return matches.map((match) => match.replace(/[),.!?;:]+$/, "")).filter((value) => {
    try {
      const url = new URL(value);
      return url.protocol === "https:" || url.protocol === "http:";
    } catch {
      return false;
    }
  });
}

function LinkChip({ url }: { url: string }) {
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={linkLabel(url) + " (opens in a new tab)"}
      className="my-1 inline-flex max-w-full items-center gap-2 rounded-lg border border-[#77f29b]/25 bg-[#77f29b]/[0.07] px-3 py-1.5 text-sm font-semibold text-[#9bffb5] transition hover:border-[#77f29b]/50 hover:bg-[#77f29b]/[0.12] hover:text-white"
    >
      <span>{linkLabel(url)}</span>
      <span aria-hidden="true" className="text-xs opacity-70">↗</span>
    </a>
  );
}

export default function CommunityPostBody({
  body,
  compact = false,
}: {
  body: string;
  compact?: boolean;
}) {
  if (compact) {
    const links = getSafeLinks(body);
    const summary = body.replace(/https?:\/\/[^\s<>"']+/gi, "").replace(/\s+/g, " ").trim();
    const excerpt = summary.length > 240 ? summary.slice(0, 240).trimEnd() + "…" : summary;
    return (
      <div className="min-w-0 break-words text-sm leading-6 text-gray-400 sm:text-base">
        <p>{excerpt}</p>
        {links.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-2">
            {links.map((url, index) => <LinkChip key={url + index} url={url} />)}
          </div>
        )}
      </div>
    );
  }

  const paragraphs = body.split(/\n{2,}/);
  return (
    <div className="min-w-0 break-words whitespace-pre-wrap text-sm leading-6 text-gray-400 sm:text-base">
      {paragraphs.map((paragraph, index) => (
        <span key={index}>
          {index > 0 && <><br /><br /></>}
          {renderLinkedText(paragraph)}
        </span>
      ))}
    </div>
  );
}
