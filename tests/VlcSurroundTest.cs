using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media.Imaging;
using PulseSync;

class VlcSurroundTest
{
    static void Check(bool ok, string detail)
    {
        if (!ok)
            throw new Exception(detail);
        Console.WriteLine(detail);
    }
    sealed class Probe
    {
        public long firstDue;
        public int samples, crossings, resets;
        short previous;
        public int minLead = int.MaxValue;
        public void Read(string epoch, long due, byte[] pcm)
        {
            lock (this)
            {
                if (pcm == null)
                {
                    resets++;
                    return;
                }
                minLead = Math.Min(minLead, (int)(due - Room.Now));
                for (int i = 0; i < pcm.Length; i += 2)
                {
                    short x = (short)(pcm[i] | (pcm[i + 1] << 8));
                    if (firstDue == 0 && Math.Abs((int)x) > 100)
                        firstDue = due + i / 96;
                    if (firstDue != 0 && samples < 24000)
                    {
                        if (previous <= 0 && x > 0)
                            crossings++;
                        samples++;
                        previous = x;
                    }
                }
            }
        }
    }
    static async Task Test(string path)
    {
        var owner =
            new Window { Width = 120, Height = 80, ShowInTaskbar = false, ShowActivated = false };
        owner.Show();
        using (var hub = new SpeakerHub()) using (var room = new Room(Wire.Random(16))) using (
            var player = new VlcSurround(hub, owner))
        {
            Check(hub.ReadLevels().All(v => v == 0), "Silent meter starts at zero");
            var tone = Enumerable.Range(0, 2400)
                .Select(i => (short)(16384 * Math.Sin(i * Math.PI / 24))).ToArray();
            hub.Audio(tone, 1, Room.Now);
            Check(Math.Abs(hub.ReadLevels()[0] - Math.Sqrt(0.125)) < 0.001,
                  "Half-scale sine reads -9.03 dBFS RMS");
            hub.Reset();
            Check(hub.ReadLevels().All(v => v == 0), "Reset clears the meter");
            hub.Audio(tone, 1, Room.Now);
            Check(hub.ReadLevels()[0] > 0.35, "Resumed samples move the meter");
            await Task.Delay(75);
            Check(hub.ReadLevels().All(v => v == 0), "Expired audio settles to zero");
            hub.Reset();
            room.SpeakerStream += hub.Serve;
            room.Host("127.0.0.1");
            var probes = Enumerable.Range(0, 6)
                             .Select(
                                 _ => new Probe())
                             .ToArray();
            var links = new List<SpeakerLink>();
            try
            {
                for (int i = 0; i < 6; i++)
                    links.Add(new SpeakerLink(room, i, probes[i].Read,
                                              s =>
                                              {}));
                for (int i = 0; i < 100 && hub.Counts.Sum() != 6; i++)
                    await Task.Delay(30);
                Check(hub.Counts.All(x => x == 1), "Six authenticated speaker connections established");
                player.Open(path, 1000);
                player.Play();
                long flash = 0, end = Room.Now + 6500;
                while (Room.Now < end && (flash == 0 || probes.Any(p => p.samples < 24000)))
                {
                    await Task.Delay(10);
                    foreach (Window w in Application.Current.Windows)
                    {
                        var image = w.Content as Image;
                        if (image == null)
                            continue;
                        var bmp = image.Source as WriteableBitmap;
                        if (bmp == null)
                            continue;
                        var pixel = new byte[4];
                        bmp.CopyPixels(new Int32Rect(1, 1, 1, 1), pixel, 4, 0);
                        if (pixel[0] > 180 && flash == 0)
                            flash = Room.Now;
                    }
                }
                Check(player.InputChannels == 6 && player.Presented > 0,
                      "VLC decoded 5.1 audio and displayed delayed video");
                int[] hz = { 311, 419, 523, 67, 631, 743 };
                for (int i = 0; i < 6; i++)
                {
                    var p = probes[i];
                    int measured = p.crossings * 2;
                    Check(p.samples == 24000 && Math.Abs(measured - hz[i]) <= 4,
                          "Channel " + i + " measured " + measured + " Hz (expected " + hz[i] + ")");
                    Check(p.minLead > 400, "Channel " + i + " arrived ahead of playback by at least " +
                                               p.minLead + " ms");
                }
                long spread = probes.Max(p => p.firstDue) - probes.Min(p => p.firstDue);
                Check(spread < 8, "Speaker pulse deadlines aligned within " + spread + " ms");
                long delta = flash - probes[0].firstDue;
                Check(flash != 0 && Math.Abs(delta) < 130,
                      "Displayed flash minus audio deadline: " + delta + " ms");
                int resets = probes[0].resets;
                player.Pause();
                await Task.Delay(150);
                Check(!player.Playing && probes.All(p => p.resets > resets),
                      "Pause flushed all six speaker queues");
                player.Seek(3600);
                player.Play();
                await Task.Delay(1100);
                Check(player.Playing && player.Position >= 3000,
                      "Seek and resume used the new timeline");
                player.Stop();
                Check(!player.Playing && player.Position == 0, "Stop reset the media timeline");
            }
            finally
            {
                foreach (var link in links)
                    link.Dispose();
            }
        }
        owner.Close();
    }
    [STAThread]
    public static int Main(string[] args)
    {
        int exit = 0;
        var app = new Application { ShutdownMode = ShutdownMode.OnExplicitShutdown };
        app.Startup += async (s, e) =>
        {
            try
            {
                await Test(Path.GetFullPath(args[0]));
            }
            catch (Exception ex)
            {
                Console.Error.WriteLine(ex);
                exit = 1;
            }
            finally
            {
                app.Shutdown();
            }
        };
        app.Run();
        return exit;
    }
}
