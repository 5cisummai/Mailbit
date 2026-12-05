import { setMode, userPrefersMode } from "mode-watcher";
const browser = typeof window !== "undefined";
import { isPortableAccountScoped, portableChanged, type PortablePatch } from "./portable";
import {
  isPrimaryColor,
  loadPrimaryColor,
  savePrimaryColor,
  setPrimaryColorProperties,
  type PrimaryColorId,
} from "./primary-colors";

export { primaryColorIds, primaryColors } from "./primary-colors";
export type { PrimaryColorId } from "./primary-colors";

export const mailListViews = {
  split: "Split view",
  full: "Full width",
} as const;

function preference<T extends string>(
  name: string,
  options: Record<T, string>,
  fallback: T,
  migrate?: (raw: string) => T | null,
  syncKey?: "mailListDensity" | "mailListAvatars",
) {
  const storageKey = `mailbit.ui.${name}`;
  function isValid(value: unknown): value is T {
    return typeof value === "string" && Object.hasOwn(options, value);
  }

  function load(): T {
    if (browser) {
      try {
        const stored = localStorage.getItem(storageKey);
        if (isValid(stored)) return stored;
        if (stored != null && migrate) {
          const migrated = migrate(stored);
          if (migrated != null && isValid(migrated)) {
            try {
              localStorage.setItem(storageKey, migrated);
            } catch {
              // Keep the migrated in-memory value.
            }
            return migrated;
          }
        }
      } catch {
        // Use the default when storage is unavailable.
      }
    }
    return fallback;
  }

  let value = $state<T>(load());
  return {
    get value() { return value; },
    set(next: string) {
      if (!isValid(next)) return;
      value = next;
      if (browser && (!syncKey && name !== "mailListLabels" && name !== "mailListSnippets" || !isPortableAccountScoped())) {
        try {
          localStorage.setItem(storageKey, next);
        } catch {
          // Keep the in-memory preference.
        }
      }
      if (syncKey) portableChanged({ [syncKey]: next } as PortablePatch);
    },
  };
}

const view = preference<keyof typeof mailListViews>("mailListView", mailListViews, "split");

export const mailListDensities = {
  comfortable: "Comfortable",
  balanced: "Balanced",
  compact: "Compact",
} as const;

// New key so legacy "comfortable" (single-row) can map to balanced without
// colliding with the new two-line comfortable mode.
const density = preference<keyof typeof mailListDensities>("mailListRowDensity", mailListDensities, "balanced", undefined, "mailListDensity");
if (browser) {
  try {
    if (localStorage.getItem("mailbit.ui.mailListRowDensity") == null) {
      const legacy = localStorage.getItem("mailbit.ui.mailListDensity");
      const mapped = legacy === "compact" ? "compact" : legacy === "comfortable" || legacy === "balanced" ? "balanced" : null;
      if (mapped) density.set(mapped);
    }
  } catch {
    // Keep the default density.
  }
}

export const mailListAvatarModes = {
  always: "Always",
  photos: "Only when they have profile pictures",
  never: "Never",
} as const;

const avatars = preference<keyof typeof mailListAvatarModes>(
  "mailListAvatars",
  mailListAvatarModes,
  "photos",
  (raw) => (raw === "true" ? "always" : raw === "false" ? "never" : null),
  "mailListAvatars",
);

function togglePreference(name: "mailListLabels" | "mailListSnippets", fallback: boolean) {
  const setting = preference<"true" | "false">(name, { true: "On", false: "Off" }, fallback ? "true" : "false");
  return {
    get checked() { return setting.value === "true"; },
    set(checked: boolean) {
      setting.set(checked ? "true" : "false");
      portableChanged({ [name]: checked });
    },
  };
}

export const appearanceModes = {
  system: "System",
  light: "Light",
  dark: "Dark",
} as const;

function initialPrimaryColor(): PrimaryColorId {
  if (!browser) return "blue";
  try {
    return loadPrimaryColor(localStorage);
  } catch {
    return "blue";
  }
}

let primaryColor = $state<PrimaryColorId>(initialPrimaryColor());

export function applyPrimaryColor(id: PrimaryColorId = primaryColor) {
  if (!browser) return;
  setPrimaryColorProperties(document.documentElement.style, id);
}

if (browser) applyPrimaryColor();

const fontStorageKey = "mailbit.ui.fontFamily";
function initialFontFamily(): string {
  if (!browser) return "";
  try { return localStorage.getItem(fontStorageKey) ?? ""; } catch { return ""; }
}
let fontFamily = $state(initialFontFamily());

export function applyFontFamily() {
  if (!browser) return;
  if (fontFamily) {
    document.documentElement.style.setProperty("--app-font", `${JSON.stringify(fontFamily)}, system-ui, sans-serif`);
  } else {
    document.documentElement.style.removeProperty("--app-font");
  }
}
if (browser) applyFontFamily();

export const uiSettings = {
  get fontFamily() { return fontFamily; },
  setFontFamily(value: string) {
    fontFamily = value;
    if (browser) {
      try { localStorage.setItem(fontStorageKey, value); } catch { /* Keep the in-memory preference. */ }
    }
    applyFontFamily();
  },
  get appearance() { return userPrefersMode.current; },
  setAppearance(value: string) {
    if (value === "system" || value === "light" || value === "dark") {
      setMode(value);
      portableChanged({ appearance: value });
    }
  },
  get primaryColor() { return primaryColor; },
  setPrimaryColor(value: string) {
    if (!isPrimaryColor(value)) return;
    primaryColor = value;
    if (browser && !isPortableAccountScoped()) {
      try {
        savePrimaryColor(localStorage, value);
      } catch {
        // Keep the in-memory preference if storage cannot be accessed.
      }
    }
    applyPrimaryColor();
    portableChanged({ primaryColor: value });
  },
  get mailListView() { return view.value; },
  setMailListView: view.set,
  get mailListDensity() { return density.value; },
  setMailListDensity: density.set,
  mailListLabels: togglePreference("mailListLabels", true),
  mailListSnippets: togglePreference("mailListSnippets", false),
  get mailListAvatars() { return avatars.value; },
  setMailListAvatars: avatars.set,
};
