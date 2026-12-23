const YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "youtu.be",
]);

function isGoogleDriveVideoUrl(url: URL): boolean {
  if (url.hostname.toLowerCase() !== "drive.google.com") return false;

  const filePath = url.pathname.match(/^\/file\/d\/([a-zA-Z0-9_-]{10,})\/view\/?$/);
  if (filePath) return true;

  if (url.pathname === "/open") {
    const fileId = url.searchParams.get("id") ?? "";
    return /^[a-zA-Z0-9_-]{10,}$/.test(fileId);
  }

  return false;
}

export function isAllowedSampleVideo(value: string): boolean {
  if (!value.trim()) return true;

  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:") return false;

    return YOUTUBE_HOSTS.has(url.hostname.toLowerCase()) || isGoogleDriveVideoUrl(url);
  } catch {
    return false;
  }
}
