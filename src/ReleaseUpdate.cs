using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Reflection;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Web.Script.Serialization;

[assembly: AssemblyVersion("5.4.2.0")]
namespace Reeved
{
sealed class ReleaseUpdate
{
    const string Api = "https://api.github.com/repos/bavanvrmk/PulseSync/releases/latest";
    const string Downloads = "https://github.com/bavanvrmk/PulseSync/releases/download/";
    string asset, tag, digest, url;
    long size;
    bool busy;
    readonly Action<string,string> notify;
    public ReleaseUpdate(Action<string,string> status) { notify = status; }

    static HttpWebResponse Open(string address)
    {
        ServicePointManager.SecurityProtocol |= SecurityProtocolType.Tls12;
        for (int i=0; i < 6; i++)
        {
            var uri = new Uri(address);
            if (uri.Scheme != "https" || !uri.IsDefaultPort || !(uri.Host == "api.github.com" ||
                uri.Host == "github.com" || uri.Host.EndsWith(".githubusercontent.com",StringComparison.Ordinal)))
                throw new IOException("Unexpected release download host.");
            var request = (HttpWebRequest)WebRequest.Create(uri);
            request.UserAgent = "Reeved-Updater";
            request.Timeout = request.ReadWriteTimeout = 30000;
            request.AllowAutoRedirect = false;
            var response = (HttpWebResponse)request.GetResponse();
            if (response.StatusCode == HttpStatusCode.OK) return response;
            using (response)
            {
                if ((int)response.StatusCode / 100 != 3) throw new IOException("Release request failed.");
                address = new Uri(uri,response.Headers["Location"]).AbsoluteUri;
            }
        }
        throw new IOException("Too many download redirects.");
    }
    string Check()
    {
        url = null;
        Dictionary<string,object> release;
        using (var response = Open(Api))
        using (var reader = new StreamReader(response.GetResponseStream()))
            release = new JavaScriptSerializer().Deserialize<Dictionary<string,object>>(reader.ReadToEnd());
        tag = Convert.ToString(release["tag_name"]);
        if (!Regex.IsMatch(tag, @"^v?\d{1,4}\.\d{1,4}\.\d{1,4}$") || (bool)release["draft"] || (bool)release["prerelease"])
            throw new IOException("Unsupported release version.");
        var installed = Assembly.GetExecutingAssembly().GetName().Version;
        if (new Version(tag.TrimStart('v')) <= new Version(installed.Major,installed.Minor,installed.Build))
            return "You’re up to date. Latest GitHub release: " + tag + ".";
        asset = File.Exists(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"ReevedEndpoint.exe")) ? "Reeved-Setup.msi" : "Reeved.exe";
        foreach (Dictionary<string,object> entry in (IEnumerable)release["assets"])
        {
            if ((string)entry["name"] != asset) continue;
            string address = Downloads + tag + "/" + asset;
            string hash = Convert.ToString(entry["digest"]);
            size = Convert.ToInt64(entry["size"]);
            if (address != (string)entry["browser_download_url"] || !Regex.IsMatch(hash,"^sha256:[a-fA-F0-9]{64}$") ||
                size < 1 || size > 536870912) throw new IOException("Release file could not be verified.");
            url = address;
            digest = hash.Substring(7);
            return tag + " is available. Installing disconnects this device and reopens Reeved.";
        }
        throw new IOException("The release has no " + asset + " yet.");
    }
    string Download()
    {
        string folder = Path.Combine(Path.GetTempPath(),"Reeved-update-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(folder);
        string path = Path.Combine(folder,asset);
        try
        {
            using (var response = Open(url))
            using (var input = response.GetResponseStream())
            using (var file = new FileStream(path,FileMode.CreateNew,FileAccess.ReadWrite,FileShare.None))
            using (var hash = SHA256.Create())
            {
                byte[] buffer = new byte[65536];
                int count;
                while ((count=input.Read(buffer,0,buffer.Length)) > 0)
                {
                    if (file.Length + count > size) throw new IOException("Unexpected download size.");
                    file.Write(buffer,0,count);
                }
                file.Position = 0;
                if (file.Length != size || !BitConverter.ToString(hash.ComputeHash(file)).Replace("-","").Equals(digest,StringComparison.OrdinalIgnoreCase))
                    throw new IOException("Release checksum mismatch.");
            }
            return path;
        }
        catch { File.Delete(path); Directory.Delete(folder); throw; }
    }
    public async void Run(bool install, Action close, Func<bool> alive)
    {
        if (busy) return;
        busy = true;
        try
        {
            if (!install || url == null)
            {
                notify("busy","Checking GitHub…");
                string message = await Task.Run((Func<string>)Check);
                notify(url == null ? "check" : "install",message);
                return;
            }
            notify("busy","Downloading and verifying " + tag + "…");
            string path = await Task.Run((Func<string>)Download);
            if (!alive()) { File.Delete(path); return; }
            var app = Process.GetCurrentProcess();
            string args = app.Id + " \"" + app.MainModule.FileName + "\" \"" + path + "\" " + digest;
            Process.Start(new ProcessStartInfo(Path.Combine(Bootstrap.Assets,"ReevedUpdate.exe"),args) { UseShellExecute=false });
            close();
        }
        catch (Exception ex) { url = null; notify("check","Update unavailable. " + ex.GetBaseException().Message); }
        finally { busy = false; }
    }
}
}
