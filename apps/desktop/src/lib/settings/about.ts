export type DiagnosticPlatform = "macOS" | "Windows" | "Linux" | "iOS" | "Android" | "Unknown";

export function diagnosticVersion(value: unknown): string {
  if (typeof value !== "string" || value.length > 128) return "Unavailable";
  return /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(value)
    ? value
    : "Unavailable";
}

export async function readAppVersion(
  native: boolean,
  getNativeVersion: () => Promise<string>,
  previewVersion: unknown,
): Promise<string> {
  try {
    return diagnosticVersion(native ? await getNativeVersion() : previewVersion);
  } catch {
    return "Unavailable";
  }
}

export function diagnosticPlatform(value: unknown): DiagnosticPlatform {
  if (typeof value !== "string") return "Unknown";
  if (/^(iPhone|iPad|iPod)/i.test(value)) return "iOS";
  if (/^Mac/i.test(value)) return "macOS";
  if (/^Win/i.test(value)) return "Windows";
  if (/Android/i.test(value)) return "Android";
  if (/^Linux/i.test(value)) return "Linux";
  return "Unknown";
}

export function formatDiagnostics(version: unknown, platform: DiagnosticPlatform): string {
  const allowedPlatforms: readonly string[] = ["macOS", "Windows", "Linux", "iOS", "Android", "Unknown"];
  return JSON.stringify({
    version: diagnosticVersion(version),
    platform: allowedPlatforms.includes(platform) ? platform : "Unknown",
  }, null, 2);
}
