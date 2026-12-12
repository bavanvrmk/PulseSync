# Windows surround output on dev

Install **Reeved-Setup.msi** on the Windows host. Setup includes the signed VB-Audio driver, names the primary playback output **Reeved Surround**, and installs a listener for the Windows speaker picker. If Windows needs a restart to publish the device, the listener completes setup at sign-in.

Select **Reeved Surround** in the Windows speaker picker. Reeved opens if needed, uses your hosted reeve, or creates one with the access setting from Settings. Join that reeve on each receiver and connect its assigned speaker position. Switching the Windows default back to your speakers stops the automatic route and keeps the reeve open. Leaving or stopping manually holds until the next selection. A PC already acting as a guest keeps its receiver role. App-specific output overrides in Volume Mixer do not change the system picker selection.

Setup reuses the primary VB-CABLE playback endpoint when already installed. Uninstall restores its original label, or removes the driver if Reeved installed it. VB-CABLE is donationware from VB-Audio. [Support VB-Audio and review licensing](https://vb-audio.com/Services/licensing.htm)

Build the installer with `./windows/build.ps1`. With a primary VB-CABLE output present, run `./tests/speaker-picker.ps1` to exercise selection, reselection, capture recovery and manual stop. This test supplies picker transitions to the app and opens the real endpoint without changing the Windows default output.

### See connected speakers

An orange speaker shows this device’s position. A dot marks each channel with a connected speaker. Tap a channel to see its devices, identified by platform and a short ID. A ring follows the position you inspect. The orange speaker stays on your active channel while you look around. Tap your own position to see its ID. Multiple receivers can share a channel.

To move a connected speaker, inspect a different position and choose **Switch to** followed by the channel name. Only this device reconnects. While disconnected, tap an empty position to select it, or inspect an occupied position and choose **Use this position**. Use updated builds on the host and receivers for device identification.

### Portable executable and manual routing

1. Choose a dedicated virtual **playback** endpoint. An unused Voicemeeter input works. For a new endpoint, host a Windows reeve and open **Surround → Set up a dedicated output → Install VB-CABLE**. Reeved downloads the pinned vendor archive and opens its interactive administrator setup. Finish setup and restart if requested. The driver supplies the device that appears in the Windows speaker picker. [VB-Audio setup and licensing](https://vb-audio.com/Cable/)
2. Open **Windows Sound** from the setup panel. On the Playback tab, identify the virtual playback device by its existing name. Use Configure to select 5.1 when offered. Windows’ shared-mode channel layout determines which channels Reeved receives.
3. In **Surround → Windows sound output**, refresh outputs, select the same endpoint and choose **Start routing**. Select it as the Windows output or assign individual apps to it in the Windows volume mixer. Keep the host running. Reeved remembers its endpoint ID the next time you host. **Stop routing** clears that preference.
4. Join from Windows or Android, choose each speaker position and connect. To play one position on the Windows host too, select a separate physical **Local speaker output** before connecting. Avoid mixer patches that route that physical output back into the virtual input. **Test speaker positions** temporarily interrupts the source and then resumes routing.
5. Play audio in your app. A stereo endpoint uses the rear mix selected in Windows sound output. A 5.1 endpoint carries discrete channels. For 7.1, each side channel and its corresponding rear channel are averaged. Windows mixes applications to the selected endpoint layout before Reeved receives the samples.

### System audio timing

Windows sends each speaker 10 ms blocks of uncompressed audio. On Windows 10 1703 and later, the shared audio engine signals when samples are ready. Older builds use polling. Under **Surround → Windows sound output**, stop routing to change **Room audio buffer**, then start routing again. The target applies to the whole room and is separate from the VLC file buffer.

| Setting | Target | When to use it |
| --- | ---: | --- |
| Fast | 150 ms | Stable LAN and low-latency wired or built-in speakers |
| Balanced | 240 ms | Default for most setups |
| Stable | 400 ms | Bursty Wi-Fi, Bluetooth, or a large negative timing trim |

The target is scheduling lead. Actual sound latency also depends on the capture and output devices. A negative timing adjustment consumes that lead. Start with 0 ms when troubleshooting. **Late blocks** means audio missed its presentation window. If it climbs, try Stable. **Output underruns** means Android ran out of queued samples. The app requests a 30 ms output queue and increases it on underruns within the device capacity. A low-latency request may be ignored by the device.

When centered vocals drop out on Surround Left or Right despite steady counters, check **Rear speakers for stereo system audio**. Music blends the direct channel and the stereo difference equally. Mirror sends the full corresponding front channel. Ambience preserves the original difference-only signal, which cancels centered audio. These settings are local to the Windows host and leave discrete 5.1 and the VLC file player unchanged.

External apps control their own video timing. Use their audio/video offset control if available, or the delayed file player below. Protected and exclusive-mode audio may be unavailable to loopback capture. If the endpoint disappears or its format changes, refresh the outputs and restart routing. [Microsoft loopback recording](https://learn.microsoft.com/en-us/windows/win32/coreaudio/loopback-recording)

## Optional VLC file playback

Use one Windows x64 PC as the video host. Each participating Windows PC or Android device feeds one speaker position through its selected system audio output. The host can also supply a speaker. For discrete 5.1, use a file with a six-channel soundtrack and connect six speaker outputs.

1. Install **64-bit VLC 3** in the standard Windows location, `Program Files\VideoLAN\VLC`, on the host. Install the current Reeved release on every device. Receivers only need Reeved.
2. Connect the devices to the same LAN. In Reeved, choose **Create a reeve** on the Windows PC. Each receiver opens **Reeves** and joins that host. Private reeve codes work for surround playback.
3. Open **Surround** on each receiver. Choose **Front left**, **Front right**, **Center**, **Subwoofer (LFE)**, **Surround left**, or **Surround right**, then choose **Connect speaker**. Repeat on the host if it should supply a channel. The host lists connected positions and the number of devices assigned to each.
4. Choose **Test speaker positions**. The host sends a short tone to each position in the order listed above. A missing tone identifies an unassigned, muted or disconnected speaker. Assigning multiple devices to one position duplicates that channel.
5. On the host choose a buffer, then **Open media file** and **Play**. The setting applies when opening the file. VLC decodes the media inside Reeved. The picture opens in a separate window and supports double-click fullscreen. Pause, seek and stop from the Surround tab.

## Timing and calibration

Start with the one-second buffer. The 500 ms setting reduces startup delay on a reliable LAN. The 1.8-second setting provides extra time for delivery on a congested network. Each receiver schedules samples against the host clock. The host delays the picture by the same buffer. A late receiver discards expired audio so a network stall does not accumulate permanent lag.

Use **Output timing** on each device to compensate for its physical output path. Move left for a late speaker and right for an early one. The range is −250 to +250 ms. A wired output generally makes calibration more predictable. Display processing, wireless audio and speaker placement can all affect what is heard at the listening position. There is no automatic microphone calibration.

For a flash-and-tone reference, open `tests/fixtures/surround-pulse.mkv`. During each white flash, all six channels carry tones. Adjust one speaker at a time at the intended listening position. **Test speaker positions** checks routing separately.

## Media and output

- A six-channel source uses discrete front-left, front-right, center, LFE, surround-left and surround-right content. For other multichannel layouts, VLC converts the decoded stream to six output channels.
- With stereo, the front pair preserves left and right. Center uses their average, the subwoofer uses a low-pass mix, and the VLC file player uses opposite-polarity difference signals for the surrounds. A mono file has silent difference channels.
- The host sends timestamped 48 kHz, 16-bit mono PCM to each connected speaker over an authenticated TLS connection. Allow roughly 0.8 Mbit/s per speaker plus overhead. Receivers use the same host port and reeve key as reeve control.
- The delayed video preview preserves decoder frame dimensions proportionally up to 1280 × 720. Reeved bounds its frame queue to control memory use. The local media file is opened only on the host.
- The delay applies to files opened in Reeved's VLC host. Existing system-media controls and the YouTube tab retain their own playback behavior. Android can receive a surround channel while its connected reeve is in the background.
- If the late-block counter keeps rising, try a larger buffer when reopening the file, check the WLAN and reduce other traffic. After reconnecting, confirm that the receiver appears in the host's channel list.

## Integration test

With 64-bit VLC 3 installed, run `./tests/surround.ps1` from PowerShell on Windows. The test decodes the bundled fixture, authenticates six network receivers, identifies the frequency on each output, checks packet lead time, compares a displayed flash against the scheduled audio pulse, and exercises pause, seek and stop. It measures software timing. Physical speaker latency needs a listening or measurement setup.


## Verify system output on a development machine

Build the Windows app with `./build.ps1`, then run `./tests/system-output.ps1` for deterministic channel mapping and sample-rate checks. For a live loopback test, pass `-EndpointName` with the exact name of an available float32 virtual playback endpoint. The test renders a tone into that endpoint, receives it over an authenticated speaker connection, measures its frequency and checks its delivery deadline. Use a spare endpoint for the test.

## Verify the Android receiver

Run `./tests/interop.ps1` for clock filtering, timestamp jitter, burst delivery, late and missing audio, drift, reset and encrypted protocol checks. With a running Android SDK emulator, run `./tests/android-speaker.ps1 -Serial emulator-5554` using the serial listed by `adb devices`. The probe runs the real receiver and AudioTrack under the emulator shell without installing an APK. The Windows test host sends an eight-second 440 Hz tone on Surround Left with 80 ms stalls every second. The test checks rendered frames, RMS, missed blocks and output underruns. It does not measure physical speaker latency.
