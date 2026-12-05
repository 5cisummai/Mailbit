export const messageCategories = {
  primary: "Primary",
  updates: "Updates",
  promotions: "Promotions",
  newsletters: "Newsletters",
  uncategorized: "Uncategorized",
} as const;

export type MessageCategory = string;

type Request = (path: string, options: RequestInit) => Promise<unknown>;

export function createCategoryCorrections(request: Request) {
  let revision = 0;
  const saved = new Map<string, { category: MessageCategory | undefined; revision: number; version: number; manual: boolean }>();
  const key = (mailboxId: string, messageId: string, version: number) => JSON.stringify([mailboxId, messageId, version]);

  return {
    snapshot: () => ++revision,
    async save(mailboxId: string, messageId: string, category: MessageCategory, version: number) {
      const result = await request(
        `/v1/mailboxes/${encodeURIComponent(mailboxId)}/messages/${encodeURIComponent(messageId)}/category`,
        { method: "PUT", body: JSON.stringify({ category, version }) },
      );
      if (!result || typeof result !== "object" || !("category" in result) || result.category !== category ||
          !("version" in result) || result.version !== version) {
        throw new Error("The server did not confirm the requested category.");
      }
      saved.set(key(mailboxId, messageId, version), { category, revision: ++revision, version, manual: true });
      return category;
    },
    merge<T extends { id: string; category?: string }>(mailboxId: string, message: T, snapshot: number, version?: number): T {
      if (version === undefined) return message;
      const messageKey = key(mailboxId, message.id, version);
      const correction = saved.get(messageKey);
      if (!correction || correction.version < version) {
        saved.set(messageKey, { category: message.category, revision: snapshot, version, manual: false });
        return message;
      }
      if (correction.version > version) return message;
      if (correction.revision > snapshot || (correction.manual && message.category == null)) {
        return { ...message, category: correction.category };
      }
      saved.set(messageKey, { category: message.category, revision: snapshot, version, manual: false });
      return message;
    },
  };
}
