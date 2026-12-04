import { expect, test } from "bun:test";
import { applyCategories, categorizationRequest, categoryDefinitions, proposeCategories, proposalError } from "../src/lib/settings/categorization.ts";
import { messageCategoryLabel } from "../src/lib/components/mail/types.ts";

test("category preview matches the four inbox categories", () => {
  expect(categoryDefinitions.map(({ name }) => name)).toEqual(
    ["primary", "updates", "promotions", "newsletters"].map((category) => messageCategoryLabel(category)),
  );
  expect(categoryDefinitions.every(({ description }) => description.length > 0)).toBe(true);
});

test("proposal and apply send the mailbox-scoped contract", async () => {
  const calls = [];
  const proposal = { prompt: "Organize my work", categories: [
    { id: "clients", name: "Clients", description: "Customer correspondence" },
    { id: "team", name: "Team", description: "Team correspondence" },
  ] };
  const request = async (path, options) => { calls.push({ path, ...options }); return proposal; };
  const signal = new AbortController().signal;
  expect(await proposeCategories(request, "a/b", proposal.prompt, signal)).toEqual(proposal);
  await applyCategories(request, "a/b", proposal, 4, signal);
  expect(calls).toEqual([
    { path: "/v1/mailboxes/a%2Fb/categorization/propose", method: "POST", body: JSON.stringify({ prompt: proposal.prompt }), signal },
    { path: "/v1/mailboxes/a%2Fb/categorization/apply", method: "POST", body: JSON.stringify({ ...proposal, version: 4 }), signal },
  ]);
});

test("validates edited previews and reserved category ids", () => {
  const category = { id: "clients", name: "Clients", description: "Customer mail" };
  const other = { id: "team", name: "Team", description: "Team mail" };
  const valid = { prompt: "Organize", categories: [category, other] };
  expect(proposalError(valid)).toBe("");
  expect(proposalError({ ...valid, categories: [category] })).toContain("2 to 8");
  expect(proposalError({ ...valid, categories: [category, { ...other, id: "uncategorized" }] })).toContain("reserved");
  expect(proposalError({ ...valid, categories: [category, { ...other, name: " clients " }] })).toContain("unique");
  expect(proposalError({ ...valid, categories: [category, { ...other, description: " " }] })).toContain("description");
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
