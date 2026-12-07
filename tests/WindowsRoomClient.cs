using System;
using System.Threading;
using PulseSync;
class WindowsRoomClient
{
    static int Main(string[] args)
    {
        using (var room = new Room(Discovery.PrivateKey("12345678ABCDEF01")))
        {
            var connected = new ManualResetEvent(false);
            var video = new ManualResetEvent(false);
            var paused = new ManualResetEvent(false);
            room.Notice += text =>
            {
                if (text.StartsWith("Connected"))
                    connected.Set();
            };
            room.Transport += (play, at) =>
            {
                if (!play && Math.Abs(at - Room.Now - 200) < 100)
                    paused.Set();
            };
            room.VideoState += msg =>
            {
                if (msg == "abcdefghijk 4 wait 1200 0 1")
                    video.Set();
            };
            room.Join("127.0.0.1", int.Parse(args[0]));
            if (!connected.WaitOne(4000))
                return 1;
            room.Command(false);
            if (!paused.WaitOne(3000) || !video.WaitOne(3000))
                return 2;
            room.RequestVideo("ready 4");
            Console.WriteLine(
                "Windows client and Android host exchanged pause, buffering and ready frames");
            return 0;
        }
    }
}
