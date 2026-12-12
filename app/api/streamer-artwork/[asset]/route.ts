const TWITCH_ARTWORK_URLS = {
  dukeofspook: {
    avatar: "https://banner.yt/twitch/thedukeof_spook/avatar.webp",
    banner: "https://banner.yt/twitch/thedukeof_spook.webp",
  },
  sunf1tch: {
    avatar: "https://banner.yt/twitch/sunf1tch/avatar.webp",
    banner: "https://banner.yt/twitch/sunf1tch.webp",
  },
} as const;

type StreamerSlug = keyof typeof TWITCH_ARTWORK_URLS;
type ArtworkAsset = "avatar" | "banner";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ asset: string }> }
) {
  const { asset } = await params;
  if (asset !== "avatar" && asset !== "banner") {
    return new Response("Not found", { status: 404 });
  }

  const requestedStreamer = new URL(request.url).searchParams.get("streamer") || "dukeofspook";
  if (!Object.prototype.hasOwnProperty.call(TWITCH_ARTWORK_URLS, requestedStreamer)) {
    return new Response("Not found", { status: 404 });
  }

  const streamer = requestedStreamer as StreamerSlug;
  const artworkAsset = asset as ArtworkAsset;

  try {
    const upstream = await fetch(TWITCH_ARTWORK_URLS[streamer][artworkAsset], {
      headers: { Accept: "image/webp" },
      next: { revalidate: 3600 },
    });

    if (!upstream.ok) {
      return new Response("Streamer artwork unavailable", {
        status: upstream.status,
        headers: { "Cache-Control": "no-store" },
      });
    }

    const contentType = upstream.headers.get("content-type");
    if (!contentType?.startsWith("image/")) {
      return new Response("Unexpected artwork response", { status: 502 });
    }

    return new Response(upstream.body, {
      headers: {
        "Content-Type": contentType,
        "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return new Response("Unable to retrieve streamer artwork", {
      status: 502,
      headers: { "Cache-Control": "no-store" },
    });
  }
}
