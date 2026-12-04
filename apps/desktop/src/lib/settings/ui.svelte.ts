import { setMode, userPrefersMode } from "mode-watcher";
import { browser } from "$app/environment";

export const mailListViews = {
  split: "Split view",
  full: "Full width",
} as const;

function preference<T extends string>(name: string, options: Record<T, string>, fallback: T) {
  const storageKey = `mailbit.ui.${name}`;
  function isValid(value: unknown): value is T {
    return typeof value === "string" && Object.hasOwn(options, value);
  }

  function load(): T {
    if (browser) {
      try {
        const stored = localStorage.getItem(storageKey);
        if (isValid(stored)) return stored;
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
      if (browser) {
        try {
          localStorage.setItem(storageKey, next);
        } catch {
          // Keep the in-memory preference.
        }
      }
    },
  };
}

const view = preference<keyof typeof mailListViews>("mailListView", mailListViews, "split");

export const appearanceModes = {
  system: "System",
  light: "Light",
  dark: "Dark",
} as const;

export const uiSettings = {
  get appearance() { return userPrefersMode.current; },
  setAppearance(value: string) {
    if (value === "system" || value === "light" || value === "dark") setMode(value);
  },
  get mailListView() { return view.value; },
  setMailListView: view.set,
};
