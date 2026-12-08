# PulseSync 5 interface and meter verification

## Visual references

Sgnoogle’s BlockIt listing shows the duration on a pale inset display, compact rectangular digits, charcoal controls and an orange index on a finely marked wheel. The first two official screenshots informed PulseSync’s surfaces, readout font and timing control. PulseSync has its own artwork, digits and labels. The 110–150 ms transitions are PulseSync design choices. The screenshots establish appearance only. [BlockIt on Google Play](https://play.google.com/store/apps/details?id=com.hypenet.focused)

VLC for Android keeps play/pause accessible from its player strip and provides queue actions in the expanded player. PulseSync keeps the group transport on Playback and editing controls beside each YouTube track. Audacity distinguishes the displayed signal level from the playback volume setting. PulseSync identifies the tap point and units on the display. [VLC audio player](https://docs.videolan.me/vlc-user/android/3.5/en/audio/audio_player.html) · [Audacity playback meter](https://manual.audacityteam.org/man/meter_toolbar.html)

## Screen map

| Screen | Primary task and control |
| --- | --- |
| Playback | Send one group command, select local sources and read the labeled output meter. |
| YouTube | Add a link, inspect playback readiness, then play or reorder tracks. Reordering animates after the shared queue updates. |
| Surround | Assign a speaker, adjust its timing in 5 ms steps, and inspect its signal. Windows hosts also see six routed channels. |
| Sessions | Find a nearby room and join. The session strip shows the current connection. |
| Room presets | Save and apply speaker assignments. Updates and deletions retain their existing confirmation flow. |
| Settings | Edit local defaults and save them together. |
| About | Read version, platform, receiver and discovery information. |
| Dialogs | Use a labeled form, explicit confirmation, Escape or Cancel. |

Version 5.2 puts the current session in the header and keeps the inset navigation bar floating above the viewport edge. On compact screens the More sheet contains secondary destinations. System, Light and Dark appearances use coordinated surfaces and a moving navigation indicator. The compact layout follows Android guidance for primary destinations. [Android navigation bars](https://developer.android.com/develop/ui/compose/components/navigation-bar) and [dark themes](https://developer.android.com/develop/ui/views/theming/darktheme). Motion follows the system reduced-motion preference. Playback and network commands execute independently of animation.

## What the meters measure

- **Windows Playback** polls the default multimedia render endpoint’s Core Audio peak meter. Other apps on that output contribute to the reading. Devices without an accessible meter show “Unavailable.”
- **Windows VLC host** displays digital RMS from the six routed PCM blocks at their presentation deadlines. Stereo matrix channels are measured after routing. The display reads immutable blocks outside the audio callback.
- **Windows receiver** samples a Web Audio analyser on the scheduled channel. **Android receiver** measures PCM from the mono AudioTrack output block. Android Playback shows this receiver signal when connected. Local playback can visualize the output mix using the optional Android audio permission. The display includes a recent level history. [Android Visualizer](https://developer.android.com/reference/android/media/audiofx/Visualizer)
- Values are digital dBFS with a −60 dBFS display floor. The scrolling display uses dots for quiet samples and taller strokes for louder samples, relative to the recent crest. The adjacent dBFS readout uses an absolute digital scale. These readings do not measure acoustic loudness at a listening position. YouTube’s embedded player does not supply channel PCM.
- Only visible meter panels poll. Missing packets, silence or a reset return the display toward its floor. Windows endpoint metering continues to show other sound on the same output when one player pauses.

## Verification

- Real Windows WebView2 host and guest sessions exercised private joins, shared playlist edits, a live 64-item playlist import, saved speaker restoration and reconnect. The Windows endpoint peak rose from below the display floor to 0.0263 during a local tone, then settled back below the floor.
- The Android 15 emulator ran the signed APK. Touch checks covered private hosting, page navigation and the timing control. A Windows test host sent a known half-scale sine through the receiver protocol. The Android front-left receiver displayed −9 dBFS. The emulator used a forwarded discovery advertisement across its NAT.
- The VLC fixture exercised six independent channels, delayed video, pause, seek, resume and stop. The RMS regression checks cover silence, a half-scale sine, reset, resumed signal and expired blocks.
- Shared-interface checks covered all seven pages from 320 to 1920 CSS pixels, the compact Windows layout, long track titles, keyboard input and reduced motion. Physical Android speakers and room acoustics were outside this run.
