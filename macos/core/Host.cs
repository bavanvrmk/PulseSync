using Reeved;

sealed partial class Bridge
{
    SpeakerHub hub;
    MacAudio capture;
    bool ready, privateDefault, waitingPermission, granted, blocked, monitoring;
    int endpoint, lead = 240, trim, sink;
    string mix = "music", audioNote = "";
    object[] outputs = Array.Empty<object>();
    bool Mac => OperatingSystem.IsMacOS() && ready;

    void Host(bool locked)
    {
        var pin = locked ? Discovery.KeyText(Wire.Random(8)) : "";
        var key = locked ? Discovery.PrivateKey(pin) : Wire.Random(16);
        var host = Bind(key);
        var speakers = hub = new SpeakerHub();
        host.SpeakerStream += speakers.Serve;
        try {
            host.Host("127.0.0.1");
            label = "Reeve " + Discovery.KeyText(Wire.Random(3));
            discovery.Advertise(host.Port, label, locked ? "private" : Discovery.KeyText(key));
            role = "host";
            code = pin;
        } catch { Leave(); throw; }
    }

    void StopRouting(bool restore)
    {
        if (monitoring) StopSpeaker();
        capture?.Dispose();
        capture = null;
        if (restore && Mac && MacAudio.routeState() == 2) {
            blocked = true;
            if (MacAudio.chooseOutput(0) != 0)
                audioNote = "Select a different device in Sound settings to restore local playback.";
        }
    }

    void CheckOutput()
    {
        if (!Mac) return;
        var previous = endpoint;
        endpoint = MacAudio.routeState();
        if (endpoint != 2) {
            if (capture != null) {
                StopRouting(false);
                audioNote = "Routing stopped. Select Reeved Surround to resume.";
            }
            blocked = false;
            if (endpoint != previous) State();
            return;
        }
        if (capture != null) {
            if (capture.Error == null) return;
            audioNote = capture.Error;
            StopRouting(true);
            State();
            return;
        }
        if (blocked || waitingPermission) return;
        if (role == "guest" || role == "joining") {
            audioNote = note = "Leave this reeve before hosting from this Mac.";
            StopSpeaker();
            StopRouting(true);
            State();
            return;
        }
        if (!granted) {
            waitingPermission = true;
            Emit(new { type = "audioPermission" });
            return;
        }
        try {
            if (room == null) Host(privateDefault);
            capture = new MacAudio(hub,lead,mix);
            audioNote = "Reeved Surround · 48 kHz";
            outputs = MacAudio.Outputs();
        } catch (Exception e) {
            audioNote = note = e.Message;
            StopRouting(true);
        }
        State();
    }

    void OutputCommand(string op, string value)
    {
        switch (op) {
            case "roomPrivacy": privateDefault = value == "private"; break;
            case "ready":
                privateDefault = value == "private";
                ready = true;
                CheckOutput();
                break;
            case "permissionResult":
                if (!waitingPermission) break;
                waitingPermission = false;
                granted = value == "allow";
                if (!granted) {
                    note = audioNote = "Allow Reeved in Privacy & Security → Microphone to read the virtual input.";
                    StopRouting(true);
                } else CheckOutput();
                break;
            case "startOutput":
                if (!Mac || role != "host") return;
                blocked = false;
                if (MacAudio.chooseOutput(1) != 0)
                    audioNote = "Install the Reeved macOS package and restart your Mac.";
                else CheckOutput();
                break;
            case "stopOutput":
                audioNote = "Routing stopped.";
                StopRouting(true);
                break;
            case "listOutputs":
                if (Mac) outputs = MacAudio.Outputs();
                break;
            case "rearMix":
                if (value is "music" or "difference" or "mirror" or "discrete") {
                    mix = value;
                    if (capture != null) capture.Mix = mix;
                }
                break;
            case "outputLead":
                if (capture == null && value is "150" or "240" or "400") lead = int.Parse(value);
                break;
            case "trim":
                if (int.TryParse(value,out int adjustment)) trim = Math.Clamp(adjustment,-250,250);
                break;
            case "hostSink": int.TryParse(value,out sink); break;
            case "levels":
                var readings = hub?.ReadLevels();
                Emit(new { type="levels", scope, page=value, channels=readings,
                    receiver = monitoring && channel >= 0 ? readings?[channel] : null });
                return;
            default: return;
        }
        State();
    }
}
