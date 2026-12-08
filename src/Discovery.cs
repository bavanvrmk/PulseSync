using System;
using System.Collections.Generic;
using System.Linq;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;

namespace PulseSync
{
sealed class Listing
{
    public string id, address, name, access;
    public int port;
    public long seen;
}
sealed class Discovery : IDisposable
{
    const int Port = 45816;
    const string Query = "PULSESYNC/2 FIND";
    readonly UdpClient scan = new UdpClient(0);
    readonly Dictionary<string, Listing> found = new Dictionary<string, Listing>();
    readonly Timer timer;
    readonly object gate = new object();
    UdpClient server;
    public string LocalId = Guid.NewGuid().ToString("N");
    public Discovery()
    {
        scan.EnableBroadcast = true;
        Listen(scan, false, null);
        timer = new Timer(
            _ => Search(), null, 0, 2500);
    }
    public static string KeyText(byte[] key)
    {
        return BitConverter.ToString(key).Replace("-", "");
    }
    public static byte[] ParseKey(string text)
    {
        return Enumerable.Range(0, 16)
            .Select(i => Convert.ToByte(text.Substring(i * 2, 2), 16))
            .ToArray();
    }
    public static byte[] PrivateKey(string code)
    {
        using (var sha = SHA256.Create()) return sha
            .ComputeHash(Encoding.ASCII.GetBytes(code.Replace("-", "").Trim().ToUpperInvariant()))
            .Take(16)
            .ToArray();
    }
    public void Advertise(int port, string name, string access)
    {
        StopHosting();
        var socket = new UdpClient();
        socket.Client.SetSocketOption(SocketOptionLevel.Socket, SocketOptionName.ReuseAddress, true);
        try
        {
            socket.Client.Bind(new IPEndPoint(IPAddress.Any, Port));
        }
        catch
        {
            socket.Close();
            throw;
        }
        server = socket;
        Listen(socket, true,
               "PULSESYNC/2 " + LocalId + " " + port + " " + access + " " +
                   Convert.ToBase64String(Encoding.UTF8.GetBytes(name)));
    }
    void Listen(UdpClient socket, bool host, string advert)
    {
        new Thread(() =>
                   {
                       while (true)
                       {
                           try
                           {
                               var ep = new IPEndPoint(IPAddress.Any, 0);
                               var bytes = socket.Receive(ref ep);
                               if (bytes.Length > 300)
                                   continue;
                               string msg = Encoding.ASCII.GetString(bytes);
                               if (host)
                               {
                                   if (msg == Query)
                                   {
                                       var b = Encoding.ASCII.GetBytes(advert);
                                       socket.Send(b, b.Length, ep);
                                   }
                                   continue;
                               }
                               var p = msg.Split(' ');
                               int port;
                               if (p.Length != 5 || p[0] != "PULSESYNC/2" || p[1] == LocalId ||
                                   !Regex.IsMatch(p[1], "^[a-fA-F0-9]{32}$") ||
                                   !int.TryParse(p[2], out port) || port < 1 || port > 65535 ||
                                   !(p[3] == "private" || Regex.IsMatch(p[3], "^[A-Fa-f0-9]{32}$")))
                                   continue;
                               string name = Encoding.UTF8.GetString(Convert.FromBase64String(p[4]));
                               lock (gate)
                               {
                                   if (found.Count < 128 || found.ContainsKey(p[1]))
                                       found[p[1]] =
                                           new Listing { id = p[1],     address = ep.Address.ToString(),
                                                         name = name,   port = port,
                                                         access = p[3], seen = Room.Now };
                               }
                           }
                           catch (ObjectDisposedException)
                           {
                               break;
                           }
                           catch (SocketException ex)
                           {
                               if (socket.Client == null ||
                                   ex.SocketErrorCode == SocketError.Interrupted ||
                                   ex.SocketErrorCode == SocketError.OperationAborted)
                                   break;
                           }
                           catch (FormatException)
                           {
                           }
                       }
                   }) { IsBackground = true }
            .Start();
    }
    public void Search()
    {
        try
        {
            var targets = new HashSet<string> { "255.255.255.255", "127.0.0.1" };
            foreach (var n in NetworkInterface.GetAllNetworkInterfaces().Where(
                         n => n.OperationalStatus == OperationalStatus.Up))
                foreach (var a in n.GetIPProperties().UnicastAddresses.Where(
                             a => a.Address.AddressFamily == AddressFamily.InterNetwork &&
                                  a.IPv4Mask != null))
                {
                    var ip = a.Address.GetAddressBytes();
                    var mask = a.IPv4Mask.GetAddressBytes();
                    for (int i = 0; i < 4; i++)
                        ip[i] |= (byte)~mask[i];
                    targets.Add(new IPAddress(ip).ToString());
                }
            var b = Encoding.ASCII.GetBytes(Query);
            foreach (var t in targets)
                try
                {
                    scan.Send(b, b.Length, new IPEndPoint(IPAddress.Parse(t), Port));
                }
                catch (SocketException)
                {
                }
        }
        catch (ObjectDisposedException)
        {
        }
        catch (NetworkInformationException)
        {
        }
    }
    public void Forget(string id)
    {
        lock (gate) found.Remove(id);
    }
    public Listing[] List()
    {
        lock (gate)
        {
            foreach (var id in found.Where(x => Room.Now - x.Value.seen > 8500)
                         .Select(x => x.Key)
                         .ToArray())
                found.Remove(id);
            return found.Values.OrderBy(x => x.name).ToArray();
        }
    }
    public void StopHosting()
    {
        if (server != null)
        {
            server.Close();
            server = null;
        }
    }
    public void Dispose()
    {
        timer.Dispose();
        StopHosting();
        scan.Close();
    }
}
}
