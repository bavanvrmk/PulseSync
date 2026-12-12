package app.pulsesync.studio;

import java.util.ArrayDeque;

// Times in the queue are host-clock sample positions. The network thread only
// appends; the output thread never waits for a missing packet or allocates PCM.
final class SpeakerPlayout {
    static final int RATE = 48000, QUANTUM = 480;
    private static final class Packet {
        final long first, end;
        final byte[] pcm;
        boolean used;
        Packet(long start, byte[] data) {
            first = start;
            end = first + data.length / 2;
            pcm = data;
        }
        int sample(int i) {
            return (short)((pcm[i * 2] & 255) | (pcm[i * 2 + 1] << 8));
        }
    }
    private final ArrayDeque<Packet> packets = new ArrayDeque<>(257);
    private long tail = -1;
    private double cursor = Double.NaN, correction;
    private int outliers, last, fade;
    private double previousError;
    volatile int generation;
    volatile long rendered, late;

    synchronized void reset() {
        packets.clear();
        tail = -1;
        cursor = Double.NaN;
        last = fade = outliers = 0;
        correction = 0;
        generation++;
    }
    synchronized void offer(long dueMs, byte[] pcm) {
        long start = dueMs * 48;
        // Wire deadlines have millisecond resolution; retain fractional packet tails.
        if (tail >= 0 && Math.abs(start - tail) < 4 * 48) start = tail;
        Packet packet = new Packet(start, pcm);
        tail = packet.end;
        if (packets.size() >= 256) {
            packets.removeFirst();
            late++;
        }
        packets.addLast(packet);
    }

    // A single timestamp glitch must not skip or replay a chunk of the song.
    // Slew small errors by at most 0.15%, and confirm large jumps three times.
    private void observe(double whenMs, boolean underrun) {
        double measured = whenMs * 48;
        double error = measured - cursor;
        if (Double.isNaN(cursor) || underrun) {
            cursor = measured;
            correction = 0;
            outliers = 0;
        } else if (Math.abs(error) > 24 * 48) {
            outliers = Math.abs(error - previousError) < 12 * 48 ? outliers + 1 : 1;
            previousError = error;
            if (outliers >= 3) {
                cursor = measured;
                outliers = 0;
                correction = 0;
            }
        } else {
            outliers = 0;
            double target = Math.max(-0.0015, Math.min(0.0015, error / RATE));
            correction += (target - correction) * 0.25;
        }
    }

    synchronized boolean render(short[] out, int epoch, double whenMs, boolean underrun) {
        if (epoch != generation) return false;
        if (!Double.isNaN(whenMs)) observe(whenMs, underrun);
        if (Double.isNaN(cursor)) return false;
        int count = 0;
        double step = 1 + correction;
        Packet p = packets.peekFirst();
        double start = cursor;
        for (int i = 0; i < out.length; i++) {
            double pos = start + i * step;
            while (p != null && pos >= p.end) {
                if (!p.used) late++;
                packets.removeFirst();
                p = packets.peekFirst();
            }
            if (p == null || pos < p.first) {
                // Decay to silence over 1 ms on starvation. Never replay stale audio.
                if (fade > 0) {
                    last = last * (fade - 1) / fade;
                    fade--;
                }
                out[i] = (short)last;
                continue;
            }
            double index = pos - p.first;
            int whole = (int)index;
            int sample = p.sample(whole);
            if (index != whole && whole + 1 < p.pcm.length / 2)
                sample += (int)Math.round((p.sample(whole + 1) - sample) * (index - whole));
            out[i] = (short)sample;
            last = sample;
            fade = 48;
            p.used = true;
            count++;
        }
        cursor = start + out.length * step;
        rendered += count;
        return true;
    }
}
