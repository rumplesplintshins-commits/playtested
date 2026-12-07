const TWITCH_ARTWORK_URLS = {
  avatar: "https://banner.yt/twitch/thedukeof_spook/avatar.webp",
  banner: "https://banner.yt/twitch/thedukeof_spook.webp",
} as const;

type ArtworkAsset = keyof typeof TWITCH_ARTWORK_URLS;

export const revalidate = 3600;

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ asset: string }> }
) {
  const { asset } = await params;

  if (asset !== "avatar" && asset !== "banner") {
    return new Response("Not found", { status: 404 });
  }

  const artworkAsset = asset as ArtworkAsset;

  try {
    const upstream = await fetch(TWITCH_ARTWORK_URLS[artworkAsset], {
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
