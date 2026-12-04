import { expect, spyOn, test } from "bun:test";
import { boundedSummary, categories, classifyFixture as classify, proposeCategoriesForFixtures as proposeCategories, validCategories } from "../src/services/categorization";
import { createGateway } from "ai";

const gateway = createGateway({ apiKey: "synthetic-key", fetch: (...args) => fetch(...args) });

test("decision requests require both privacy controls and expose only bounded summary fields", async () => {
  const fetchMock = spyOn(globalThis, "fetch").mockResolvedValue(
    Response.json({ answers: { category: { type: "choice", choice: "uncategorized", probabilities: { primary: 0, updates: 0, promotions: 0, newsletters: 0, uncategorized: 1 } } } }),
  );
  try {
    const summary = boundedSummary({ id: "private-id", sender: "Sender", subject: "Hello", preview: "x".repeat(900) });
    expect(await classify(summary, gateway.decisionModel("typesafe-ai/jev"))).toBe("uncategorized");
    const request = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(request.providerOptions.gateway).toMatchObject({ zeroDataRetention: true, disallowPromptTraining: true });
    expect(request.stateParts).toEqual([{ type: "json", value: { sender: "Sender", subject: "Hello", preview: "x".repeat(600) } }]);
    expect(request.questions.category.criteria).toEqual(categories);
  } finally {
    fetchMock.mockRestore();
  }
});

test("invalid decisions and unavailable private routes fail without fallback", async () => {
  const fetchMock = spyOn(globalThis, "fetch");
  const summary = { sender: "Sender", subject: "Hello", preview: "" };
  try {
    fetchMock.mockResolvedValueOnce(Response.json({ answers: { category: { type: "choice", choice: "__proto__", probabilities: {} } } }));
    fetchMock.mockResolvedValueOnce(Response.json({ error: "no_zdr_providers_available" }, { status: 400 }));
    await expect(classify(summary, gateway.decisionModel("liquid/d1.2"))).rejects.toThrow();
    await expect(classify(summary, gateway.decisionModel("liquid/d1.2"))).rejects.toThrow();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  } finally {
    fetchMock.mockRestore();
  }
});

test("proposal sends bounded metadata through structured private gateway output", async () => {
  const generated = [
    { id: "work", name: "Work", description: "Work messages" },
    { id: "family", name: "Family", description: "Family messages" },
  ];
  const fetchMock = spyOn(globalThis, "fetch").mockResolvedValue(Response.json({
    content: [{ type: "text", text: JSON.stringify({
      name: "work mail",
      categories: generated.map((category) => ({ ...category, name: category.name.toLowerCase() })),
    }) }],
    finishReason: { unified: "stop", raw: "stop" },
    usage: { inputTokens: { total: 1 }, outputTokens: { total: 1 } }, warnings: [],
  }));
  try {
    const samples = Array.from({ length: 40 }, (_, i) => ({ id: `secret-id-${i}`, sender: "s".repeat(300), subject: "fixture-title", preview: "p".repeat(900) }));
    expect(await proposeCategories("Sort my mail", samples, gateway("openai/gpt-4.1-mini"))).toEqual({ prompt: "Sort my mail", name: "Work Mail", categories: generated });
    const request = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(request.providerOptions.gateway).toMatchObject({ zeroDataRetention: true, disallowPromptTraining: true });
    expect(request.responseFormat.type).toBe("json");
    const contents = JSON.stringify(request.prompt);
    expect(contents).not.toContain("secret-id-");
    expect(contents).not.toContain("p".repeat(601));
    expect(contents).not.toContain("s".repeat(257));
    expect(contents.match(/fixture-title/g)).toHaveLength(30);
  } finally {
    fetchMock.mockRestore();
  }
});

test("proposal validation rejects reserved, duplicate and malformed categories", () => {
  const good = [{ id: "work", name: "Work", description: "Work" }, { id: "home", name: "Home", description: "Home" }];
  expect(validCategories(good)).toBeTrue();
  for (const invalid of [
    [good[0]], [...good, { ...good[0] }], [good[0], { ...good[1], id: "uncategorized" }],
    [good[0], { ...good[1], name: "work" }], [good[0], { ...good[1], id: "__proto__" }],
    [good[0], { ...good[1], description: "" }], Array(9).fill(good[0]),
  ]) expect(validCategories(invalid)).toBeFalse();
});

test("proposal rejects invalid model output and unavailable private routes", async () => {
  const fetchMock = spyOn(globalThis, "fetch")
    .mockResolvedValueOnce(Response.json({
      content: [{ type: "text", text: JSON.stringify({ name: "Work Mail", categories: [
        { id: "uncategorized", name: "Other", description: "Other" },
        { id: "work", name: "Work", description: "Work" },
      ] }) }], finishReason: { unified: "stop", raw: "stop" },
      usage: { inputTokens: { total: 1 }, outputTokens: { total: 1 } }, warnings: [],
    }))
    .mockResolvedValueOnce(Response.json({ error: "no_zdr_providers_available" }, { status: 400 }));
  try {
    await expect(proposeCategories("Sort", [], gateway("openai/gpt-4.1-mini"))).rejects.toThrow();
    await expect(proposeCategories("Sort", [], gateway("openai/gpt-4.1-mini"))).rejects.toThrow();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  } finally {
    fetchMock.mockRestore();
  }
});
