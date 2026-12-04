export function emailLinkUrl(value: string | null): string | undefined {
  if (!value) return;
  const raw = value.trim();
  // Do not let URL's permissive normalization turn malformed input into a link.
  if (!/^https?:\/\/[^/\\?#]/i.test(raw) || /[\u0000-\u0020\u007f\\]/.test(raw)) return;
  try {
    const url = new URL(raw);
    if ((url.protocol === "http:" || url.protocol === "https:") && !url.username && !url.password) return url.href;
  } catch {
    // Invalid URLs are rendered as ordinary text.
  }
}
