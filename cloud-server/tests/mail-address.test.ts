import { describe, expect, test } from "bun:test";
import { parseMailboxAddress, parseMailboxAddressList } from "../src/services/mail-address";

describe("parseMailboxAddress", () => {
  test("prefers display name over angle-bracketed address", () => {
    expect(parseMailboxAddress("LinkedIn <messages-noreply@linkedin.com>")).toEqual({
      name: "LinkedIn",
      email: "messages-noreply@linkedin.com",
    });
  });

  test("supports quoted display names", () => {
    expect(parseMailboxAddress('"Foo Bar" <foo@example.com>')).toEqual({
      name: "Foo Bar",
      email: "foo@example.com",
    });
  });

  test("uses bare email when there is no display name", () => {
    expect(parseMailboxAddress("foo@example.com")).toEqual({
      name: "foo@example.com",
      email: "foo@example.com",
    });
    expect(parseMailboxAddress("<foo@example.com>")).toEqual({
      name: "foo@example.com",
      email: "foo@example.com",
    });
  });
});

describe("parseMailboxAddressList", () => {
  test("splits comma-separated mailboxes", () => {
    expect(parseMailboxAddressList("Alice <a@example.com>, bob@example.com")).toEqual([
      { name: "Alice", email: "a@example.com" },
      { name: "bob@example.com", email: "bob@example.com" },
    ]);
  });

  test("keeps commas inside quoted display names", () => {
    expect(parseMailboxAddressList('"Smith, Jane" <jane@example.com>, Sam <sam@example.com>')).toEqual([
      { name: "Smith, Jane", email: "jane@example.com" },
      { name: "Sam", email: "sam@example.com" },
    ]);
  });

  test("returns an empty list for blank input", () => {
    expect(parseMailboxAddressList("")).toEqual([]);
    expect(parseMailboxAddressList("   ")).toEqual([]);
  });
});
