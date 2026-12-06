# Releasing Mailbit desktop

The [Desktop release workflow](../../.github/workflows/desktop-release.yml) builds a universal macOS DMG for Apple Silicon and Intel. Windows x64 and ARM64 builds are paused. It uploads signed update packages and verifies the feed on a draft GitHub Release. The release stays a draft until you publish it.

## Set up once

Use a public GitHub repository for downloads. Keep the source repository private. In the source repository's Actions settings, add these variables.

| Variable | Value |
| --- | --- |
| `MAILBIT_RELEASE_REPO` | The public downloads repository in `owner/repo` form |
| `VITE_API_URL` | The production Mailbit API URL over HTTPS |
| `TAURI_UPDATER_PUBLIC_KEY` | The full contents of `mailbit.key.pub` |
| `APPLE_SIGNING_IDENTITY` | Exact Developer ID Application certificate name from `security find-identity -v -p codesigning` |
| `APPLE_TEAM_ID` | Apple Developer Team ID |

From `apps/desktop`, run `bun tauri signer generate -w ~/.tauri/mailbit.key` once and choose a password. Back up the key and password securely. Keep using the same key so installed copies can verify future updates.

Add these source repository Actions secrets.

| Secret | Value |
| --- | --- |
| `MAILBIT_RELEASE_TOKEN` | A fine-grained GitHub token with Contents read/write on the public downloads repository |
| `TAURI_SIGNING_PRIVATE_KEY` | The private key file contents |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | The password chosen during key generation |
| `APPLE_CERTIFICATE` | Base64-encoded Developer ID Application certificate and private key exported as a `.p12` |
| `APPLE_CERTIFICATE_PASSWORD` | Password for the exported `.p12` |
| `APPLE_ID` | Apple Account email used for notarization |
| `APPLE_PASSWORD` | App-specific password for that Apple Account |

Tauri signs the updater package and uses the Developer ID identity to sign and notarize the macOS app. CI mounts the DMG to validate the app's signature, stapled ticket, Gatekeeper assessment, and both CPU architectures. It then notarizes and staples the DMG itself, verifies it, and replaces the draft DMG with the verified copy. See the [Tauri macOS signing guide](https://v2.tauri.app/distribute/sign/macos/) for certificate export and Apple credential setup.

## Release and verify

For a macOS test build without Apple signing credentials, manually run the
**Desktop release** workflow on the matching `app-v…` tag and select
**unsigned_macos**. Set `MAILBIT_RELEASE_REPO`, `MAILBIT_RELEASE_TOKEN`, and
`VITE_API_URL` as above; Apple credentials and updater keys are not required.
CI verifies both CPU architectures and uploads only the DMG to a separate draft
prerelease. The draft does not contain an updater feed and does not replace the
signed release. These test builds are not notarized and Gatekeeper may block them.
Tag pushes and manual runs without the option still require signing.

For an unsigned Windows x64 test installer, dispatch **Windows x64 test build**
on the default branch with the matching source tag. CI uploads an NSIS installer
as a workflow artifact. Attach it to the matching test draft in the downloads
repository. The installer uses the production API and has updates disabled.

For a signed release:

1. Bump the desktop app version in `src-tauri/tauri.conf.json`. Use a version higher than any previously distributed build.
2. Push the matching source tag, such as `app-v0.1.1`. To retry, re-run the workflow or dispatch it on that tag.
3. Wait for the **Desktop release** workflow to pass, then publish the verified draft as the latest release in the public downloads repository.
4. Confirm that the public `releases/latest/download/latest.json` URL and its package URLs work without signing in. Download the published DMG on a clean Mac and verify Mailbit opens from Applications.

Users on builds released before the updater need to install the first updater-enabled build manually. For the first end-to-end test, install that build on Apple Silicon and Intel Macs. Publish a higher version, edit a draft, and use **Settings → About → Check for updates** or let the background check run. Click **Download update** next to the account name in the mail sidebar and verify that the progress ring advances. Choose **Restart to update** above **Settings** and verify that Mailbit reopens on the new version with the account still signed in and the latest text saved in Drafts.
