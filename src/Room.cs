using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using System.Net.Security;
using System.Security.Authentication;
using System.Security.Cryptography.X509Certificates;
using System.Security.Cryptography;
using System.Text;
using System.Threading;

namespace Reeved
{
// The invite key authenticates a fresh connection and every ordered frame.
sealed class Wire : IDisposable
{
    readonly TcpClient tcp;
    readonly SslStream stream;
    readonly X509Certificate2 identity;
    readonly byte[] key;
    byte[] context;
    long sent, received;
    readonly bool host;
    public Wire(TcpClient client, byte[] secret, bool server, X509Certificate2 certificate = null)
    {
        tcp = client;
        key = secret;
        host = server;
        tcp.NoDelay = true;
        tcp.ReceiveTimeout = 6000;
        tcp.SendTimeout = 2000;
        identity = certificate;
        // The invite proof below authenticates the exact TLS certificate on both ends.
        stream = new SslStream(tcp.GetStream(), false, (sender, cert, chain, errors) => server || cert != null);
    }
    public static byte[] Random(int n)
    {
        var b = new byte[n];
        using (var rng = RandomNumberGenerator.Create()) rng.GetBytes(b);
        return b;
    }
    byte[] Read(int n)
    {
        var b = new byte[n];
        for (int i = 0; i < n;)
        {
            int k = stream.Read(b, i, n - i);
            if (k == 0)
                throw new EndOfStreamException();
            i += k;
        }
        return b;
    }
    public void Pair()
    {
        if (host)
            stream.AuthenticateAsServer(identity, false, SslProtocols.Tls12, false);
        else
            stream.AuthenticateAsClient("reeved.local", null, SslProtocols.Tls12, false);
        var nonce = Random(16);
        byte[] other;
        if (host)
        {
            stream.Write(nonce, 0, 16);
            other = Read(16);
        }
        else
        {
            other = Read(16);
            stream.Write(nonce, 0, 16);
        }
        using (var sha = SHA256.Create())
            context = (host ? nonce.Concat(other) : other.Concat(nonce))
                .Concat(sha.ComputeHash((host ? identity : stream.RemoteCertificate).GetRawCertData())).ToArray();
        if (!host)
            Send("1");
        if (Receive() != "1")
            throw new IOException("Pairing failed.");
        if (host)
            Send("1");
    }
    byte[] Tag(byte[] data, long index, bool fromHost)
    {
        byte[] input = new byte[context.Length + 9 + data.Length];
        Array.Copy(context, input, context.Length);
        input[context.Length] = (byte)(fromHost ? 1 : 0);
        Array.Copy(BitConverter.GetBytes(index), 0, input, context.Length + 1, 8);
        Buffer.BlockCopy(data, 0, input, context.Length + 9, data.Length);
        using (var mac = new HMACSHA256(key)) return mac.ComputeHash(input);
    }
    public void Send(string message)
    {
        var bytes = Encoding.ASCII.GetBytes(message);
        if (bytes.Length > 120)
            throw new IOException();
        lock (stream)
        {
            var data = new byte[128];
            Array.Copy(bytes, data, bytes.Length);
            var frame = data.Concat(Tag(data, ++sent, host)).ToArray();
            stream.Write(frame, 0, frame.Length);
        }
    }
    public string Receive()
    {
        var data = Read(128);
        var sig = Read(32);
        var tag = Tag(data, ++received, !host);
        int mismatch = 0;
        for (int i = 0; i < tag.Length; i++)
            mismatch |= tag[i] ^ sig[i];
        if (mismatch != 0)
            throw new IOException("Invalid invite or message.");
        return Encoding.ASCII.GetString(data).TrimEnd('\0');
    }
    // Same two authenticated frames and sequence numbers as before. Hand the
    // complete block to TLS at once, so the receiver needn't wait for a tiny
    // separate signature record before it can schedule the samples.
    public void SendAudio(int epoch, long due, byte[] pcm)
    {
        if (pcm.Length < 2 || pcm.Length > 96000 || (pcm.Length & 1) != 0)
            throw new IOException("Invalid audio block size");
        var header = new byte[128];
        string line = "D " + epoch + " " + due + " " + pcm.Length / 2;
        Encoding.ASCII.GetBytes(line, 0, line.Length, header, 0);
        var packet = new byte[192 + pcm.Length];
        lock (stream)
        {
            Buffer.BlockCopy(header, 0, packet, 0, 128);
            Buffer.BlockCopy(Tag(header, ++sent, host), 0, packet, 128, 32);
            Buffer.BlockCopy(pcm, 0, packet, 160, pcm.Length);
            Buffer.BlockCopy(Tag(pcm, ++sent, host), 0, packet, 160 + pcm.Length, 32);
            stream.Write(packet, 0, packet.Length);
        }
    }
    public byte[] ReceiveSamples(int count)
    {
        if (count < 1 || count > 48000)
            throw new IOException("Invalid audio block size");
        var data = Read(count * 2);
        var signature = Read(32);
        var expected = Tag(data, ++received, !host);
        int difference = 0;
        for (int i = 0; i < 32; i++)
            difference |= signature[i] ^ expected[i];
        if (difference != 0)
            throw new IOException("Invalid audio signature");
        return data;
    }
    public void Dispose()
    {
        tcp.Close();
        stream.Dispose();
    }
}
sealed class Room : IDisposable
{
    public static long Now
    {
        get {
            return (long)(Stopwatch.GetTimestamp() * (1000.0 / Stopwatch.Frequency));
        }
    }
    readonly object gate = new object();
    readonly List<Wire> clients = new List<Wire>();
    readonly byte[] key;
    X509Certificate2 identity;
    TcpListener listener;
    Wire upstream;
    volatile bool stopped;
    int pending;
    long offset, pingSent;
    bool? last;
    int peerSerial;
    public long Clock
    {
        get {
            return Now + Interlocked.Read(ref offset);
        }
    }
    public int Port
    {
        get {
            return ((IPEndPoint)listener.LocalEndpoint).Port;
        }
    }
    string hostAddress;
    int hostPort;
    public event Action<Wire, int> SpeakerStream;
    public Wire ConnectSpeaker(int channel)
    {
        var tcp = new TcpClient();
        try
        {
            var conn = tcp.BeginConnect(Hosting ? "127.0.0.1" : hostAddress, Hosting ? Port : hostPort,
                                        null, null);
            using (var wait = conn.AsyncWaitHandle) if (!wait.WaitOne(4500)) throw new IOException(
                "Speaker connection timed out.");
            tcp.EndConnect(conn);
            var wire = new Wire(tcp, key, false);
            wire.Pair();
            wire.Send("A " + channel);
            if (wire.Receive() != "A 1")
                throw new IOException("This host does not support surround playback.");
            return wire;
        }
        catch
        {
            tcp.Close();
            throw;
        }
    }
    public event Action<string, string> VideoRequest;
    public event Action<string> VideoState;
    public void RequestVideo(string message)
    {
        lock (gate)
        {
            if (!stopped && upstream != null)
                SafeSend(upstream, "V " + message);
        }
    }
    public void PublishVideo(string message)
    {
        lock (gate)
        {
            if (!stopped && Hosting)
                foreach (var c in clients)
                    SafeSend(c, "B " + message);
        }
    }
    public event Action<bool, long> Transport;
    public event Action<string> Notice;
    public event Action<int> Members;
    public string Invite { get; private set; }
    public bool Hosting
    {
        get {
            return listener != null;
        }
    }
    public Room(byte[] secret)
    {
        key = secret;
    }
    static void Run(Action fn)
    {
        new Thread(() => fn()) { IsBackground = true }.Start();
    }
    void Status(string text)
    {
        if (!stopped && Notice != null)
            Notice(text);
    }
    void Count(int n)
    {
        if (!stopped && Members != null)
            Members(n);
    }
    void Apply(bool play, long at)
    {
        if (!stopped && Transport != null)
            Transport(play, at);
    }
    public void Host(string address)
    {
#if NET
        using (var rsa = RSA.Create(2048))
#else
        using (var rsa = new RSACng(2048))
#endif
        {
            var request = new CertificateRequest("CN=reeved.local", rsa, HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1);
            using (var generated = request.CreateSelfSigned(DateTimeOffset.UtcNow.AddDays(-1), DateTimeOffset.UtcNow.AddYears(1)))
#if NET
                identity = X509CertificateLoader.LoadPkcs12(generated.Export(X509ContentType.Pfx), null);
#else
                identity = new X509Certificate2(generated.Export(X509ContentType.Pfx));
#endif
        }
        listener = new TcpListener(IPAddress.Any, 0);
        listener.Start(8);
        Invite = address + ":" + ((IPEndPoint)listener.LocalEndpoint).Port + "/" +
                 BitConverter.ToString(key).Replace("-", "");
        Run(() =>
            {
                try
                {
                    while (!stopped)
                    {
                        var tcp = listener.AcceptTcpClient();
                        if (Interlocked.Increment(ref pending) > 16)
                        {
                            Interlocked.Decrement(ref pending);
                            tcp.Close();
                            continue;
                        }
                        Run(() => Serve(tcp));
                    }
                }
                catch (SocketException)
                {
                }
                catch (ObjectDisposedException)
                {
                }
            });
    }
    static void SafeSend(Wire peer, string msg)
    {
        try
        {
            peer.Send(msg);
        }
        catch (IOException)
        {
            peer.Dispose();
        }
        catch (ObjectDisposedException)
        {
        }
    }
    void BroadcastCount()
    {
        int n = clients.Count + 1;
        foreach (var c in clients)
            SafeSend(c, "N " + n);
        Count(n);
    }
    void Serve(TcpClient tcp)
    {
        string id = Interlocked.Increment(ref peerSerial).ToString();
        X509Certificate2 certificate;
        lock (gate)
        {
            if (stopped)
            {
                tcp.Close();
                Interlocked.Decrement(ref pending);
                return;
            }
            certificate = new X509Certificate2(identity);
        }
        using (certificate)
        using (var peer = new Wire(tcp, key, true, certificate))
        {
            try
            {
                peer.Pair();
                if (stopped)
                    return;
                bool synced = false;
                while (!stopped)
                {
                    string msg = peer.Receive();
                    int channel;
                    if (!synced && msg.StartsWith("A ") && int.TryParse(msg.Substring(2), out channel) &&
                        channel >= 0 && channel < 6 && SpeakerStream != null)
                    {
                        peer.Send("A 1");
                        SpeakerStream(peer, channel);
                        return;
                    }
                    if (msg.StartsWith("T "))
                    {
                        lock (gate)
                        {
                            peer.Send(msg + " " + Now);
                            if (!synced)
                            {
                                if (stopped)
                                    return;
                                clients.Add(peer);
                                BroadcastCount();
                            }
                            if (!synced && last.HasValue)
                                peer.Send((last.Value ? "P " : "S ") + (Now + 200));
                            synced = true;
                        }
                    }
                    else if (msg == "P" || msg == "S")
                        Command(msg == "P");
                    else if (synced && msg.StartsWith("V ") && VideoRequest != null)
                        VideoRequest(id, msg.Substring(2));
                    else
                        throw new IOException();
                }
            }
            catch (IOException)
            {
            }
            catch (SocketException)
            {
            }
            catch (AuthenticationException)
            {
            }
            catch (ObjectDisposedException)
            {
            }
            finally
            {
                lock (gate)
                {
                    if (clients.Remove(peer))
                    {
                        BroadcastCount();
                        if (!stopped && VideoRequest != null)
                        {
                            VideoRequest(id, "device-left");
                            VideoRequest(id, "leave");
                        }
                    }
                }
                Interlocked.Decrement(ref pending);
            }
        }
    }
    public void Join(string address, int port)
    {
        hostAddress = address;
        hostPort = port;
        Run(() =>
            {
                using (var tcp = new TcpClient())
                {
                    try
                    {
                        var conn = tcp.BeginConnect(address, port, null, null);
                        using (var signal = conn.AsyncWaitHandle) if (
                            !signal.WaitOne(4500)) throw new IOException("Host did not respond.");
                        tcp.EndConnect(conn);
                        using (var peer = new Wire(tcp, key, false))
                        {
                            peer.Pair();
                            lock (gate)
                            {
                                if (stopped)
                                    return;
                                upstream = peer;
                            }
                            bool calibrated = false;
                            using (var ping = new Timer(
                                       _ =>
                                       {
                                           var stamp = Now;
                                           Interlocked.Exchange(ref pingSent, stamp);
                                           SafeSend(peer, "T " + stamp);
                                       },
                                       null, 0, 1500))
                            {
                                while (!stopped)
                                {
                                    var p = peer.Receive().Split(' ');
                                    long t;
                                    if (p[0] == "T" && p.Length == 3 && long.TryParse(p[1], out t) &&
                                        t == Interlocked.Read(ref pingSent))
                                    {
                                        Interlocked.Exchange(ref offset,
                                                             long.Parse(p[2]) - (Now + t) / 2);
                                        if (!calibrated)
                                        {
                                            calibrated = true;
                                            Status("Connected to reeve");
                                        }
                                    }
                                    else if (p[0] == "B" && VideoState != null)
                                        VideoState(string.Join(" ", p.Skip(1)));
                                    else if (p[0] == "N")
                                        Count(int.Parse(p[1]));
                                    else if ((p[0] == "P" || p[0] == "S") && long.TryParse(p[1], out t))
                                        Apply(p[0] == "P", t - offset);
                                }
                            }
                        }
                    }
                    catch (Exception ex)
                    {
                        Status("Disconnected · " + ex.Message);
                    }
                    finally
                    {
                        lock (gate) upstream = null;
                        Count(1);
                    }
                }
            });
    }
    public void Command(bool play)
    {
        lock (gate)
        {
            if (stopped)
                return;
            if (listener != null)
            {
                last = play;
                long at = Now + 200;
                foreach (var c in clients)
                    SafeSend(c, (play ? "P " : "S ") + at);
                Apply(play, at);
            }
            else if (upstream != null)
                SafeSend(upstream, play ? "P" : "S");
            else
                Status("No host connection");
        }
    }
    public void Dispose()
    {
        stopped = true;
        if (listener != null)
            listener.Stop();
        lock (gate)
        {
            if (identity != null) { identity.Dispose(); identity = null; }
            foreach (var c in clients)
                c.Dispose();
            if (upstream != null)
                upstream.Dispose();
        }
    }
}
}
