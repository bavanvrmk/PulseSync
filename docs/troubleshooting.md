# Troubleshooting

| Symptom | What to check |
| --- | --- |
| No nearby sessions | Start a host, connect both devices to the same LAN and open **Sessions**. Wait a few seconds or choose **Refresh**. Guest Wi-Fi, VPN routing and access-point isolation can block discovery. |
| The session appears but joining fails | Check that the host is still running. Permit the app on the private Windows Firewall profile. Discovery uses UDP 45816 and the connection uses a host-assigned TCP port. For private rooms, enter the code from the current session. |
| A closed room still appears | Cached results expire after roughly nine seconds. |
| Windows shows no sources | Start a track in a player that exposes Windows media controls. A browser can combine tabs into one operating-system session. Games and calls may expose no media transport controls. |
| Android shows no sources | Tap **Allow media access**, enable PulseSync in notification access settings, return to the app and start a supported player. The session list belongs to the current Android user or profile. |
| Only some sources respond | Check each source's **Sync** selection and whether its player currently accepts play or pause. |
| One audio output sounds late | Bluetooth outputs, hardware and individual players add latency. System-media mode schedules transport commands. It cannot guarantee sample-level alignment between independent players. |
| YouTube is waiting | Keep each participating tab open. Tap **Enable playback** on a device that requests it. Let the slow device buffer or leave its tab so other viewers can continue. |
| A video cannot load | Try an embeddable video, check each device's internet connection and update its WebView runtime. Owners can restrict embedding and YouTube enforces its own availability requirements. |
| Switching Android apps leaves the video | The phone leaves the video group when the activity pauses. Return to the video tab to participate again. LAN media control uses a foreground service during a session. |
| Windows cannot open the interface | Confirm the PC is x64 and has a working Edge WebView2 Runtime. Repair the runtime if its installation is missing or damaged. |
| The APK cannot update an existing install | An in-place update requires the same package name and signing certificate. Use a build signed with the previous key. |

For a bug report, include the operating systems, which device hosted, room mode, affected player and what happened on each device. Omit private session codes.
