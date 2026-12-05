import { expect, test } from "bun:test";
import { listLabels, type Mailbox } from "../src/services/mail";

test("Outlook mail-only connections discover categories from recent messages", async () => {
  const originalFetch = globalThis.fetch;
  const row = { providerId: "microsoft" } as Mailbox;
  globalThis.fetch = (async (input: string) => {
    const url = new URL(input);
    if (url.pathname.endsWith("/masterCategories")) return new Response(null, { status: 403 });
    expect(url.pathname).toBe("/v1.0/me/messages");
    expect(url.searchParams.get("$select")).toBe("categories");
    return Response.json({ value: [{ categories: ["Work", "Personal"] }, { categories: ["Work", ""] }] });
  }) as typeof fetch;
  try {
    expect(await listLabels(row, "token")).toEqual([
      { id: "Personal", name: "Personal" },
      { id: "Work", name: "Work" },
    ]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
