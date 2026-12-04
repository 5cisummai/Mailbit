import { expect, test } from "bun:test";
import { createCategoryCorrections, messageCategories } from "../src/lib/components/mail/category-corrections.ts";

test("saves each supported category using the per-message endpoint", async () => {
  const calls = [];
  const corrections = createCategoryCorrections(async (path, options) => {
    calls.push({ path, ...options });
    return JSON.parse(options.body);
  });
  expect(Object.keys(messageCategories)).toEqual(["primary", "updates", "promotions", "newsletters", "uncategorized"]);
  for (const category of Object.keys(messageCategories)) {
    expect(await corrections.save("mail/box", "message?#", category, 3)).toBe(category);
    expect(calls.at(-1)).toEqual({
      path: "/v1/mailboxes/mail%2Fbox/messages/message%3F%23/category",
      method: "PUT",
      body: JSON.stringify({ category, version: 3 }),
    });
  }
});

test("keeps a successful correction over stale or missing category summaries", async () => {
  const corrections = createCategoryCorrections(async () => ({ category: "updates", version: 1 }));
  const before = corrections.snapshot();
  await corrections.save("mailbox", "message", "updates", 1);
  expect(corrections.merge("mailbox", { id: "message", category: "primary" }, before, 1).category).toBe("updates");
  expect(corrections.merge("mailbox", { id: "message" }, corrections.snapshot(), 1).category).toBe("updates");
  expect(corrections.merge("other", { id: "message", category: "primary" }, before, 1).category).toBe("primary");
  expect(corrections.merge("mailbox", { id: "other", category: "primary" }, before, 1).category).toBe("primary");
  expect(corrections.merge("mailbox", { id: "message", category: "updates" }, corrections.snapshot(), 1).category).toBe("updates");
  expect(corrections.merge("mailbox", { id: "message", category: "primary" }, corrections.snapshot(), 1).category).toBe("primary");
});

test("failed and unconfirmed saves do not change the local category", async () => {
  for (const request of [
    async () => { throw new Error("Offline"); },
    async () => ({ category: "primary" }),
    async () => ({ category: "updates", version: 2 }),
    async () => ({ category: "updates" }),
    async () => ({}),
  ]) {
    const corrections = createCategoryCorrections(request);
    await expect(corrections.save("mailbox", "message", "updates", 1)).rejects.toThrow();
    expect(corrections.merge("mailbox", { id: "message", category: "primary" }, 0, 1).category).toBe("primary");
  }
});

test("a save remains scoped to its original mailbox and message when selection changes", async () => {
  let resolve;
  const corrections = createCategoryCorrections(() => new Promise((done) => { resolve = done; }));
  const before = corrections.snapshot();
  const saving = corrections.save("old-mailbox", "old-message", "newsletters", 1);
  resolve({ category: "newsletters", version: 1 });
  await saving;
  expect(corrections.merge("new-mailbox", { id: "old-message", category: "primary" }, before, 1).category).toBe("primary");
  expect(corrections.merge("old-mailbox", { id: "new-message", category: "primary" }, before, 1).category).toBe("primary");
  expect(corrections.merge("old-mailbox", { id: "old-message", category: "primary" }, before, 1).category).toBe("newsletters");
});

test("saves a custom taxonomy id", async () => {
  const corrections = createCategoryCorrections(async (_path, options) => JSON.parse(options.body));
  expect(await corrections.save("mailbox", "message", "clients", 2)).toBe("clients");
});

test("does not restore a correction from an obsolete taxonomy", async () => {
  const corrections = createCategoryCorrections(async (_path, options) => JSON.parse(options.body));
  const before = corrections.snapshot();
  await corrections.save("mailbox", "message", "clients", 1);
  expect(corrections.merge("mailbox", { id: "message" }, before, 2).category).toBeUndefined();
  expect(corrections.merge("mailbox", { id: "message", category: "team" }, before, 2).category).toBe("team");
});

test("a late save for an old taxonomy cannot overwrite refreshed categories", async () => {
  let resolve;
  const corrections = createCategoryCorrections(() => new Promise((done) => { resolve = done; }));
  const before = corrections.snapshot();
  const saving = corrections.save("mailbox", "message", "clients", 1);
  resolve({ category: "clients", version: 1 });
  await saving;
  expect(corrections.merge("mailbox", { id: "message", category: "team" }, before, 2).category).toBe("team");
});

test("a confirmed correction survives an older response arriving after confirmation", async () => {
  const corrections = createCategoryCorrections(async (_path, options) => JSON.parse(options.body));
  const oldRead = corrections.snapshot();
  await corrections.save("mailbox", "message", "team", 1);
  const freshRead = corrections.snapshot();
  expect(corrections.merge("mailbox", { id: "message", category: "team" }, freshRead, 1).category).toBe("team");
  expect(corrections.merge("mailbox", { id: "message", category: "clients" }, oldRead, 1).category).toBe("team");
});

test("out-of-order responses preserve the latest accepted category even after confirmation", async () => {
  const corrections = createCategoryCorrections(async (_path, options) => JSON.parse(options.body));
  const oldRead = corrections.snapshot();
  await corrections.save("mailbox", "message", "team", 1);
  const newerRead = corrections.snapshot();
  expect(corrections.merge("mailbox", { id: "message", category: "other" }, newerRead, 1).category).toBe("other");
  expect(corrections.merge("mailbox", { id: "message", category: "clients" }, oldRead, 1).category).toBe("other");
  const latestRead = corrections.snapshot();
  expect(corrections.merge("mailbox", { id: "message", category: "clients" }, latestRead, 1).category).toBe("clients");
});
