using System;
using System.IO;
using System.Linq;
using System.Threading;
using NAudio.CoreAudioApi;
using NAudio.Wave;
using Reeved;

class EndpointTest
{
    static void Require(bool ok, string message)
    {
        if (!ok) throw new Exception(message);
        Console.WriteLine(message);
    }
    static void Conversion()
    {
        var format = new WaveFormatExtensible(48000, 32, 6);
        var converter = new EndpointPcm(format);
        float[] signal = { .125f, .25f, .375f, .5f, .625f, .75f };
        var data = new byte[48];
        Buffer.BlockCopy(signal, 0, data, 0, 24);
        Buffer.BlockCopy(signal, 0, data, 24, 24);
        var pcm = converter.Convert(data, data.Length);
        double bass = 0;
        var split = SpeakerHub.Split(pcm, 6, ref bass);
        Require(split.Select(x => BitConverter.ToInt16(x, 0)).SequenceEqual(signal.Select(x => (short)(x * 32768))),
                "All six Windows speaker positions arrive at their assigned receiver channels.");
        var centered = new short[] { 12000, 12000 };
        var music = SpeakerHub.Split(centered, 2, ref bass, SpeakerHub.RearMix.Music);
        Require(BitConverter.ToInt16(music[4], 0) == 6000 && BitConverter.ToInt16(music[5], 0) == 6000,
                "Music keeps centered stereo material audible in both surrounds.");
        var mirror = SpeakerHub.Split(new short[] { -32768, 32767 }, 2, ref bass, SpeakerHub.RearMix.Mirror);
        Require(BitConverter.ToInt16(mirror[4], 0) == -32768 && BitConverter.ToInt16(mirror[5], 0) == 32767,
                "Mirror preserves both full-scale stereo channels.");
        Require(BitConverter.ToInt16(SpeakerHub.Split(centered, 2, ref bass)[4], 0) == 0,
                "Difference mode retains the original cancellation.");
        foreach (SpeakerHub.RearMix mode in Enum.GetValues(typeof(SpeakerHub.RearMix)))
            Require(SpeakerHub.Split(pcm, 6, ref bass, mode).Zip(split, (a,b) => a.SequenceEqual(b)).All(v => v),
                    mode + " leaves discrete 5.1 unchanged.");
        // WAVEFORMATEXTENSIBLE stores the public Windows channel mask at byte 20.
        IntPtr ptr = WaveFormat.MarshalToPtr(new WaveFormatExtensible(48000, 32, 8));
        try
        {
            System.Runtime.InteropServices.Marshal.WriteInt32(ptr, 20, 0x63f);
            var seven = new EndpointPcm(WaveFormat.MarshalFromPtr(ptr));
            float[] surround = { 0, 0, 0, 0, .125f, .25f, .375f, .5f };
            var raw = new byte[64];
            Buffer.BlockCopy(surround, 0, raw, 0, 32);
            Buffer.BlockCopy(surround, 0, raw, 32, 32);
            var folded = seven.Convert(raw, raw.Length);
            Require(folded.SequenceEqual(new short[] { 0, 0, 8192, 12288, 0, 0 }),
                    "7.1 side and rear channels fold into the corresponding surrounds.");
        }
        finally { System.Runtime.InteropServices.Marshal.FreeHGlobal(ptr); }
        var stereo = new EndpointPcm(new WaveFormat(44100, 16, 2));
        int total = 0;
        for (int i = 0; i < 100; i++) total += stereo.Convert(new byte[441 * 4], 441 * 4).Length / 2;
        Require(Math.Abs(total - 48000) <= 2, "44.1 kHz input maintains duration across packet boundaries.");
    }
    public static void Main(string[] args)
    {
        Conversion();
        if (args.Length == 0) return;
        var target = RenderEndpoint.List().Single(x => x.name.Equals(args[0], StringComparison.OrdinalIgnoreCase));
        using (var hub = new SpeakerHub())
        using (var room = new Room(Wire.Random(16)))
        using (var enumerator = new MMDeviceEnumerator())
        using (var endpoint = enumerator.GetDevice(target.id))
        {
            room.SpeakerStream += hub.Serve;
            room.Host("127.0.0.1");
            int crossings = 0, samples = 0, last = 0, minLead = int.MaxValue;
            var done = new ManualResetEvent(false);
            using (var receiver = new SpeakerLink(room, 0, (epoch, due, pcm) => {
                if (pcm == null || done.WaitOne(0)) return;
                for (int i = 0; i < pcm.Length; i += 2) {
                    int sample = BitConverter.ToInt16(pcm, i);
                    if (samples == 0 && Math.Abs(sample) < 20) continue;
                    // Let the Windows mixer and the virtual driver finish their startup ramp.
                    if (samples >= 12000 && sample > 0 && last <= 0) crossings++;
                    last = sample;
                    minLead = Math.Min(minLead, (int)(due - Room.Now));
                    if (++samples == 36000) { done.Set(); break; }
                }
            }, s => {}))
            using (var capture = new SystemSurround(target.id, hub, e => Console.Error.WriteLine(e)))
            using (var render = new WasapiOut(endpoint, AudioClientShareMode.Shared, false, 60))
            {
                WaveFormat format;
                using (var client = endpoint.AudioClient) format = client.MixFormat;
                Require(format.BitsPerSample == 32 && (format.Encoding == WaveFormatEncoding.IeeeFloat ||
                    format is WaveFormatExtensible && ((WaveFormatExtensible)format).SubFormat ==
                    new Guid("00000003-0000-0010-8000-00aa00389b71")), "Live test fixture uses a float32 endpoint.");
                var tone = new float[format.SampleRate * format.Channels * 2];
                for (int i = 0; i < tone.Length; i += format.Channels)
                    tone[i] = (float)(0.06 * Math.Sin(2 * Math.PI * 440 * (i / format.Channels) / format.SampleRate));
                var bytes = new byte[tone.Length * 4];
                Buffer.BlockCopy(tone, 0, bytes, 0, bytes.Length);
                using (var source = new RawSourceWaveStream(new MemoryStream(bytes), format))
                {
                    render.Init(source);
                    for (int i = 0; i < 50 && hub.Counts[0] == 0; i++) Thread.Sleep(20);
                    render.Play();
                    Require(done.WaitOne(5000), "Real Windows render endpoint supplied PCM to an authenticated speaker link.");
                    Require(Math.Abs(crossings * 2 - 440) < 5 && minLead > 0, "Received " + crossings * 2 + " Hz before deadline (minimum lead " + minLead + " ms).");
                    render.Stop();
                }
            }
        }
    }
}
