import { expect, test } from "bun:test";
import { refreshCategoryBatches } from "../src/lib/components/mail/category-refresh.ts";
import { createCategoryCorrections } from "../src/lib/components/mail/category-corrections.ts";
import { acceptCategorySnapshot, clearMessageCategories, initialCategorySnapshot } from "../src/lib/components/mail/category-snapshot.ts";

const taxonomy = (version) => ({ version, prompt: null, categories: [] });

test("refreshes all loaded ids in bounded batches without changing pagination", async () => {
  const ids = Array.from({ length: 43 }, (_, index) => `message-${index}`);
  const calls = [];
  const refreshed = [];
  const request = async (path, options) => {
    const body = JSON.parse(options.body);
    calls.push({ path, ids: body.ids });
    return { taxonomy: taxonomy(2), results: body.ids.map((id) => ({ id, message: { id, category: "work" } })) };
  };
  const result = await refreshCategoryBatches(request, "mail/box", ids, new AbortController().signal,
    () => 1, (batch) => { refreshed.push(...batch.results.map((entry) => entry.id)); return "continue"; });
  expect(result.failed).toBe(false);
  expect(calls.map((call) => call.ids.length)).toEqual([20, 20, 3]);
  expect(calls.every((call) => call.path === "/v1/mailboxes/mail%2Fbox/messages/batch-get?fields=category")).toBe(true);
  expect(refreshed).toEqual(ids);
});

test("reports partial and request failures without skipping subsequent batches", async () => {
  const ids = Array.from({ length: 41 }, (_, index) => `message-${index}`);
  const applied = [];
  let call = 0;
  const request = async (_path, options) => {
    const batch = JSON.parse(options.body).ids;
    call++;
    if (call === 1) throw new Error("offline");
    return { taxonomy: taxonomy(2), results: batch.map((id, index) => index === 0
      ? { id, error: "Could not load message." } : { id, message: { id, category: "work" } }) };
  };
  const result = await refreshCategoryBatches(request, "box", ids, new AbortController().signal,
    () => 1, (_batch, batchIds) => { applied.push(...batchIds); return "continue"; });
  expect(result.failed).toBe(true);
  expect(call).toBe(3);
  expect(applied).toEqual(ids.slice(20));
});

test("a taxonomy transition stops old batches so remaining ids can be retried", async () => {
  const ids = Array.from({ length: 21 }, (_, index) => `message-${index}`);
  let calls = 0;
  const request = async (_path, options) => {
    calls++;
    return { taxonomy: taxonomy(3), results: JSON.parse(options.body).ids.map((id) => ({ id, message: { id } })) };
  };
  const result = await refreshCategoryBatches(request, "box", ids, new AbortController().signal,
    () => 1, () => "restart");
  expect(result.action).toBe("restart");
  expect(calls).toBe(1);
});

test("a canceled request cannot apply late results", async () => {
  const controller = new AbortController();
  let resolve;
  let applied = false;
  const task = refreshCategoryBatches(() => new Promise((done) => { resolve = done; }), "box", ["m1"], controller.signal,
    () => 1, () => { applied = true; return "continue"; });
  controller.abort();
  resolve({ taxonomy: taxonomy(1), results: [{ id: "m1", message: { id: "m1", category: "old" } }] });
  await task;
  expect(applied).toBe(false);
});

test("late batch results cannot undo a confirmed correction", async () => {
  const corrections = createCategoryCorrections(async (_path, options) => JSON.parse(options.body));
  let resolve;
  const task = refreshCategoryBatches(() => new Promise((done) => { resolve = done; }), "box", ["m1"],
    new AbortController().signal, () => corrections.snapshot(),
    (batch, _ids, revision) => {
      expect(corrections.merge("box", batch.results[0].message, revision, 1).category).toBe("team");
      return "continue";
    });
  await corrections.save("box", "m1", "team", 1);
  corrections.merge("box", { id: "m1", category: "team" }, corrections.snapshot(), 1);
  resolve({ taxonomy: taxonomy(1), results: [{ id: "m1", message: { id: "m1", category: "old" } }] });
  await task;
});

test("reclassifies older loaded rows after a version change and retries pending work", async () => {
  const corrections = createCategoryCorrections(async () => ({}));
  const first = acceptCategorySnapshot(initialCategorySnapshot(), taxonomy(1), 0);
  const changed = acceptCategorySnapshot(first.state, taxonomy(2), first.state.revision);
  let rows = clearMessageCategories([{ id: "m1", category: "old" }, { id: "m2", category: "old" }]);
  rows[0].category = "new";
  const nextCursor = "third-page";
  let classified = false;
  const request = async (_path, options) => ({
    taxonomy: taxonomy(2),
    results: JSON.parse(options.body).ids.map((id) => ({
      id, message: { id, ...(classified ? { category: "new" } : {}) },
    })),
  });
  async function refresh() {
    const ids = rows.filter((row) => row.category == null).map((row) => row.id);
    await refreshCategoryBatches(request, "box", ids, new AbortController().signal,
      () => corrections.snapshot(), (batch, _ids, revision) => {
        rows = rows.map((row) => {
          const entry = batch.results.find((result) => result.id === row.id);
          return entry ? { ...row, category: corrections.merge("box", entry.message, revision, changed.state.taxonomy.version).category } : row;
        });
        return "continue";
      });
  }
  await refresh();
  expect(rows[1].category).toBeUndefined();
  classified = true;
  await refresh();
  expect(rows.map((row) => row.category)).toEqual(["new", "new"]);
  expect(nextCursor).toBe("third-page");
});
