import { expect, test } from "bun:test";
import { filterShortcuts, shortcutReference } from "../src/lib/shortcuts.ts";

test("the reference contains unique, described keyboard actions", () => {
  expect(new Set(shortcutReference.map(({ id }) => id)).size).toBe(shortcutReference.length);
  expect(shortcutReference.every(({ title, keys, context, description }) =>
    title && keys && context && description)).toBe(true);
});

test("search matches case-insensitive terms across fields", () => {
  expect(filterShortcuts("  MESSAGE  arrow  ").map(({ id }) => id))
    .toEqual(["message-navigation", "message-toolbar"]);
  expect(filterShortcuts("control k").map(({ id }) => id)).toEqual(["search"]);
  expect(filterShortcuts("sidebar resize").map(({ id }) => id)).toEqual(["sidebar-resize"]);
  expect(filterShortcuts("  ")).toEqual([...shortcutReference]);
  expect(filterShortcuts("no such shortcut")).toEqual([]);
});
