import { afterAll, beforeAll, expect, test } from "bun:test";
import { navigateRows } from "../src/lib/components/mail/mail-list-keyboard.ts";

const originalButton = globalThis.HTMLElement;
let focused;

class Button {
  constructor(list, options = {}) {
    this.list = list;
    this.disabled = options.disabled ?? false;
    this.excluded = options.excluded ?? false;
    this.visible = options.visible ?? true;
    this.parentElement = options.parent ?? null;
    this.style = { visibility: options.visibility ?? "visible", opacity: "1", contentVisibility: "visible" };
    this.ownerDocument = { defaultView: { getComputedStyle: (element) => element.style } };
  }
  closest(selector) {
    return selector === "[data-mail-list]" ? this.list : this.excluded ? {} : null;
  }
  matches(selector) { return selector === "[data-message-row]"; }
  getClientRects() { return this.visible ? [{}] : []; }
  focus(options) { focused = this; this.focusOptions = options; }
  scrollIntoView(options) { this.scrollOptions = options; }
}

function setup(options = [{}, {}, {}]) {
  const list = { querySelectorAll: () => list.rows };
  list.rows = options.map((option) => new Button(list, option));
  focused = null;
  return list.rows;
}

function press(row, key, overrides = {}) {
  const event = {
    key, target: row, currentTarget: row,
    defaultPrevented: false, isComposing: false,
    altKey: false, ctrlKey: false, metaKey: false, shiftKey: false,
    preventDefault() { this.defaultPrevented = true; },
    ...overrides,
  };
  navigateRows(event);
  return event;
}

beforeAll(() => { globalThis.HTMLElement = Button; });
afterAll(() => { globalThis.HTMLElement = originalButton; });

test("arrows and Home/End move focus in rendered order without wrapping", () => {
  const [first, middle, last] = setup();
  expect(press(first, "ArrowDown").defaultPrevented).toBe(true);
  expect(focused).toBe(middle);
  expect(middle.focusOptions).toEqual({ preventScroll: true });
  expect(middle.scrollOptions).toEqual({ block: "nearest", inline: "nearest" });
  press(middle, "ArrowUp");
  expect(focused).toBe(first);
  press(first, "End");
  expect(focused).toBe(last);
  press(last, "Home");
  expect(focused).toBe(first);
  focused = null;
  expect(press(first, "ArrowUp").defaultPrevented).toBe(true);
  expect(focused).toBeNull();
  expect(press(last, "ArrowDown").defaultPrevented).toBe(true);
  expect(focused).toBeNull();
});

test("skips collapsed, hidden, disabled, transparent and nested-list rows", () => {
  const hiddenAncestor = { style: { contentVisibility: "hidden", opacity: "1" }, parentElement: null };
  const transparentAncestor = { style: { contentVisibility: "visible", opacity: "0" }, parentElement: null };
  const rows = setup([
    {}, { excluded: true }, { visible: false }, { disabled: true }, { visibility: "hidden" },
    { parent: hiddenAncestor }, { parent: transparentAncestor }, {}, {},
  ]);
  rows[7].list = {};
  press(rows[0], "ArrowDown");
  expect(focused).toBe(rows[8]);
  press(rows[8], "Home");
  expect(focused).toBe(rows[0]);
});

test("leaves modified, prevented, composing and unrelated keys or controls alone", () => {
  const [first] = setup();
  for (const overrides of [
    { altKey: true }, { ctrlKey: true }, { metaKey: true }, { shiftKey: true },
    { isComposing: true }, { defaultPrevented: true }, { target: {} }, { currentTarget: {} },
  ]) {
    const event = press(first, "ArrowDown", overrides);
    expect(event.defaultPrevented).toBe(overrides.defaultPrevented ?? false);
    expect(focused).toBeNull();
  }
  for (const key of ["Enter", " ", "Tab", "ArrowLeft", "ArrowRight"]) {
    expect(press(first, key).defaultPrevented).toBe(false);
    expect(focused).toBeNull();
  }
});

test("arrow navigation also works from a row checkbox", () => {
  const [first, second] = setup();
  const checkbox = new Button(first.list);
  checkbox.matches = () => false;
  checkbox.closest = (selector) => selector === "li" ? { querySelector: () => first } : null;
  expect(press(checkbox, "ArrowDown").defaultPrevented).toBe(true);
  expect(focused).toBe(second);
});
