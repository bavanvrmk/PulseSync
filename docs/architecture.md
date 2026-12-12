# Architecture and protocol

Both platforms can host or join. Each runs its own players and streams YouTube directly from the internet. The host coordinates commands over the local network.

| Layer | Windows | Android |
| --- | --- | --- |
| App shell | WPF and WebView2 in `src/Studio.cs` | Activity and Android WebView in `Main.java` |
| System audio | Windows global media transport sessions in `Media.cs` | MediaSessionManager and MediaController with notification-listener access |
| Nearby reeves | `Discovery.cs` | `Discovery.java` |
| Authentication, clock and transport | `Room.cs` | `Room.java` |
| Interface and video | Shared files in `ui/` | Same files packaged as APK assets |

The shells serve bundled content from a virtual HTTPS origin. The Windows shell receives top-level WebView messages. Android transfers a message port to the app page. Native operations include hosting, joining, source selection and scheduled playback. Events from native code update the interface. YouTube and the playlist reader run on a separate HTTPS origin in sandboxed frames. The main page permits only bundled scripts. Both sides check the sender window and exact origin. The frame accepts player commands and returns typed media observations. Native commands are handled only by the main document.

## Discovery and access

A scanner broadcasts a UDP query on port 45816 about every 2.5 seconds. Hosts reply with a reeve ID, display name, TCP port and access information. The scanner connects to the sender's address. A listing expires after approximately 8.5 seconds without a reply.

A public reeve advertises its key to reachable LAN participants. A private reeve advertises its name and private status. Both participants derive the private key locally from the code shown on the host. Hosting again creates a fresh key. Each host also creates a fresh display name. The host keeps the invite code in native memory and sends only a privacy flag to the WebView. Showing and copying the host code require a native dialog.

Each control or speaker connection first establishes TLS 1.2 with a fresh host certificate created for the reeve. Within TLS, both endpoints exchange fresh nonces and prove possession of the invite key. The proof includes the SHA-256 digest of the TLS server certificate to bind pairing to that host. Each subsequent frame carries an HMAC-SHA256 tag covering the connection context, direction, sequence number and payload. This authenticates ordered messages. TLS encrypts the frames, including video IDs, playback deadlines and PCM samples. UDP discovery, peer IP addresses, packet sizes and timing remain visible. Public discovery allows anyone on the LAN to join or advertise another host. Use a private reeve and share its code separately when host identity matters. Older plaintext peers cannot join.

## Transport and clock

The guest periodically sends a monotonic timestamp. The host echoes it alongside the host clock. The guest estimates the offset from the round-trip midpoint. Time zones and changes to the system wall clock do not affect these timestamps.

A play or pause request from either platform reaches the host. The host broadcasts a deadline approximately 200 ms ahead and schedules its own command. Guests translate the deadline to local time and invoke their selected media sessions. A late joiner receives the last requested transport state. Each player determines when audio reaches its output device.

## Video synchronization

The shared coordinator lives in `ui/coord.js`. The adapter in `ui/video.js` translates player events, positions and device-local mute settings into coordinator requests. Only devices viewing the YouTube tab contribute to video readiness.

1. Loading a video assigns a video ID and a playback generation. Play, seek and recovery establish a shared position.
2. Each viewer prepares that position and acknowledges the current generation. The host discards stale acknowledgments.
3. Once every participating viewer is ready, the host schedules playback approximately 700 ms ahead.
4. A sustained buffer event or large position discrepancy starts another preparation cycle. Elapsed time while waiting does not advance the shared position.
5. Joining during playback prepares the group together. Leaving the tab removes that viewer from the readiness calculation. Closing the host ends the reeve.

The adapter uses player events and playback methods documented in the [YouTube IFrame Player API](https://developers.google.com/youtube/iframe_api_reference).
