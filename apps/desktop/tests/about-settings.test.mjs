import assert from "node:assert/strict";
import { test } from "node:test";
import { diagnosticPlatform, diagnosticVersion, formatDiagnostics, readAppVersion } from "../src/lib/settings/about.ts";
import tauriConfig from "../src-tauri/tauri.conf.json" with { type: "json" };

test("the configured desktop version is valid and invalid versions fail closed", () => {
  assert.equal(diagnosticVersion(tauriConfig.version), tauriConfig.version);
  assert.equal(diagnosticVersion("1.2.3-beta.1+build.2"), "1.2.3-beta.1+build.2");
  assert.equal(diagnosticVersion("1.2.3\nsecret"), "Unavailable");
  assert.equal(diagnosticVersion(undefined), "Unavailable");
  assert.equal(diagnosticVersion(`1.2.3+${"a".repeat(129)}`), "Unavailable");
});

test("the installed app uses its runtime version, while preview uses Tauri config", async () => {
  let calls = 0;
  const nativeVersion = async () => { calls++; return "2.0.0"; };
  assert.equal(await readAppVersion(true, nativeVersion, tauriConfig.version), "2.0.0");
  assert.equal(await readAppVersion(false, nativeVersion, tauriConfig.version), tauriConfig.version);
  assert.equal(calls, 1);
  assert.equal(await readAppVersion(true, async () => { throw new Error("failed"); }, tauriConfig.version), "Unavailable");
});

test("platform detection emits only known platform names", () => {
  assert.equal(diagnosticPlatform("MacIntel"), "macOS");
  assert.equal(diagnosticPlatform("Win32"), "Windows");
  assert.equal(diagnosticPlatform("Linux x86_64"), "Linux");
  assert.equal(diagnosticPlatform("iPhone"), "iOS");
  assert.equal(diagnosticPlatform("Android"), "Android");
  assert.equal(diagnosticPlatform("sensitive platform info"), "Unknown");
  assert.equal(diagnosticPlatform(null), "Unknown");
});

test("copied diagnostics contain only sanitized version and platform", () => {
  assert.deepEqual(JSON.parse(formatDiagnostics("0.1.0", "macOS")), {
    version: "0.1.0",
    platform: "macOS",
  });
  assert.deepEqual(JSON.parse(formatDiagnostics("token=secret", "mail@example.com")), {
    version: "Unavailable",
    platform: "Unknown",
  });
});
