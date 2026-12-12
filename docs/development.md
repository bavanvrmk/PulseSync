# Build, test and release

Run these commands from the repository root on Windows. PowerShell 7 is the tested shell. Intermediate files go under `build/` and `android/build/`.

## Windows executable

Install a Windows 10 or 11 SDK with UnionMetadata and the system x64 .NET Framework compiler. Install the Edge WebView2 Runtime on computers that run the app.

```powershell
./build.ps1
./Reeved.exe
```

The first build downloads the pinned WebView2 SDK from NuGet. Later builds reuse the cache under `build/webview/`. The executable embeds the shared UI, WebView2 assemblies, x64 loader and accompanying notices. On first launch, it extracts those resources under `%LOCALAPPDATA%\Reeved\runtime`. Existing installations reuse their PulseSync profile to preserve playlists, presets and preferences. Android retains its package ID and both platforms retain the app WebView origin for profile compatibility. Version 5.4 uses a separate player origin and a new LAN discovery identifier for encrypted peers. On new installations browser data lives under `%LOCALAPPDATA%\Reeved\browser`.

To build alongside a running copy, use a separate output filename.

```powershell
./build.ps1 -Output "$PWD/Reeved-preview.exe"
```

## Android APK

Install JDK 17 with its bin directory on PATH. In Android SDK Manager, install SDK Platform 36 and Build Tools 36.0.0. Platform Tools supplies the optional adb command. The script checks ANDROID_HOME first and otherwise uses the standard SDK under the Windows local application data directory.

```powershell
./android/build.ps1
# With a custom SDK location
./android/build.ps1 -Sdk "D:/Android/Sdk"
```

The script compiles Java, packages resources and the shared UI, creates the DEX payload, aligns the APK and verifies its signature. It targets API 35 with a minimum of API 26. The output is `Reeved-Android.apk`.

To install on a USB-connected development device, replace SERIAL with the device ID returned by the first command.

```powershell
adb devices
adb -s SERIAL install -r Reeved-Android.apk
```

The supplied build uses the local Android development keystore. Keep signing keys outside the repository. Android accepts in-place updates when the package name and certificate match and the version is compatible. Store distribution requires a separately managed release-signing process.

## Verification

```powershell
node --test tests/video.test.cjs
./tests/interop.ps1
```

Use Node.js 20 or newer for the video tests. The interoperability script uses the framework compiler and JDK to exercise both hosting directions over local TCP. It checks authentication, deadlines, transport and video messages without controlling personal media players.

For a device check, host from each platform in turn. Try public joining, an incorrect private code and a correct code. Select two audio sources, toggle playback, deselect one and repeat. For YouTube, play and seek on two devices, then interrupt one viewer's internet connection while preserving its LAN connection. Verify that the other viewer holds and both resume at the shared position. Leave the video tab on a stalled device and check that the remaining viewer can proceed.

## Preparing a release

Build both artifacts from the release commit. Run both test commands and verify the APK signature. Publish the executable and APK as release assets. Source control excludes compiled binaries, caches and signing keys. Compare local SHA-256 values with the published checksums.

```powershell
Get-FileHash -Algorithm SHA256 Reeved.exe,Reeved-Android.apk
```

## Encrypted playback checks

Run `./tests/interop.ps1` for Windows/Java TLS pairing in both host directions, wrong-code rejection, PCM integrity and speaker deadline checks. Run `./tests/surround.ps1` for six encrypted speaker connections, delayed VLC video, pause and seek. Run `./tests/system-output.ps1` for channel mapping. Run `node --test tests/video.test.cjs tests/player-isolation.test.cjs` for buffering coordination and player-origin filtering.

The 5.4 dev check paired the Windows executable with the installed APK on an Android 15 emulator in both host directions. ADB port forwarding carried TCP across the emulator network. The Android receiver rendered the Windows channel-test audio. Both embedded players played a live YouTube video, held when a test delayed one viewer’s readiness, and resumed after a seek. These checks measure software positions and packet deadlines. Acoustic alignment needs physical speakers.

## GitHub update assets

Use a stable release tagged `vMAJOR.MINOR.PATCH` in `bavanvrmk/PulseSync`. Attach `Reeved.exe`, `Reeved-Setup.msi`, and `Reeved-Android.apk` for their respective installation types. The updater reads the size and SHA-256 digest from GitHub’s asset metadata. Keep the MSI upgrade code and Android signing identity. Bump the Windows assembly version, MSI version, Android version name and code, and About version together. Only the direct APK declares the package-install permission.
