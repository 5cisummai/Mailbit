import { expect, test } from "bun:test";
import { groupEntriesByCategory, messageCategoryLabel } from "../src/lib/components/mail/types.ts";

test("inbox categories display only the four recognized labels", () => {
  expect(["primary", "updates", "promotions", "newsletters"].map((category) => messageCategoryLabel(category)))
    .toEqual(["Primary", "Updates", "Promotions", "Newsletters"]);

  for (const category of [undefined, null, "uncategorized", "unknown", "__proto__"]) {
    expect(messageCategoryLabel(category)).toBeUndefined();
  }
});

test("custom taxonomy controls labels and groups without losing unknown messages", () => {
  const categories = [
    { id: "clients", name: "Clients", description: "Customer mail" },
    { id: "work", name: "Work", description: "Team mail" },
  ];
  const entries = ["work", "primary", "clients", "uncategorized", undefined]
    .map((category, index) => ({ index, message: { category } }));
  expect(messageCategoryLabel("clients", categories)).toBe("Clients");
  expect(messageCategoryLabel("primary", categories)).toBeUndefined();
  expect(groupEntriesByCategory(entries, categories).map(({ name, entries }) => [name, entries.map(({ index }) => index)]))
    .toEqual([["Clients", [2]], ["Work", [0]], ["No label", [1, 3, 4]]]);
});

test("category subgroups cover loaded rows exactly once in display order", () => {
  const entries = ["newsletters", "primary", undefined, "promotions", "updates", "primary", "unknown"]
    .map((category, index) => ({ index, message: { category } }));
  expect(groupEntriesByCategory(entries).map(({ name, entries }) => [name, entries.map(({ index }) => index)]))
    .toEqual([
      ["Primary", [1, 5]],
      ["Updates", [4]],
      ["Promotions", [3]],
      ["Newsletters", [0]],
      ["No label", [2, 6]],
    ]);
  expect(groupEntriesByCategory(entries.slice(0, 1))).toEqual([
    { name: "Newsletters", entries: [entries[0]] },
  ]);
  expect(groupEntriesByCategory([])).toEqual([]);
});
