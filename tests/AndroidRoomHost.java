package app.pulsesync.studio;
import java.nio.file.*;
import java.util.concurrent.*;
public class AndroidRoomHost {
    public static void main(String[] args) throws Exception {
        CountDownLatch done = new CountDownLatch(1);
        final Room[] owner = new Room[1];
        try (Room room = new Room(Room.privateKey("12345678ABCDEF01"), new Room.Events() {
            public void members(int n) {}
            public void notice(String msg) {}
            public void transport(boolean play, long t) {
                if (!play)
                    owner[0].video(true, "abcdefghijk 4 wait 1200 0 1");
            }
            public void video(String peer, String msg) {
                if (msg.equals("ready 4"))
                    done.countDown();
            }
        })) {
            owner[0] = room;
            Files.write(Paths.get(args[0]), Integer.toString(room.host()).getBytes());
            if (!done.await(12, TimeUnit.SECONDS))
                throw new AssertionError("Missing ready acknowledgment");
        }
    }
}
