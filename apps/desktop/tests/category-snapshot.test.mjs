import { expect, test } from "bun:test";
import { acceptCategorySnapshot, clearMessageCategories, initialCategorySnapshot, rejectStaleTaxonomy } from "../src/lib/components/mail/category-snapshot.ts";

const taxonomy = (version, name = `Version ${version}`) => ({
  version, prompt: null, categories: [{ id: "shared", name, description: "Mail" }],
});

test("new page or detail versions invalidate previously loaded categories", () => {
  const first = acceptCategorySnapshot(initialCategorySnapshot(), taxonomy(1, "Old"), 0);
  expect(first.status).toBe("accepted");
  expect(first.changed).toBe(true);
  const second = acceptCategorySnapshot(first.state, taxonomy(2, "New"), first.state.revision);
  expect(second.changed).toBe(true);
  const firstPage = [{ id: "old", category: "shared", subject: "Old page" }];
  const oldRows = second.changed ? clearMessageCategories(firstPage) : firstPage;
  expect(oldRows).toEqual([{ id: "old", category: undefined, subject: "Old page" }]);
  expect(firstPage[0].category).toBe("shared");
  expect(second.state.taxonomy.categories[0].name).toBe("New");
  expect(acceptCategorySnapshot(second.state, taxonomy(2, "New"), second.state.revision).changed).toBe(false);
});

test("late pages and detail responses cannot roll back a newer taxonomy", () => {
  const initial = initialCategorySnapshot();
  const first = acceptCategorySnapshot(initial, taxonomy(1), initial.revision);
  const requestRevision = first.state.revision;
  const newer = acceptCategorySnapshot(first.state, taxonomy(2), requestRevision);
  const old = acceptCategorySnapshot(newer.state, taxonomy(1), requestRevision);
  expect(old.status).toBe("stale");
  expect(old.state.taxonomy.version).toBe(2);
  expect(acceptCategorySnapshot(newer.state, null, requestRevision).status).toBe("stale");
});

test("null or malformed snapshots disable categories until a fresh response arrives", () => {
  const first = acceptCategorySnapshot(initialCategorySnapshot(), taxonomy(1), 0);
  const unavailable = acceptCategorySnapshot(first.state, null, first.state.revision);
  expect(unavailable.status).toBe("unavailable");
  expect(unavailable.state.taxonomy).toBeNull();
  expect(acceptCategorySnapshot(unavailable.state, taxonomy(1), first.state.revision).status).toBe("stale");
  const recovered = acceptCategorySnapshot(unavailable.state, taxonomy(1), unavailable.state.revision);
  expect(recovered.status).toBe("accepted");
  expect(recovered.changed).toBe(true);
  expect(acceptCategorySnapshot(recovered.state, { version: 2 }, recovered.state.revision).status).toBe("unavailable");
});

test("a 409 rejects outstanding snapshots for the conflicting version", () => {
  const first = acceptCategorySnapshot(initialCategorySnapshot(), taxonomy(1), 0);
  const conflicted = rejectStaleTaxonomy(first.state, 1);
  expect(conflicted.taxonomy).toBeNull();
  expect(acceptCategorySnapshot(conflicted, taxonomy(1), first.state.revision).status).toBe("stale");
  const refreshed = acceptCategorySnapshot(conflicted, taxonomy(2), conflicted.revision);
  expect(refreshed.status).toBe("accepted");
  expect(refreshed.state.taxonomy.version).toBe(2);
});
