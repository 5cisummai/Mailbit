# Releasing Mailbit desktop

The [Desktop release workflow](../../.github/workflows/desktop-release.yml) builds a universal macOS DMG for Apple Silicon and Intel. Windows x64 and ARM64 builds are paused. It uploads signed update packages and verifies the feed on a draft GitHub Release. The release stays a draft until you publish it.

## Set up once

Use a public GitHub repository for downloads. Keep the source repository private. In the source repository's Actions settings, add these variables.

| Variable | Value |
| --- | --- |
| `MAILBIT_RELEASE_REPO` | The public downloads repository in `owner/repo` form |
| `VITE_API_URL` | The production Mailbit API URL over HTTPS |
| `TAURI_UPDATER_PUBLIC_KEY` | The full contents of `mailbit.key.pub` |

From `apps/desktop`, run `bun tauri signer generate -w ~/.tauri/mailbit.key` once and choose a password. Back up the key and password securely. Keep using the same key so installed copies can verify future updates.

Add these source repository Actions secrets.

| Secret | Value |
| --- | --- |
| `MAILBIT_RELEASE_TOKEN` | A fine-grained GitHub token with Contents read/write on the public downloads repository |
| `TAURI_SIGNING_PRIVATE_KEY` | The private key file contents |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | The password chosen during key generation |

Tauri update signatures are separate from macOS Developer ID signing and notarization and from Windows Authenticode. Configure platform signing separately for public distribution.

## Release and verify

1. Bump the desktop app version in `src-tauri/tauri.conf.json`. Use a version higher than any previously distributed build.
2. Push the matching source tag, such as `app-v0.1.1`. To retry, re-run the workflow or dispatch it on that tag.
3. Wait for the **Desktop release** workflow to pass, then publish the verified draft as the latest release in the public downloads repository.
4. Confirm that the public `releases/latest/download/latest.json` URL and its package URLs work without signing in.

Users on builds released before the updater need to install the first updater-enabled build manually. For the first end-to-end test, install that build on Apple Silicon and Intel Macs. Publish a higher version, edit a draft, and use **Settings → About → Check for updates** or let the background check run. Click **Download update** next to the account name in the mail sidebar and verify that the progress ring advances. Choose **Restart to update** above **Settings** and verify that Mailbit reopens on the new version with the account still signed in and the latest text saved in Drafts.
