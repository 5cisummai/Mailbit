import { afterEach, describe, expect, test } from "bun:test";
import {
  googleSenderPhoto,
  microsoftSenderPhoto,
  resetGoogleSenderPhotoCacheForTests,
} from "../src/services/sender-photo";

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
  resetGoogleSenderPhotoCacheForTests();
});

describe("Google sender photos", () => {
  test("warms People search then finds a saved contact photo", async () => {
    const calls: URL[] = [];
    globalThis.fetch = (async (input, init) => {
      const url = new URL(String(input));
      calls.push(url);
      if (url.hostname === "gmail.googleapis.com") {
        expect(new Headers(init?.headers).get("authorization")).toBe("Bearer token");
        expect(url.searchParams.get("metadataHeaders")).toBe("From");
        return Response.json({
          payload: { headers: [{ name: "From", value: "LinkedIn <messages-noreply@linkedin.com>" }] },
        });
      }
      if (url.pathname.endsWith("/people:searchContacts")) {
        expect(url.searchParams.get("readMask")).toBe("emailAddresses,photos");
        if (url.searchParams.get("query") === "") {
          return Response.json({});
        }
        expect(url.searchParams.get("query")).toBe("messages-noreply@linkedin.com");
        return Response.json({
          results: [{
            person: {
              emailAddresses: [{ value: "messages-noreply@linkedin.com" }],
              photos: [
                { url: "https://lh3.googleusercontent.com/default", default: true },
                { url: "https://lh3.googleusercontent.com/real", metadata: { primary: true } },
              ],
            },
          }],
        });
      }
      expect(url.toString()).toBe("https://lh3.googleusercontent.com/real?sz=48");
      return new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "image/jpeg" } });
    }) as typeof fetch;
    expect(await googleSenderPhoto("token", "message", true)).toBe("data:image/jpeg;base64,AQID");
    expect(calls.map((url) => [url.hostname, url.pathname, url.searchParams.get("query")])).toEqual([
      ["gmail.googleapis.com", "/gmail/v1/users/me/messages/message", null],
      ["people.googleapis.com", "/v1/people:searchContacts", ""],
      ["people.googleapis.com", "/v1/people:searchContacts", "messages-noreply@linkedin.com"],
      ["lh3.googleusercontent.com", "/real", null],
    ]);
  });

  test("retries People search once after a cold empty cache response", async () => {
    let searches = 0;
    globalThis.fetch = (async (input) => {
      const url = new URL(String(input));
      if (url.hostname === "gmail.googleapis.com") {
        return Response.json({
          payload: { headers: [{ name: "From", value: "Ada <ada@example.com>" }] },
        });
      }
      if (url.pathname.endsWith("/people:searchContacts")) {
        if (url.searchParams.get("query") === "") return Response.json({});
        searches += 1;
        if (searches === 1) return Response.json({});
        return Response.json({
          results: [{
            person: {
              emailAddresses: [{ value: "ada@example.com" }],
              photos: [{ url: "https://lh3.googleusercontent.com/ada", metadata: { primary: true } }],
            },
          }],
        });
      }
      return new Response(new Uint8Array([9]), { headers: { "content-type": "image/png" } });
    }) as typeof fetch;
    expect(await googleSenderPhoto("cold-token", "message", true)).toBe("data:image/png;base64,CQ==");
    expect(searches).toBe(2);
  });

  test("reuses a warmed People search cache across lookups for the same token", async () => {
    const queries: string[] = [];
    globalThis.fetch = (async (input) => {
      const url = new URL(String(input));
      if (url.hostname === "gmail.googleapis.com") {
        return Response.json({
          payload: { headers: [{ name: "From", value: "Bob <bob@example.com>" }] },
        });
      }
      if (url.pathname.endsWith("/people:searchContacts")) {
        queries.push(url.searchParams.get("query") ?? "");
        if (url.searchParams.get("query") === "") return Response.json({});
        return Response.json({ results: [] });
      }
      return new Response("nope", { status: 500 });
    }) as typeof fetch;
    expect(await googleSenderPhoto("warm-token", "m1", true)).toBeNull();
    expect(await googleSenderPhoto("warm-token", "m2", true)).toBeNull();
    expect(queries).toEqual(["", "bob@example.com", "bob@example.com", "bob@example.com"]);
  });

  test("skips People lookup without contacts permission", async () => {
    const hosts: string[] = [];
    globalThis.fetch = (async (input) => {
      hosts.push(new URL(String(input)).hostname);
      return Response.json({ payload: { headers: [{ name: "From", value: "Brand <hello@example.com>" }] } });
    }) as typeof fetch;
    expect(await googleSenderPhoto("token", "message", false, async (address) => {
      expect(address).toBe("hello@example.com");
      return "data:image/png;base64,AQID";
    })).toBe("data:image/png;base64,AQID");
    expect(hosts).toEqual(["gmail.googleapis.com"]);
  });

  test("uses initials when no contact photo matches", async () => {
    globalThis.fetch = (async (input) => {
      const url = new URL(String(input));
      if (url.hostname === "gmail.googleapis.com") {
        return Response.json({
          payload: { headers: [{ name: "From", value: "Someone <person@example.com>" }] },
        });
      }
      if (url.pathname.endsWith("/people:searchContacts") && url.searchParams.get("query") === "") {
        return Response.json({});
      }
      return Response.json({
        results: [{
          person: {
            emailAddresses: [{ value: "other@example.com" }],
            photos: [{ url: "https://lh3.googleusercontent.com/other" }],
          },
        }],
      });
    }) as typeof fetch;
    expect(await googleSenderPhoto("token-no-match", "message", true, async () => null)).toBeNull();
  });
});

describe("Microsoft sender photos", () => {
  test("uses a brand logo when Graph has no photo", async () => {
    globalThis.fetch = (async (input) => new URL(String(input)).pathname.includes("/messages/")
      ? Response.json({ from: { emailAddress: { address: "hello@example.com" } } })
      : new Response(null, { status: 404 })) as typeof fetch;
    expect(await microsoftSenderPhoto("token", "message", async (address) => {
      expect(address).toBe("hello@example.com");
      return "data:image/png;base64,AQID";
    })).toBe("data:image/png;base64,AQID");
  });
  test("finds a saved contact by sender address and returns its photo", async () => {
    const calls: URL[] = [];
    globalThis.fetch = (async (input, init) => {
      const url = new URL(String(input));
      calls.push(url);
      expect(new Headers(init?.headers).get("authorization")).toBe("Bearer token");
      if (url.pathname.endsWith("/messages/message")) {
        return Response.json({ from: { emailAddress: { address: "o'brien@example.com" } } });
      }
      if (url.pathname.endsWith("/contacts")) {
        expect(url.searchParams.get("$filter")).toBe("emailAddresses/any(a:a/address eq 'o''brien@example.com')");
        return Response.json({ value: [{ id: "contact-id" }] });
      }
      return new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "image/jpeg" } });
    }) as typeof fetch;
    expect(await microsoftSenderPhoto("token", "message")).toBe("data:image/jpeg;base64,AQID");
    expect(calls[2].pathname).toBe("/v1.0/me/contacts/contact-id/photo/$value");
  });

  test("falls back to organization directory when contacts permission is denied", async () => {
    const calls: URL[] = [];
    globalThis.fetch = (async (input) => {
      const url = new URL(String(input));
      calls.push(url);
      if (url.pathname.endsWith("/messages/message")) {
        return Response.json({ from: { emailAddress: { address: "person@example.com" } } });
      }
      if (url.pathname.endsWith("/me/contacts")) return new Response(null, { status: 403 });
      return new Response(new Uint8Array([4]), { headers: { "content-type": "image/png" } });
    }) as typeof fetch;
    expect(await microsoftSenderPhoto("token", "message")).toBe("data:image/png;base64,BA==");
    expect(calls).toHaveLength(3);
    expect(calls[2].pathname).toBe("/v1.0/users/person%40example.com/photos/48x48/$value");
  });

  test("still checks the directory if contacts cannot be reached", async () => {
    globalThis.fetch = (async (input) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith("/messages/message")) {
        return Response.json({ from: { emailAddress: { address: "person@example.com" } } });
      }
      if (url.pathname.endsWith("/contacts")) throw new Error("unavailable");
      return new Response(new Uint8Array([5]), { headers: { "content-type": "image/jpeg" } });
    }) as typeof fetch;
    expect(await microsoftSenderPhoto("token", "message")).toBe("data:image/jpeg;base64,BQ==");
  });

  test("uses initials when the photo is missing or too large", async () => {
    globalThis.fetch = (async (input) => {
      if (String(input).includes("/messages/")) {
        return Response.json({ from: { emailAddress: { address: "person@example.com" } } });
      }
      return new Response(new Uint8Array(2 * 1024 * 1024 + 1), { headers: { "content-type": "image/jpeg" } });
    }) as typeof fetch;
    expect(await microsoftSenderPhoto("token", "message")).toBeNull();
  });
});
