using System;
using System.IO;
using System.Runtime.InteropServices;
using Microsoft.Win32;
using NAudio.CoreAudioApi;
using NAudio.CoreAudioApi.Interfaces;

namespace Reeved
{
static class InstalledEndpoint
{
    public const string Name = "Reeved Surround";
    public const string Key = @"SOFTWARE\PulseSync\Surround";
    public const string AppMutex = @"Local\PulseSync.Installed.Studio";
    public static string RegisteredId()
    {
        using (var state = Registry.LocalMachine.OpenSubKey(Key))
        {
            if (state == null) return null;
            string machineId = state.GetValue("Endpoint") as string;
            using (var user = Registry.CurrentUser.OpenSubKey(Key))
            {
                if (user != null && String.Equals(user.GetValue("MachineEndpoint") as string ?? "", machineId ?? "",
                                                  StringComparison.OrdinalIgnoreCase))
                    return user.GetValue("Endpoint") as string ?? machineId;
            }
            return machineId;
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
