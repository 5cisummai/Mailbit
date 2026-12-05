type Draft = { to: string; subject: string; body: string };

export const composeRequests = $state<{ pending: (Draft | null)[] }>({ pending: [] });

export function parseMailto(link: string) {
  const match = /^mailto:([^?#]*)(?:\?([^#]*))?$/i.exec(link);
  if (!match) throw new Error("This mail link is invalid.");
  const path = decodeURIComponent(match[1]);
  const headers = new URLSearchParams(match[2]?.replaceAll("+", "%2B"));
  const fields = new Map<string, string[]>();
  for (const [name, value] of headers) {
    const key = name.toLowerCase();
    fields.set(key, [...(fields.get(key) ?? []), value]);
  }
  return {
    to: [path, ...(fields.get("to") ?? [])].filter(Boolean).join(", ").replace(/[\r\n]/g, ""),
    subject: (fields.get("subject")?.[0] ?? "").replace(/[\r\n]/g, " "),
    body: fields.get("body")?.[0] ?? "",
    hasCopyRecipients: Boolean(fields.get("cc")?.some(Boolean) || fields.get("bcc")?.some(Boolean)),
  };
}
