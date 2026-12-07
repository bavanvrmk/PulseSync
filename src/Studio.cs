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
    Room room;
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
                   permission = true, clock = room == null ? Room.Now : room.Clock,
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
        ++sequence;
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
    void Handle(Dictionary<string, object> data)
    {
        string op = (string)data["op"];
        string value = data.ContainsKey("value") ? Convert.ToString(data["value"]) : "";
        switch (op)
        {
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
        case "copy":
            if (code != "")
                Clipboard.SetText(code);
            break;
        }
    }
}
}
