using System.Text.Json;
using System.Collections.Concurrent;
using System.Text;
using Reeved;

// One serialized state queue. Network callbacks never manipulate the UI or wait on it.
sealed partial class Bridge
{
    readonly BlockingCollection<Action> events = new();
    readonly Discovery discovery = new();
    Room room;
    SpeakerLink link;
    int channel = -1, generation, count = 1;
    string scope = Guid.NewGuid().ToString(), role = "local", label = "This Mac",
           note = "", code = "", status = "Off";
    bool? requested;
    static void Emit(object obj) => Console.WriteLine(JsonSerializer.Serialize(obj));
    void State() => Emit(new {
        type = "state", scope, role, label, note, count, privateHost = code.Length != 0,
        permission = true, platform = "macOS", clock = room?.Clock ?? Room.Now, requested,
        surround = new { channel, status, counts = hub?.Counts ?? new int[6], outputs, endpoint = "reeved",
            installedEdition = true, installedEndpoint = endpoint > 0, capturing = capture != null, outputStatus = audioNote },
        rooms = discovery.List().Select(x => new { x.id, x.name, locked = x.access == "private" })
    });
    void StopSpeaker()
    {
        if (monitoring) MacAudio.stopMonitor();
        monitoring = false;
        generation++;
        channel = -1;
        status = "Off";
        var old = link;
        link = null;
        if (old != null) Task.Run(old.Dispose);
    }
    void Leave()
    {
        StopSpeaker();
        StopRouting(false);
        hub?.Dispose();
        hub = null;
        discovery.StopHosting();
        var old = room;
        room = null;
        if (old != null) Task.Run(old.Dispose);
        scope = Guid.NewGuid().ToString();
        role = "local";
        label = "This Mac";
        code = note = "";
        requested = null;
        count = 1;
    }
    void Apply(bool play, long at)
    {
        requested = play;
        Emit(new { type = "transport", scope, play, delay = Math.Clamp(at - Room.Now, 0, 2000) });
        State();
    }
    Room Bind(byte[] key)
    {
        Leave();
        var r = room = new Room(key);
        void Post(Action job) => events.Add(() => { if (r == room) job(); });
        r.Members += n => Post(() => { count = n; State(); });
        r.Transport += (p, at) => Post(() => Apply(p, at));
        r.VideoRequest += (id, msg) => Post(() => Emit(new { type = "request", id, msg }));
        r.VideoState += msg => Post(() => Emit(new { type = "video", msg }));
        r.Notice += msg => Post(() => {
            if (msg.StartsWith("Disconnected")) Leave();
            else if (role == "joining") role = "guest";
            note = msg;
            State();
        });
        return r;
    }
    void Listen(int n)
    {
        StopSpeaker();
        if (n < 0 || n > 5 || (role != "guest" && capture == null)) return;
        if (capture != null) {
            if (sink == 0 || MacAudio.startMonitor(sink) != 0) {
                status = "Choose an available physical output for this speaker.";
                return;
            }
            monitoring = true;
        }
        int ticket = generation;
        channel = n;
        status = "Connecting";
        link = new SpeakerLink(room, n, (epoch, due, pcm) => events.Add(() => {
            if (ticket != generation) return;
            if (monitoring) MacAudio.monitor(pcm ?? Array.Empty<byte>(),pcm?.Length ?? 0,(int)(due-room.Clock)+trim);
            else Emit(new { type = "pcm", scope, epoch, due, clock = room.Clock, data = pcm });
        }), msg => events.Add(() => {
            if (ticket != generation) return;
            if (msg.StartsWith("Disconnected")) StopSpeaker();
            status = msg;
            State();
        }));
    }
    void Handle(string line)
    {
        using var doc = JsonDocument.Parse(line);
        var input = doc.RootElement;
        string Get(string k) => input.TryGetProperty(k, out var item) ? item.ToString() : "";
        string op = Get("op"), value = Get("value");
        switch (op) {
            case "host":
                Host(value == "private");
                break;
            case "showInvite":
                if (role == "host" && code.Length > 0) Emit(new { type = "invite", code });
                return;
            case "join":
                var target = discovery.List().FirstOrDefault(x => x.id == value)
                    ?? throw new IOException("Reeve expired. Refresh and try again.");
                StopRouting(true);
                var guest = Bind(target.access == "private" ? Discovery.PrivateKey(Get("code")) : Discovery.ParseKey(target.access));
                label = target.name;
                role = "joining";
                guest.Join(target.address, target.port);
                break;
            case "refresh": discovery.Search(); break;
            case "leave": StopRouting(true); Leave(); break;
            case "speaker": Listen(int.Parse(value)); break;
            case "play":
                if (room == null) Apply(value == "play", Room.Now);
                else room.Command(value == "play");
                return;
            case "request": room?.RequestVideo(value); return;
            case "publish": room?.PublishVideo(value); return;
            default: OutputCommand(op,value); return;
        }
        State();
    }
    void Run()
    {
        Console.InputEncoding = Console.OutputEncoding = new UTF8Encoding(false);
        bool done = false;
        Task.Run(() => {
            while (Console.ReadLine() is string line) {
                if (line.Length <= 131072) events.Add(() => Handle(line));
            }
            events.Add(() => done = true);
        });
        using var tick = new Timer(_ => events.Add(State), null, 1000, 1000);
        using var picker = new Timer(_ => events.Add(CheckOutput), null, 350, 350);
        while (!done) {
            try { events.Take()(); }
            catch (Exception e) { note = e.GetBaseException().Message; State(); }
        }
        if (capture != null) StopRouting(true);
        // Closing a blocking UDP receive can wait for a packet on Darwin.
        Task.Run(() => { Leave(); discovery.Dispose(); }).Wait(1500);
    }
    static void Main(string[] args)
    {
        if (args.Contains("--test-audio")) AudioTest.Run();
        else if (args.Contains("--check-device")) {
            var current = MacAudio.routeState();
            if (current < 1) throw new Exception("Reeved Surround UID unavailable");
            Console.WriteLine("Core Audio recognized Reeved Surround");
            if (current == 1 && MacAudio.Outputs().Length > 0) {
                try {
                    if (MacAudio.chooseOutput(1) != 0 || !SpinWait.SpinUntil(() => MacAudio.routeState()==2,3000))
                        throw new Exception("Could not select Reeved Surround");
                } finally {
                    if (MacAudio.chooseOutput(0) != 0 || !SpinWait.SpinUntil(() => MacAudio.routeState()==1,3000))
                        throw new Exception("Could not restore output");
                }
                Console.WriteLine("Default device selection and restore passed");
            }
        }
        else new Bridge().Run();
    }
}
