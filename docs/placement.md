# Experimental speaker placement

This feature on the dev branch uses a Windows host and Windows or Android receivers. Calibration runs locally from one photograph. The reeve exchanges coordinates in metres and channel assignments through its existing authenticated connection. The image stays on the host.

## Try it in a reeve

1. Install the development builds on the host and receivers. Create a reeve on Windows and join it from the other devices.
2. Mark a rectangle around the speakers. Measure its front edge (width) and its side (depth). The centre represents the listening position. The front edge faces the screen. Mark all four corners at the same height as the device markers.
3. On each participating device open **Surround → Automatic placement → Show my speaker marker**. Place the screens face up at their speaker positions. A Windows host that also serves as a speaker can show its own marker.
4. Take a clear photo from above or at an angle that shows all four corners and each marker. Use a second camera if the devices in the photo are all speakers. Transfer the photo to the host and close the host's marker.
5. On the host enter the measured dimensions, open the photo, and tap **front left, front right, rear right, rear left** in that order. The host detects the device markers automatically. Check the number located, the estimates and the proposed roles.
6. Choose **Apply and share positions**. Located receivers display their estimated position and distance to the other located devices. Use **Connect speaker** on receivers that are still off. Run the existing speaker-position test to hear each assignment. Save a reeve preset to retain the assignments.

## How to interpret the estimates

The four reference points define a perspective transform from the image onto a horizontal plane. Distances are horizontal marker-centre separations. A laptop display standing upright, devices at different heights, an off-centre listening seat, wide-angle lens distortion or inaccurate corner taps can bias the results. The number of decimal places shown is display precision.

Channel suggestions use the device bearing from the listener. A marker close to the listener, between sectors, or too far from the supported speaker directions requires manual review. Devices competing for the same role also require review. An explicitly selected LFE channel is preserved. A subwoofer cannot be identified from its position alone. Only identified devices inside the rectangle participate. Repeat the scan after moving devices.

## Field test

Measure at least three separations independently with a tape. Repeat the scan with a second camera angle. Record estimated versus measured distances, whether every marker was detected, and whether the suggested channels match the intended layout. Test an ambiguous position between front left and centre and two devices placed in the same sector. Software verification covered a simulated perspective projection and two actual Windows app instances exchanging assignments from a generated image. Physical distance accuracy has yet to be measured.

The decoder is jsQR 1.4.0 (Apache-2.0). Markers use qrcode-generator 1.4.4 (MIT). Both libraries and their licenses ship with the app.
