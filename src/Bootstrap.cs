using System;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Windows;

namespace Reeved
{
static class Bootstrap
{
    [DllImport("kernel32", CharSet = CharSet.Unicode)]
    static extern bool SetDllDirectory(string path);
    public static string Assets, Data;
    [STAThread]
    public static void Main()
    {
        try
        {
            var app = Assembly.GetExecutingAssembly();
            var local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            var previousProfile = Path.Combine(local, "PulseSync");
            Data = Directory.Exists(previousProfile) ? previousProfile : Path.Combine(local, "Reeved");
            Assets = Path.Combine(Data, "runtime", app.ManifestModule.ModuleVersionId.ToString());
            Directory.CreateDirectory(Assets);
            foreach (var file in app.GetManifestResourceNames())
            {
                var folder = file.StartsWith("player-frame.", StringComparison.Ordinal) ? Path.Combine(Assets, "player") : Assets;
                Directory.CreateDirectory(folder);
                string path = Path.Combine(folder, file);
                if (File.Exists(path))
                    continue;
                string temp = path + "." + Guid.NewGuid();
                using (var input = app.GetManifestResourceStream(file)) using (
                    var output = File.Create(temp)) input.CopyTo(output);
                try
                {
                    File.Move(temp, path);
                }
                catch (IOException)
                {
                    if (!File.Exists(path))
                        throw;
                    File.Delete(temp);
                }
            }
            SetDllDirectory(Assets);
            AppDomain.CurrentDomain.AssemblyResolve += (s, e) =>
            {
                var name = new AssemblyName(e.Name).Name;
                return name == "NAudio" || name.StartsWith("Microsoft.Web.WebView2.")
                           ? Assembly.LoadFrom(Path.Combine(Assets, name + ".dll"))
                           : null;
            };
            if (File.Exists(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "ReevedEndpoint.exe")))
            {
                bool first;
                using (var instance = new System.Threading.Mutex(true, InstalledEndpoint.AppMutex, out first))
                {
                    if (first) Studio.Run();
                }
            }
            else Studio.Run();
        }
        catch (Exception e)
        {
            MessageBox.Show(e.GetBaseException().Message, "Reeved");
        }
    }
}
}
