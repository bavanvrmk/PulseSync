package app.pulsesync.studio;
import android.app.*;
import android.content.Intent;
import android.os.IBinder;

public final class SessionService extends Service {
    private static final String CHANNEL = "active_session";
    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        NotificationManager notifications = getSystemService(NotificationManager.class);
        notifications.createNotificationChannel(
            new NotificationChannel(CHANNEL, "Active sessions", NotificationManager.IMPORTANCE_LOW));
        Intent open = new Intent(this, Main.class)
                          .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent returnToRoom = PendingIntent.getActivity(
            this, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        String label = intent == null ? null : intent.getStringExtra("label");
        Notification notification =
            new Notification.Builder(this, CHANNEL)
                .setSmallIcon(android.R.drawable.ic_media_play)
                .setContentTitle("PulseSync session")
                .setContentText(label == null ? "Connected on your local network" : label)
                .setContentIntent(returnToRoom)
                .setOnlyAlertOnce(true)
                .setOngoing(true)
                .build();
        startForeground(1, notification);
        return START_NOT_STICKY;
    }
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
