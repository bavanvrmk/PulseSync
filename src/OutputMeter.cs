using System;
using System.Runtime.InteropServices;

namespace PulseSync
{
// IAudioMeterInformation measures the render endpoint without recording audio.
sealed class OutputMeter : IDisposable
{
    [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
    class Enumerator {}
    [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IDevices
    {
        void EnumAudioEndpoints(int flow, uint mask, out IntPtr devices);
        void GetDefaultAudioEndpoint(int flow, int role, out IDevice device);
    }
    [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IDevice
    {
        void Activate(ref Guid iid, uint context, IntPtr args, [MarshalAs(UnmanagedType.Interface)] out IPeak meter);
    }
    [ComImport, Guid("C02216F6-8C67-4B5B-9D00-D008E73E0064"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IPeak { void GetPeakValue(out float peak); }
    IPeak meter;
    long refresh;
    public double? Read()
    {
        try
        {
            if (Room.Now >= refresh)
            {
                Dispose();
                refresh = Room.Now + 3000;
                var devices = (IDevices)new Enumerator();
                IDevice device = null;
                try
                {
                    devices.GetDefaultAudioEndpoint(0, 1, out device);
                    var iid = typeof(IPeak).GUID;
                    device.Activate(ref iid, 23, IntPtr.Zero, out meter);
                }
                finally
                {
                    if (device != null) Marshal.ReleaseComObject(device);
                    Marshal.ReleaseComObject(devices);
                }
            }
            if (meter != null) { float peak; meter.GetPeakValue(out peak); return peak; }
        }
        catch (COMException) { Dispose(); }
        return null;
    }
    public void Dispose()
    {
        if (meter != null) Marshal.ReleaseComObject(meter);
        meter = null;
    }
}
}
