import assert from "node:assert/strict";
import { test } from "node:test";
import { isRemoteImageMode, readRemoteImageMode, remoteImageModeKey, saveRemoteImageMode } from "../src/lib/settings/privacy.ts";

test("remote images fail closed with missing, invalid, or inaccessible storage", () => {
  assert.equal(readRemoteImageMode(), "block");
  assert.equal(readRemoteImageMode({ getItem: () => null }), "block");
  assert.equal(readRemoteImageMode({ getItem: () => "true" }), "block");
  assert.equal(readRemoteImageMode({ getItem: () => { throw new Error("storage denied"); } }), "block");
  assert.equal(isRemoteImageMode("proxy"), true);
  assert.equal(isRemoteImageMode("PROXY"), false);
});

test("remote image mode persists and can be changed back to blocking", () => {
  const values = new Map();
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
  saveRemoteImageMode(storage, "proxy");
  assert.equal(values.get(remoteImageModeKey), "proxy");
  assert.equal(readRemoteImageMode(storage), "proxy");
  saveRemoteImageMode(storage, "block");
  assert.equal(readRemoteImageMode(storage), "block");
  assert.doesNotThrow(() => saveRemoteImageMode({ setItem: () => { throw new Error("storage denied"); } }, "proxy"));
});
