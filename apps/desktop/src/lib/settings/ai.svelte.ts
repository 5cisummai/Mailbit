import { browser } from "$app/environment";

function booleanPreference(name: string, fallback: boolean) {
  const key = `mailbit.ai.${name}`;
  let initial = fallback;
  if (browser) {
    try {
      const saved = localStorage.getItem(key);
      if (saved === "true" || saved === "false") initial = saved === "true";
    } catch {
      // Use the default when storage is unavailable.
    }
  }
  let value = $state(initial);
  return {
    get checked() { return value; },
    set(checked: boolean) {
      value = checked;
      if (browser) {
        try {
          localStorage.setItem(key, checked ? "true" : "false");
        } catch {
          // Keep the in-memory preference.
        }
      }
    },
  };
}

export const aiSettings = {
  agent: booleanPreference("agentEnabled", true),
};
