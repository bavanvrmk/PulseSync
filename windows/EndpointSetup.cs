using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Runtime.InteropServices;
using System.Threading;
using Microsoft.Win32;
using NAudio.CoreAudioApi;
using NAudio.CoreAudioApi.Interfaces;
using Reeved;

static class EndpointSetup
{
    static readonly string Folder = AppDomain.CurrentDomain.BaseDirectory;
    const string Service = @"SYSTEM\CurrentControlSet\Services\VBAudioVACMME";

    [ComImport, Guid("F8679F50-850A-41CF-9C72-430F290290C8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IPolicy
    {
        void Mix(); void Format(); void ResetFormat(); void SetFormat(); void Period();
        void SetPeriod(); void ShareMode(); void SetShareMode(); void GetProperty();
        void SetProperty([MarshalAs(UnmanagedType.LPWStr)] string id, int effects,
                         ref PropertyKey key, ref PropVariant value);
    }
    static readonly PropertyKey Description = new PropertyKey(new Guid("a45c254e-df1c-4efd-8020-67d146a850e0"), 2);
    static void Rename(string id, string name)
    {
        var policy = (IPolicy)Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("870af99c-171d-4f9e-af0d-e63df40c2bc9")));
        var text = new PropVariant { vt = 31, pointerValue = Marshal.StringToCoTaskMemUni(name) };
        try
        {
            var key = Description;
            policy.SetProperty(id, 0, ref key, ref text);
        }
        finally { Marshal.FreeCoTaskMem(text.pointerValue); Marshal.ReleaseComObject(policy); }
    }
    static string CableId(string saved)
    {
        using (var devices = new MMDeviceEnumerator())
            foreach (var item in devices.EnumerateAudioEndPoints(DataFlow.Render, DeviceState.Active))
                using (item)
                {
                    if (!String.Equals(item.DeviceFriendlyName, "VB-Audio Virtual Cable", StringComparison.OrdinalIgnoreCase)) continue;
                    var desc = item.Properties[Description];
                    var jack = item.Properties[new PropertyKey(new Guid("1da5d803-d492-4edd-8c23-e0c0ffee7f0e"), 8)];
                    bool primaryPin = jack != null && String.Equals(Convert.ToString(jack.Value).Trim('{', '}'),
                        "b961f7fd-8c2d-4378-9da3-5a3a89511b74", StringComparison.OrdinalIgnoreCase);
                    string label = desc == null ? null : desc.Value as string;
                    if (item.ID == saved || primaryPin || label == "CABLE Input" || label == InstalledEndpoint.Name ||
                        item.FriendlyName.StartsWith("CABLE Input (", StringComparison.OrdinalIgnoreCase))
                        return item.ID;
                }
        return null;
    }
    static string Friendly(string id)
    {
        using (var devices = new MMDeviceEnumerator())
        using (var device = devices.GetDevice(id)) return (string)device.Properties[Description].Value;
    }
    static bool HasDriver()
    {
        using (var key = Registry.LocalMachine.OpenSubKey(Service)) return key != null;
    }
    static int Driver(string command)
    {
        // Folder lives underneath Program Files. Only trusted installer payloads run elevated.
        string stage = Path.Combine(Folder, Guid.NewGuid().ToString("N"));
        try
        {
            ZipFile.ExtractToDirectory(Path.Combine(Folder, "VB-CABLE.zip"), stage);
            using (var p = Process.Start(new ProcessStartInfo(Path.Combine(stage, "VBCABLE_Setup_x64.exe"), command + " -h")
                { UseShellExecute = false, WorkingDirectory = stage }))
            { p.WaitForExit(); return p.ExitCode; }
        }
        finally { if (Directory.Exists(stage)) Directory.Delete(stage, true); }
    }
    static void Install()
    {
        using (var state = Registry.LocalMachine.CreateSubKey(InstalledEndpoint.Key))
        {
            bool exists = HasDriver();
            if (!exists)
            {
                state.SetValue("InstalledDriver", 1);
                int result = Driver("-i");
                if (!HasDriver()) throw new IOException("VB-CABLE installation did not register its driver. Installer result " + result);
            }
            for (int i = 0; i < 30; i++)
            {
                string id = CableId(state.GetValue("Endpoint") as string);
                if (id == null) { Thread.Sleep(1000); continue; }
                string previous = Friendly(id);
                if (state.GetValue("OriginalName") == null) state.SetValue("OriginalName", previous);
                state.SetValue("Endpoint", id);
                if (previous != InstalledEndpoint.Name) Rename(id, InstalledEndpoint.Name);
                state.DeleteValue("Pending", false);
                if (Friendly(id) != InstalledEndpoint.Name) throw new IOException("Windows did not retain the surround endpoint name.");
                return;
            }
            // Some driver installs finish PnP enumeration after reboot. The sign-in watcher
            // completes the same pin-specific naming operation in the interactive session.
            state.SetValue("Pending", 1);
        }
    }
    static string OriginalName(RegistryKey state, string id)
    {
        string original = state.GetValue("OriginalName") as string;
        if (original != null && state.GetValue("Endpoint") as string == id) return original;
        // A reboot can defer endpoint creation until an interactive user signs in.
        // The elevated uninstaller may run under a different account from that watcher.
        foreach (string sid in Registry.Users.GetSubKeyNames())
        {
            if (!sid.StartsWith("S-1-5-21-", StringComparison.Ordinal) || sid.EndsWith("_Classes")) continue;
            using (var saved = Registry.Users.OpenSubKey(sid + @"\" + InstalledEndpoint.Key))
                if (saved != null && saved.GetValue("Endpoint") as string == id)
                {
                    string label = saved.GetValue("OriginalName") as string;
                    if (!String.IsNullOrWhiteSpace(label)) return label;
                }
        }
        return original;
    }
    static void Remove()
    {
        using (var state = Registry.LocalMachine.OpenSubKey(InstalledEndpoint.Key))
        {
            if (state == null) return;
            if (Object.Equals(state.GetValue("InstalledDriver"), 1))
            {
                if (HasDriver()) Driver("-u");
            }
            else
            {
                string id = CableId(state.GetValue("Endpoint") as string);
                string original = id == null ? null : OriginalName(state, id);
                if (id != null && original != null && Friendly(id) == InstalledEndpoint.Name) Rename(id, original);
            }
        }
        Registry.LocalMachine.DeleteSubKeyTree(InstalledEndpoint.Key, false);
    }
    static void Watch()
    {
        bool first;
        using (var mutex = new Mutex(true, @"Local\PulseSync.OutputWatcher", out first))
        {
            if (!first) return;
            bool selected = false;
            string id = null;
            var check = Stopwatch.StartNew();
            while (File.Exists(Path.Combine(Folder, "Reeved.exe")))
            {
                try
                {
                    if (id == null || check.ElapsedMilliseconds >= 5000)
                    {
                        check.Restart();
                        using (var machine = Registry.LocalMachine.OpenSubKey(InstalledEndpoint.Key))
                        {
                            if (machine == null) return;
                            string registered = InstalledEndpoint.RegisteredId();
                            string active = CableId(registered);
                            if (active == null) { id = null; selected = false; Thread.Sleep(2000); continue; }
                            if (active != id) selected = false;
                            id = active;
                            string previous = Friendly(id);
                            if (previous != InstalledEndpoint.Name || registered != id)
                            {
                                using (var user = Registry.CurrentUser.CreateSubKey(InstalledEndpoint.Key))
                                {
                                    if (previous != InstalledEndpoint.Name)
                                    {
                                        if (user.GetValue("Endpoint") as string != id || user.GetValue("OriginalName") == null)
                                            user.SetValue("OriginalName", previous);
                                        Rename(id, InstalledEndpoint.Name);
                                    }
                                    user.SetValue("MachineEndpoint", machine.GetValue("Endpoint") as string ?? "");
                                    user.SetValue("Endpoint", id);
                                }
                            }
                        }
                    }
                    bool next = InstalledEndpoint.Selected(id);
                    if (next && !selected)
                    {
                        Mutex active;
                        if (Mutex.TryOpenExisting(InstalledEndpoint.AppMutex, out active)) active.Dispose();
                        else Process.Start(Path.Combine(Folder, "Reeved.exe"));
                    }
                    selected = next;
                }
                catch (COMException) { id = null; selected = false; }
                catch (System.ComponentModel.Win32Exception) { selected = false; }
                Thread.Sleep(1000);
            }
        }
    }
    [STAThread]
    static int Main(string[] args)
    {
        try {
            if (args.Length != 1) return 2;
            switch (args[0]) {
                case "install": Install(); break;
                case "remove": Remove(); break;
                case "watch": Watch(); break;
                default: return 2;
            }
            return 0;
        }
        catch (Exception err)
        {
            string log = Path.Combine(Path.GetTempPath(), "Reeved-EndpointSetup.log");
            try { File.AppendAllText(log, DateTime.UtcNow.ToString("u") + " " + err + Environment.NewLine); } catch (IOException) { }
            return 1;
        }
    }
}
