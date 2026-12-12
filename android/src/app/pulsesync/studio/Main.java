package app.pulsesync.studio;
import android.app.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.media.MediaMetadata;
import android.media.session.*;
import android.net.Uri;
import android.net.wifi.WifiManager;
import android.os.*;
import android.provider.Settings;
import android.view.*;
import android.webkit.*;
import java.io.*;
import java.util.*;
import java.util.concurrent.*;
import org.json.*;

public final class Main extends Activity {
    static final String ORIGIN = "https://app.pulsesync.studio";
    final Handler ui = new Handler(Looper.getMainLooper());
    final ExecutorService sender = Executors.newSingleThreadExecutor();
    final Map<MediaSession.Token, String> ids = new HashMap<>();
    final Map<String, MediaController> controllers = new LinkedHashMap<>();
    final Set<String> excluded = new HashSet<>();
    Discovery discovery;
    Room room;
    String joinedId;
    SurroundSpeaker speaker;
    String speakerStatus = "Off";
    int speakerChannel = -1, speakerTrim = 0, speakerVersion;
    WifiManager.MulticastLock wifi;
    WebView view;
    final ReleaseUpdate updates = new ReleaseUpdate(this);
    WebMessagePort port;
    AlertDialog inviteDialog;
    android.media.audiofx.Visualizer outputLevels;
    long retryLevels;
    final Runnable releaseLevels = () -> {
        if (outputLevels != null) { outputLevels.release(); outputLevels = null; }
    };
    Object outputPeak() {
        ui.removeCallbacks(releaseLevels);
        ui.postDelayed(releaseLevels, 1000);
        try {
            if (outputLevels == null) {
                if (Room.now() < retryLevels) return JSONObject.NULL;
                outputLevels = new android.media.audiofx.Visualizer(0);
                if (outputLevels.setMeasurementMode(1) != 0 || outputLevels.setEnabled(true) != 0)
                    throw new IllegalStateException("Output meter unavailable");
            }
            android.media.audiofx.Visualizer.MeasurementPeakRms m = new android.media.audiofx.Visualizer.MeasurementPeakRms();
            if (outputLevels.getMeasurementPeakRms(m) == 0) return Math.pow(10, m.mPeak / 2000.0);
        } catch (RuntimeException unavailable) {
            releaseLevels.run(); retryLevels = Room.now() + 5000;
        }
        return JSONObject.NULL;
    }
    boolean ready, allowed, dead, foreground;
    Boolean requested;
    int members = 1, seq;
    String scope = UUID.randomUUID().toString(), role = "local", name = "This device", code = "",
           note = "";
    JSONArray sources = new JSONArray();
    static JSONObject obj(Object... fields) {
        JSONObject o = new JSONObject();
        try {
            for (int i = 0; i < fields.length; i += 2) o.put((String) fields[i], fields[i + 1]);
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
        return o;
    }
    @Override
    public void onCreate(Bundle saved) {
        super.onCreate(saved);
        view = new WebView(this);
        android.widget.FrameLayout frame = new android.widget.FrameLayout(this);
        frame.setBackgroundColor(Color.rgb(42, 39, 36));
        frame.addView(view);
        setContentView(frame);
        frame.setOnApplyWindowInsetsListener((v, in) -> {
            v.setPadding(in.getSystemWindowInsetLeft(), in.getSystemWindowInsetTop(),
                in.getSystemWindowInsetRight(), in.getSystemWindowInsetBottom());
            return in;
        });
        view.setBackgroundColor(Color.rgb(238, 236, 231));
        view.getSettings().setSupportZoom(false);
        view.getSettings().setBuiltInZoomControls(false);
        view.getSettings().setDisplayZoomControls(false);
        view.getSettings().setJavaScriptEnabled(true);
        view.getSettings().setDomStorageEnabled(true);
        view.getSettings().setAllowFileAccess(false);
        view.getSettings().setAllowContentAccess(false);
        view.getSettings().setMediaPlaybackRequiresUserGesture(false);
        view.setWebChromeClient(new WebChromeClient());
        view.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView w, WebResourceRequest r) {
                return r.isForMainFrame() && !r.getUrl().toString().equals(ORIGIN + "/index.html");
            }
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView w, WebResourceRequest req) {
                Uri u = req.getUrl();
                boolean playerHost = "player.pulsesync.studio".equals(u.getHost());
                if (!playerHost && !"app.pulsesync.studio".equals(u.getHost()))
                    return null;
                String path = u.getPath();
                if (!"https".equals(u.getScheme()) || u.getPort() != -1 || path == null
                    || (playerHost ? !path.matches("/player-frame\\.(html|js)") : !path.matches("/(index\\.html|app\\.css|app\\.js|workspace\\.js|coord\\.js|"
                                     + "player-proxy\\.js|placement\\.js|geometry\\.js|qrcode\\.js|meters\\.js|surround\\.js|video\\.js)")))
                    return new WebResourceResponse("text/plain", "utf-8", null);
                try {
                    return new WebResourceResponse(path.endsWith(".js") ? "application/javascript"
                            : path.endsWith(".css")                     ? "text/css"
                                                                        : "text/html",
                        "utf-8", getAssets().open(path.substring(1)));
                } catch (IOException e) {
                    return new WebResourceResponse("text/plain", "utf-8", null);
                }
            }
            @Override
            public void onPageFinished(WebView w, String url) {
                if (!url.equals(ORIGIN + "/index.html"))
                    return;
                if (port != null)
                    port.close();
                WebMessagePort[] ports = w.createWebMessageChannel();
                port = ports[0];
                port.setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
                    @Override
                    public void onMessage(WebMessagePort p, WebMessage m) {
                        try {
                            handle(new JSONObject(m.getData()));
                        } catch (Exception e) {
                            note = e.getMessage();
                            state();
                        }
                    }
                });
                w.postWebMessage(
                    new WebMessage("Reeved", new WebMessagePort[] {ports[1]}), Uri.parse(ORIGIN));
            }
        });
        try {
            WifiManager wm = (WifiManager) getApplicationContext().getSystemService(WIFI_SERVICE);
            wifi = wm.createMulticastLock("Reeved discovery");
            wifi.acquire();
            discovery = new Discovery();
        } catch (Exception e) {
            note = "LAN discovery unavailable: " + e.getMessage();
        }
        view.loadUrl(ORIGIN + "/index.html");
        ui.post(tick);
    }
    final Runnable tick = new Runnable() {
        public void run() {
            if (dead)
                return;
            if (foreground) {
                refreshMedia();
                state();
            }
            ui.postDelayed(this, 1200);
        }
    };
    void refreshMedia() {
        MediaSessionManager mgr = (MediaSessionManager) getSystemService(MEDIA_SESSION_SERVICE);
        JSONArray list = new JSONArray();
        controllers.clear();
        try {
            List<MediaController> active =
                mgr.getActiveSessions(new ComponentName(this, MediaAccess.class));
            allowed = true;
            Set<MediaSession.Token> found = new HashSet<>();
            for (MediaController c : active) {
                String pkg = c.getPackageName();
                if (pkg.equals(getPackageName()))
                    continue;
                MediaSession.Token token = c.getSessionToken();
                found.add(token);
                String id = ids.get(token);
                if (id == null) {
                    id = UUID.randomUUID().toString();
                    ids.put(token, id);
                }
                controllers.put(id, c);
                String app = pkg;
                try {
                    PackageManager pm = getPackageManager();
                    app = pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0)).toString();
                } catch (Exception ignored) {
                }
                MediaMetadata md = c.getMetadata();
                String title = md == null ? null : md.getString(MediaMetadata.METADATA_KEY_TITLE);
                list.put(obj("id", id, "name", app, "title", title == null ? app : title, "status",
                    playing(c) ? "Playing" : "Paused", "selected", !excluded.contains(id)));
            }
            ids.keySet().retainAll(found);
            excluded.retainAll(controllers.keySet());
        } catch (SecurityException ex) {
            allowed = false;
        }
        sources = list;
    }
    boolean playing(MediaController c) {
        PlaybackState s = c.getPlaybackState();
        return s != null && s.getState() == PlaybackState.STATE_PLAYING;
    }
    void emit(JSONObject o) {
        if (ready && port != null && !dead)
            port.postMessage(new WebMessage(o.toString()));
    }
    void state() {
        if (!ready || dead)
            return;
        JSONArray rooms = new JSONArray();
        if (discovery != null)
            for (Discovery.Listing l : discovery.rooms.values())
                rooms.put(obj("id", l.id, "name", l.name, "locked", l.access.equals("private")));
        boolean play = false;
        for (Map.Entry<String, MediaController> e : controllers.entrySet())
            if (!excluded.contains(e.getKey()) && playing(e.getValue()))
                play = true;
        emit(obj("type", "state", "scope", scope, "role", role, "label", name, "privateHost", !code.isEmpty(), "note",
            note, "count", members, "platform", "Android", "systemDark", (getResources().getConfiguration().uiMode & android.content.res.Configuration.UI_MODE_NIGHT_MASK) == android.content.res.Configuration.UI_MODE_NIGHT_YES, "surround",
            obj("channel", speakerChannel, "status", speakerStatus, "rendered",
                speaker == null ? 0 : speaker.audio.rendered, "late", speaker == null ? 0 : speaker.audio.late,
                "underruns", speaker == null ? 0 : speaker.underruns,
                "bufferMs", speaker == null ? 0 : speaker.bufferMs),
            "permission", allowed, "clock", room == null ? Room.now() : room.clock(), "playing",
            role.equals("local") || requested == null ? play : requested, "rooms", rooms, "sources",
            sources));
    }
    void keepConnected() {
        startForegroundService(new Intent(this, SessionService.class).putExtra("label", name));
        if (Build.VERSION.SDK_INT >= 33
            && checkSelfPermission("android.permission.POST_NOTIFICATIONS")
                != PackageManager.PERMISSION_GRANTED
            && !getPreferences(MODE_PRIVATE).getBoolean("offeredNotifications", false)) {
            getPreferences(MODE_PRIVATE).edit().putBoolean("offeredNotifications", true).apply();
            requestPermissions(new String[] {"android.permission.POST_NOTIFICATIONS"}, 1);
        }
    }
    void stopSpeaker() {
        speakerVersion++;
        if (speaker != null) {
            speaker.close();
            speaker = null;
        }
        speakerChannel = -1;
        speakerStatus = "Off";
    }
    void listen(int channel) {
        stopSpeaker();
        if (channel < 0) {
            state();
            return;
        }
        if (room == null || !role.equals("guest") || channel >= 6)
            throw new IllegalStateException("Join a Windows host first.");
        final int version = speakerVersion;
        speakerChannel = channel;
        speakerStatus = "Connecting";
        state();
        speaker = new SurroundSpeaker(room, channel, speakerTrim, msg -> ui.post(() -> {
            if (version != speakerVersion || dead)
                return;
            speakerStatus = msg;
            if (msg.startsWith("Disconnected"))
                speakerChannel = -1;
            state();
        }));
    }
    void leave() {
        if (inviteDialog != null) inviteDialog.dismiss();
        if (joinedId != null && discovery != null) {
            discovery.rooms.remove(joinedId);
            joinedId = null;
        }
        stopSpeaker();
        stopService(new Intent(this, SessionService.class));
        seq++;
        Room old = room;
        room = null;
        if (discovery != null)
            discovery.stopHost();
        if (old != null)
            sender.execute(old::close);
        role = "local";
        name = "This device";
        scope = UUID.randomUUID().toString();
        requested = null;
        code = "";
        note = "";
        members = 1;
    }
    Room bind(byte[] key) {
        leave();
        final String generation = scope;
        return room = new Room(key, new Room.Events() {
            void dispatch(Runnable f) {
                ui.post(() -> {
                    if (!dead && generation.equals(scope))
                        f.run();
                });
            }
            public void members(int n) {
                dispatch(() -> {
                    members = n;
                    state();
                });
            }
            public void transport(boolean p, long at) {
                dispatch(() -> apply(p, at));
            }
            public void notice(String msg) {
                dispatch(() -> {
                    if (msg.startsWith("Disconnected"))
                        leave();
                    else if (role.equals("joining"))
                        role = "guest";
                    note = msg;
                    state();
                });
            }
            public void video(String peer, String msg) {
                dispatch(
                    () -> emit(obj("type", peer == null ? "video" : "request", "id", peer, "msg", msg)));
            }
        });
    }
    void apply(boolean play, long at) {
        int ticket = ++seq;
        requested = play;
        state();
        ui.postDelayed(() -> {
            if (dead || seq != ticket)
                return;
            refreshMedia();
            int sent = 0;
            for (Map.Entry<String, MediaController> e : controllers.entrySet()) {
                if (excluded.contains(e.getKey()))
                    continue;
                try {
                    MediaController c = e.getValue();
                    if (play)
                        c.getTransportControls().play();
                    else
                        c.getTransportControls().pause();
                    sent++;
                } catch (RuntimeException ignored) {
                }
            }
            note = sent == 0 ? "No local sources selected"
                             : (play ? "Play" : "Pause") + " sent to " + sent + " local source(s)";
            state();
        }, Math.max(0, Math.min(2000, at - Room.now())));
    }
    void handle(JSONObject d) throws Exception {
        String op = d.getString("op"), v = d.optString("value");
        switch (op) {
            case "updateCheck":
            case "updateInstall":
                updates.run(op.equals("updateInstall"));
                break;
            case "policyLink": {
                String url;
                if ("youtube".equals(v)) url = "https://www.youtube.com/t/terms";
                else if ("google".equals(v)) url = "https://policies.google.com/privacy";
                else if ("driver".equals(v)) url = "https://vb-audio.com/Services/licensing.htm";
                else break;
                startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
                break;
            }
            case "enableLevels":
                requestPermissions(new String[]{android.Manifest.permission.RECORD_AUDIO}, 74);
                break;
            case "levels":
                boolean localOutput = v.equals("playback") && speaker == null;
                boolean permission = checkSelfPermission(android.Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
                if (foreground)
                    emit(obj("type", "levels", "scope", scope, "page", v, "needsPermission", localOutput && !permission,
                        "output", localOutput && permission ? outputPeak() : JSONObject.NULL, "receiver",
                        speaker == null ? JSONObject.NULL : speaker.readLevel()));
                break;
            case "ready":
                ready = true;
                refreshMedia();
                state();
                break;
            case "refresh":
                if (discovery != null)
                    sender.execute(discovery::search);
                break;
            case "speaker":
                listen(Integer.parseInt(v));
                break;
            case "trim":
                speakerTrim = Math.max(-250, Math.min(250, Integer.parseInt(v)));
                if (speaker != null)
                    speaker.trim = speakerTrim;
                break;
            case "permission":
                startActivity(new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS));
                break;
            case "source":
                if (d.getBoolean("selected"))
                    excluded.remove(v);
                else
                    excluded.add(v);
                refreshMedia();
                state();
                break;
            case "leave":
                leave();
                state();
                break;
            case "showInvite":
                if (!role.equals("host") || code.isEmpty() || inviteDialog != null) break;
                final String invite = code;
                inviteDialog = new AlertDialog.Builder(this)
                    .setTitle("Reeve code")
                    .setMessage(invite.replaceAll(".{4}(?!$)", "$0-"))
                    .setNegativeButton("Close", null)
                    .setPositiveButton("Copy code", (dialog, which) -> {
                        if (!invite.equals(code)) return;
                        ClipData clip = ClipData.newPlainText("Reeve code", invite);
                        PersistableBundle extras = new PersistableBundle();
                        extras.putBoolean("android.content.extra.IS_SENSITIVE", true);
                        clip.getDescription().setExtras(extras);
                        ((android.content.ClipboardManager) getSystemService(CLIPBOARD_SERVICE)).setPrimaryClip(clip);
                    }).create();
                inviteDialog.setOnDismissListener(dialog -> inviteDialog = null);
                inviteDialog.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
                inviteDialog.show();
                break;
            case "host": {
                if (discovery == null)
                    throw new IOException("LAN discovery unavailable");
                boolean priv = v.equals("private");
                String pin = priv ? Room.hex(Room.random(8)) : "";
                byte[] key = priv ? Room.privateKey(pin) : Room.random(16);
                Room r = bind(key);
                try {
                    name = "Reeve " + Room.hex(Room.random(3));
                    int port = r.host(HostIdentity.create());
                    discovery.advertise(port, name, priv ? "private" : Room.hex(key));
                    role = "host";
                    code = pin;
                    keepConnected();
                    note = priv ? "Private reeve created" : "Public reeve created";
                } catch (Exception ex) {
                    leave();
                    throw ex;
                }
                state();
                break;
            }
            case "join": {
                Discovery.Listing l = discovery == null ? null : discovery.rooms.get(v);
                if (l == null)
                    throw new IOException("Reeve expired. Refresh and try again.");
                Room r = bind(l.access.equals("private") ? Room.privateKey(d.optString("code"))
                                                         : Room.unhex(l.access));
                role = "joining";
                joinedId = l.id;
                name = l.name;
                note = "Connecting…";
                r.join(l.ip, l.port);
                state();
                break;
            }
            case "play": {
                boolean play = v.equals("play");
                Room r = room;
                if (r == null)
                    apply(play, Room.now());
                else
                    sender.execute(() -> r.command(play));
                break;
            }
            case "request":
            case "publish": {
                Room r = room;
                if (r != null)
                    sender.execute(() -> r.video(op.equals("publish"), v));
                break;
            }
        }
    }
    @Override
    protected void onResume() {
        super.onResume();
        foreground = true;
        if (view != null) {
            view.onResume();
            view.evaluateJavascript(
                "if(typeof tab!=='undefined' && tab==='youtube' && !player.active)player.enter()", null);
        }
    }
    @Override
    protected void onPause() {
        foreground = false;
        releaseLevels.run();
        if (view != null) {
            view.evaluateJavascript(
                "if(typeof player!=='undefined' && player.active)player.leave()", null);
            view.onPause();
        }
        super.onPause();
    }
    @Override
    protected void onDestroy() {
        dead = true;
        ui.removeCallbacksAndMessages(null);
        leave();
        sender.shutdown();
        if (discovery != null)
            discovery.close();
        if (wifi != null && wifi.isHeld())
            wifi.release();
        if (port != null)
            port.close();
        view.destroy();
        super.onDestroy();
    }
}
