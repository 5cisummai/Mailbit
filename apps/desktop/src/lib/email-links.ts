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

export function emailTextParts(text: string) {
  const parts: { text: string; url?: string }[] = [];
  let cursor = 0;
  for (const match of text.matchAll(/https?:\/\/[^\s<>"']+/gi)) {
    let label = match[0].replace(/[.,;:!?]+$/, "");
    while (label.endsWith(")") && label.split(")").length > label.split("(").length) label = label.slice(0, -1);
    const url = emailLinkUrl(label);
    if (!url) continue;
    if (match.index > cursor) parts.push({ text: text.slice(cursor, match.index) });
    parts.push({ text: label, url });
    cursor = match.index + label.length;
  }
  if (cursor < text.length) parts.push({ text: text.slice(cursor) });
  return parts;
}
