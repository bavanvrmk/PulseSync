package app.pulsesync.studio;
import android.util.Base64;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.*;

final class Discovery implements Closeable {
    static final int PORT = 45816;
    static final String QUERY = "PULSESYNC/2 FIND";
    static final class Listing {
        String id, name, ip, access;
        int port;
        long seen;
    }
    final String id = UUID.randomUUID().toString().replace("-", "");
    final Map<String, Listing> rooms = new ConcurrentHashMap<>();
    final ScheduledExecutorService timer = Executors.newSingleThreadScheduledExecutor();
    final DatagramSocket scan;
    DatagramSocket server;
    Discovery() throws Exception {
        scan = new DatagramSocket();
        scan.setBroadcast(true);
        listen(scan, null);
        timer.scheduleWithFixedDelay(this::search, 0, 2500, TimeUnit.MILLISECONDS);
    }
    void listen(DatagramSocket socket, String advert) {
        Room.run(() -> {
            byte[] buf = new byte[350];
            while (!socket.isClosed()) {
                try {
                    DatagramPacket p = new DatagramPacket(buf, buf.length);
                    socket.receive(p);
                    String msg = new String(buf, 0, p.getLength(), StandardCharsets.US_ASCII);
                    if (advert != null) {
                        if (msg.equals(QUERY)) {
                            byte[] b = advert.getBytes(StandardCharsets.US_ASCII);
                            socket.send(new DatagramPacket(b, b.length, p.getAddress(), p.getPort()));
                        }
                        continue;
                    }
                    String[] f = msg.split(" ");
                    if (f.length != 5 || !f[0].equals("PULSESYNC/2") || !f[1].matches("[a-fA-F0-9]{32}")
                        || f[1].equals(id)
                        || !(f[3].equals("private") || f[3].matches("[0-9a-fA-F]{32}")))
                        continue;
                    Listing r = new Listing();
                    r.id = f[1];
                    r.port = Integer.parseInt(f[2]);
                    if (r.port < 1 || r.port > 65535)
                        continue;
                    r.ip = p.getAddress().getHostAddress();
                    r.access = f[3];
                    r.name = new String(Base64.decode(f[4], Base64.DEFAULT), StandardCharsets.UTF_8);
                    r.seen = Room.now();
                    if (rooms.size() < 128 || rooms.containsKey(r.id))
                        rooms.put(r.id, r);
                } catch (Exception ignored) {
                }
            }
        });
    }
    void search() {
        try {
            Set<InetAddress> targets = new HashSet<>();
            targets.add(InetAddress.getByName("255.255.255.255"));
            targets.add(InetAddress.getLoopbackAddress());
            for (NetworkInterface n : Collections.list(NetworkInterface.getNetworkInterfaces()))
                if (n.isUp())
                    for (InterfaceAddress a : n.getInterfaceAddresses())
                        if (a.getBroadcast() != null)
                            targets.add(a.getBroadcast());
            byte[] b = QUERY.getBytes(StandardCharsets.US_ASCII);
            for (InetAddress a : targets) try {
                    scan.send(new DatagramPacket(b, b.length, a, PORT));
                } catch (IOException ignored) {
                }
            for (Listing r : rooms.values())
                if (Room.now() - r.seen > 8500)
                    rooms.remove(r.id, r);
        } catch (Exception ignored) {
        }
    }
    void advertise(int port, String name, String access) throws IOException {
        stopHost();
        server = new DatagramSocket(null);
        server.setReuseAddress(true);
        server.bind(new InetSocketAddress(PORT));
        listen(server,
            "PULSESYNC/2 " + id + " " + port + " " + access + " "
                + Base64.encodeToString(name.getBytes(StandardCharsets.UTF_8), Base64.NO_WRAP));
    }
    void stopHost() {
        if (server != null) {
            server.close();
            server = null;
        }
    }
    public void close() {
        stopHost();
        scan.close();
        timer.shutdownNow();
    }
}
