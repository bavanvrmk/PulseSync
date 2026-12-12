using Reeved;
using System.Runtime.InteropServices;

// Core Audio callbacks stay in the native plug-in and capture library.
// A dedicated worker pulls complete 10 ms packets, never on the HAL I/O thread.
sealed class MacAudio : IDisposable
{
    const string Lib = "ReevedAudio";
    [DllImport(Lib)] public static extern int routeState();
    [DllImport(Lib)] public static extern int chooseOutput(int enable);
    [DllImport(Lib)] static extern int startCapture();
    [DllImport(Lib)] static extern void stopCapture();
    [DllImport(Lib)] static extern int readPacket([Out] short[] dest);
    [DllImport(Lib)] static extern int outputName(int index, [Out] byte[] name, int size);
    [DllImport(Lib)] public static extern int startMonitor(int id);
    [DllImport(Lib)] public static extern void stopMonitor();
    [DllImport(Lib)] public static extern void monitor(byte[] data, int size, int delay);
    public static object[] Outputs()
    {
        var result = new List<object>();
        byte[] buf = new byte[1024];
        for (int i=0; i<128; ++i) {
            int id = outputName(i,buf,buf.Length);
            if (id < 0) break;
            if (id > 0) result.Add(new { id = id.ToString(), name = System.Text.Encoding.UTF8.GetString(buf,0,Array.IndexOf(buf,(byte)0)) });
        }
        return result.ToArray();
    }

    readonly Thread thread;
    readonly SpeakerHub hub;
    readonly int lead;
    volatile bool stopping;
    public volatile string Mix;
    public volatile string Error;
    public MacAudio(SpeakerHub target, int leadMs, string mix)
    {
        hub = target;
        lead = leadMs;
        Mix = mix;
        int status = startCapture();
        if (status != 0) throw new IOException($"Could not start Reeved Surround ({status}). Check sound and microphone permissions.");
        thread = new Thread(Pump) { IsBackground = true, Name = "Reeved PCM" };
        thread.Start();
    }

    // Core Audio labels 1..6: L R C LFE LS RS. SpeakerHub accepts WG4 order.
    public static void Route(SpeakerHub hub, short[] input, short[] stereo, long due, string mix)
    {
        // A stereo client normally occupies just FL/FR. Preserve every populated
        // auxiliary channel even if the user left stereo expansion enabled.
        bool discrete = mix == "discrete";
        for (int i=0; !discrete && i<input.Length; i+=6)
            discrete = input[i+2] != 0 || input[i+3] != 0 || input[i+4] != 0 || input[i+5] != 0;
        if (discrete) {
            for (int i = 0; i < input.Length; i += 6) {
                (input[i+2], input[i+4]) = (input[i+4], input[i+2]);
                (input[i+3], input[i+5]) = (input[i+5], input[i+3]);
            }
            hub.Audio(input, 6, due);
        } else {
            for (int i=0, j=0; i<input.Length; i+=6) {
                stereo[j++] = input[i];
                stereo[j++] = input[i+1];
            }
            var mode = mix == "mirror" ? SpeakerHub.RearMix.Mirror :
                       mix == "difference" ? SpeakerHub.RearMix.Difference : SpeakerHub.RearMix.Music;
            hub.Audio(stereo, 2, due, mode);
        }
    }
    void Pump()
    {
        short[] packet = new short[480*6], stereo = new short[480*2];
        long last = Room.Now, next = 0;
        while (!stopping) {
            int age = readPacket(packet);
            long now = Room.Now;
            if (age < 0) {
                if (age == -2 || now-last > 3000) {
                    Error = "No six-channel signal from Core Audio. Check microphone access and restart routing.";
                    return;
                }
                Thread.Sleep(2);
                continue;
            }
            last = now;
            if (age >= lead-20) continue;
            long measured = now+lead-age;
            if (Math.Abs(next-measured)>12) next = measured;
            Route(hub,packet,stereo,next,Mix);
            next += 10;
        }
    }
    public void Dispose()
    {
        stopping = true;
        thread.Join();
        stopCapture();
        hub.Reset();
    }
}
