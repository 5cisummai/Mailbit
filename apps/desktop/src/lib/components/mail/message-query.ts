import type { MailFolderId } from "./folders";

export function messagePagePath(
  mailboxId: string, folder: MailFolderId, view: number,
  { labels = [], category, cursor }: { labels?: readonly string[]; category?: string | null; cursor?: string } = {},
) {
  const params = new URLSearchParams({ limit: "30", folder, view: String(view) });
  for (const id of [...new Set(labels)].sort()) params.append("label", id);
  if (category) params.set("category", category);
  if (cursor) params.set("cursor", cursor);
  return `/v1/mailboxes/${encodeURIComponent(mailboxId)}/messages?${params}`;
}
