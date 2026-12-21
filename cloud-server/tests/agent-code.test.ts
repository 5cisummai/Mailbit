import { expect, test } from "bun:test";
import { runMailCode } from "../src/services/agent-code";
import { createMailbitAgent } from "../src/services/agent-service";

test("agent exposes exactly one tool and requires mailbox scope", async () => {
  const { tools } = createMailbitAgent("test/model", "user");
  expect(Object.keys(tools)).toEqual(["run_code"]);
  expect(await tools.run_code.execute!({ code: "async () => null" }, {
    toolCallId: "test-call", messages: [], context: {},
  })).toEqual({ error: "No connected mailbox is available. Connect one in Mailbit to search." });
});

test("code combines asynchronous reads and returns only the requested result", async () => {
  const read = async (id: string) => ({ subject: id, isRead: id === "read" });
  expect(await runMailCode(`async () => {
    const messages = await Promise.all(selection.emailIds.map(id => mailbit.email.get(id)));
    return messages.filter(message => !message.isRead).map(message => message.subject);
  }`, ["unread", "read"], read)).toEqual(["unread"]);
});

test("code cannot read unselected mail or access host APIs", async () => {
  let reads = 0;
  const read = async () => { reads++; };
  const result = await runMailCode(`async () => {
    try { await mailbit.email.get("other"); } catch {}
    return [typeof fetch, typeof process, typeof Bun, typeof require, typeof readSelectedEmail];
  }`, ["selected"], read);
  expect(result).toEqual(Array(5).fill("undefined"));
  expect(reads).toBe(0);
});

test("code is interrupted when it spins and host reads are bounded", async () => {
  let reads = 0;
  const read = async () => { reads++; return null; };
  await expect(runMailCode("async () => { while (true) {} }", [], read)).rejects.toThrow();
  await expect(runMailCode(`async () => {
    for (let i = 0; i < 11; i++) await mailbit.email.get("selected");
    return null;
  }`, ["selected"], read)).rejects.toThrow();
  expect(reads).toBe(10);
});

test("agent preserves state across tool calls and starts the next turn empty", async () => {
  const { MockLanguageModelV3 } = await import("ai/test");
  const usage = {
    inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
    outputTokens: { total: 1, text: 1, reasoning: undefined },
  };
  const call = (toolCallId: string, code: string) => ({
    content: [{ type: "tool-call" as const, toolCallId, toolName: "run_code", input: JSON.stringify({ code }) }],
    finishReason: { unified: "tool-calls" as const, raw: undefined }, usage, warnings: [],
  });
  const done = { content: [{ type: "text" as const, text: "Done" }],
    finishReason: { unified: "stop" as const, raw: undefined }, usage, warnings: [] };
  const model = new MockLanguageModelV3({ doGenerate: [
    call("save", 'async () => { state.subjects = ["Invoice"]; }'),
    call("failed-update", 'async () => { state.subjects = []; throw new Error("failed"); }'),
    call("read", "async () => state.subjects"),
    done,
    call("new-turn", "async () => Object.keys(state)"),
    done,
  ] });
  const agent = createMailbitAgent(model, "user", { mailboxId: "mailbox", selectedEmailIds: [], hasGrant: () => false });
  const first = await agent.generate({ prompt: "Save and then read the state." });
  expect(first.steps.flatMap((step) => step.toolResults).map((result) => result.output)).toEqual([
    { result: null },
    { error: "Code execution failed. Check the function, selected messages, and execution limits." },
    { result: ["Invoice"] },
  ]);
  const second = await agent.generate({ prompt: "Check the state." });
  expect(second.steps.flatMap((step) => step.toolResults).map((result) => result.output)).toEqual([{ result: [] }]);
});
