package app.pulsesync.studio;

import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.provider.Settings;
import java.io.*;
import java.net.*;
import java.security.MessageDigest;
import java.util.Arrays;
import org.json.*;

final class ReleaseUpdate {
    private static final String API = "https://api.github.com/repos/bavanvrmk/PulseSync/releases/latest";
    private static final String DOWNLOADS = "https://github.com/bavanvrmk/PulseSync/releases/download/";
    private static final String APK = "Reeved-Android.apk";
    private final Main app;
    private boolean busy, store;
    private String url, tag, digest;
    private long size;
    ReleaseUpdate(Main app) { this.app = app; }

    private static InputStream open(String address) throws IOException {
        for (int i = 0; i < 6; i++) {
            URL u = new URL(address);
            if (!u.getProtocol().equals("https") || u.getPort() != -1 || !(u.getHost().equals("api.github.com") ||
                u.getHost().equals("github.com") || u.getHost().endsWith(".githubusercontent.com")))
                throw new IOException("Unexpected release download host.");
            HttpURLConnection c = (HttpURLConnection)u.openConnection();
            c.setConnectTimeout(30000);
            c.setReadTimeout(30000);
            c.setInstanceFollowRedirects(false);
            c.setRequestProperty("User-Agent", "Reeved-Updater");
            try {
                int code = c.getResponseCode();
                if (code == 200) return new FilterInputStream(c.getInputStream()) {
                    @Override public void close() throws IOException { try { super.close(); } finally { c.disconnect(); } }
                };
                if (code < 300 || code >= 400) throw new IOException("GitHub returned " + code + ".");
                address = new URL(u, c.getHeaderField("Location")).toString();
            } catch (IOException ex) { c.disconnect(); throw ex; }
            c.disconnect();
        }
        throw new IOException("Too many download redirects.");
    }
    static int compare(String first, String second) throws IOException {
        if (!first.matches("[0-9]{1,4}\\.[0-9]{1,4}\\.[0-9]{1,4}") || !second.matches("[0-9]{1,4}\\.[0-9]{1,4}\\.[0-9]{1,4}"))
            throw new IOException("Unsupported release version.");
        String[] a = first.split("\\."), b = second.split("\\.");
        for (int i=0; i<3; i++) {
            int difference = Integer.compare(Integer.parseInt(a[i]),Integer.parseInt(b[i]));
            if (difference != 0) return difference;
        }
        return 0;
    }
    private void status(String action,String text) {
        if (!app.isDestroyed() && !app.isFinishing())
            app.emit(Main.obj("type","update","action",action,"text",text));
    }
    private String check() throws Exception {
        url = null;
        store = false;
        ByteArrayOutputStream body = new ByteArrayOutputStream();
        try (InputStream in = open(API)) {
            byte[] block = new byte[8192];
            int n;
            while ((n=in.read(block)) != -1) {
                if (body.size()+n > 2097152) throw new IOException("Release information is too large.");
                body.write(block,0,n);
            }
        }
        JSONObject release = new JSONObject(body.toString("UTF-8"));
        if (release.getBoolean("draft") || release.getBoolean("prerelease")) throw new IOException("The release is not stable.");
        tag = release.getString("tag_name");
        PackageManager pm = app.getPackageManager();
        PackageInfo installed = pm.getPackageInfo(app.getPackageName(),PackageManager.GET_PERMISSIONS);
        if (compare(tag.replaceFirst("^v",""),installed.versionName) <= 0)
            return "You’re up to date. Latest GitHub release: " + tag + ".";
        store = !Arrays.asList(installed.requestedPermissions).contains("android.permission.REQUEST_INSTALL_PACKAGES") ||
                "com.android.vending".equals(pm.getInstallerPackageName(app.getPackageName()));
        if (store) return tag + " is on GitHub. Check Google Play for your store update.";
        JSONArray assets = release.getJSONArray("assets");
        for (int i=0; i<assets.length(); i++) {
            JSONObject asset = assets.getJSONObject(i);
            if (!APK.equals(asset.getString("name"))) continue;
            String address = DOWNLOADS + tag + "/" + APK;
            String hash = asset.getString("digest");
            size = asset.getLong("size");
            if (size <= 0 || size > 536870912 || !hash.matches("sha256:[a-fA-F0-9]{64}") ||
                !address.equals(asset.getString("browser_download_url"))) throw new IOException("Release file could not be verified.");
            digest = hash.substring(7);
            url = address;
            return tag + " is available. Confirm the Android update, then tap Open to return to Reeved.";
        }
        throw new IOException("The release has no Android APK yet.");
    }
    private void install() throws Exception {
        File folder = new File(app.getCacheDir(),"updates");
        if (!folder.isDirectory() && !folder.mkdir()) throw new IOException("Cannot create update cache.");
        File[] previous = folder.listFiles();
        if (previous != null) for (File file : previous)
            if (System.currentTimeMillis() - file.lastModified() > 86400000L) file.delete();
        File apk = new File(folder,java.util.UUID.randomUUID().toString()+".apk");
        boolean handedOff = false;
        try {
            MessageDigest hash = MessageDigest.getInstance("SHA-256");
            byte[] block = new byte[65536];
            long total = 0;
            int n;
            try (InputStream in=open(url); OutputStream out=new FileOutputStream(apk)) {
                while ((n=in.read(block))!=-1) {
                    total += n;
                    if (total>size) throw new IOException("Unexpected download size.");
                    hash.update(block,0,n);
                    out.write(block,0,n);
                }
            }
            if (total != size || !Room.hex(hash.digest()).equalsIgnoreCase(digest)) throw new IOException("Release checksum mismatch.");
            PackageManager pm = app.getPackageManager();
            PackageInfo next = pm.getPackageArchiveInfo(apk.getPath(),0);
            PackageInfo old = pm.getPackageInfo(app.getPackageName(),0);
            if (next == null || !old.packageName.equals(next.packageName) || !tag.replaceFirst("^v","").equals(next.versionName) ||
                next.versionCode <= old.versionCode) throw new IOException("This APK cannot upgrade the installed version.");
            if (app.isFinishing() || app.isDestroyed()) throw new IOException("Update interrupted.");
            final Uri uri = Uri.parse("content://" + app.getPackageName() + ".updates/" + apk.getName());
            app.runOnUiThread(() -> {
                if (app.isFinishing() || app.isDestroyed()) { apk.delete(); return; }
                try {
                    Intent confirm = new Intent(Intent.ACTION_VIEW).setDataAndType(uri,"application/vnd.android.package-archive")
                        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    confirm.setClipData(android.content.ClipData.newRawUri("Reeved update",uri));
                    app.startActivity(confirm);
                    status("check","After installation, tap Open to return to Reeved.");
                } catch (RuntimeException ex) {
                    apk.delete();
                    status("check","Android could not open the package installer.");
                } finally { busy = false; }
            });
            handedOff = true;
        } finally { if (!handedOff) apk.delete(); }
    }
    void run(boolean install) {
        if (busy) return;
        if (install && store) {
            app.startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse("https://play.google.com/store/apps/details?id="+app.getPackageName())));
            return;
        }
        final boolean download = install && url != null;
        if (download && !app.getPackageManager().canRequestPackageInstalls()) {
            status("apk","Allow updates from Reeved in Android Settings, then tap Install update.");
            app.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,Uri.parse("package:"+app.getPackageName())));
            return;
        }
        busy = true;
        status("busy",download ? "Downloading and verifying "+tag+"…" : "Checking GitHub…");
        new Thread(() -> {
            try {
                String message;
                if (download) { install(); return; }
                else message = check();
                app.runOnUiThread(() -> { busy=false; status(store ? "store" : url!=null ? "apk" : "check",message); });
            } catch (Exception ex) {
                app.runOnUiThread(() -> { busy=false; url=null; store=false; status("check","Update unavailable. "+ex.getMessage()); });
            }
        },"Reeved updates").start();
    }
}
