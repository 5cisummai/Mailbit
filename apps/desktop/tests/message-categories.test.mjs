import { expect, test } from "bun:test";
import { groupEntriesByCategory, messageCategoryLabel } from "../src/lib/components/mail/types.ts";

test("inbox categories display only the four recognized labels", () => {
  expect(["primary", "updates", "promotions", "newsletters"].map(messageCategoryLabel))
    .toEqual(["Primary", "Updates", "Promotions", "Newsletters"]);

  for (const category of [undefined, null, "uncategorized", "unknown", "__proto__"]) {
    expect(messageCategoryLabel(category)).toBeUndefined();
  }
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
