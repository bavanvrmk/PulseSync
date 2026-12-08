using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows;
using System.Windows.Threading;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.Wpf;

namespace PulseSync
{
sealed class Studio
{
    const string Origin = "https://app.pulsesync.studio";
    readonly Window win =
        new Window { Title = "PulseSync", Width = 1080,
                     Height = 820,        MinWidth = 520,
                     MinHeight = 530,     WindowStartupLocation = WindowStartupLocation.CenterScreen };
    readonly WebView2 view = new WebView2();
    readonly Media media = new Media();
    readonly Discovery discovery = new Discovery();
    readonly JavaScriptSerializer json = new JavaScriptSerializer();
    readonly DispatcherTimer timer = new DispatcherTimer { Interval = TimeSpan.FromMilliseconds(1100) };
    readonly OutputMeter outputMeter = new OutputMeter();
    Room room;
    string joinedId;
    SpeakerHub speakerHub;
    VlcSurround cinema;
    SpeakerLink speaker;
    int speakerVersion, toneVersion, speakerChannel = -1;
    string speakerStatus = "Off", toneLabel = "";
    string role = "local", label = "Local session", code = "", note = "",
           scope = Guid.NewGuid().ToString();
    int count = 1, sequence;
    bool ready, refreshing, closed;
    bool? requested;
    Task sending = Task.FromResult(0), applying = Task.FromResult(0);
    public static void Run()
    {
        var app = new Application();
        var studio = new Studio();
        app.Run(studio.win);
    }
    Studio()
    {
        win.Content = view;
        win.Loaded += async (s, e) =>
        {
            try
            {
                var env = await CoreWebView2Environment.CreateAsync(
                    null, Path.Combine(Bootstrap.Data, "browser"));
                await view.EnsureCoreWebView2Async(env);
                var core = view.CoreWebView2;
                core.SetVirtualHostNameToFolderMapping("app.pulsesync.studio", Bootstrap.Assets,
                                                       CoreWebView2HostResourceAccessKind.DenyCors);
                core.Settings.AreHostObjectsAllowed = false;
                core.Settings.IsStatusBarEnabled = false;
                core.NavigationStarting += (a, b) =>
                {
                    if (b.Uri != Origin + "/index.html")
                        b.Cancel = true;
                };
                core.NewWindowRequested += (a, b) => b.Handled = true;
                core.WebMessageReceived += (a, b) =>
                {
                    if (b.Source != Origin + "/index.html")
                        return;
                    try
                    {
                        Handle(
                            json.Deserialize<Dictionary<string, object>>(b.TryGetWebMessageAsString()));
                    }
                    catch (Exception err)
                    {
                        note = err.GetBaseException().Message;
                        State();
                    }
                };
                core.Navigate(Origin + "/index.html");
                timer.Tick += async (a, b) => await Refresh();
                timer.Start();
            }
            catch (Exception err)
            {
                MessageBox.Show(err.GetBaseException().Message, "PulseSync could not open");
                win.Close();
            }
        };
        win.Closed += (s, e) =>
        {
            closed = true;
            timer.Stop();
            outputMeter.Dispose();
            CloseSurround();
            if (room != null)
                room.Dispose();
            discovery.Dispose();
            view.Dispose();
        };
    }
    void Ui(Action f)
    {
        if (!closed)
            win.Dispatcher.BeginInvoke(f);
    }
    void Emit(object message)
    {
        if (!closed && ready)
            view.CoreWebView2.PostWebMessageAsJson(json.Serialize(message));
    }
    async Task Refresh()
    {
        if (refreshing || closed)
            return;
        refreshing = true;
        try
        {
            await media.Refresh();
        }
        catch (Exception err)
        {
            note = err.GetBaseException().Message;
        }
        finally
        {
            refreshing = false;
            State();
        }
    }
    void State()
    {
        if (!ready || closed)
            return;
        Emit(new { type = "state", scope, role, label, code, note, count, platform = "Windows",
                   permission = true,
                   surround = new { channel = speakerChannel, status = speakerStatus,
                                    counts = speakerHub == null ? new int[6] : speakerHub.Counts,
                                    file = cinema == null ? "" : cinema.FileName,
                                    playing = cinema != null && cinema.Playing,
                                    duration = cinema == null ? 0 : cinema.Length,
                                    position = cinema == null ? 0 : cinema.Position,
                                    channels = cinema == null ? 0 : cinema.InputChannels,
                                    error = cinema == null ? "" : cinema.Error, tone = toneLabel },
                   clock = room == null ? Room.Now : room.Clock,
                   playing = role == "local" || !requested.HasValue
                                 ? media.Sources.Any(x => x.Selected && x.Status == "Playing")
                                 : requested.Value,
                   sources = media.Sources
                                 .Select(x => new { id = x.Id, name = x.Name, title = x.Title,
                                                    status = x.Status, selected = x.Selected })
                                 .ToArray(),
                   rooms =
                       discovery.List()
                           .Select(x => new { id = x.id, name = x.name, locked = x.access == "private" })
                           .ToArray() });
    }
    void Leave()
    {
        if (joinedId != null)
        {
            discovery.Forget(joinedId);
            joinedId = null;
        }
        ++sequence;
        CloseSurround();
        var old = room;
        room = null;
        discovery.StopHosting();
        if (old != null)
            old.Dispose();
        role = "local";
        label = "Local session";
        code = "";
        scope = Guid.NewGuid().ToString();
        count = 1;
        requested = null;
        note = "";
    }
    Room Bind(byte[] key)
    {
        Leave();
        var r = new Room(key);
        room = r;
        r.Members += n => Ui(() =>
                             {
                                 if (room == r)
                                 {
                                     count = n;
                                     State();
                                 }
                             });
        r.Transport += (p, t) => Ui(() =>
                                    {
                                        if (room == r)
                                            Apply(p, t);
                                    });
        r.Notice += msg => Ui(() =>
                              {
                                  if (room != r)
                                      return;
                                  if (msg.StartsWith("Disconnected"))
                                      Leave();
                                  else if (role == "joining")
                                      role = "guest";
                                  note = msg;
                                  State();
                              });
        r.VideoRequest += (id, msg) => Ui(() =>
                                          {
                                              if (room == r)
                                                  Emit(new { type = "request", id, msg });
                                          });
        r.VideoState += msg => Ui(() =>
                                  {
                                      if (room == r)
                                          Emit(new { type = "video", msg });
                                  });
        return r;
    }
    void Send(Action action)
    {
        sending = sending.ContinueWith(
            _ => action(), TaskScheduler.Default);
    }
    async void Apply(bool play, long deadline)
    {
        int seq = ++sequence;
        requested = play;
        State();
        await Task.Delay((int)Math.Max(0, Math.Min(2000, deadline - Room.Now)));
        await applying;
        if (seq != sequence || closed)
            return;
        var t = media.Apply(play);
        applying = t;
        var result = await t;
        if (seq == sequence)
            note = result;
        await Refresh();
    }
    void CloseSurround()
    {
        ++toneVersion;
        toneLabel = "";
        DisconnectSpeaker();
        if (cinema != null)
        {
            cinema.Dispose();
            cinema = null;
        }
        if (speakerHub != null)
        {
            speakerHub.Dispose();
            speakerHub = null;
        }
    }
    void DisconnectSpeaker()
    {
        ++speakerVersion;
        if (speaker != null)
        {
            speaker.Dispose();
            speaker = null;
        }
        speakerChannel = -1;
        speakerStatus = "Off";
    }
    void Listen(int channel)
    {
        DisconnectSpeaker();
        if (channel < 0)
        {
            State();
            return;
        }
        if (room == null || channel >= 6 || role == "joining")
            throw new IOException("Join a Windows-hosted session first.");
        var current = room;
        int version = speakerVersion;
        speakerChannel = channel;
        speakerStatus = "Connecting";
        State();
        speaker =
            new SpeakerLink(current, channel,
                            (epoch, due, pcm) => Ui(
                                () =>
                                {
                                    if (version != speakerVersion)
                                        return;
                                    Emit(new { type = "pcm", scope, epoch, due, clock = current.Clock,
                                               data = pcm == null ? "" : Convert.ToBase64String(pcm) });
                                }),
                            message => Ui(() =>
                                          {
                                              if (version != speakerVersion)
                                                  return;
                                              speakerStatus = message;
                                              if (message.StartsWith("Disconnected"))
                                                  speakerChannel = -1;
                                              State();
                                          }));
    }
    async void TestSpeakers()
    {
        if (cinema == null)
            return;
        cinema.Pause();
        speakerHub.Reset();
        int version = ++toneVersion;
        int[] order = { 0, 1, 4, 5, 2, 3 };
        for (int ch = 0; ch < 6; ch++)
        {
            if (version != toneVersion)
                return;
            long start = Room.Now;
            int delay = cinema.Delay;
            for (int block = 0; block < 12; block++)
            {
                if (version != toneVersion)
                    return;
                var pcm = new short[2400 * 6];
                for (int i = 0; i < 2400; i++)
                {
                    int frame = block * 2400 + i;
                    double env = Math.Min(1, Math.Min(frame / 240.0, (28800 - frame) / 240.0));
                    pcm[i * 6 + order[ch]] =
                        (short)(3200 * env *
                                Math.Sin(2 * Math.PI * (ch == 3 ? 65 : 440) * frame / 48000.0));
                }
                speakerHub.Audio(pcm, 6, start + delay + block * 50);
                await Task.Delay((int)Math.Max(1, start + (block + 1) * 50 - Room.Now));
            }
            await Task.Delay(300);
        }
        if (version == toneVersion)
        {
            await Task.Delay(cinema.Delay);
            if (version == toneVersion)
            {
                toneLabel = "";
                State();
            }
        }
    }
    void Handle(Dictionary<string, object> data)
    {
        string op = (string)data["op"];
        string value = data.ContainsKey("value") ? Convert.ToString(data["value"]) : "";
        switch (op)
        {
        case "levels":
            if (win.WindowState != WindowState.Minimized)
                Emit(new { type = "levels", scope, page = value, output = value == "playback" ? outputMeter.Read() : null,
                           channels = value == "surround" && speakerHub != null ? speakerHub.ReadLevels() : null });
            break;
        case "ready":
            ready = true;
            State();
            break;
        case "refresh":
            discovery.Search();
            State();
            break;
        case "host": {
            bool priv = value == "private";
            string pin = priv ? Discovery.KeyText(Wire.Random(8)) : "";
            byte[] key = priv ? Discovery.PrivateKey(pin) : Wire.Random(16);
            var r = Bind(key);
            try
            {
                speakerHub = new SpeakerHub();
                cinema = new VlcSurround(speakerHub, win);
                r.SpeakerStream += speakerHub.Serve;
                r.Host("127.0.0.1");
                label = Environment.MachineName;
                discovery.Advertise(r.Port, label, priv ? "private" : Discovery.KeyText(key));
                role = "host";
                code = pin;
                note = priv ? "Private session started" : "Public session started";
            }
            catch
            {
                Leave();
                throw;
            }
            State();
            break;
        }
        case "join": {
            var target = discovery.List().FirstOrDefault(x => x.id == value);
            if (target == null)
                throw new IOException("Session expired. Refresh and try again.");
            var key = target.access == "private" ? Discovery.PrivateKey(Convert.ToString(data["code"]))
                                                 : Discovery.ParseKey(target.access);
            var r = Bind(key);
            role = "joining";
            joinedId = target.id;
            label = target.name;
            note = "Connecting…";
            r.Join(target.address, target.port);
            State();
            break;
        }
        case "manual": {
            var m = Regex.Match(value, @"^([\d.]+):(\d{1,5})/([\dA-Fa-f]{32})$");
            IPAddress ip;
            int port;
            if (!m.Success || !IPAddress.TryParse(m.Groups[1].Value, out ip) ||
                !int.TryParse(m.Groups[2].Value, out port) || port < 1 || port > 65535)
                throw new IOException("Invalid legacy invite.");
            var r = Bind(Discovery.ParseKey(m.Groups[3].Value));
            role = "joining";
            label = ip.ToString();
            r.Join(label, port);
            State();
            break;
        }
        case "leave":
            Leave();
            State();
            break;
        case "source": {
            var item = media.Sources.FirstOrDefault(x => x.Id == value);
            if (item != null)
                item.Selected = (bool)data["selected"];
            State();
            break;
        }
        case "play": {
            var r = room;
            bool p = value == "play";
            if (r == null)
                Apply(p, Room.Now);
            else
                Send(() => r.Command(p));
            break;
        }
        case "request":
        case "publish": {
            var r = room;
            if (r != null && value.Length <= 115)
                Send(() =>
                     {
                         if (op == "publish")
                             r.PublishVideo(value);
                         else
                             r.RequestVideo(value);
                     });
            break;
        }
        case "speaker":
            Listen(int.Parse(value));
            break;
        case "cinemaOpen": {
            if (cinema == null)
                throw new IOException("Host a Windows session first.");
            var dialog = new Microsoft.Win32.OpenFileDialog {
                Title = "Open media in VLC", CheckFileExists = true,
                Filter = "Media " +
                         "files|*.mkv;*.mp4;*.mov;*.avi;*.webm;*.m4v;*.ts;*.wav;*.flac;*.mp3;*.m4a;*." +
                         "ogg|All files|*.*"
            };
            if (dialog.ShowDialog(win) == true)
            {
                ++toneVersion;
                toneLabel = "";
                cinema.Open(dialog.FileName, int.Parse(value));
                note = "";
                State();
            }
            break;
        }
        case "cinemaTest":
            if (cinema != null)
            {
                toneLabel = "Testing FL, FR, C, LFE, SL, SR";
                TestSpeakers();
                State();
            }
            break;
        case "cinemaTransport":
            if (cinema != null)
            {
                ++toneVersion;
                if (toneLabel != "")
                {
                    speakerHub.Reset();
                    toneLabel = "";
                }
                if (value == "play")
                    cinema.Play();
                else if (value == "pause")
                    cinema.Pause();
                else
                    cinema.Stop();
                State();
            }
            break;
        case "cinemaSeek":
            if (cinema != null)
            {
                cinema.Seek(long.Parse(value));
                State();
            }
            break;
        case "copy":
            if (code != "")
                Clipboard.SetText(code);
            break;
        }
    }
}
}
