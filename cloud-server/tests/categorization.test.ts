import { expect, spyOn, test } from "bun:test";
import { boundedSummary, categories, classify } from "../src/services/categorization";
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
