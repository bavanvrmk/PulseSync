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
            room.join("127.0.0.1", Integer.parseInt(args[0]));
            if (!connected.await(5, TimeUnit.SECONDS))
                throw new AssertionError("Clock sync or authentication failed");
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
