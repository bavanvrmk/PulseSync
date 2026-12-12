using System;
using System.IO;
using System.Runtime.InteropServices;
using Microsoft.Win32;
using NAudio.CoreAudioApi;
using NAudio.CoreAudioApi.Interfaces;

namespace PulseSync
{
static class InstalledEndpoint
{
    public const string Name = "PulseSync Surround";
    public const string Key = @"SOFTWARE\PulseSync\Surround";
    public const string AppMutex = @"Local\PulseSync.Installed.Studio";
    public static string RegisteredId()
    {
        using (var state = Registry.LocalMachine.OpenSubKey(Key))
        {
            if (state == null) return null;
            return state.GetValue("Endpoint") as string ??
                   Registry.GetValue(@"HKEY_CURRENT_USER\" + Key, "Endpoint", null) as string;
        }
    }
    public static bool Selected(string id)
    {
        if (String.IsNullOrEmpty(id)) return false;
        using (var enumerator = new MMDeviceEnumerator())
        {
            if (!enumerator.HasDefaultAudioEndpoint(DataFlow.Render, Role.Multimedia)) return false;
            using (var device = enumerator.GetDefaultAudioEndpoint(DataFlow.Render, Role.Multimedia))
                return String.Equals(device.ID, id, StringComparison.OrdinalIgnoreCase);
        }
    }
}
}
