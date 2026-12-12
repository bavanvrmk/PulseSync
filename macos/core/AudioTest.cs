using Reeved;
using System.Buffers.Binary;
using System.Collections.Concurrent;

static class AudioTest
{
    public static void Run()
    {
        using var room = new Room(Wire.Random(16));
        using var hub = new SpeakerHub();
        room.SpeakerStream += hub.Serve;
        room.Host("127.0.0.1");
        var blocks = new BlockingCollection<(int channel, long due, byte[] pcm)>();
        var links = Enumerable.Range(0,6).Select(ch => new SpeakerLink(room,ch,
            (_,due,pcm) => { if (pcm != null) blocks.Add((ch,due,pcm)); }, _ => {})).ToList();
        if (!SpinWait.SpinUntil(() => hub.Counts.All(n => n==1),10000))
            throw new Exception("Six speakers did not connect");
        void Send(short[] values, string mode, short[] expected) {
            var packet = new short[480*6];
            for (int i=0;i<480;i++) values.CopyTo(packet,i*6);
            long deadline = Room.Now+240;
            MacAudio.Route(hub,packet,new short[960],deadline,mode);
            var received = new HashSet<int>();
            for (int i=0;i<6;i++) {
                if (!blocks.TryTake(out var b,3000) || b.due!=deadline || !received.Add(b.channel) ||
                    b.pcm.Length!=960 || BinaryPrimitives.ReadInt16LittleEndian(b.pcm)!=expected[b.channel])
                    throw new Exception($"Wrong {mode} audio or timestamp on {b.channel}");
            }
        }
        short[] discrete = [101,202,303,404,505,606];
        Send(discrete,"music",discrete);
        short[] fronts = [800,800,0,0,0,0];
        Send(fronts,"discrete",fronts);
        hub.Reset();
        Send(fronts,"music",[800,800,800,12,400,400]);
        hub.Reset();
        Send(fronts,"mirror",[800,800,800,12,800,800]);
        hub.Reset();
        Send(new short[6],"music",new short[6]);
        hub.Dispose();
        foreach (var link in links) link.Dispose();
        Console.WriteLine("Six TLS speakers passed: Core Audio order, timing, stereo, 5.1 and silence");
    }
}
