# Set up a VLC surround room

Use one Windows x64 PC as the video host. Each participating Windows PC or Android device feeds one speaker position through its selected system audio output. The host can also supply a speaker. For discrete 5.1, use a file with a six-channel soundtrack and connect six speaker outputs.

1. Install **64-bit VLC 3** in the standard Windows location, `Program Files\VideoLAN\VLC`, on the host. Install the current PulseSync release on every device. Receivers only need PulseSync.
2. Connect the devices to the same LAN. In PulseSync, choose **Host session** on the Windows PC. Each receiver opens **Sessions** and joins that host. Private room codes work for surround playback.
3. Open **Surround** on each receiver. Choose **Front left**, **Front right**, **Center**, **Subwoofer (LFE)**, **Surround left**, or **Surround right**, then choose **Connect speaker**. Repeat on the host if it should supply a channel. The host lists connected positions and the number of devices assigned to each.
4. Choose **Test speaker positions**. The host sends a short tone to each position in the order listed above. A missing tone identifies an unassigned, muted or disconnected speaker. Assigning multiple devices to one position duplicates that channel.
5. On the host choose a buffer, then **Open media file** and **Play**. The setting applies when opening the file. VLC decodes the media inside PulseSync. The picture opens in a separate window and supports double-click fullscreen. Pause, seek and stop from the Surround tab.

## Timing and calibration

Start with the one-second buffer. The 500 ms setting reduces startup delay on a reliable LAN. The 1.8-second setting provides extra time for delivery on a congested network. Each receiver schedules samples against the host clock. The host delays the picture by the same buffer. A late receiver discards expired audio so a network stall does not accumulate permanent lag.

Use **Output timing** on each device to compensate for its physical output path. Move left for a late speaker and right for an early one. The range is −250 to +250 ms. A wired output generally makes calibration more predictable. Display processing, wireless audio and speaker placement can all affect what is heard at the listening position. There is no automatic microphone calibration.

For a flash-and-tone reference, open `tests/fixtures/surround-pulse.mkv`. During each white flash, all six channels carry tones. Adjust one speaker at a time at the intended listening position. **Test speaker positions** checks routing separately.

## Media and output

- A six-channel source uses discrete front-left, front-right, center, LFE, surround-left and surround-right content. For other multichannel layouts, VLC converts the decoded stream to six output channels.
- With stereo, the front pair preserves left and right. Center uses their average, the subwoofer uses a low-pass mix, and surrounds use opposite-polarity difference signals. A mono source has silent difference channels.
- The host sends timestamped 48 kHz, 16-bit mono PCM to each connected speaker over an authenticated TCP connection. Allow roughly 0.8 Mbit/s per speaker plus overhead. Receivers use the same host port and room key as session control.
- The delayed video preview preserves decoder frame dimensions proportionally up to 1280 × 720. PulseSync bounds its frame queue to control memory use. The local media file is opened only on the host.
- The delay applies to files opened in PulseSync's VLC host. Existing system-media controls and the YouTube tab retain their own playback behavior. Android can receive a surround channel while its connected session is in the background.
- If the late-block counter keeps rising, try a larger buffer when reopening the file, check the WLAN and reduce other traffic. After reconnecting, confirm that the receiver appears in the host's channel list.

## Integration test

With 64-bit VLC 3 installed, run `./tests/surround.ps1` from PowerShell on Windows. The test decodes the bundled fixture, authenticates six network receivers, identifies the frequency on each output, checks packet lead time, compares a displayed flash against the scheduled audio pulse, and exercises pause, seek and stop. It measures software timing. Physical speaker latency needs a listening or measurement setup.
