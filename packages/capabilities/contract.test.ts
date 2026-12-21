import { expect, test } from "bun:test";
import { operations, requiredGrants, validateClassification } from "@mailbit/capabilities";

test("registry covers every v0.1 operation and declares sensitive grants", () => {
  expect(Object.keys(operations).sort()).toEqual([
    "email.get", "email.read", "email.search", "email.categorize", "email.setPriority", "email.markRead",
    "email.archive", "email.createDraft", "category.list", "category.create",
    "task.create", "task.list", "task.complete", "scheduler.schedule",
    "scheduler.cancel", "ai.matches", "ai.classify", "storage.get",
    "storage.set", "storage.delete", "notify.send",
  ].sort());
  expect(requiredGrants("email.get")).toEqual(["email.get", "email.read.metadata"]);
  expect(requiredGrants("email.read")).toEqual(["email.read", "email.read.metadata", "email.read.content"]);
  expect(requiredGrants("ai.matches")).toEqual(["ai.matches", "email.read.content"]);
});

test("checks scheduled timestamps and JSON payloads", () => {
  const schema = operations["scheduler.schedule"].args;
  const job = { at: "2026-12-05T12:00:00-08:00", handler: "check", data: { emailId: "1" } };
  expect(schema.parse([job])).toEqual([job]);
  expect(schema.safeParse([{ ...job, at: "2026-12-05T12:00:00" }]).success).toBe(false);
  expect(operations["storage.set"].args.safeParse(["key", { value: undefined }]).success).toBe(false);
});

test("preserves nullable, absent, and void results", () => {
  const args = { emailId: "1", categories: ["Work"] };
  expect(validateClassification(args, null)).toBeNull();
  expect(validateClassification(args, "Work")).toBe("Work");
  expect(() => validateClassification(args, "Personal")).toThrow();
  expect(operations["storage.get"].result.parse(undefined)).toBeUndefined();
  expect(operations["storage.get"].result.parse(null)).toBeNull();
  expect(operations["email.archive"].result.parse(undefined)).toBeUndefined();
  expect(operations["email.archive"].result.safeParse(null).success).toBe(false);
});
