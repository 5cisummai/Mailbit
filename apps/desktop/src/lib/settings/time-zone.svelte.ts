import { browser } from "$app/environment";

const storageKey = "mailbit.timeZone";
export const timeZones = [...new Set(["UTC", ...Intl.supportedValuesOf("timeZone")])];

function loadTimeZone() {
  if (browser) {
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved && timeZones.includes(saved)) return saved;
    } catch {
      // Use the device time zone when storage is unavailable.
    }
  }
  return "auto";
}

let value = $state(loadTimeZone());

export const timeZonePreference = {
  get value() { return value; },
  get timeZone() { return value === "auto" ? undefined : value; },
  set(next: string) {
    if (next !== "auto" && !timeZones.includes(next)) return;
    value = next;
    if (browser) {
      try {
        localStorage.setItem(storageKey, next);
      } catch {
        // Keep the in-memory preference.
      }
    }
  },
};
