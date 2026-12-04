import { expect, test } from "bun:test";
import { createAiFilter, initialAiFilterState } from "../src/lib/components/mail/ai-filter.ts";

const proposal = () => ({
  prompt: "Organize work",
  categories: [
    { id: "clients", name: "Clients", description: "Customer mail" },
    { id: "team", name: "Team", description: "Team mail" },
  ],
});
const progress = (version) => ({
  enabled: true, completed: 0, pending: 0, failed: 0,
  taxonomy: { version, prompt: null, categories: proposal().categories },
});

function setup(request) {
  let state = initialAiFilterState();
  const changes = [];
  const workflow = createAiFilter(request, "box/one", () => state, (next) => state = next,
    (...args) => changes.push(args));
  return { workflow, changes, get state() { return state; } };
}

test("preview never applies automatically and confirmation applies edited categories to the selected mailbox", async () => {
  const calls = [];
  const instance = setup(async (path, options) => {
    calls.push({ path, ...options });
    if (path.endsWith("/propose")) return proposal();
    return progress(3);
  });
  await instance.workflow.refresh();
  instance.state.prompt = "  Organize work  ";
  await instance.workflow.generate();
  expect(calls.filter(({ path }) => path.endsWith("/apply"))).toHaveLength(0);
  instance.state.review.categories[0].name = "Customers";
  await instance.workflow.apply();
  const applied = calls.find(({ path }) => path.endsWith("/apply"));
  expect(applied.path).toBe("/v1/mailboxes/box%2Fone/categorization/apply");
  expect(JSON.parse(applied.body)).toEqual({ ...proposal(), categories: [
    { ...proposal().categories[0], name: "Customers" }, proposal().categories[1],
  ], version: 3 });
  expect(instance.changes).toEqual([["box/one", 3, true]]);
  expect(instance.state.notice).toContain("Reclassification");
});

test("failed apply preserves the preview and requires a fresh version before retry", async () => {
  let version = 1;
  let applyCalls = 0;
  const instance = setup(async (path) => {
    if (path.endsWith("/propose")) return proposal();
    if (path.endsWith("/apply")) { applyCalls++; throw new Error("Conflict"); }
    return progress(version);
  });
  await instance.workflow.refresh();
  instance.state.prompt = "Organize work";
  await instance.workflow.generate();
  await instance.workflow.apply();
  expect(instance.state.review).toEqual(proposal());
  expect(instance.state.requiresRefresh).toBe(true);
  expect(instance.changes).toEqual([["box/one", 1, false]]);
  await instance.workflow.apply();
  expect(applyCalls).toBe(1);
  version = 2;
  await instance.workflow.refresh();
  await instance.workflow.apply();
  expect(applyCalls).toBe(1);
  expect(instance.state.reviewVersion).toBe(1);
  expect(instance.state.progress.taxonomy.version).toBe(2);
});

test("invalid proposals and unavailable taxonomy fail safely", async () => {
  let response = { taxonomy: { version: 1 } };
  const instance = setup(async () => response);
  await instance.workflow.refresh();
  expect(instance.state.error).toContain("unavailable");
  response = progress(1);
  await instance.workflow.refresh();
  instance.state.prompt = "Organize work";
  response = { prompt: "Organize work", categories: [{ id: 1 }] };
  await instance.workflow.generate();
  expect(instance.state.error).toContain("invalid proposal");
  expect(instance.state.review).toBeUndefined();
});

test("disposal ignores late responses and prevents application", async () => {
  let resolveProposal;
  const instance = setup(async (path) => path.endsWith("/propose")
    ? new Promise((resolve) => resolveProposal = resolve)
    : progress(1));
  await instance.workflow.refresh();
  instance.state.prompt = "Organize work";
  const pending = instance.workflow.generate();
  instance.workflow.dispose();
  resolveProposal(proposal());
  await pending;
  expect(instance.state.review).toBeUndefined();
  expect(instance.changes).toEqual([]);
});
