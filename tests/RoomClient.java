package app.pulsesync.studio;
import java.util.concurrent.*;
public class RoomClient {
    public static void main(String[] args) throws Exception {
        CountDownLatch connected = new CountDownLatch(1), played = new CountDownLatch(1),
                       video = new CountDownLatch(1);
        try (Room room = new Room(Room.privateKey("12345678abcdef01"), new Room.Events() {
            public void members(int n) {}
            public void notice(String msg) {
                if (msg.startsWith("Connected"))
                    connected.countDown();
            }
            public void transport(boolean p, long t) {
                if (p && Math.abs(t - Room.now() - 200) < 100)
                    played.countDown();
            }
            public void video(String peer, String s) {
                if (peer == null && s.equals("abcdefghijk 1 pause 0 0 1"))
                    video.countDown();
            }
        })) {
            int port = Integer.parseInt(args[0]);
            try (java.net.Socket socket = new java.net.Socket("127.0.0.1", port);
                 Room.Wire wrong = new Room.Wire(socket, Room.random(16), false, Room.clientTls())) {
                try {
                    wrong.pair();
                    throw new AssertionError("Different invite accepted");
                } catch (java.io.IOException expected) {
                    // TLS alone must never admit a peer without the matching invite proof.
                }
            }
            room.join("127.0.0.1", port);
            if (!connected.await(5, TimeUnit.SECONDS))
                throw new AssertionError("Clock sync or authentication failed");
            try (Room.Wire speaker = room.connectSpeaker(2)) {
                if (!"TLSv1.2".equals(speaker.socket.getSession().getProtocol()))
                    throw new AssertionError("Speaker connection requires TLS");
                java.security.interfaces.RSAPublicKey identity = (java.security.interfaces.RSAPublicKey)
                    speaker.socket.getSession().getPeerCertificates()[0].getPublicKey();
                if (identity.getModulus().bitLength() < 2048)
                    throw new AssertionError("Windows TLS host identity must use RSA-2048 or stronger");
                for (int block = 0; block < 200; block++) {
                    String[] header = speaker.receive().split(" ");
                    long lead = Long.parseLong(header[2]) - room.clock();
                    byte[] samples = speaker.samples(Integer.parseInt(header[3]));
                    if (!"D".equals(header[0]) || samples.length != 960 || lead < 400 || lead > 1200)
                        throw new AssertionError("Speaker packet or deadline changed");
                    for (int i = 0; i < samples.length; i++)
                        if (samples[i] != (byte)(i % 251)) throw new AssertionError("PCM mismatch");
                }
            }
            room.command(true);
            room.video(false, "watch");
            if (!played.await(3, TimeUnit.SECONDS) || !video.await(3, TimeUnit.SECONDS))
                throw new AssertionError("Transport or video frame lost");
            room.video(false, "leave");
            System.out.println("Android Java client and Windows host exchanged authenticated transport, "
                               + "clock and video frames");
        }
    }
}
