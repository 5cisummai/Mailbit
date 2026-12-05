const browser = typeof window !== "undefined";
import { isPortableAccountScoped, portableChanged } from "./portable";

export const readingTextSizes = {
  small: "Small",
  normal: "Normal",
  large: "Large",
} as const;

export const markReadOptions = {
  opening: "When opened",
  after5: "After 5 seconds",
  after10: "After 10 seconds",
  manual: "Manually",
} as const;

function preference<T extends string>(name: string, options: Record<T, string>, fallback: T, deviceOnly = false) {
  const key = `mailbit.ui.${name}`;
  const valid = (value: unknown): value is T => typeof value === "string" && Object.hasOwn(options, value);
  let initial = fallback;
  if (browser) {
    try {
      const saved = localStorage.getItem(key);
      if (valid(saved)) initial = saved;
    } catch {
      // Use the default when storage is unavailable.
    }
  }
  let value = $state<T>(initial);
  return {
    get value() { return value; },
    set(next: string) {
      if (!valid(next)) return;
      value = next;
      if (browser && (deviceOnly || !isPortableAccountScoped())) {
        try {
          localStorage.setItem(key, next);
        } catch {
          // Keep the in-memory preference.
        }
      }
    },
  };
}

const textSize = preference<keyof typeof readingTextSizes>("readingTextSize", readingTextSizes, "normal");
const markRead = preference<keyof typeof markReadOptions>("markRead", markReadOptions, "opening");
const plainText = preference<"true" | "false">("plainTextReading", { true: "On", false: "Off" }, "false");
const conversationView = preference<"true" | "false">("conversationView", { true: "On", false: "Off" }, "false", true);

export const readingSettings = {
  get conversationView() { return conversationView.value === "true"; },
  setConversationView(value: boolean) { conversationView.set(value ? "true" : "false"); },
  get textSize() { return textSize.value; },
  setTextSize(value: string) {
    if (!Object.hasOwn(readingTextSizes, value)) return;
    textSize.set(value);
    portableChanged({ readingTextSize: value as keyof typeof readingTextSizes });
  },
  get markRead() { return markRead.value; },
  setMarkRead(value: string) {
    if (!Object.hasOwn(markReadOptions, value)) return;
    markRead.set(value);
    portableChanged({ markRead: value as keyof typeof markReadOptions });
  },
  get plainText() { return plainText.value === "true"; },
  setPlainText(value: boolean) {
    plainText.set(value ? "true" : "false");
    portableChanged({ plainTextReading: value });
  },
};

export const readingTextScale = { small: 0.86, normal: 1, large: 1.2 } as const;
