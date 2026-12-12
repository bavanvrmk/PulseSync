package app.pulsesync.studio;

import java.util.Arrays;
import static app.pulsesync.studio.SpeakerPlayout.*;

public class SpeakerPlayoutTest {
    static void check(boolean ok, String message) {
        if (!ok) throw new AssertionError(message);
    }
    static byte[] pcm(int value) {
        byte[] bytes = new byte[QUANTUM * 2];
        for (int i = 0; i < bytes.length; i += 2) {
            bytes[i] = (byte)value;
            bytes[i+1] = (byte)(value >> 8);
        }
        return bytes;
    }
    public static void main(String[] args) {
        Room.ClockFilter clock = new Room.ClockFilter();
        check(clock.sample(0, 4, 502) == 500, "initial offset");
        check(clock.sample(100, 300, 602) == 500, "asymmetric delay must not jump the clock");
        for (int i = 0; i < 8; i++) clock.sample(1000, 1006, 1005);
        check(clock.sample(1000, 1006, 1005) == 2, "old clock samples must expire");

        SpeakerPlayout queue = new SpeakerPlayout();
        short[] samples = new short[QUANTUM];
        // Stream in bursts every 120 ms. A transient 90 ms timestamp error
        // must not jump the cursor. Verify every sample against the source.
        for (int i = 0; i < 3000; i++) {
            if (i % 12 == 0) {
                for (int j = i; j < i + 12; j++)
                    queue.offer(1000 + j * 10, pcm(j - 1500));
            }
            double when = i % 10 == 0 ? 1000 + i * 10 + (i == 300 ? 90 : 0) : Double.NaN;
            check(queue.render(samples, 0, when, false), "render");
            for (short sample : samples) check(sample == i - 1500, "bad sample in block " + i);
        }
        check(queue.late == 0 && queue.rendered == 1440000, "30 second continuity");
        queue.render(samples, 0, 31000, false);
        check(samples[0] > 0 && samples[47] == 0 && samples[479] == 0, "fade during loss");
        queue.offer(31000, pcm(777));
        queue.offer(31010, pcm(-1234));
        queue.render(samples, 0, 31010, false);
        check(queue.late == 1 && samples[0] == -1234, "discard late block, recover without lag");
        queue.reset();
        check(!queue.render(samples, 0, 0, false), "reject pre-seek generation");
        queue.offer(5010, pcm(-32768));
        queue.render(samples, 1, 5000, false);
        check(Arrays.equals(samples, new short[QUANTUM]), "silence until scheduled time");
        queue.render(samples, 1, 5010, false);
        check(samples[0] == -32768, "resume");
        queue.offer(5100, pcm(12000));
        queue.render(samples, 1, 5100, true);
        check(samples[0] == 12000, "hardware underrun recovery");

        queue.reset();
        for (int i = 0; i < 24; i++) queue.offer(i * 10, pcm(800));
        for (int i = 0; i < 6000; i++) {
            queue.offer(240 + i * 10, pcm(800));
            queue.render(samples, 2, i * 10.002, false);
            for (short sample : samples) check(sample == 800, "clock drift dropout");
        }
        check(queue.late == 1, "no more missed blocks during drift");
        System.out.println("Speaker playout passed: burst delivery, timestamp outlier, missing and late PCM, reset, underrun, 200 ppm drift");
    }
}
