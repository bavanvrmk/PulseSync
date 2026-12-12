# Store disclosures and terms worksheet

## Product terms for publisher review

Proposed user-facing terms for an approved brand: “The app lets you coordinate playback and share audio with devices in a reeve. Only share content you are authorized to use and transmit. Select a trusted network and confirm who can join before routing system output. Other apps playing to that output can be heard by reeve participants. YouTube playback is subject to the YouTube Terms of Service. Included third-party components are governed by their respective licenses. Your applicable statutory consumer rights continue to apply.”

Before publishing, choose the original software license and distribution rights, specify the actual price and support terms, identify the publisher and contact, and review the final terms for each launch market. Keep third-party trademarks descriptive. Registering the name, licensing the code, and obtaining rights to demonstrate music are separate decisions.

## Data safety working inventory

| Feature and source | Destination and use | What to verify on the shipping build |
|---|---|---|
| Discovery, reeve roster and local generated ID | Nearby discovery and joined devices; identifies reeves and speaker assignments | Public and private broadcasts, lifetime, device IDs, IP information and whether processor/sharing exemptions apply |
| Raw surround audio and transport | Windows host to selected LAN receivers; audible content can include other apps | User initiation, explicit speaker selection, background service and lack of transport confidentiality |
| YouTube video IDs, playlist references, iframe and title requests | Google/YouTube and reeve participants; embedding, title lookup and synchronization | Trace optional and default paths, WebView storage and Google handling; identify collection, recipients, purposes and retention in the Play form |
| Active media sessions and Android visualizer | Local media control and optional output-level display | Explain notification access and audio permission before asking; verify no raw audio is recorded to disk by the app |
| Host room photo | Local in-memory decoding; applied device positions go to joined devices | Verify no photo upload; distinguish relative reeve coordinates from geolocation |
| Preferences, device IDs, playlists and reeve presets | Device-local profile, with assignments and queues synchronized when requested | Test deletion and reset instructions against the final installer and APK |
| Support correspondence | Publisher’s chosen support service | Add the actual address, provider, retention period and request process when selected |

Answer the release form for the Android binary actually submitted. Windows-only capture, installer telemetry of the operating system, and Android behavior should not be conflated. The LAN protocol encrypts audio and control frames. UDP discovery remains visible to nearby devices. The “encrypted in transit” answer requires review of the data in scope. [Google Play Data safety definitions](https://support.google.com/googleplay/android-developer/answer/10787469)

## Reviewer instructions to accompany the test build

1. Install the Windows host and Android receiver on the same trusted LAN. On Windows, create a private reeve and select **Show reeve code**. Join it from Android under Reeves.
2. Assign Front left on Android and connect the speaker. Play an original test tone on Windows through the configured output. Verify sound, output level, background service notification and disconnect behavior.
3. On Android, try Playback with optional audio and notification access declined. Enable each separately to verify its respective feature and revoke it afterward.
4. In YouTube, open an embeddable rights-cleared test video on the participating devices. Check visible playback, buffering, leaving the tab, minimizing the Windows app and backgrounding Android. Stop or leave the reeve at the end.
5. Record versions, device models, target API, accessibility behavior and any failure. Provide a short, rights-cleared demo of the foreground service use if requested in Play Console. No permanent production reeve code should appear in store graphics.
