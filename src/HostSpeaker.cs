using System;
using System.Collections.Generic;
using NAudio.CoreAudioApi;
using NAudio.Wave;

namespace PulseSync
{
// The host can also play one channel, pinned to an explicitly different endpoint.
sealed class HostSpeaker : IWaveProvider, IDisposable
{
    sealed class Packet { public byte[] Pcm; public long Start; }
    readonly Queue<Packet> packets = new Queue<Packet>();
    readonly WaveFormat format = new WaveFormat(48000, 16, 1);
    readonly WasapiOut output;
    readonly MMDevice device;
    const int BufferMs = 40;
    long cursor, rendered, missed;
    public long Late { get { return System.Threading.Interlocked.Read(ref missed); } }
    public long Frames { get { return System.Threading.Interlocked.Read(ref rendered); } }
    public volatile int Trim;
    public WaveFormat WaveFormat { get { return format; } }
    volatile bool closing;
    readonly Action<Exception> stopped;
    public HostSpeaker(string id, Action<Exception> stopped)
    {
        this.stopped = stopped;
        try
        {
            using (var devices = new MMDeviceEnumerator()) device = devices.GetDevice(id);
            output = new WasapiOut(device, AudioClientShareMode.Shared, false, BufferMs);
            output.PlaybackStopped += OnStopped;
            output.Init(this);
            output.Play();
        }
        catch { Dispose(); throw; }
    }
    void OnStopped(object sender, StoppedEventArgs args)
    {
        if (!closing) stopped(args.Exception ?? new InvalidOperationException("Local output stopped."));
    }
    public void Receive(string epoch, long due, byte[] pcm)
    {
        lock (packets)
        {
            if (pcm == null) { packets.Clear(); return; }
            if (packets.Count >= 128) { packets.Dequeue(); System.Threading.Interlocked.Increment(ref missed); }
            packets.Enqueue(new Packet { Pcm = pcm, Start = due * 48 });
        }
    }
    public int Read(byte[] buffer, int offset, int count)
    {
        Array.Clear(buffer, offset, count);
        lock (packets)
        {
            long now = (Room.Now + BufferMs - Trim) * 48;
            if (Math.Abs(cursor - now) > 480) cursor = now;
            long end = cursor + count / 2;
            while (packets.Count > 0)
            {
                var packet = packets.Peek();
                long finish = packet.Start + packet.Pcm.Length / 2;
                if (packet.Start >= end) break;
                if (finish <= cursor) System.Threading.Interlocked.Increment(ref missed);
                long first = Math.Max(cursor, packet.Start);
                int frames = (int)(Math.Min(end, finish) - first);
                if (frames > 0)
                {
                    System.Threading.Interlocked.Add(ref rendered, frames);
                    Buffer.BlockCopy(packet.Pcm, (int)(first - packet.Start) * 2, buffer,
                                     offset + (int)(first - cursor) * 2, frames * 2);
                }
                if (finish > end) break;
                packets.Dequeue();
            }
            cursor = end;
        }
        return count;
    }
    public void Dispose()
    {
        closing = true;
        if (output != null) { output.PlaybackStopped -= OnStopped; output.Dispose(); }
        if (device != null) device.Dispose();
    }
}
}
