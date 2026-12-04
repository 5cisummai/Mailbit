import { describe, expect, test } from "bun:test";
import { accountReference, diagnostic, errorKind, scopeSummary } from "../src/lib/diagnostics";

describe("permission diagnostics", () => {
  test("reports known scopes without logging unknown provider data", () => {
    const result = scopeSummary("Mail.Read https://graph.microsoft.com/Mail.ReadWrite,private@example.com secret-token");
    expect(result).toEqual({ scopes: ["Mail.Read", "Mail.ReadWrite"], unknownScopeCount: 2 });
    expect(JSON.stringify(result)).not.toContain("private@example.com");
    expect(JSON.stringify(result)).not.toContain("secret-token");
  });

  test("uses stable, opaque account references within one process", () => {
    const reference = accountReference("sensitive-account-id");
    expect(reference).toMatch(/^[a-f0-9]{12}$/);
    expect(reference).toBe(accountReference("sensitive-account-id"));
    expect(reference).not.toBe(accountReference("another-account-id"));
  });

  test("never exposes error messages and allows diagnostics to be disabled", () => {
    expect(errorKind(new Error("private-token"))).toBe("other");
    const previous = process.env.MAILBIT_DIAGNOSTICS;
    const original = console.info;
    const output: string[] = [];
    console.info = (message?: unknown) => { output.push(String(message)); };
    try {
      process.env.MAILBIT_DIAGNOSTICS = "true";
      diagnostic("mailbox.permission_denied", { provider: "microsoft", ...scopeSummary("Mail.Read secret-token") });
      expect(output).toHaveLength(1);
      expect(output[0]).not.toContain("secret-token");
      process.env.MAILBIT_DIAGNOSTICS = "false";
      diagnostic("mailbox.permission_denied", { provider: "microsoft" });
      expect(output).toHaveLength(1);
    } finally {
      if (previous === undefined) delete process.env.MAILBIT_DIAGNOSTICS;
      else process.env.MAILBIT_DIAGNOSTICS = previous;
      console.info = original;
    }
  });
});
