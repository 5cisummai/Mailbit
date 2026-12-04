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
    expect(await corrections.save("mail/box", "message?#", category)).toBe(category);
    expect(calls.at(-1)).toEqual({
      path: "/v1/mailboxes/mail%2Fbox/messages/message%3F%23/category",
      method: "PUT",
      body: JSON.stringify({ category }),
    });
  }
});

test("keeps a successful correction over stale or missing category summaries", async () => {
  const corrections = createCategoryCorrections(async () => ({ category: "updates" }));
  const before = corrections.snapshot();
  await corrections.save("mailbox", "message", "updates");
  expect(corrections.merge("mailbox", { id: "message", category: "primary" }, before).category).toBe("updates");
  expect(corrections.merge("mailbox", { id: "message" }, corrections.snapshot()).category).toBe("updates");
  expect(corrections.merge("other", { id: "message", category: "primary" }, before).category).toBe("primary");
  expect(corrections.merge("mailbox", { id: "other", category: "primary" }, before).category).toBe("primary");
  expect(corrections.merge("mailbox", { id: "message", category: "updates" }, corrections.snapshot()).category).toBe("updates");
  expect(corrections.merge("mailbox", { id: "message", category: "primary" }, corrections.snapshot()).category).toBe("primary");
});

test("failed and unconfirmed saves do not change the local category", async () => {
  for (const request of [
    async () => { throw new Error("Offline"); },
    async () => ({ category: "primary" }),
    async () => ({}),
  ]) {
    const corrections = createCategoryCorrections(request);
    await expect(corrections.save("mailbox", "message", "updates")).rejects.toThrow();
    expect(corrections.merge("mailbox", { id: "message", category: "primary" }, 0).category).toBe("primary");
  }
});

test("a save remains scoped to its original mailbox and message when selection changes", async () => {
  let resolve;
  const corrections = createCategoryCorrections(() => new Promise((done) => { resolve = done; }));
  const before = corrections.snapshot();
  const saving = corrections.save("old-mailbox", "old-message", "newsletters");
  resolve({ category: "newsletters" });
  await saving;
  expect(corrections.merge("new-mailbox", { id: "old-message", category: "primary" }, before).category).toBe("primary");
  expect(corrections.merge("old-mailbox", { id: "new-message", category: "primary" }, before).category).toBe("primary");
  expect(corrections.merge("old-mailbox", { id: "old-message", category: "primary" }, before).category).toBe("newsletters");
});
