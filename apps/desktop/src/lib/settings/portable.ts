// Keep this allowlist in step with cloud-server/src/routes/v1/settings.ts.
const choices = {
  appearance: ["system", "light", "dark"],
  primaryColor: ["default", "violet", "blue", "teal", "green", "orange", "rose"],
  mailListDensity: ["comfortable", "balanced", "compact"],
  mailListAvatars: ["always", "photos", "never"],
  readingTextSize: ["small", "normal", "large"],
  markRead: ["opening", "after5", "after10", "manual"],
} as const;

export type PortableSettings = {
  [K in keyof typeof choices]: (typeof choices)[K][number];
} & {
  mailListLabels: boolean;
  mailListSnippets: boolean;
  plainTextReading: boolean;
};
export type PortablePatch = Partial<PortableSettings>;
export type PortableKey = keyof PortableSettings;

export const portableDefaults: PortableSettings = {
  appearance: "system",
  primaryColor: "blue",
  mailListDensity: "balanced",
  mailListAvatars: "photos",
  readingTextSize: "normal",
  markRead: "opening",
  mailListLabels: true,
  mailListSnippets: false,
  plainTextReading: false,
};

export function parsePortable(value: unknown): PortablePatch | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  for (const [key, setting] of Object.entries(value)) {
    if (Object.hasOwn(choices, key)) {
      if (typeof setting !== "string" || !(choices[key as keyof typeof choices] as readonly string[]).includes(setting)) return null;
    } else if (key === "mailListLabels" || key === "mailListSnippets" || key === "plainTextReading") {
      if (typeof setting !== "boolean") return null;
    } else return null;
  }
  return value as PortablePatch;
}

type Listener = (patch: PortablePatch) => void;
const listeners = new Set<Listener>();
let accountScoped = false;
export function setPortableAccountScoped(value: boolean) { accountScoped = value; }
export function isPortableAccountScoped() { return accountScoped; }
export function onPortableChange(listener: Listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
export function portableChanged(patch: PortablePatch) {
  for (const listener of listeners) listener(patch);
}
