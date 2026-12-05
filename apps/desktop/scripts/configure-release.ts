import { version } from "../src-tauri/tauri.conf.json";

const { GITHUB_REF_NAME, MAILBIT_RELEASE_REPO, TAURI_UPDATER_PUBLIC_KEY, VITE_API_URL } = Bun.env;
const unsignedMacos = Bun.argv.includes("--unsigned-macos");

if (!/^\d+\.\d+\.\d+$/.test(version) || GITHUB_REF_NAME !== `app-v${version}`) {
  throw new Error(`Desktop releases require the source tag app-v${version}.`);
}
if (!MAILBIT_RELEASE_REPO || !/^[\w.-]+\/[\w.-]+$/.test(MAILBIT_RELEASE_REPO)) {
  throw new Error("Set MAILBIT_RELEASE_REPO to the public release repository (owner/repo).");
}
if (!unsignedMacos && !TAURI_UPDATER_PUBLIC_KEY?.trim()) {
  throw new Error("Set TAURI_UPDATER_PUBLIC_KEY to the contents of mailbit.key.pub.");
}
if (!VITE_API_URL || new URL(VITE_API_URL).protocol !== "https:") {
  throw new Error("Set VITE_API_URL to the HTTPS Mailbit API URL.");
}

const bundle = {
  createUpdaterArtifacts: !unsignedMacos,
  ...(process.platform === "win32" && { icon: ["icons/icon.ico"] }),
};
await Bun.write("src-tauri/tauri.release.generated.json", JSON.stringify({
  bundle,
  ...(!unsignedMacos && { plugins: {
    updater: {
      pubkey: TAURI_UPDATER_PUBLIC_KEY?.trim(),
      endpoints: [`https://github.com/${MAILBIT_RELEASE_REPO}/releases/latest/download/latest.json`],
    },
  } }),
}));
