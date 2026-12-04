export const messageCategories = {
  primary: "Primary",
  updates: "Updates",
  promotions: "Promotions",
  newsletters: "Newsletters",
  uncategorized: "Uncategorized",
} as const;

export type MessageCategory = keyof typeof messageCategories;

type Request = (path: string, options: RequestInit) => Promise<unknown>;

export function createCategoryCorrections(request: Request) {
  let revision = 0;
  const saved = new Map<string, { category: MessageCategory; revision: number }>();
  const key = (mailboxId: string, messageId: string) => JSON.stringify([mailboxId, messageId]);

  return {
    snapshot: () => revision,
    async save(mailboxId: string, messageId: string, category: MessageCategory) {
      const result = await request(
        `/v1/mailboxes/${encodeURIComponent(mailboxId)}/messages/${encodeURIComponent(messageId)}/category`,
        { method: "PUT", body: JSON.stringify({ category }) },
      );
      if (!result || typeof result !== "object" || !("category" in result) || result.category !== category) {
        throw new Error("The server did not confirm the requested category.");
      }
      saved.set(key(mailboxId, messageId), { category, revision: ++revision });
      return category;
    },
    merge<T extends { id: string; category?: string }>(mailboxId: string, message: T, snapshot: number): T {
      const messageKey = key(mailboxId, message.id);
      const correction = saved.get(messageKey);
      if (!correction) return message;
      if (correction.revision > snapshot || message.category == null) {
        return { ...message, category: correction.category };
      }
      saved.delete(messageKey);
      return message;
    },
  };
}
