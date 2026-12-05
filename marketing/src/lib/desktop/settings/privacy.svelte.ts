const browser = typeof window !== "undefined";
import { isRemoteImageMode, readRemoteImageMode, saveRemoteImageMode } from "./privacy";

function localStorageIfAvailable(): Storage | undefined {
  try {
    return browser ? localStorage : undefined;
  } catch {
    return undefined;
  }
}

let remoteImages = $state(readRemoteImageMode(localStorageIfAvailable()));

export const privacySettings = {
  get remoteImages() { return remoteImages; },
  setRemoteImages(value: string) {
    if (!isRemoteImageMode(value)) return;
    remoteImages = value;
    saveRemoteImageMode(localStorageIfAvailable(), value);
  },
};
