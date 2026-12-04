import { expect, test } from "bun:test";
import { senderColorClass, senderColorClasses } from "../src/lib/components/mail/sender-colors.ts";

function luminance(hex) {
  const channels = hex.match(/[\da-f]{2}/gi).map((part) => {
    const channel = parseInt(part, 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
}

function contrast(first, second) {
  const values = [luminance(first), luminance(second)].sort((a, b) => b - a);
  return (values[0] + 0.05) / (values[1] + 0.05);
}

test("sender colors are stable and prefer normalized email over names", () => {
  const color = senderColorClass("Alice Example", " Alice@Example.com ");
  expect(senderColorClass("A different display name", "alice@example.com")).toBe(color);
  expect(senderColorClass("  ALICE EXAMPLE  ")).toBe(senderColorClass("alice example", " "));
  expect(senderColorClass("Alice Example", null)).toBe(senderColorClass("alice example"));
  expect(senderColorClass("Alice Example", "alice@example.com")).toBe(color);
  expect(senderColorClasses).toContain(color);
});

test("a range of senders uses different palette entries", () => {
  const colors = new Set(Array.from({ length: 40 }, (_, i) => senderColorClass("", `sender${i}@example.com`)));
  expect(colors.size).toBeGreaterThan(1);
});

test("all light and dark initials meet WCAG AA text contrast", () => {
  for (const classes of senderColorClasses) {
    const colors = [...classes.matchAll(/#[\da-f]{6}/gi)].map(([hex]) => hex);
    expect(colors).toHaveLength(4);
    expect(contrast(colors[0], colors[1])).toBeGreaterThanOrEqual(4.5);
    expect(contrast(colors[2], colors[3])).toBeGreaterThanOrEqual(4.5);
    expect(colors[0]).not.toBe(colors[2]);
  }
});
