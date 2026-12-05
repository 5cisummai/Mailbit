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

/** Split a header like `To:` into mailboxes, respecting quotes and angle brackets. */
export function parseMailboxAddressList(value: string): { name: string; email?: string }[] {
  const trimmed = value.trim();
  if (!trimmed) return [];

  const parts: string[] = [];
  let current = "";
  let inQuotes = false;
  let inAngles = false;
  for (const char of trimmed) {
    if (char === '"' && !inAngles) inQuotes = !inQuotes;
    else if (char === "<" && !inQuotes) inAngles = true;
    else if (char === ">" && !inQuotes) inAngles = false;
    if (char === "," && !inQuotes && !inAngles) {
      if (current.trim()) parts.push(current.trim());
      current = "";
      continue;
    }
    current += char;
  }
  if (current.trim()) parts.push(current.trim());
  return parts.map(parseMailboxAddress);
}
