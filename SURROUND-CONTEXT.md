# PulseSync surround handoff

The starting point was release v2.0.0 at commit 8c2585d. The surround implementation adds a Windows VLC host and selectable Windows and Android speaker receivers. The protocol, channel routing, delayed WPF video presentation, Android AudioTrack renderer and Windows Web Audio scheduler are in the working tree. See src/VlcSurround.cs, src/SpeakerHub.cs, ui/surround.js and android/src/app/pulsesync/studio/SurroundSpeaker.java.

Six authenticated test receivers reproduced the six distinct fixture frequencies. The latest checkpoint test aligned the six pulse deadlines to the same millisecond and observed the WPF flash 8 ms after the audio deadline. Pause, seek and stop passed. The Android 15 emulator discovered the Windows host and played a selected channel through AudioTrack. During an earlier emulator run it reported three late blocks. Physical speaker output timing has not been measured. The PCM fixture is tests/fixtures/surround-pulse.mkv.

At the pause, build/Surround.exe and build/Surround.apk were intermediate builds. The repository-root binaries still represented v2.0.0. The remaining plan was to retest the latest native fixes, verify simultaneous cross-platform reception, document setup and limitations, rebuild both artifacts, and deliver the release.

## Resumed work and release

The final implementation measured all six expected channel frequencies across authenticated TCP receivers. Three subsequent fixture runs placed the displayed flash 33, 15 and 25 ms after the common audio deadline. Pause, seek, stop, bidirectional transport interoperability and both YouTube recovery tests passed. The signed APK was installed on the API 35 emulator. In a simultaneous check using the release receiver code, Android rendered front-left and Windows rendered surround-right, both with zero late blocks in the observed interval. The emulator's NAT required forwarding a discovery advertisement for this isolated QA host. Acoustic timing on six physical speakers was not measured.

The release target is v3.0.0. Source, the test fixture and setup instructions are in this repository. Run tests/surround.ps1 for the VLC integration test. docs/surround.md covers installation, channel selection, calibration and supported host/receiver roles.
