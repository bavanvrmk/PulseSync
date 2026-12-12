using System;
using System.IO;
using System.Threading;
using Reeved;

class StreamHost
{
    static int Main(string[] args)
    {
        using (var room = new Room(Wire.Random(16)))
        using (var hub = new SpeakerHub())
        {
            room.SpeakerStream += hub.Serve;
            room.Host("127.0.0.1");
            File.WriteAllText(args[0], room.Invite);
            for (int i = 0; hub.Counts[4] == 0; i++) {
                if (i > 600) return 1;
                Thread.Sleep(25);
            }
            var block = new short[480 * 6];
            long start = Room.Now + 100;
            for (int n = 0; n < 800; n++) {
                // Simulate a periodic sender stall. Never change the sample timeline.
                int wait = (int)(start + n * 10 - Room.Now);
                if (wait > 0) Thread.Sleep(wait);
                if (n % 100 == 70) Thread.Sleep(80);
                for (int i = 0; i < 480; i++)
                    block[6*i+2] = (short)(4000 * Math.Sin((n*480+i) * 2 * Math.PI * 440 / 48000));
                hub.Audio(block, 6, start + 240 + n * 10);
            }
            Thread.Sleep(3000);
        }
        return 0;
    }
}
