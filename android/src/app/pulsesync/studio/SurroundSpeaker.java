package app.pulsesync.studio;

import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioTimestamp;
import android.media.AudioTrack;
import android.os.Process;
import java.io.Closeable;
import java.io.IOException;
import static app.pulsesync.studio.SpeakerPlayout.*;

// Keep hardware output running on its native audio clock, including when the Activity is in the
// background.
final class SurroundSpeaker implements Closeable {
    interface Listener {
        void status(String message);
    }
    final SpeakerPlayout audio = new SpeakerPlayout();
    volatile int underruns, bufferMs;
    final Room room;
    final Listener listener;
    volatile boolean closed;
    volatile int trim;
    volatile Room.Wire wire;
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
                    audio.reset();
                    continue;
                }
                if (m.length != 4 || !m[0].equals("D"))
                    throw new IOException("Invalid speaker stream");
                audio.offer(Long.parseLong(m[2]), peer.samples(Integer.parseInt(m[3])));
            }
        } catch (Exception e) {
            fail(e);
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
                                             .setPerformanceMode(AudioTrack.PERFORMANCE_MODE_LOW_LATENCY)
                                             .setBufferSizeInBytes(Math.max(min, QUANTUM * 16));
            track = builder.build();
            int capacity = track.getBufferCapacityInFrames();
            // getMinBufferSize describes allocation, not the ideal write-ahead.
            // A deep queue commits silence before delayed network packets arrive.
            int size = track.setBufferSizeInFrames(QUANTUM * 3);
            if (size <= 0) size = track.getBufferSizeInFrames();
            bufferMs = size / 48;
            long written = 0, probe = 0;
            int epoch = -1, previousUnderruns = 0, lastTrim = trim;
            boolean started = false;
            short[] block = new short[QUANTUM];
            AudioTimestamp stamp = new AudioTimestamp();
            while (!closed) {
                if (epoch != audio.generation) {
                    if (started) {
                        track.pause();
                        track.flush();
                    }
                    written = probe = 0;
                    started = false;
                    epoch = audio.generation;
                    previousUnderruns = track.getUnderrunCount();
                }
                int adjust = trim;
                boolean resync = adjust != lastTrim;
                lastTrim = adjust;
                double when = Double.NaN;
                if (written >= probe || resync) {
                    int errors = track.getUnderrunCount();
                    if (errors > previousUnderruns) {
                        underruns += errors - previousUnderruns;
                        previousUnderruns = errors;
                        resync = true;
                        if (size < capacity) {
                            int updated = track.setBufferSizeInFrames(Math.min(capacity, size + QUANTUM));
                            if (updated > 0) size = updated;
                            bufferMs = size / 48;
                        }
                    }
                    // Poll hardware at 10 Hz, extrapolating from the same monotonic
                    // epoch as Room. Avoid jumping between two different clocks.
                    if (started && track.getTimestamp(stamp) && stamp.framePosition <= written
                        && Math.abs(System.nanoTime() - stamp.nanoTime) < 250000000L)
                        when = stamp.nanoTime / 1e6 + room.offset + (written - stamp.framePosition) / 48.0;
                    else {
                        long head = Integer.toUnsignedLong(track.getPlaybackHeadPosition());
                        long pending = (written - head) & 0xffffffffL;
                        when = room.clock() + Math.min(pending, capacity) / 48.0;
                    }
                    probe = written + QUANTUM * (written < RATE / 2 ? 2 : 10);
                }
                if (!audio.render(block, epoch, when - adjust, resync)) continue;
                for (int n = 0; n < block.length && !closed;) {
                    int count = track.write(block, n, block.length - n, AudioTrack.WRITE_BLOCKING);
                    if (count <= 0)
                        throw new IOException("Audio output was interrupted.");
                    n += count;
                    written += count;
                }
                if (!started) {
                    track.play();
                    started = true;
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
        if (closed) return;
        closed = true;
        audio.reset();
        // TLS shutdown can write close_notify or wait for a pending read.
        // Detach synchronously, but never do socket I/O on the Activity thread.
        Room.Wire previous = wire;
        wire = null;
        if (previous != null) Room.run(previous::close);
    }
}
