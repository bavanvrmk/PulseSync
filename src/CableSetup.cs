using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Security.Cryptography;
using System.Threading.Tasks;

namespace PulseSync
{
static class CableSetup
{
    const string Package = "https://download.vb-audio.com/Download_CABLE/VBCABLE_Driver_Pack46.zip";
    const string Sha256 = "BC44E8974191A5A2427D6C979E2DAB08DBB09925F3F435DFA2F0BA3E45B6EB90";

    public static async Task<string> Prepare(string folder)
    {
        Directory.CreateDirectory(folder);
        string zip = Path.Combine(folder, "driver.zip");
        ServicePointManager.SecurityProtocol |= SecurityProtocolType.Tls12;
        using (var client = new WebClient()) await client.DownloadFileTaskAsync(new Uri(Package), zip);
        using (var hash = SHA256.Create())
        using (var file = File.OpenRead(zip))
            if (BitConverter.ToString(hash.ComputeHash(file)).Replace("-", "") != Sha256)
                throw new IOException("The driver package changed. Use the vendor page for the current installer.");
        ZipFile.ExtractToDirectory(zip, folder);
        return Path.Combine(folder, "VBCABLE_Setup_x64.exe");
    }
    public static async Task Run()
    {
        string folder = Path.Combine(Path.GetTempPath(), "PulseSync-Cable-" + Guid.NewGuid().ToString("N"));
        try
        {
            string installer = await Prepare(folder);
            using (var process = Process.Start(new ProcessStartInfo(installer)
                { UseShellExecute = true, Verb = "runas", WorkingDirectory = folder }))
                await Task.Run(() => process.WaitForExit());
        }
        finally
        {
            try { if (Directory.Exists(folder)) Directory.Delete(folder, true); } catch (IOException) { }
        }
    }
}
}
