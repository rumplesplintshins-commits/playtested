import { NextRequest } from "next/server";

const OWNER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FILE_NAME = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,199}$/;
const ALLOWED_IMAGE_TYPES = new Set(["image/webp", "image/png", "image/jpeg", "image/avif", "image/gif"]);

export async function GET(request: NextRequest) {
  const objectPath = request.nextUrl.searchParams.get("path")?.trim() ?? "";
  const [owner, filename, extra] = objectPath.split("/");
  const ownerId = owner ?? "";
  const objectFilename = filename ?? "";
  if (extra !== undefined || !OWNER_ID.test(ownerId) || !FILE_NAME.test(objectFilename) || objectFilename.includes("..")) {
    return new Response("Invalid artwork path.", { status: 400, headers: { "Cache-Control": "no-store" } });
  }

  let backend: URL;
  try {
    backend = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "");
    if (!["https:", "http:"].includes(backend.protocol)) throw new Error("Unsupported Supabase URL.");
  } catch {
    return new Response("Artwork storage is unavailable.", { status: 503, headers: { "Cache-Control": "no-store" } });
  }

  const assetUrl = new URL(
    `/storage/v1/object/public/game-thumbnails/${encodeURIComponent(ownerId)}/${encodeURIComponent(objectFilename)}`,
    backend.origin
  );

  let upstream: Response | null = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const response = await fetch(assetUrl, { redirect: "error", cache: "no-store" });
      if (response.ok && response.body) {
        upstream = response;
        break;
      }
      // Missing files are permanent. Retry only transient upstream failures.
      if (response.status === 404) {
        return new Response("Artwork not found.", { status: 404, headers: { "Cache-Control": "no-store" } });
      }
      if (response.status < 500 && response.status !== 429) {
        return new Response("Artwork could not be loaded.", { status: 502, headers: { "Cache-Control": "no-store" } });
      }
    } catch {
      // Retry transient network failures before returning an unavailable response.
    }
    if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 150 * (attempt + 1)));
  }

  if (!upstream?.body) {
    return new Response("Artwork could not be loaded.", { status: 502, headers: { "Cache-Control": "no-store" } });
  }

  const contentType = (upstream.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (!ALLOWED_IMAGE_TYPES.has(contentType)) {
    return new Response("Unsupported artwork format.", { status: 415, headers: { "Cache-Control": "no-store" } });
  }
  const contentLength = Number(upstream.headers.get("content-length") ?? 0);
  if (Number.isFinite(contentLength) && contentLength > 8 * 1024 * 1024) {
    return new Response("Artwork file is too large.", { status: 413, headers: { "Cache-Control": "no-store" } });
  }

  const headers = new Headers({
    "Content-Type": contentType,
    "Content-Disposition": "inline",
    "Cache-Control": "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800",
    "X-Content-Type-Options": "nosniff",
    "Cross-Origin-Resource-Policy": "same-origin",
  });
  const etag = upstream.headers.get("etag");
  if (etag) headers.set("ETag", etag);
  const length = upstream.headers.get("content-length");
  if (length) headers.set("Content-Length", length);
  return new Response(upstream.body, { status: 200, headers });
}
