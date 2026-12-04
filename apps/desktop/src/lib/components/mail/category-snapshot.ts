import type { Taxonomy } from "../../settings/categorization";

export type CategorySnapshotState = {
  taxonomy: Taxonomy | null;
  minimumVersion: number;
  revision: number;
};

export const initialCategorySnapshot = (): CategorySnapshotState => ({
  taxonomy: null,
  minimumVersion: 1,
  revision: 0,
});

export function clearMessageCategories<T extends { category?: string }>(messages: T[]): T[] {
  return messages.map((message) => ({ ...message, category: undefined }));
}

export function validTaxonomy(value: unknown): value is Taxonomy {
  if (!value || typeof value !== "object") return false;
  const taxonomy = value as Taxonomy;
  return Number.isInteger(taxonomy.version) && taxonomy.version >= 1 &&
    (taxonomy.prompt === null || typeof taxonomy.prompt === "string") &&
    Array.isArray(taxonomy.categories) &&
    taxonomy.categories.every((category) => category && typeof category.id === "string" &&
      typeof category.name === "string" && typeof category.description === "string");
}

export function acceptCategorySnapshot(state: CategorySnapshotState, value: unknown, requestRevision: number) {
  if (!validTaxonomy(value)) {
    if (requestRevision !== state.revision) return { state, status: "stale" as const, changed: false };
    return {
      state: { ...state, taxonomy: null, revision: state.revision + 1 },
      status: "unavailable" as const,
      changed: true,
    };
  }
  if (value.version < state.minimumVersion ||
      (!state.taxonomy && requestRevision !== state.revision && value.version === state.minimumVersion)) {
    return { state, status: "stale" as const, changed: false };
  }
  const changed = state.taxonomy?.version !== value.version;
  return {
    state: {
      taxonomy: value,
      minimumVersion: value.version,
      revision: state.revision + (changed ? 1 : 0),
    },
    status: "accepted" as const,
    changed,
  };
}

export function rejectStaleTaxonomy(state: CategorySnapshotState, version: number): CategorySnapshotState {
  return {
    taxonomy: null,
    minimumVersion: Math.max(state.minimumVersion, version + 1),
    revision: state.revision + 1,
  };
}
