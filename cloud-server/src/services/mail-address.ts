/** Parse a single RFC 5322 mailbox like `Name <user@host>` into display name + email. */
export function parseMailboxAddress(value: string): { name: string; email?: string } {
  const trimmed = value.trim().replace(/\s+/g, " ");
  if (!trimmed) return { name: "Unknown sender" };

  const angled = trimmed.match(/^(?:"((?:\\.|[^"\\])*)"|([^<]*?))?\s*<\s*([^>]+?)\s*>$/);
  if (angled) {
    const quoted = angled[1]?.replace(/\\([\\"])/g, "$1");
    const unquoted = angled[2]?.trim();
    const email = angled[3].trim();
    const name = (quoted ?? unquoted ?? "").trim();
    return { name: name || email, email: email || undefined };
  }

  if (/^[^\s<>]+@[^\s<>]+$/.test(trimmed)) {
    return { name: trimmed, email: trimmed };
  }

  return { name: trimmed };
}
