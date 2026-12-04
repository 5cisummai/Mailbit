export type CategorizationProgress = {
  enabled: boolean;
  completed: number;
  pending: number;
  failed: number;
};

export const categoryDefinitions = [
  { name: "Primary", description: "Human or work correspondence" },
  { name: "Updates", description: "Transactional messages and account notifications" },
  { name: "Promotions", description: "Offers and marketing" },
  { name: "Newsletters", description: "Recurring editorial content" },
] as const;

type Request = <T>(path: string, options?: RequestInit) => Promise<T>;

export function categorizationRequest(
  request: Request,
  mailboxId: string,
  method: "GET" | "POST" | "DELETE",
  signal: AbortSignal,
): Promise<CategorizationProgress> {
  return request<CategorizationProgress>(
    `/v1/mailboxes/${encodeURIComponent(mailboxId)}/categorization`,
    { method, signal },
  );
}
