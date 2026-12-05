export type CategoryDefinition = { id: string; name: string; description: string };
export type Taxonomy = { version: number; prompt: string | null; name?: string | null; builtin?: boolean; categories: CategoryDefinition[] };
export type CategoryProposal = { prompt: string; name?: string; categories: CategoryDefinition[] };

export type CategorizationProgress = {
  version?: number;
  enabled: boolean;
  completed: number;
  pending: number;
  failed: number;
  discovery?: { discovered: number; done: boolean; error: string | null } | null;
  syncError?: string | null;
  taxonomy: Taxonomy;
};

export function categoryCreationVersion(progress?: CategorizationProgress) {
  return progress?.version ?? progress?.taxonomy.version;
}

export const categoryDefinitions: CategoryDefinition[] = [
  { id: "primary", name: "Primary", description: "Human or work correspondence" },
  { id: "updates", name: "Updates", description: "Transactional messages and account notifications" },
  { id: "promotions", name: "Promotions", description: "Offers and marketing" },
  { id: "newsletters", name: "Newsletters", description: "Recurring editorial content" },
];

export const uncategorizedCategory: CategoryDefinition = { id: "uncategorized", name: "Uncategorized", description: "Messages without a category" };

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

export function clearCategorizationResults(request: Request, mailboxId: string, signal: AbortSignal) {
  return request<CategorizationProgress>(
    `/v1/mailboxes/${encodeURIComponent(mailboxId)}/categorization/results`,
    { method: "DELETE", signal },
  );
}

export function proposeCategories(request: Request, mailboxId: string, prompt: string, signal: AbortSignal): Promise<CategoryProposal> {
  return request<CategoryProposal>(`/v1/mailboxes/${encodeURIComponent(mailboxId)}/categorization/propose`, {
    method: "POST", body: JSON.stringify({ prompt }), signal,
  });
}

export function applyCategories(request: Request, mailboxId: string, proposal: CategoryProposal, version: number, signal: AbortSignal): Promise<unknown> {
  return request(`/v1/mailboxes/${encodeURIComponent(mailboxId)}/categorization/apply`, {
    method: "POST", body: JSON.stringify({ ...proposal, version }), signal,
  });
}

export function isValidProposal(value: unknown): value is CategoryProposal {
  if (!value || typeof value !== "object") return false;
  const proposal = value as CategoryProposal;
  return typeof proposal.prompt === "string" && Array.isArray(proposal.categories) &&
    proposal.categories.every((category) => category && typeof category.id === "string" &&
      typeof category.name === "string" && typeof category.description === "string") &&
    !proposalError(proposal);
}

export function proposalError(proposal: CategoryProposal): string {
  if (!proposal.prompt.trim()) return "Enter a prompt.";
  if (proposal.prompt.length > 2000 || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(proposal.prompt)) return "The prompt must be at most 2,000 characters and contain no control characters.";
  if (proposal.categories.length < 2 || proposal.categories.length > 8) return "A proposal must contain 2 to 8 categories.";
  const ids = new Set<string>();
  const names = new Set<string>();
  for (const category of proposal.categories) {
    const name = category.name.trim().toLowerCase();
    if (!/^[a-z][a-z0-9_-]{0,39}$/.test(category.id) || category.id === "uncategorized" || ids.has(category.id)) return "Category IDs must be unique, valid, and cannot use the reserved uncategorized ID.";
    if (!name || !category.description.trim()) return "Each category needs a name and description.";
    if (category.name.length > 80 || category.description.length > 300 || /[\x00-\x1f\x7f]/.test(category.name + category.description)) return "Names must be at most 80 characters and descriptions at most 300, without control characters.";
    if (names.has(name)) return "Category names must be unique.";
    ids.add(category.id);
    names.add(name);
  }
  return "";
}
