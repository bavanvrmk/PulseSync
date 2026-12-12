using System;
using System.Collections.Generic;
using System.IO;
using NAudio.CoreAudioApi;
using NAudio.Wave;

namespace Reeved
{
sealed class RenderEndpoint
{
    public string id, name;
    public static RenderEndpoint[] List()
    {
        var result = new List<RenderEndpoint>();
        using (var devices = new MMDeviceEnumerator())
            foreach (var item in devices.EnumerateAudioEndPoints(DataFlow.Render, DeviceState.Active))
                using (item) result.Add(new RenderEndpoint { id = item.ID, name = item.FriendlyName });
        return result.ToArray();
    }
}

// Windows shared-mode mixes are interleaved in ascending speaker-mask bit order.
// Feed the existing hub its discrete six-channel order: FL FR SL SR C LFE.
sealed class EndpointPcm
{
    readonly int channels, bytes, rate, mask;
    readonly bool floating;
    readonly short[] previous, current;
    long phase;
    bool primed;
    public readonly int Outputs;
    public EndpointPcm(WaveFormat format)
    {
        channels = format.Channels;
        rate = format.SampleRate;
        bytes = format.BitsPerSample / 8;
        var ext = format as WaveFormatExtensible;
        int encoding = (int)format.Encoding;
        if (ext != null)
        {
            encoding = ext.SubFormat == new Guid("00000003-0000-0010-8000-00aa00389b71") ? 3 :
                       ext.SubFormat == new Guid("00000001-0000-0010-8000-00aa00389b71") ? 1 : 0;
            using (var stream = new MemoryStream())
            using (var writer = new BinaryWriter(stream))
            {
                ext.Serialize(writer);
                mask = BitConverter.ToInt32(stream.ToArray(), 24);
            }
        }
        floating = encoding == 3;
        if (rate < 8000 || rate > 192000 || !(floating && bytes == 4 || encoding == 1 && bytes >= 2 && bytes <= 4)
            || channels > 2 && !(channels == 6 && (mask == 63 || mask == 1551) || channels == 8 && mask == 1599)
            || channels < 1 || format.BlockAlign != channels * bytes)
            throw new IOException("Configure this Windows output for stereo, 5.1, or standard 7.1 PCM.");
        Outputs = Math.Min(6, channels);
        previous = new short[Outputs];
        current = new short[Outputs];
    }
    short Sample(byte[] data, int offset)
    {
        if (!floating) return BitConverter.ToInt16(data, offset + bytes - 2);
        float value = BitConverter.ToSingle(data, offset);
        return (short)Math.Max(-32768, Math.Min(32767, value * 32768.0));
    }
    public short[] Convert(byte[] data, int length)
    {
        int frames = length / (channels * bytes);
        var result = new short[(int)((frames * 48000L + rate - 1) / rate + 8) * Outputs];
        int written = 0;
        for (int frame = 0; frame < frames; frame++)
        {
            int start = frame * channels * bytes;
            for (int i = 0; i < Outputs; i++)
            {
                int source = channels <= 2 || i < 2 ? i : i < 4 ? i + 2 : i - 2;
                int value = Sample(data, start + source * bytes);
                if (channels == 8 && (i == 2 || i == 3))
                    value = (value + Sample(data, start + (i + 4) * bytes)) / 2;
                current[i] = (short)value;
            }
            if (primed)
                while (phase < 48000)
                {
                    for (int i = 0; i < Outputs; i++)
                        result[written++] = (short)(previous[i] + (current[i] - previous[i]) * phase / 48000);
                    phase += rate;
                }
            if (primed) phase -= 48000;
            primed = true;
            Array.Copy(current, previous, Outputs);
        }
        Array.Resize(ref result, written);
        return result;
    }
}

sealed class SystemSurround : IDisposable
{
    readonly object gate = new object();
    readonly SpeakerHub hub;
    // Event-driven loopback is supported from Windows 10 1703. Let the
    // engine wake us per mix period, with extra capacity for scheduling stalls.
    static bool CanUseEvents()
    {
        int build;
        return int.TryParse(Convert.ToString(Microsoft.Win32.Registry.GetValue(
            @"HKEY_LOCAL_MACHINE\SOFTWARE\Microsoft\Windows NT\CurrentVersion",
            "CurrentBuildNumber", "")), out build) && build >= 15063;
    }
    sealed class LiveCapture : WasapiCapture
    {
        public LiveCapture(MMDevice endpoint, bool events) : base(endpoint, events, events ? 80 : 30) {}
        protected override AudioClientStreamFlags GetAudioClientStreamFlags()
        {
            return base.GetAudioClientStreamFlags() | AudioClientStreamFlags.Loopback;
        }
    }
    LiveCapture capture;
    readonly short[] packet;
    readonly int lead;
    public volatile SpeakerHub.RearMix Rear = SpeakerHub.RearMix.Music;
    int pending;
    MMDevice device;
    readonly EndpointPcm converter;
    readonly Action<Exception> stopped;
    bool closed, suspended;
    public void Suspend(bool value)
    {
        lock (gate) { suspended = value; anchor = 0; }
    }
    long anchor, frames;
    public readonly string Description;
    public SystemSurround(string id, SpeakerHub hub, Action<Exception> stopped, int leadMs = 240)
    {
        this.hub = hub;
        lead = leadMs;
        this.stopped = stopped;
        try
        {
            using (var enumerator = new MMDeviceEnumerator()) device = enumerator.GetDevice(id);
            if (device.DataFlow != DataFlow.Render || device.State != DeviceState.Active)
                throw new IOException("The selected Windows output is unavailable.");
            WaveFormat format;
            using (var client = device.AudioClient) format = client.MixFormat;
            converter = new EndpointPcm(format);
            Description = device.FriendlyName + " · " + format.Channels + " ch · " + format.SampleRate + " Hz";
            packet = new short[480 * converter.Outputs];
            capture = new LiveCapture(device, CanUseEvents());
            capture.DataAvailable += Receive;
            capture.RecordingStopped += Stopped;
            capture.StartRecording();
        }
        catch { Dispose(); throw; }
    }
    void Stopped(object sender, StoppedEventArgs e)
    {
        lock (gate) if (!closed) stopped(e.Exception ?? new IOException("Windows output stopped."));
    }
    void Receive(object sender, WaveInEventArgs e)
    {
        lock (gate)
        {
            if (closed || suspended) return;
            var pcm = converter.Convert(e.Buffer, e.BytesRecorded);
            int channels = converter.Outputs;
            long now = Room.Now;
            long due = anchor + frames / 48;
            if (anchor == 0 || Math.Abs(due - now - lead) > 120)
            {
                // A silent endpoint can stop producing callbacks. Keep queued
                // pre-silence audio intact instead of flushing every receiver.
                if (anchor == 0 || due > now + lead) hub.Reset();
                anchor = now + lead;
                frames = 0;
                pending = 0;
            }
            for (int pos = 0; pos < pcm.Length;)
            {
                int count = Math.Min(packet.Length - pending, pcm.Length - pos);
                Array.Copy(pcm, pos, packet, pending, count);
                pending += count;
                pos += count;
                if (pending != packet.Length) continue;
                // Split consumes the scratch buffer synchronously. A 10 ms
                // mono block with both tags is 1152 bytes before TLS.
                hub.Audio(packet, channels, anchor + frames / 48, Rear);
                frames += 480;
                pending = 0;
            }
        }
    }
    public void Dispose()
    {
        lock (gate) closed = true;
        if (capture != null)
        {
            capture.DataAvailable -= Receive;
            capture.RecordingStopped -= Stopped;
            capture.Dispose();
        }
        if (device != null) device.Dispose();
    }
}
}
