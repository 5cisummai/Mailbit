import { describe, expect, test } from "bun:test";
import { parseMailboxAddress } from "../src/services/mail-address";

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
