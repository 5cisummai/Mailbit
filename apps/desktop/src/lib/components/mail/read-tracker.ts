/** Tracks successful read mutations and coalesces overlapping requests. */
export function createReadTracker() {
  let revision = 0;
  const pending = new Map<string, Promise<void>>();
  const readRevisions = new Map<string, number>();
  const key = (mailboxId: string, messageId: string) => JSON.stringify([mailboxId, messageId]);

  return {
    snapshot: () => revision,
    wasReadSince: (mailboxId: string, messageId: string, snapshot: number) =>
      (readRevisions.get(key(mailboxId, messageId)) ?? 0) > snapshot,
    markRead(mailboxId: string, messageId: string, send: () => Promise<unknown>): Promise<void> {
      const messageKey = key(mailboxId, messageId);
      const existing = pending.get(messageKey);
      if (existing) return existing;
      const operation = Promise.resolve().then(send).then(() => {
        readRevisions.set(messageKey, ++revision);
      }).finally(() => {
        pending.delete(messageKey);
      });
      pending.set(messageKey, operation);
      return operation;
    },
  };
}
