export const primaryColorIds = [
  "default", "violet", "blue", "teal", "green", "orange", "rose",
] as const;

export type PrimaryColorId = (typeof primaryColorIds)[number];

export const primaryColors: Record<PrimaryColorId, { label: string; light: string; dark: string }> = {
  default: { label: "Default", light: "oklch(0.546 0 0)", dark: "oklch(0.72 0 0)" },
  violet: { label: "Violet", light: "oklch(0.546 0.2 276.5)", dark: "oklch(0.72 0.14 276.5)" },
  blue: { label: "Blue", light: "oklch(0.546 0.18 250)", dark: "oklch(0.72 0.14 250)" },
  teal: { label: "Teal", light: "oklch(0.546 0.12 190)", dark: "oklch(0.72 0.12 190)" },
  green: { label: "Green", light: "oklch(0.546 0.15 145)", dark: "oklch(0.72 0.14 145)" },
  orange: { label: "Orange", light: "oklch(0.546 0.18 45)", dark: "oklch(0.72 0.14 45)" },
  rose: { label: "Rose", light: "oklch(0.546 0.19 15)", dark: "oklch(0.72 0.14 15)" },
};

export const primaryColorStorageKey = "mailbit.ui.primaryColor";

export function isPrimaryColor(value: unknown): value is PrimaryColorId {
  return typeof value === "string" && Object.hasOwn(primaryColors, value);
}

export function loadPrimaryColor(storage: Pick<Storage, "getItem">): PrimaryColorId {
  try {
    const stored = storage.getItem(primaryColorStorageKey);
    return isPrimaryColor(stored) ? stored : "default";
  } catch {
    return "default";
  }
}

export function savePrimaryColor(storage: Pick<Storage, "setItem">, value: PrimaryColorId) {
  try {
    storage.setItem(primaryColorStorageKey, value);
  } catch {
    // The current selection still applies when storage is unavailable.
  }
}

export function setPrimaryColorProperties(style: Pick<CSSStyleDeclaration, "setProperty">, value: PrimaryColorId) {
  style.setProperty("--brand-primary", primaryColors[value].light);
  style.setProperty("--brand-primary-dark", primaryColors[value].dark);
}
