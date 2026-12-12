using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading;

namespace Reeved
{
// Interleaved VLC samples use WG4 order. The public speaker order is FL, FR, C, LFE, SL, SR.
sealed class SpeakerHub : IDisposable
{
    sealed class Block
    {
        public long Due;
        public int Epoch;
        public byte[][] Channels;
    }
    sealed class Sink
    {
        public int Channel;
        public readonly Queue<Block> Blocks = new Queue<Block>();
    }
    readonly object gate = new object();
    readonly List<Sink> sinks = new List<Sink>();
    // Keep references to already decoded blocks. Level calculations run on the UI reader.
    readonly Block[] history = new Block[256];
    int cursor;
    long monitorUntil;
    public double[] ReadLevels()
    {
        long now = Room.Now;
        Block current = null;
        Interlocked.Exchange(ref monitorUntil, now + 3000);
        int end = Volatile.Read(ref cursor), generation = Volatile.Read(ref epoch);
        for (int n = 0; n < history.Length; n++)
        {
            var b = Volatile.Read(ref history[(end - 1 - n) & 255]);
            if (b == null || b.Epoch != generation) break;
            if (b.Due > now) continue;
            if (now < b.Due + b.Channels[0].Length / 96.0) current = b;
            break;
        }
        var levels = new double[6];
        if (current != null)
            for (int c = 0; c < 6; c++)
            {
                var bytes = current.Channels[c];
                double sum = 0;
                for (int i = 0; i < bytes.Length; i += 2)
                {
                    double v = (short)(bytes[i] | bytes[i+1] << 8) / 32768.0;
                    sum += v * v;
                }
                levels[c] = Math.Sqrt(sum / (bytes.Length / 2));
            }
        return levels;
    }
    int epoch;
    bool closed;
    double low;
    public int[] Counts
    {
        get {
            lock (gate) return Enumerable.Range(0, 6)
                .Select(c => sinks.Count(s => s.Channel == c))
                .ToArray();
        }
    }
    public enum RearMix { Difference, Music, Mirror }
    public static byte[][] Split(short[] samples, int channels, ref double bass, RearMix rear = RearMix.Difference)
    {
        int frames = samples.Length / channels;
        var output = Enumerable.Range(0, 6)
                         .Select(
                             _ => new byte[frames * 2])
                         .ToArray();
        for (int f = 0; f < frames; f++)
        {
            int i = f * channels, l = samples[i], r = channels == 1 ? l : samples[i + 1];
            int center = (l + r) / 2, difference = (l - r) / 2;
            if (channels != 6)
                bass += 0.01558524 * (center - bass); // 120 Hz low-pass at 48 kHz
            Put(output[0], f, l);
            Put(output[1], f, r);
            Put(output[2], f, channels == 6 ? samples[i + 4] : center);
            Put(output[3], f, channels == 6 ? samples[i + 5] : (int)bass);
            // Difference alone cancels identical L/R content. Music blends
            // half of each direct signal back in without exceeding full scale.
            int left = difference, right = -difference;
            if (rear == RearMix.Music) { left = (l + difference) / 2; right = (r - difference) / 2; }
            if (rear == RearMix.Mirror) { left = l; right = r; }
            Put(output[4], f, channels == 6 ? samples[i + 2] : left);
            Put(output[5], f, channels == 6 ? samples[i + 3] : right);
        }
        return output;
    }
    static void Put(byte[] dest, int frame, int value)
    {
        dest[2 * frame] = (byte)value;
        dest[2 * frame + 1] = (byte)(value >> 8);
    }
    public void Audio(short[] pcm, int channels, long due, RearMix rear = RearMix.Difference)
    {
        lock (gate)
        {
            if (closed || (sinks.Count == 0 && Room.Now > Interlocked.Read(ref monitorUntil)))
                return;
            var block = new Block { Due = due, Epoch = epoch, Channels = Split(pcm, channels, ref low, rear) };
            if (Room.Now <= Interlocked.Read(ref monitorUntil))
            {
                Volatile.Write(ref history[cursor & 255], block);
                Volatile.Write(ref cursor, unchecked(cursor + 1));
            }
            foreach (var sink in sinks)
            {
                while (sink.Blocks.Count > 0 &&
                       (sink.Blocks.Count >= 192 ||
                        sink.Blocks.Peek().Channels != null && sink.Blocks.Peek().Due < Room.Now - 50))
                    sink.Blocks.Dequeue();
                sink.Blocks.Enqueue(block);
            }
            Monitor.PulseAll(gate);
        }
    }
    public void Reset()
    {
        lock (gate)
        {
            Array.Clear(history, 0, history.Length);
            cursor = 0;
            epoch++;
            low = 0;
            foreach (var sink in sinks)
            {
                sink.Blocks.Clear();
                sink.Blocks.Enqueue(new Block { Epoch = epoch });
            }
            Monitor.PulseAll(gate);
        }
    }
    public void Serve(Wire wire, int channel)
    {
        var sink = new Sink { Channel = channel };
        lock (gate)
        {
            if (closed)
                return;
            sinks.Add(sink);
            sink.Blocks.Enqueue(new Block { Epoch = epoch });
        }
        try
        {
            while (true)
            {
                Block block;
                lock (gate)
                {
                    if (!closed && sink.Blocks.Count == 0)
                        Monitor.Wait(gate, 900);
                    if (closed)
                        return;
                    block = sink.Blocks.Count == 0 ? null : sink.Blocks.Dequeue();
                }
                if (block == null)
                {
                    wire.Send("K");
                    continue;
                }
                if (block.Channels == null)
                {
                    wire.Send("R " + block.Epoch);
                    continue;
                }
                byte[] pcm = block.Channels[channel];
                wire.SendAudio(block.Epoch, block.Due, pcm);
            }
        }
        finally
        {
            lock (gate) sinks.Remove(sink);
        }
    }
    public void Dispose()
    {
        lock (gate)
        {
            closed = true;
            Monitor.PulseAll(gate);
        }
    }
}

sealed class SpeakerLink : IDisposable
{
    readonly object gate = new object();
    Wire wire;
    bool closed;
    public SpeakerLink(Room room, int channel, Action<string, long, byte[]> block, Action<string> status)
    {
        new Thread(() =>
                   {
                       try
                       {
                           using (var peer = room.ConnectSpeaker(channel))
                           {
                               lock (gate)
                               {
                                   if (closed)
                                       return;
                                   wire = peer;
                               }
                               status("Connected");
                               for (;;)
                               {
                                   string[] msg = peer.Receive().Split(' ');
                                   if (msg[0] == "K")
                                       continue;
                                   if (msg[0] == "R")
                                   {
                                       block(msg[1], 0, null);
                                       continue;
                                   }
                                   if (msg.Length != 4 || msg[0] != "D")
                                       throw new IOException("Invalid speaker stream");
                                   long due = long.Parse(msg[2]);
                                   block(msg[1], due, peer.ReceiveSamples(int.Parse(msg[3])));
                               }
                           }
                       }
                       catch (Exception ex)
                       {
                           lock (gate)
                           {
                               if (!closed)
                                   status("Disconnected · " + ex.GetBaseException().Message);
                           }
                       }
                   }) { IsBackground = true }
            .Start();
    }
    public void Dispose()
    {
        lock (gate)
        {
            closed = true;
            if (wire != null)
                wire.Dispose();
        }
    }
}
}
