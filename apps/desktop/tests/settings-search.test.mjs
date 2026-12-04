import { expect, test } from "bun:test";
import { searchSettings, settingsSearchEntries, settingsSections } from "../src/lib/settings/search.ts";

test("the index identifies real sections and has unique result ids", () => {
  const sectionIds = new Set(settingsSections.map(({ id }) => id));
  expect(new Set(settingsSearchEntries.map(({ id }) => id)).size).toBe(settingsSearchEntries.length);
  expect(settingsSearchEntries.every(({ section, title }) => sectionIds.has(section) && title)).toBe(true);
  for (const section of settingsSections) {
    expect(searchSettings(section.title).some(({ id }) => id === `section-${section.id}`)).toBe(true);
  }
});

test("search matches settings across sections, case and multiple terms", () => {
  expect(searchSettings("  DARK  theme ").map(({ id }) => id)).toContain("theme");
  expect(searchSettings("mail list avatars").map(({ id }) => id)).toContain("mail-avatars");
  expect(searchSettings("reading plain text").map(({ id }) => id)).toContain("plain-text");
  expect(searchSettings("privacy proxy").map(({ id }) => id)).toContain("remote-images");
  expect(searchSettings("ai categories").map(({ id }) => id)).toContain("categorization");
  expect(searchSettings("sign out").map(({ id }) => id)).toContain("session");
  expect(searchSettings("control k").map(({ id }) => id)).toContain("shortcut-search");
});

test("About search results navigate to the About section", () => {
  for (const [query, id] of [
    ["app version", "app-version"],
    ["operating system", "platform"],
    ["copy diagnostics", "diagnostics"],
  ]) {
    expect(searchSettings(query)).toContainEqual(
      expect.objectContaining({ id, section: "about" }),
    );
  }
});

test("empty or unmatched queries return no results", () => {
  expect(searchSettings("")).toEqual([]);
  expect(searchSettings("   ")).toEqual([]);
  expect(searchSettings("nonexistent feature")).toEqual([]);
});
