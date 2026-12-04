import { expect, test } from "bun:test";
import {
  isPrimaryColor,
  loadPrimaryColor,
  primaryColorIds,
  primaryColors,
  primaryColorStorageKey,
  savePrimaryColor,
  setPrimaryColorProperties,
} from "../src/lib/settings/primary-colors.ts";

test("the seven choices include the original neutral theme", () => {
  expect(primaryColorIds).toHaveLength(7);
  expect(new Set(primaryColorIds).size).toBe(7);
  expect(primaryColors.default.light).toBe("oklch(0.546 0 0)");
  expect(primaryColors.default.dark).toBe("oklch(0.72 0 0)");
  expect(isPrimaryColor("toString")).toBe(false);
  expect(isPrimaryColor("invalid")).toBe(false);
});

test("a choice persists and is restored, with safe fallbacks", () => {
  const entries = new Map();
  const storage = {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => entries.set(key, value),
  };
  expect(loadPrimaryColor(storage)).toBe("default");
  for (const id of primaryColorIds) {
    savePrimaryColor(storage, id);
    expect(entries.get(primaryColorStorageKey)).toBe(id);
    expect(loadPrimaryColor(storage)).toBe(id);
  }
  entries.set(primaryColorStorageKey, "invalid");
  expect(loadPrimaryColor(storage)).toBe("default");
  const unavailable = {
    getItem() { throw new Error("storage unavailable"); },
    setItem() { throw new Error("storage unavailable"); },
  };
  expect(loadPrimaryColor(unavailable)).toBe("default");
  expect(() => savePrimaryColor(unavailable, "blue")).not.toThrow();
});

test("each choice applies both light and dark theme properties", () => {
  for (const id of primaryColorIds) {
    const properties = new Map();
    setPrimaryColorProperties({ setProperty: (name, value) => properties.set(name, value) }, id);
    expect(properties.get("--brand-primary")).toBe(primaryColors[id].light);
    expect(properties.get("--brand-primary-dark")).toBe(primaryColors[id].dark);
  }
});
