# Installing NextC

| Platform | File | Notes |
|---|---|---|
| Windows 10/11, Intel/AMD | `NextC-Setup-0.2.0-x64.exe` | Per-user install, no administrator rights. |
| Windows 11 on ARM | `NextC-Setup-0.2.0-arm64.exe` | |
| macOS, Apple Silicon (M1+) | `NextC-0.2.0-arm64.dmg` | |
| macOS, Intel | `NextC-0.2.0-x64.dmg` | |

## Windows
1. Run the installer. Windows SmartScreen may say "Windows protected your PC" because the installer is not code-signed: choose **More info → Run anyway**.
2. Choose a folder (a `NextC` subfolder is always used), finish, and launch from the Start menu or desktop shortcut.
3. Uninstall from *Settings → Apps*. Your projects' `.nextc` folders and NextC's settings in `%APPDATA%\NextC` (including encrypted API keys) are kept on purpose.

## macOS
1. Open the `.dmg` and drag **NextC** onto **Applications**.
2. The app is ad-hoc signed but not notarized by Apple, so the first launch is blocked by Gatekeeper. Either **right-click NextC → Open → Open**, or run once in Terminal:
   `xattr -dr com.apple.quarantine /Applications/NextC.app`
3. Pick the DMG that matches your Mac (Apple menu → About This Mac: "Apple M…" = arm64, "Intel" = x64).

## Getting signed installers
Code signing needs certificates that belong to you (Windows code-signing certificate; Apple Developer ID + notarization). The included GitHub Actions workflow (`.github/workflows/release.yml`) builds the standard installers on real Windows and macOS runners and can sign them if you add the secrets described in the workflow file.

## Building the installers yourself
* Windows or macOS host: `npm run dist:win` / `npm run dist:mac` (electron-builder, standard targets).
* Any host (including Linux): `npx electron-builder --win --mac --x64 --arm64 --dir`, then `node scripts/build-nsis.mjs` for the Windows installers and, for macOS, ad-hoc sign with `rcodesign` and run `scripts/build-dmg-linux.sh`. This is how the files in this download were produced.
