using System;
using System.Diagnostics;
using System.IO;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using System.Windows.Forms;

static class UpdateWorker
{
    static int Main(string[] args)
    {
        int pid;
        if (args.Length != 4 || !int.TryParse(args[0],out pid)) return 2;
        string target = Path.GetFullPath(args[1]), package = Path.GetFullPath(args[2]);
        string folder = Path.GetDirectoryName(package), name = Path.GetFileName(package);
        if (!String.Equals(Path.GetDirectoryName(folder),Path.GetTempPath().TrimEnd(Path.DirectorySeparatorChar),StringComparison.OrdinalIgnoreCase) ||
            !Regex.IsMatch(Path.GetFileName(folder),"^Reeved-update-[a-f0-9]{32}$") ||
            !(name == "Reeved.exe" || name == "Reeved-Setup.msi") || !target.EndsWith(".exe",StringComparison.OrdinalIgnoreCase)) return 2;
        string stage = target + "." + Guid.NewGuid().ToString("N") + ".new", backup = stage + ".bak";
        bool exited = false, replaced = false;
        try
        {
            try
            {
                using (var parent = Process.GetProcessById(pid))
                {
                    if (!String.Equals(parent.MainModule.FileName,target,StringComparison.OrdinalIgnoreCase)) return 2;
                    if (!parent.WaitForExit(30000)) throw new IOException("Reeved is still running.");
                }
            }
            catch (ArgumentException) { } // Parent exited before the helper started.
            exited = true;
            using (var file = File.OpenRead(package))
            using (var sha = SHA256.Create())
            {
                if (!BitConverter.ToString(sha.ComputeHash(file)).Replace("-","").Equals(args[3],StringComparison.OrdinalIgnoreCase))
                    throw new IOException("Release checksum mismatch.");
                if (name == "Reeved-Setup.msi")
                {
                    using (var installer = Process.Start(new ProcessStartInfo(Path.Combine(Environment.SystemDirectory,"msiexec.exe"),
                        "/i \"" + package + "\" /norestart") { UseShellExecute=false }))
                    {
                        installer.WaitForExit();
                        if (installer.ExitCode != 0 && installer.ExitCode != 3010 && installer.ExitCode != 1602)
                            throw new IOException("Windows Installer returned " + installer.ExitCode);
                    }
                }
                else
                {
                    file.Position = 0;
                    using (var output = new FileStream(stage,FileMode.CreateNew)) file.CopyTo(output);
                    File.Replace(stage,target,backup);
                    replaced = true;
                }
            }
            Process.Start(new ProcessStartInfo(target) { WorkingDirectory=Path.GetDirectoryName(target) });
        }
        catch (Exception ex)
        {
            MessageBox.Show(ex.Message,"Reeved update");
            if (replaced && File.Exists(backup)) File.Replace(backup,target,null);
            if (exited && File.Exists(target)) Process.Start(target);
            return 1;
        }
        finally
        {
            try { File.Delete(stage); File.Delete(package); Directory.Delete(folder); }
            catch (IOException) {} catch (UnauthorizedAccessException) {}
        }
        if (replaced) File.Delete(backup);
        return 0;
    }
}
