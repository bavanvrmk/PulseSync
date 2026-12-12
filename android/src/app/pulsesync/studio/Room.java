package app.pulsesync.studio;
import java.io.*;
import java.net.*;
import java.nio.*;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.util.*;
import java.util.concurrent.*;
import javax.net.ssl.*;
import java.security.cert.X509Certificate;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

final class Room implements Closeable {
    interface Events {
        void members(int n);
        void transport(boolean play, long localDeadline);
        void notice(String s);
        void video(String peer, String msg);
    }
    static long now() {
        return System.nanoTime() / 1000000L;
    }
    static byte[] random(int n) {
        byte[] b = new byte[n];
        new SecureRandom().nextBytes(b);
        return b;
    }
    static String hex(byte[] b) {
        StringBuilder s = new StringBuilder();
        for (byte a : b) s.append(String.format(Locale.ROOT, "%02X", a));
        return s.toString();
    }
    static byte[] unhex(String s) {
        if (!s.matches("[0-9a-fA-F]{32}"))
            throw new IllegalArgumentException("Invalid reeve key");
        byte[] b = new byte[16];
        for (int i = 0; i < 16; i++) b[i] = (byte) Integer.parseInt(s.substring(2 * i, 2 * i + 2), 16);
        return b;
    }
    static byte[] privateKey(String code) throws Exception {
        return Arrays.copyOf(MessageDigest.getInstance("SHA-256").digest(code.trim()
                                     .replace("-", "")
                                     .toUpperCase(Locale.ROOT)
                                     .getBytes(StandardCharsets.US_ASCII)),
            16);
    }
    static void run(Runnable job) {
        Thread thread = new Thread(job);
        thread.setDaemon(true);
        thread.start();
    }
    static final class Wire implements Closeable {
        final SSLSocket socket;
        final byte[] key;
        final boolean host;
        final DataInputStream in;
        final OutputStream out;
        byte[] context = new byte[64];
        long sent, received;
        Wire(Socket s, byte[] k, boolean h, SSLContext tls) throws Exception {
            socket = (SSLSocket) tls.getSocketFactory().createSocket(s, "reeved.local", s.getPort(), true);
            socket.setUseClientMode(!h);
            socket.setEnabledProtocols(new String[]{"TLSv1.2"});
            key = k;
            host = h;
            s.setTcpNoDelay(true);
            socket.setSoTimeout(6000);
            in = new DataInputStream(socket.getInputStream());
            out = socket.getOutputStream();
        }
        void pair() throws Exception {
            socket.startHandshake();
            SSLSession tls = socket.getSession();
            byte[] cert = (host ? tls.getLocalCertificates() : tls.getPeerCertificates())[0].getEncoded();
            System.arraycopy(MessageDigest.getInstance("SHA-256").digest(cert), 0, context, 32, 32);
            byte[] local = random(16), other = new byte[16];
            if (host) {
                out.write(local);
                in.readFully(other);
            } else {
                in.readFully(other);
                out.write(local);
            }
            System.arraycopy(host ? local : other, 0, context, 0, 16);
            System.arraycopy(host ? other : local, 0, context, 16, 16);
            if (!host)
                send("1");
            if (!receive().equals("1"))
                throw new IOException("Invalid reeve code");
            if (host)
                send("1");
        }
        byte[] tag(byte[] data, long seq, boolean fromHost) throws GeneralSecurityException {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(key, "HmacSHA256"));
            mac.update(context);
            mac.update((byte) (fromHost ? 1 : 0));
            mac.update(ByteBuffer.allocate(8).order(ByteOrder.LITTLE_ENDIAN).putLong(seq).array());
            return mac.doFinal(data);
        }
        synchronized void send(String msg) throws Exception {
            byte[] text = msg.getBytes(StandardCharsets.US_ASCII);
            if (text.length > 120)
                throw new IOException("Frame too long");
            byte[] data = Arrays.copyOf(text, 128), frame = Arrays.copyOf(data, 160);
            System.arraycopy(tag(data, ++sent, host), 0, frame, 128, 32);
            out.write(frame);
        }
        String receive() throws Exception {
            byte[] data = new byte[128], sig = new byte[32];
            in.readFully(data);
            in.readFully(sig);
            if (!MessageDigest.isEqual(sig, tag(data, ++received, !host)))
                throw new IOException("Invalid reeve code");
            int n = 0;
            while (n < 128 && data[n] != 0) n++;
            return new String(data, 0, n, StandardCharsets.US_ASCII);
        }
        byte[] samples(int count) throws Exception {
            if (count < 1 || count > 48000)
                throw new IOException("Invalid audio block size");
            byte[] data = new byte[count * 2], sig = new byte[32];
            in.readFully(data);
            in.readFully(sig);
            if (!MessageDigest.isEqual(sig, tag(data, ++received, !host)))
                throw new IOException("Invalid audio signature");
            return data;
        }
        void safe(String msg) {
            try {
                send(msg);
            } catch (Exception e) {
                close();
            }
        }
        public void close() {
            try {
                socket.close();
            } catch (IOException ignored) {
            }
        }
    }
    private final byte[] key;
    private final Events event;
    private final Map<String, Wire> peers = new LinkedHashMap<>();
    private final Semaphore slots = new Semaphore(16);
    volatile boolean stopped;
    volatile long offset;
    volatile Wire upstream;
    ServerSocket server;
    int serial;
    Boolean last;
    Room(byte[] key, Events event) {
        this.key = key;
        this.event = event;
    }
    long clock() {
        return now() + offset;
    }
    private SSLContext serverTls;
    static SSLContext clientTls() throws GeneralSecurityException {
        // The invite HMAC binds both nonces and the remote certificate before application traffic.
        X509TrustManager peer = new X509TrustManager() {
            public X509Certificate[] getAcceptedIssuers() { return new X509Certificate[0]; }
            public void checkClientTrusted(X509Certificate[] chain, String auth) { throw new UnsupportedOperationException(); }
            public void checkServerTrusted(X509Certificate[] chain, String auth) throws java.security.cert.CertificateException {
                if (chain == null || chain.length == 0) throw new java.security.cert.CertificateException("Missing host identity");
            }
        };
        SSLContext tls = SSLContext.getInstance("TLS");
        tls.init(null, new TrustManager[]{peer}, null);
        return tls;
    }
    int host(SSLContext identity) throws IOException {
        serverTls = identity;
        server = new ServerSocket(0, 8);
        run(() -> {
            while (!stopped) {
                try {
                    Socket s = server.accept();
                    if (!slots.tryAcquire()) {
                        s.close();
                        continue;
                    }
                    String id = Integer.toString(++serial);
                    run(() -> serve(s, id));
                } catch (IOException ex) {
                    break;
                }
            }
        });
        return server.getLocalPort();
    }
    void counts() {
        int n = 1 + peers.size();
        for (Wire c : peers.values()) c.safe("N " + n);
        event.members(n);
    }
    void serve(Socket s, String id) {
        try (Socket accepted = s; Wire w = new Wire(accepted, key, true, serverTls)) {
            w.pair();
            while (!stopped) {
                String msg = w.receive();
                if (msg.startsWith("T ")) {
                    synchronized (this) {
                        if (stopped)
                            return;
                        w.send(msg + " " + now());
                        if (!peers.containsKey(id)) {
                            peers.put(id, w);
                            counts();
                            if (last != null)
                                w.send((last ? "P " : "S ") + (now() + 200));
                        }
                    }
                } else if (msg.equals("P") || msg.equals("S"))
                    command(msg.equals("P"));
                else if (msg.startsWith("V "))
                    event.video(id, msg.substring(2));
                else
                    throw new IOException();
            }
        } catch (Exception ignored) {
        } finally {
            slots.release();
            synchronized (this) {
                if (peers.remove(id) != null && !stopped) {
                    counts();
                    event.video(id, "device-left");
                    event.video(id, "leave");
                }
            }
        }
    }
    private String hostIp;
    private int hostPort;
    Wire connectSpeaker(int channel) throws Exception {
        Socket s = new Socket();
        try {
            s.connect(new InetSocketAddress(hostIp, hostPort), 4500);
            Wire wire = new Wire(s, key, false, clientTls());
            wire.pair();
            wire.send("A " + channel);
            if (!wire.receive().equals("A 1"))
                throw new IOException("This host does not support surround playback.");
            return wire;
        } catch (Exception e) {
            s.close();
            throw e;
        }
    }
    void join(String ip, int port) {
        hostIp = ip;
        hostPort = port;
        run(() -> {
            ScheduledExecutorService ping = Executors.newSingleThreadScheduledExecutor();
            try (Socket s = new Socket()) {
                s.connect(new InetSocketAddress(ip, port), 4500);
                try (Wire w = new Wire(s, key, false, clientTls())) {
                    w.pair();
                    synchronized (this) {
                        if (stopped)
                            return;
                        upstream = w;
                    }
                    boolean calibrated = false;
                    ping.scheduleAtFixedRate(() -> w.safe("T " + now()), 0, 1500, TimeUnit.MILLISECONDS);
                    while (!stopped) {
                        String msg = w.receive();
                        String[] p = msg.split(" ");
                        if (p[0].equals("T") && p.length == 3) {
                            offset = Long.parseLong(p[2]) - (now() + Long.parseLong(p[1])) / 2;
                            if (!calibrated) {
                                calibrated = true;
                                event.notice("Connected to reeve");
                            }
                        } else if (p[0].equals("N"))
                            event.members(Integer.parseInt(p[1]));
                        else if (p[0].equals("P") || p[0].equals("S"))
                            event.transport(p[0].equals("P"), Long.parseLong(p[1]) - offset);
                        else if (p[0].equals("B"))
                            event.video(null, msg.substring(2));
                    }
                }
            } catch (Exception ex) {
                if (!stopped)
                    event.notice("Disconnected · Check the reeve code and network.");
            } finally {
                ping.shutdownNow();
                upstream = null;
            }
        });
    }
    synchronized void command(boolean play) {
        if (stopped)
            return;
        if (server != null) {
            last = play;
            long at = now() + 200;
            for (Wire w : peers.values()) w.safe((play ? "P " : "S ") + at);
            event.transport(play, at);
        } else if (upstream != null)
            upstream.safe(play ? "P" : "S");
    }
    synchronized void video(boolean broadcast, String msg) {
        if (stopped || msg.length() > 115)
            return;
        if (broadcast && server != null) {
            for (Wire w : peers.values()) w.safe("B " + msg);
        } else if (!broadcast && upstream != null)
            upstream.safe("V " + msg);
    }
    public synchronized void close() {
        stopped = true;
        try {
            if (server != null)
                server.close();
        } catch (IOException ignored) {
        }
        if (upstream != null)
            upstream.close();
        for (Wire w : peers.values()) w.close();
    }
}
