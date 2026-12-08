package app.pulsesync.studio;

import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioTimestamp;
import android.media.AudioTrack;
import android.os.Process;
import java.io.Closeable;
import java.io.IOException;
import java.util.ArrayDeque;
import java.util.Arrays;

// Keep hardware output running on its native audio clock, including when the Activity is in the
// background.
final class SurroundSpeaker implements Closeable {
    interface Listener {
        void status(String message);
    }
    static final int RATE = 48000, QUANTUM = 480;
    static final class Packet {
        boolean partlyRendered;
        double at;
        final byte[] data;
        Packet(double at, byte[] data) {
            this.at = at;
            this.data = data;
        }
        double end() {
            return at + data.length / 96.0;
        }
    }
    final Room room;
    final Listener listener;
    final ArrayDeque<Packet> packets = new ArrayDeque<>();
    volatile boolean closed;
    volatile int trim;
    volatile Room.Wire wire;
    volatile long rendered, late;
    double tail = Double.NaN;
    int generation;
    // Hand a completed block to the UI reader. The audio thread only swaps buffers.
    final java.util.concurrent.atomic.AtomicReference<short[]> spare =
        new java.util.concurrent.atomic.AtomicReference<>();
    volatile short[] captured;
    volatile long measuredAt;
    double readLevel() {
        short[] snapshot = captured;
        if (snapshot == null) {
            if (spare.get() == null) spare.compareAndSet(null, new short[QUANTUM]);
            return 0;
        }
        double sum = 0;
        for (short sample : snapshot) sum += (double) sample * sample;
        captured = null;
        spare.set(snapshot);
        return Room.now() - measuredAt < 200 ? Math.sqrt(sum / snapshot.length) / 32768.0 : 0;
    }
    SurroundSpeaker(Room room, int channel, int trim, Listener listener) {
        this.room = room;
        this.trim = trim;
        this.listener = listener;
        Room.run(() -> receive(channel));
    }
    void receive(int channel) {
        try (Room.Wire peer = room.connectSpeaker(channel)) {
            synchronized (this) {
                if (closed)
                    return;
                wire = peer;
            }
            listener.status("Connected");
            Room.run(this::output);
            while (!closed) {
                String[] m = peer.receive().split(" ");
                if (m[0].equals("K"))
                    continue;
                if (m[0].equals("R")) {
                    synchronized (this) {
                        packets.clear();
                        tail = Double.NaN;
                        generation++;
                    }
                    continue;
                }
                if (m.length != 4 || !m[0].equals("D"))
                    throw new IOException("Invalid speaker stream");
                Packet p = new Packet(Long.parseLong(m[2]), peer.samples(Integer.parseInt(m[3])));
                synchronized (this) {
                    if (Math.abs(p.at - tail) < 4)
                        p.at = tail;
                    tail = p.end();
                    while (packets.size() >= 256) packets.removeFirst();
                    packets.addLast(p);
                }
            }
        } catch (Exception e) {
            fail(e);
        }
    }
    synchronized void fill(short[] out, double when) {
        Arrays.fill(out, (short) 0);
        while (!packets.isEmpty()) {
            Packet p = packets.peekFirst();
            int dest = (int) Math.round((p.at - when) * 48);
            if (dest >= out.length)
                break;
            int src = Math.max(0, -dest);
            dest = Math.max(0, dest);
            int count = Math.min(out.length - dest, p.data.length / 2 - src);
            if (count > 0) {
                for (int i = 0; i < count; i++)
                    out[dest + i] =
                        (short) ((p.data[(src + i) * 2] & 255) | (p.data[(src + i) * 2 + 1] << 8));
                p.partlyRendered = true;
                rendered += count;
            }
            if (src + Math.max(count, 0) < p.data.length / 2)
                break;
            if (count <= 0 && !p.partlyRendered)
                late++;
            packets.removeFirst();
        }
    }
    void output() {
        AudioTrack track = null;
        try {
            Process.setThreadPriority(Process.THREAD_PRIORITY_AUDIO);
            int min = AudioTrack.getMinBufferSize(
                RATE, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT);
            if (min <= 0)
                throw new IOException("48 kHz audio output is unavailable.");
            AudioTrack.Builder builder = new AudioTrack.Builder()
                                             .setAudioAttributes(new AudioAttributes.Builder()
                                                     .setUsage(AudioAttributes.USAGE_MEDIA)
                                                     .setContentType(AudioAttributes.CONTENT_TYPE_MOVIE)
                                                     .build())
                                             .setAudioFormat(new AudioFormat.Builder()
                                                     .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                                                     .setSampleRate(RATE)
                                                     .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                                                     .build())
                                             .setTransferMode(AudioTrack.MODE_STREAM)
                                             .setBufferSizeInBytes(Math.max(min, QUANTUM * 8));
            track = builder.build();
            track.play();
            long written = 0;
            double next = Double.NaN;
            int epoch = 0;
            short[] block = new short[QUANTUM];
            AudioTimestamp stamp = new AudioTimestamp();
            while (!closed) {
                synchronized (this) {
                    if (epoch != generation) {
                        track.pause();
                        track.flush();
                        written = 0;
                        next = Double.NaN;
                        epoch = generation;
                        track.play();
                    }
                }
                long head = Integer.toUnsignedLong(track.getPlaybackHeadPosition());
                double when = room.clock() + Math.max(0, written - head) / 48.0;
                if (track.getTimestamp(stamp) && stamp.framePosition <= written
                    && Math.abs(System.nanoTime() - stamp.nanoTime) < 500000000L)
                    when = room.clock() + (stamp.nanoTime - System.nanoTime()) / 1e6
                        + (written - stamp.framePosition) / 48.0;
                // Preserve sample continuity between output timestamps, and re-anchor after a device underrun.
                if (Double.isNaN(next) || Math.abs(when - next) > 30)
                    next = when;
                else
                    next += Math.max(-0.02, Math.min(0.02, (when - next) * 0.02));
                fill(block, next - trim);
                next += QUANTUM / 48.0;
                for (int n = 0; n < block.length && !closed;) {
                    int count = track.write(block, n, block.length - n, AudioTrack.WRITE_BLOCKING);
                    if (count <= 0)
                        throw new IOException("Audio output was interrupted.");
                    n += count;
                    written += count;
                }
                if (captured == null && spare.get() != null) {
                    short[] replacement = spare.getAndSet(null);
                    if (replacement != null) {
                        measuredAt = Room.now();
                        captured = block;
                        block = replacement;
                    }
                }
            }
        } catch (Exception e) {
            fail(e);
        } finally {
            if (track != null) {
                try {
                    track.pause();
                    track.flush();
                } finally {
                    track.release();
                }
            }
        }
    }
    synchronized void fail(Exception error) {
        if (!closed) {
            close();
            listener.status("Disconnected · " + error.getMessage());
        }
    }
    public synchronized void close() {
        closed = true;
        packets.clear();
        if (wire != null)
            wire.close();
    }
}

