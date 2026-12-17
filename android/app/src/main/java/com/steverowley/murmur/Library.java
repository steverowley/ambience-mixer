package com.steverowley.murmur;

import android.content.Context;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;

/** Which recordings make each room, at what level and speed: rooms.json,
 *  generated from the web app. The live copy on the site wins, so a room
 *  retuned there is retuned here; the copy in the app is the fallback. */
final class Library {
    static final class Layer {
        final String rec, file; final double loop; final int volume; final float speed;
        Layer(String rec, String file, double loop, int volume, float speed) {
            this.rec = rec; this.file = file; this.loop = loop; this.volume = volume; this.speed = speed;
        }
    }

    static final class Room {
        final String slug; final double pad; final List<Layer> layers = new ArrayList<>();
        Room(String slug, double pad) { this.slug = slug; this.pad = pad; }
    }

    /** The room as the site describes it now, or as the app shipped it. */
    static Room room(Context c, String slug) throws Exception {
        String json = null;
        try {
            json = fetchText(Rooms.ORIGIN + "rooms.json");
            write(new File(c.getFilesDir(), "rooms.json"), json.getBytes(StandardCharsets.UTF_8));
        } catch (Exception offline) {
            File cached = new File(c.getFilesDir(), "rooms.json");
            if (cached.exists()) json = new String(read(cached), StandardCharsets.UTF_8);
        }
        Room r = json == null ? null : parse(json, slug);
        if (r == null) {
            try (InputStream in = c.getAssets().open("rooms.json")) {
                r = parse(new String(readAll(in), StandardCharsets.UTF_8), slug);
            }
        }
        if (r == null) throw new IllegalArgumentException("no room " + slug);
        return r;
    }

    private static Room parse(String json, String slug) throws Exception {
        JSONObject o = new JSONObject(json);
        JSONArray rooms = o.getJSONArray("rooms");
        for (int i = 0; i < rooms.length(); i++) {
            JSONObject r = rooms.getJSONObject(i);
            if (!slug.equals(r.getString("slug"))) continue;
            Room out = new Room(slug, o.optDouble("pad", 0.5));
            JSONArray ls = r.getJSONArray("layers");
            for (int j = 0; j < ls.length(); j++) {
                JSONObject l = ls.getJSONObject(j);
                out.layers.add(new Layer(l.getString("r"), l.getString("f"), l.getDouble("loop"),
                    l.getInt("v"), (float) l.optDouble("s", 1)));
            }
            return out;
        }
        return null;
    }

    /** The recording on the phone, fetched once. File names carry a
     *  fingerprint of their content, so a name never means two sounds. */
    static File sound(Context c, Layer l) throws Exception {
        File dir = new File(c.getFilesDir(), "sounds");
        dir.mkdirs();
        File f = new File(dir, l.file);
        if (f.exists() && f.length() > 0) return f;
        HttpURLConnection h = (HttpURLConnection) new URL(Rooms.ORIGIN + "sounds/" + l.file).openConnection();
        h.setConnectTimeout(10000); h.setReadTimeout(30000);
        if (h.getResponseCode() != 200) throw new java.io.IOException("HTTP " + h.getResponseCode());
        File tmp = new File(dir, l.file + ".part");
        try (InputStream in = h.getInputStream(); OutputStream out = new FileOutputStream(tmp)) {
            copy(in, out);
        } finally { h.disconnect(); }
        if (!tmp.renameTo(f)) throw new java.io.IOException("could not save " + l.file);
        /* Older fingerprints of the same sound are not coming back. */
        File[] old = dir.listFiles((d, n) -> n.startsWith(l.rec + ".") && !n.equals(l.file));
        if (old != null) for (File x : old) x.delete();
        return f;
    }

    private static String fetchText(String url) throws Exception {
        HttpURLConnection h = (HttpURLConnection) new URL(url).openConnection();
        h.setConnectTimeout(4000); h.setReadTimeout(6000);
        try {
            if (h.getResponseCode() != 200) throw new java.io.IOException("HTTP " + h.getResponseCode());
            try (InputStream in = h.getInputStream()) { return new String(readAll(in), StandardCharsets.UTF_8); }
        } finally { h.disconnect(); }
    }

    /* InputStream.readAllBytes and transferTo only exist from Android 13. */
    private static byte[] readAll(InputStream in) throws java.io.IOException {
        java.io.ByteArrayOutputStream b = new java.io.ByteArrayOutputStream();
        copy(in, b);
        return b.toByteArray();
    }
    private static void copy(InputStream in, OutputStream out) throws java.io.IOException {
        byte[] buf = new byte[64 * 1024];
        for (int n; (n = in.read(buf)) > 0; ) out.write(buf, 0, n);
    }

    private static byte[] read(File f) throws Exception {
        try (InputStream in = new java.io.FileInputStream(f)) { return readAll(in); }
    }

    private static void write(File f, byte[] b) throws Exception {
        File tmp = new File(f.getPath() + ".part");
        try (OutputStream out = new FileOutputStream(tmp)) { out.write(b); }
        tmp.renameTo(f);
    }

    private Library() {}
}
