import type { Taxonomy } from "../../settings/categorization";

type Request = <T>(path: string, options?: RequestInit) => Promise<T>;

export type CategoryBatch = {
  taxonomy: Taxonomy | null;
  results: { id: string; message?: { id: string; category?: string }; error?: string }[];
};

export async function refreshCategoryBatches<T>(
  request: Request,
  mailboxId: string,
  ids: string[],
  signal: AbortSignal,
  snapshot: () => T,
  apply: (batch: CategoryBatch, ids: string[], snapshot: T) => "continue" | "restart" | "stop",
  view?: number,
) {
  let failed = false;
  for (let offset = 0; offset < ids.length && !signal.aborted; offset += 20) {
    const batchIds = ids.slice(offset, offset + 20);
    const token = snapshot();
    let batch: CategoryBatch;
    try {
      batch = await request<CategoryBatch>(`/v1/mailboxes/${encodeURIComponent(mailboxId)}/messages/batch-get?fields=category${view === undefined ? "" : `&view=${view}`}`, {
        method: "POST",
        body: JSON.stringify({ ids: batchIds }),
        signal: AbortSignal.any([signal, AbortSignal.timeout(30_000)]),
      });
      if (signal.aborted) break;
      if (!Array.isArray(batch.results)) throw new Error("Invalid category batch.");
    } catch {
      if (!signal.aborted) failed = true;
      continue;
    }
    const results = new Map(batch.results.map((result) => [result.id, result]));
    if (batchIds.some((id) => !results.get(id)?.message || results.get(id)?.message?.id !== id)) failed = true;
    const action = apply(batch, batchIds, token);
    if (action !== "continue") return { failed, action };
  }
  return { failed, action: "stop" as const };
}
