using System;
using System.IO;
using System.Threading;
using Reeved;
class RoomHost
{
    static int Main(string[] args)
    {
        using (var room = new Room(Discovery.PrivateKey("1234-5678-ABCD-EF01")))
        {
            var done = new ManualResetEvent(false);
            int plays = 0;
            room.Transport += (play, at) =>
            {
                if (play)
                    Interlocked.Increment(ref plays);
            };
            room.VideoRequest += (id, msg) =>
            {
                if (msg == "watch")
                    room.PublishVideo("abcdefghijk 1 pause 0 0 1");
                if (msg == "leave" && plays == 1)
                    done.Set();
            };
            room.SpeakerStream += (wire, channel) =>
            {
                if (channel != 2) return;
                byte[] samples = new byte[960];
                for (int i = 0; i < samples.Length; i++) samples[i] = (byte)(i % 251);
                for (int n = 0; n < 200; n++)
                    wire.SendAudio(0, Room.Now + 1000, samples);
            };
            room.Host("127.0.0.1");
            File.WriteAllText(args[0], room.Port.ToString());
            return done.WaitOne(20000) ? 0 : 1;
        }
    }
}
