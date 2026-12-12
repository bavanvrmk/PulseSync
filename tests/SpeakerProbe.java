package app.pulsesync.studio;

import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

// Run on the Android emulator with app_process. 10.0.2.2 is the host loopback alias.
public class SpeakerProbe {
    public static void main(String[] args) throws Exception {
        CountDownLatch joined = new CountDownLatch(1);
        try (Room room = new Room(Room.unhex(args[1]), new Room.Events() {
            public void notice(String message) {
                System.out.println(message);
                if (message.startsWith("Connected")) joined.countDown();
            }
            public void transport(boolean play, long time) {}
            public void members(int count) {}
            public void video(String id, String value) {}
        })) {
            room.join("10.0.2.2", Integer.parseInt(args[0]));
            if (!joined.await(6, TimeUnit.SECONDS)) throw new AssertionError("Join failed");
            try (SurroundSpeaker s = new SurroundSpeaker(room, 4, 0, System.out::println)) {
                double peak = 0;
                for (int i = 0; i < 95; i++) {
                    Thread.sleep(100);
                    peak = Math.max(peak, s.readLevel());
                }
                System.out.println("Surround Left RMS " + peak + ", frames " + s.audio.rendered
                    + ", late " + s.audio.late + ", underruns " + s.underruns + ", buffer " + s.bufferMs + " ms");
                if (peak < 0.06 || s.audio.rendered < 383000 || s.audio.late != 0 || s.underruns != 0)
                    throw new AssertionError("Audio dropped or starved");
            }
        }
        System.exit(0);
    }
}
