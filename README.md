# Reeved

Reeved controls selected media players on Windows and Android over a local network. A reeve is a group of devices that share playback. Its YouTube tab can also keep a group watching the same video at the same position.

[Visit the Reeved site](https://bavanvrmk.github.io/Reeved/) or [download the latest release](https://github.com/bavanvrmk/Reeved/releases/latest).

## Install

- **Windows** — run `Reeved-Setup.msi` to install the app and its **Reeved Surround** speaker-picker output. The standalone `Reeved.exe` supports manual routing. Use Windows 10 or 11 x64 with .NET Framework 4.7.2 or newer and the Microsoft Edge WebView2 Runtime.
- **Android** — transfer `Reeved-Android.apk` to the phone and open it to install. This is a sideloadable development-signed build for Android 8.0 and newer. Use an up-to-date Android System WebView. Tap **Allow media access** and enable Reeved in notification access settings to control other players. Reeves and YouTube also work without that permission.

## Update Reeved

Open **About → Check for updates** to check the latest stable GitHub release. On Windows, **Install and reopen** downloads the matching portable executable or MSI, verifies its SHA-256 digest, and reopens Reeved after installation. The portable build updates in its current folder, which must be writable. Installing disconnects active playback on that device.

For a directly installed Android APK, choose **Install update**, approve the system update, then tap **Open**. Android may ask you to allow installations from Reeved. The new APK needs a higher version code and a compatible signing key. Google Play builds direct updates through the store. Existing profiles, playlists, and presets are retained.

## Windows surround output

The Windows MSI includes the virtual output and speaker-picker listener. Selecting **Reeved Surround** starts routing to the hosted reeve. The portable EXE supports manual endpoint routing. Windows and Android receivers play their assigned channels. For a local movie with a delayed picture, use the optional VLC file player. [Surround setup and calibration](docs/surround.md)

The Windows host can locate speaker markers in a calibrated room photo and share estimated distances and channel assignments. [Try experimental speaker placement](docs/placement.md)

## Signal displays

Playback on Windows shows the peak of the default multimedia output, including other apps. On Android, choose Enable audio visualizer to allow output-level measurement on compatible devices. The dot-and-bar display follows the last three seconds of measured audio. Its numeric readout shows the current level in dBFS. On an Android receiver it shows the RMS level of the selected Reeved speaker channel. Surround shows the Windows host’s six routed channel levels and the connected receiver’s level. The marked timing control adjusts the speaker in 5 ms steps. The YouTube player and Android system media controls supply no audio samples for a source-specific meter. [Interface references and verification](docs/interface.md)

## Play together

1. Connect the devices to the same LAN. Choose **Create a reeve** on either platform. Public is the default. Select **Require a private code** to restrict entry.
2. On each other device, open **Reeves** and tap **Join reeve** beside the host. For a private reeve, choose **Show reeve code** on the host. Enter the displayed code on the joining device, or use the host dialog to copy it without grouping marks.
3. Start media in each player so the operating system can discover it. Select the sources to control on each device. The single **Play all / Pause all** button sends a scheduled command to selected sources throughout the reeve.
4. Choose **Leave reeve** to disconnect. Closing the host ends the reeve.

While you’re using local playback, a new nearby reeve appears in a temporary banner. Tap **Join** to connect or enter its private code. If several appear, **View** opens the list. Dismiss the banner to keep listening locally. You can always return to **Reeves**. The banner stays off while hosting, joining or connected.

Discovery uses UDP port 45816 and authenticated playback messages use a host-assigned TCP port. Allow the Windows app on the private network if Windows Firewall prompts. Guest Wi-Fi with client isolation can prevent devices from discovering or reaching one another. Update all devices to 5.4 or later. Control messages and surround audio use TLS. UDP discovery remains visible on the LAN. On Windows, **Reeves → Use a direct invite** connects to a compatible host by address and key.

## Watch YouTube together

Open **YouTube** on every participating device. Paste a video ID, video link or public playlist URL, choose **Add to queue**, then **Play video**. Participants can play, reorder and remove entries. The next track starts through the same shared buffering check. The queue holds up to 64 distinct videos. The host’s queue is saved locally between reeves. Anyone watching can pause or seek. Mute is local to the device. Keep the video tab open while watching. Leaving the tab removes that device from the group of viewers.

The host maintains a playback clock and a numbered playback state. Devices prepare the shared position and report readiness. When a viewer stalls, the group holds at a common position, then resumes on a shared deadline after every active viewer is ready. Late joins and seeks use the same mechanism. An unavailable video or interrupted connection can still interrupt viewing. Load another video or leave the tab on a device that cannot play it.

System audio sources use each player's operating-system media controls. They keep their own tracks and positions. The shared YouTube player additionally coordinates video positions and buffering.

## Reeve presets and preferences

On the host, open **Reeve presets**, name the current setup and choose **Save current setup**. A preset records the selected channel and timing trim for this device and receivers using the encrypted protocol, plus reeve privacy and the VLC buffer. Apply a preset while disconnected to host a new reeve. When a saved receiver rejoins, its assignment is restored. Choose **Connect speaker** on inactive outputs. Applying a preset to an existing reeve keeps that reeve’s access setting. The new buffer applies when opening media. **Update** replaces a saved setup and **Delete** removes it. Device identities and presets use local app storage.

Open **Settings** to choose the opening page, default VLC buffer and access for new reeves. **About** shows the installed version, platform and supported playback roles. The header identifies the current reeve and connected device count. Use the floating bottom navigation bar on either platform. On smaller screens, More opens reeve presets, settings and app information. Select System, Light or Dark in Settings to change appearance immediately.

## Build and verify

- Run `./build.ps1` from PowerShell on Windows with the Windows 10 or 11 SDK. The build downloads the pinned WebView2 SDK and embeds the interface and loader in the executable.
- Run `./android/build.ps1` with JDK 17, Android SDK platform 36 and Build Tools 36.0.0. The script signs and verifies the APK with the development keystore. Use the same signing key for subsequent installs over this build. For a separately signed distribution, pass `-SigningKeyStore` and `-SigningAlias` and set the `PULSESYNC_STORE_PASSWORD` and `PULSESYNC_KEY_PASSWORD` environment variables.
- Run `node --test tests/video.test.cjs` for buffer recovery, stale acknowledgments, seeks and membership changes. Run `./tests/interop.ps1` on Windows with JDK 17 for authenticated Android/Windows transport checks in both hosting directions.

## Documentation

- [Architecture, LAN protocol and video readiness](docs/architecture.md)
- [Build prerequisites, test commands and release process](docs/development.md)
- [Troubleshooting discovery, media permissions and buffering](docs/troubleshooting.md)
