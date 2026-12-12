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

namespace Reeved
{
sealed class Studio
{
    const string Origin = "https://app.pulsesync.studio";
    readonly Window win =
        new Window { Title = "Reeved", Width = 1080,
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
    SystemSurround systemOutput;
    int outputLead = 240;
    SpeakerHub.RearMix rear = SpeakerHub.RearMix.Music;
    readonly bool installedEdition = File.Exists(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "ReevedEndpoint.exe"));
    string installedOutput;
    bool pickerSelected, automaticRoute, defaultPrivate;
    long retryPickerAfter;
    void CheckPicker()
    {
        if (!ready || !installedEdition) return;
        string registered = InstalledEndpoint.RegisteredId();
        if (!String.Equals(registered, installedOutput, StringComparison.OrdinalIgnoreCase))
        {
            ApplyPickerSelection(false);
            installedOutput = registered;
        }
        if (installedOutput != null) ApplyPickerSelection(InstalledEndpoint.Selected(installedOutput));
    }
    void ApplyPickerSelection(bool selected)
    {
        bool changed = pickerSelected != selected;
        pickerSelected = selected;
        if (!selected)
        {
            if (automaticRoute && endpointId == installedOutput) StopOutput();
            automaticRoute = false;
            return;
        }
        if (changed)
        {
            if (role == "local") Host(defaultPrivate, false);
            automaticRoute = role == "host";
            retryPickerAfter = 0;
        }
        if (!automaticRoute || role != "host" || systemOutput != null && !changed || Room.Now < retryPickerAfter) return;
        retryPickerAfter = Room.Now + 4000;
        endpoints = RenderEndpoint.List();
        StartOutput(installedOutput, false);
    }
    bool settingUpCable;
    async void InstallCable()
    {
        if (settingUpCable) return;
        settingUpCable = true;
        endpointError = "Opening the VB-CABLE driver installer…";
        State();
        try
        {
            await CableSetup.Run();
            if (speakerHub != null) endpoints = RenderEndpoint.List();
            endpointError = "Driver setup closed. Restart if requested, then refresh outputs.";
        }
        catch (Exception ex) { endpointError = ex.GetBaseException().Message; }
        finally { settingUpCable = false; State(); }
    }
    HostSpeaker hostSpeaker;
    string hostSink = "";
    int hostTrim;
    RenderEndpoint[] endpoints = new RenderEndpoint[0];
    string endpointId = "", endpointError = "";
    int outputVersion;
    string OutputPreference { get { return Path.Combine(Bootstrap.Data, "surround-output.txt"); } }
    SpeakerLink speaker;
    int speakerVersion, toneVersion, speakerChannel = -1;
    string speakerStatus = "Off", toneLabel = "";
    bool inviteDialogOpen;
    string role = "local", label = "This device", code = "", note = "",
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
    readonly ReleaseUpdate updates;
    Studio()
    {
        updates = new ReleaseUpdate((action, text) => Emit(new { type = "update", action, text }));
        win.Content = view;
        win.StateChanged += (s, e) => Emit(new { type = "windowVisibility", minimized = win.WindowState == WindowState.Minimized });
        win.Loaded += async (s, e) =>
        {
            try
            {
                var env = await CoreWebView2Environment.CreateAsync(
                    null, Path.Combine(Bootstrap.Data, "browser"));
                await view.EnsureCoreWebView2Async(env);
                var core = view.CoreWebView2;
                core.SetVirtualHostNameToFolderMapping("app.pulsesync.studio", Bootstrap.Assets,
                                                       CoreWebView2HostResourceAccessKind.Deny);
                core.SetVirtualHostNameToFolderMapping("player.pulsesync.studio", Path.Combine(Bootstrap.Assets, "player"),
                                                       CoreWebView2HostResourceAccessKind.DenyCors);
                core.PermissionRequested += (a, b) =>
                {
                    Uri source;
                    bool playerAutoplay = b.PermissionKind == CoreWebView2PermissionKind.Autoplay &&
                        Uri.TryCreate(b.Uri, UriKind.Absolute, out source) && source.Scheme == "https" &&
                        source.IsDefaultPort && (source.Host == "www.youtube.com" || source.Host == "player.pulsesync.studio");
                    b.State = playerAutoplay ? CoreWebView2PermissionState.Allow : CoreWebView2PermissionState.Deny;
                };
                core.Settings.IsPinchZoomEnabled = false;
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
                MessageBox.Show(err.GetBaseException().Message, "Reeved could not open");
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
            CheckPicker();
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
        Emit(new { type = "state", scope, role, label, privateHost = code.Length != 0, note, count, platform = "Windows",
                   permission = true,
                   surround = new { channel = speakerChannel, status = speakerStatus,
                                    late = hostSpeaker == null ? (long?)null : hostSpeaker.Late,
                                    rendered = hostSpeaker == null ? (long?)null : hostSpeaker.Frames,
                                    installedEndpoint = installedOutput, installedEdition, outputs = endpoints, endpoint = endpointId, capturing = systemOutput != null,
                                    outputStatus = systemOutput == null ? endpointError : systemOutput.Description,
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
        automaticRoute = false;
        CloseSurround();
        var old = room;
        room = null;
        discovery.StopHosting();
        if (old != null)
            old.Dispose();
        role = "local";
        label = "This device";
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
    void StopOutput()
    {
        ++outputVersion;
        if (systemOutput != null) { ++toneVersion; toneLabel = ""; }
        if (systemOutput == null) return;
        DisconnectSpeaker();
        systemOutput.Dispose();
        systemOutput = null;
        speakerHub.Reset();
    }
    void StartOutput(string id, bool remember = true)
    {
        if (speakerHub == null) return;
        StopOutput();
        ++toneVersion;
        toneLabel = "";
        endpointId = id;
        endpointError = "";
        try
        {
            if (!endpoints.Any(x => x.id == id)) throw new IOException("Selected output is offline. Reconnect it and refresh outputs.");
            cinema.Stop();
            DisconnectSpeaker();
            speakerHub.Reset();
            int version = outputVersion;
            systemOutput = new SystemSurround(id, speakerHub, err => Ui(() =>
            {
                if (version != outputVersion) return;
                StopOutput();
                endpointError = err.Message;
                State();
            }), outputLead) { Rear = rear };
            if (remember) File.WriteAllText(OutputPreference, id);
        }
        catch (Exception err) { StopOutput(); endpointError = err.GetBaseException().Message; }
    }
    void CloseSurround()
    {
        ++toneVersion;
        toneLabel = "";
        StopOutput();
        endpoints = new RenderEndpoint[0];
        endpointId = endpointError = "";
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
        if (hostSpeaker != null) { hostSpeaker.Dispose(); hostSpeaker = null; }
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
        if (systemOutput != null && (hostSink == endpointId || !endpoints.Any(x => x.id == hostSink)))
            throw new IOException("Choose a separate local speaker output first.");
        if (room == null || channel >= 6 || role == "joining")
            throw new IOException("Join a Windows-hosted reeve first.");
        var current = room;
        int version = speakerVersion;
        if (systemOutput != null) hostSpeaker = new HostSpeaker(hostSink, err => Ui(() =>
        {
            if (version != speakerVersion) return;
            DisconnectSpeaker();
            speakerStatus = err.GetBaseException().Message;
            State();
        })) { Trim = hostTrim };
        var local = hostSpeaker;
        speakerChannel = channel;
        speakerStatus = "Connecting";
        State();
        speaker =
            new SpeakerLink(current, channel,
                            (epoch, due, pcm) => { if (local != null) { local.Receive(epoch, due, pcm); return; } Ui(
                                () =>
                                {
                                    if (version != speakerVersion)
                                        return;
                                    Emit(new { type = "pcm", scope, epoch, due, clock = current.Clock,
                                               data = pcm == null ? "" : Convert.ToBase64String(pcm) });
                                }); },
                            message => Ui(() =>
                                          {
                                              if (version != speakerVersion)
                                                  return;
                                              if (message.StartsWith("Disconnected")) DisconnectSpeaker();
                                              speakerStatus = message;
                                              State();
                                          }));
    }
    async void TestSpeakers()
    {
        if (cinema == null)
            return;
        if (systemOutput != null) systemOutput.Suspend(true);
        else cinema.Pause();
        speakerHub.Reset();
        int version = ++toneVersion;
        int[] order = { 0, 1, 4, 5, 2, 3 };
        for (int ch = 0; ch < 6; ch++)
        {
            if (version != toneVersion)
                return;
            long start = Room.Now;
            int delay = systemOutput == null ? cinema.Delay : 350;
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
            await Task.Delay(systemOutput == null ? cinema.Delay : 350);
            if (version == toneVersion)
            {
                toneLabel = "";
                if (systemOutput != null) systemOutput.Suspend(false);
                State();
            }
        }
    }
    void Host(bool priv, bool restore)
    {
        string pin = priv ? Discovery.KeyText(Wire.Random(8)) : "";
        byte[] key = priv ? Discovery.PrivateKey(pin) : Wire.Random(16);
        var r = Bind(key);
        try
        {
            speakerHub = new SpeakerHub();
            cinema = new VlcSurround(speakerHub, win);
            r.SpeakerStream += speakerHub.Serve;
            r.Host("127.0.0.1");
            label = "Reeve " + Discovery.KeyText(Wire.Random(3));
            discovery.Advertise(r.Port, label, priv ? "private" : Discovery.KeyText(key));
            role = "host";
            try
            {
                endpoints = RenderEndpoint.List();
                if (restore && pickerSelected && !String.IsNullOrEmpty(installedOutput))
                {
                    StartOutput(installedOutput, false);
                    automaticRoute = true;
                    retryPickerAfter = Room.Now + 4000;
                }
                else if (restore && File.Exists(OutputPreference)) StartOutput(File.ReadAllText(OutputPreference));
            }
            catch (Exception err) { endpointError = err.GetBaseException().Message; }
            code = pin;
            note = priv ? "Private reeve created" : "Public reeve created";
        }
        catch
        {
            Leave();
            throw;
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
        case "updateCheck":
        case "updateInstall":
            updates.Run(op == "updateInstall", win.Close, () => !closed);
            break;
        case "policyLink":
            if (value == "youtube") System.Diagnostics.Process.Start("https://www.youtube.com/t/terms");
            else if (value == "google") System.Diagnostics.Process.Start("https://policies.google.com/privacy");
            else if (value == "driver") System.Diagnostics.Process.Start("https://vb-audio.com/Services/licensing.htm");
            break;
        case "roomPrivacy":
            defaultPrivate = value == "private";
            break;
        case "ready":
            defaultPrivate = value == "private";
            ready = true;
            CheckPicker();
            State();
            break;
        case "refresh":
            discovery.Search();
            State();
            break;
        case "host":
            Host(value == "private", true);
            State();
            break;
        case "join": {
            var target = discovery.List().FirstOrDefault(x => x.id == value);
            if (target == null)
                throw new IOException("Reeve expired. Refresh and try again.");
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
                throw new IOException("Invalid direct invite.");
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
        case "hostSink":
            if (hostSpeaker == null) hostSink = value;
            break;
        case "trim":
            int trim;
            if (int.TryParse(value, out trim)) hostTrim = Math.Max(-250, Math.Min(250, trim));
            if (hostSpeaker != null) hostSpeaker.Trim = hostTrim;
            break;
        case "listOutputs":
            if (speakerHub != null) endpoints = RenderEndpoint.List();
            State();
            break;
        case "rearMix":
            if (value == "mirror") rear = SpeakerHub.RearMix.Mirror;
            else if (value == "music") rear = SpeakerHub.RearMix.Music;
            else if (value == "difference") rear = SpeakerHub.RearMix.Difference;
            else break;
            if (systemOutput != null) systemOutput.Rear = rear;
            break;
        case "outputLead":
            int lead;
            if (systemOutput == null && int.TryParse(value, out lead) &&
                (lead == 150 || lead == 240 || lead == 400)) outputLead = lead;
            break;
        case "startOutput":
            automaticRoute = false;
            StartOutput(value);
            State();
            break;
        case "stopOutput":
            automaticRoute = false;
            StopOutput();
            File.Delete(OutputPreference);
            endpointError = "";
            State();
            break;
        case "soundSettings":
            System.Diagnostics.Process.Start("control.exe", "mmsys.cpl,,0");
            break;
        case "installCable":
            InstallCable();
            break;
        case "virtualCableSetup":
            System.Diagnostics.Process.Start("https://vb-audio.com/Cable/");
            break;
        case "cinemaOpen": {
            if (cinema == null)
                throw new IOException("Host a Windows reeve first.");
            var dialog = new Microsoft.Win32.OpenFileDialog {
                Title = "Open media in VLC", CheckFileExists = true,
                Filter = "Media " +
                         "files|*.mkv;*.mp4;*.mov;*.avi;*.webm;*.m4v;*.ts;*.wav;*.flac;*.mp3;*.m4a;*." +
                         "ogg|All files|*.*"
            };
            if (dialog.ShowDialog(win) == true)
            {
                automaticRoute = false;
                ++toneVersion;
                toneLabel = "";
                StopOutput();
                File.Delete(OutputPreference);
                cinema.Open(dialog.FileName, int.Parse(value));
                note = "";
                State();
            }
            break;
        }
        case "cinemaTest":
            if (cinema != null && toneLabel == "")
            {
                toneLabel = "Testing FL, FR, C, LFE, SL, SR";
                TestSpeakers();
                State();
            }
            break;
        case "cinemaTransport":
            if (cinema != null && systemOutput == null)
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
            if (cinema != null && systemOutput == null)
            {
                cinema.Seek(long.Parse(value));
                State();
            }
            break;
        case "showInvite":
            if (role != "host" || code.Length == 0 || inviteDialogOpen)
                break;
            inviteDialogOpen = true;
            try
            {
                var invite = code;
                var grouped = Regex.Replace(invite, ".{4}(?!$)", "$0-");
                if (MessageBox.Show(win, grouped + "\n\nCopy this private code to the clipboard?",
                                    "Reeve code", MessageBoxButton.YesNo, MessageBoxImage.Question,
                                    MessageBoxResult.No) == MessageBoxResult.Yes && code == invite)
                {
                    var clip = new DataObject();
                    clip.SetText(invite);
                    clip.SetData("ExcludeClipboardContentFromMonitorProcessing", new MemoryStream(new byte[4]));
                    Clipboard.SetDataObject(clip, true);
                }
            }
            finally { inviteDialogOpen = false; }
            break;
        }
    }
}
}
