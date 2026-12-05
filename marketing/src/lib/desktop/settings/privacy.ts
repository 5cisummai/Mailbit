export const remoteImageModes = {
  block: "Block by default",
  proxy: "Load through proxy",
} as const;

export type RemoteImageMode = keyof typeof remoteImageModes;
export const remoteImageModeKey = "mailbit.ui.remoteImageMode";

export function isRemoteImageMode(value: unknown): value is RemoteImageMode {
  return value === "block" || value === "proxy";
}

export function readRemoteImageMode(storage?: Pick<Storage, "getItem">): RemoteImageMode {
  try {
    const saved = storage?.getItem(remoteImageModeKey);
    return isRemoteImageMode(saved) ? saved : "block";
  } catch {
    return "block";
  }
}

export function saveRemoteImageMode(storage: Pick<Storage, "setItem"> | undefined, value: RemoteImageMode) {
  try {
    storage?.setItem(remoteImageModeKey, value);
  } catch {
    // The preference remains active in memory for this session.
  }
}
