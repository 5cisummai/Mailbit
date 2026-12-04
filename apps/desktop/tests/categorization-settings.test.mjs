import { expect, test } from "bun:test";
import { categorizationRequest, categoryDefinitions } from "../src/lib/settings/categorization.ts";
import { messageCategoryLabel } from "../src/lib/components/mail/types.ts";

test("category preview matches the four inbox categories", () => {
  expect(categoryDefinitions.map(({ name }) => name)).toEqual(
    ["primary", "updates", "promotions", "newsletters"].map(messageCategoryLabel),
  );
  expect(categoryDefinitions.every(({ description }) => description.length > 0)).toBe(true);
});

test("categorization actions use the mailbox endpoint and preserve its response", async () => {
  const calls = [];
  const progress = { enabled: false, completed: 3, pending: 0, failed: 0 };
  const request = async (path, options) => {
    calls.push({ path, ...options });
    return progress;
  };
  const signal = new AbortController().signal;

  for (const method of ["GET", "POST", "DELETE"]) {
    expect(await categorizationRequest(request, "mailbox/one", method, signal)).toEqual(progress);
  }
  expect(calls).toEqual(["GET", "POST", "DELETE"].map((method) => ({
    path: "/v1/mailboxes/mailbox%2Fone/categorization",
    method,
    signal,
  })));
});

test("categorization errors propagate to the settings UI", async () => {
  const error = new Error("Request failed");
  const request = async () => { throw error; };
  await expect(categorizationRequest(request, "mailbox", "DELETE", new AbortController().signal)).rejects.toThrow("Request failed");
});
