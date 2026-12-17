package com.steverowley.murmur;

import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioTrack;
import android.media.MediaCodec;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import java.io.File;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.ShortBuffer;
import java.util.List;
import java.util.Random;

/** The room, played by the phone: every recording decoded once, looped
 *  seamlessly, mixed at the web app's levels and speeds, and written to one
 *  audio stream. The same sound as the web app, made the same way:
 *
 *  - level: gain = (volume / 100)^2, the web app's perceptual curve;
 *  - speed: slowing a recording lowers it too, as the web app's playbackRate;
 *  - loop: the file's own loop points, sealed exactly as the web app seals
 *    them (see sealLoop in index.html), each starting somewhere random;
 *  - fades: equal-power, 1.4 s in and 0.9 s out;
 *  - a fast limiter at -3 dBFS, so five layers never sum into a crackle. */
final class Engine implements Runnable {
    static final int SR = 48000;
    private static final double SEAL = 0.05;
    private static final int FRAMES = 1024;

    interface Listener { void faded(boolean in); }

    static final class Layer {
        final short[] pcm;            // interleaved stereo
        final int a, n;               // loop start and length, in frames
        final float gain, speed;
        double pos;
        Layer(short[] pcm, int a, int n, float gain, float speed, double pos) {
            this.pcm = pcm; this.a = a; this.n = n; this.gain = gain; this.speed = speed; this.pos = pos;
        }
    }

    private final Listener listener;
    private volatile Layer[] layers = new Layer[0];
    private volatile Layer[] pending;
    private volatile boolean want, alive = true;
    private volatile float duck = 1;
    private float fade, duckNow = 1, env = 1;
    private final Object lock = new Object();

    Engine(Listener l) { listener = l; }

    /** Fade into these layers; if something is playing, fade it out first. */
    void play(Layer[] next) {
        synchronized (lock) { pending = next; want = false; lock.notifyAll(); }
    }
    void resume() { synchronized (lock) { want = true; lock.notifyAll(); } }
    void pause() { synchronized (lock) { want = false; lock.notifyAll(); } }
    void duck(boolean on) { duck = on ? 0.25f : 1f; }
    void quit() { synchronized (lock) { alive = false; lock.notifyAll(); } }
    boolean wanted() { return want; }

    @Override public void run() {
        AudioTrack t = new AudioTrack.Builder()
            .setAudioAttributes(new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build())
            .setAudioFormat(new AudioFormat.Builder()
                .setEncoding(AudioFormat.ENCODING_PCM_16BIT).setSampleRate(SR)
                .setChannelMask(AudioFormat.CHANNEL_OUT_STEREO).build())
            .setBufferSizeInBytes(Math.max(AudioTrack.getMinBufferSize(SR, AudioFormat.CHANNEL_OUT_STEREO,
                AudioFormat.ENCODING_PCM_16BIT), SR / 4 * 4))
            .setTransferMode(AudioTrack.MODE_STREAM).build();
        short[] out = new short[FRAMES * 2];
        float[] mix = new float[FRAMES * 2];
        final float stepIn = 1f / (1.4f * SR), stepOut = 1f / (0.9f * SR);
        final float thr = 0.708f, attack = 1f - (float) Math.exp(-1.0 / (0.002 * SR)),
            release = 1f - (float) Math.exp(-1.0 / (0.15 * SR));
        boolean playing = false;
        try {
            while (true) {
                synchronized (lock) {
                    if (!alive) break;
                    /* Silent and asked to stay silent: let the stream sleep. */
                    if (fade <= 0 && !want) {
                        if (pending != null) { layers = pending; pending = null; want = true; }
                        else {
                            if (playing) { t.pause(); t.flush(); playing = false; }
                            try { lock.wait(); } catch (InterruptedException e) { break; }
                            continue;
                        }
                    }
                }
                if (!playing) { t.play(); playing = true; }
                render(layers, mix, FRAMES);
                boolean in = want;
                for (int f = 0; f < FRAMES; f++) {
                    float before = fade;
                    fade = in ? Math.min(1, fade + stepIn) : Math.max(0, fade - stepOut);
                    if (before < 1 && fade >= 1) post(true);
                    if (before > 0 && fade <= 0) post(false);
                    duckNow += (duck - duckNow) * 0.0005f;
                    float level = (float) Math.sin(fade * Math.PI / 2) * duckNow;
                    for (int c = 0; c < 2; c++) {
                        float x = mix[f * 2 + c] * level;
                        float over = Math.abs(x) > thr ? thr / Math.abs(x) : 1f;
                        env += (over - env) * (over < env ? attack : release);
                        x *= Math.min(1f, env);
                        out[f * 2 + c] = (short) Math.max(-32768, Math.min(32767, Math.round(x * 32767)));
                    }
                }
                t.write(out, 0, out.length);
            }
        } finally {
            t.release();
        }
    }

    /** Mix the next frames of every layer into mix (stereo, full scale 1). */
    static void render(Layer[] ls, float[] mix, int frames) {
        java.util.Arrays.fill(mix, 0, frames * 2, 0f);
        for (Layer L : ls) {
            short[] p = L.pcm; int end = L.a + L.n; double pos = L.pos; float g = L.gain / 32768f;
            for (int f = 0; f < frames; f++) {
                int i = (int) pos; float fr = (float) (pos - i);
                int j = i * 2;
                mix[f * 2] += (p[j] + (p[j + 2] - p[j]) * fr) * g;
                mix[f * 2 + 1] += (p[j + 1] + (p[j + 3] - p[j + 1]) * fr) * g;
                pos += L.speed;
                if (pos >= end) pos -= L.n;
            }
            L.pos = pos;
        }
    }

    private void post(boolean in) { if (listener != null) listener.faded(in); }

    /* ---- decoding ---- */

    static Layer load(File f, Library.Layer meta, double pad, Random rnd) throws Exception {
        MediaExtractor x = new MediaExtractor();
        x.setDataSource(f.getPath());
        int track = -1; MediaFormat fmt = null;
        for (int i = 0; i < x.getTrackCount(); i++) {
            MediaFormat m = x.getTrackFormat(i);
            if (m.getString(MediaFormat.KEY_MIME).startsWith("audio/")) { track = i; fmt = m; break; }
        }
        if (track < 0) throw new java.io.IOException("no audio in " + f.getName());
        x.selectTrack(track);
        long us = fmt.containsKey(MediaFormat.KEY_DURATION) ? fmt.getLong(MediaFormat.KEY_DURATION) : 120_000_000L;
        int inCh = fmt.getInteger(MediaFormat.KEY_CHANNEL_COUNT);
        if (fmt.getInteger(MediaFormat.KEY_SAMPLE_RATE) != SR) throw new java.io.IOException("not 48 kHz: " + f.getName());
        short[] pcm = new short[(int) ((us / 1e6 + 1) * SR) * 2];
        int frames = 0;

        MediaCodec dec = MediaCodec.createDecoderByType(fmt.getString(MediaFormat.KEY_MIME));
        dec.configure(fmt, null, null, 0);
        dec.start();
        MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
        boolean inDone = false, outDone = false;
        try {
            while (!outDone) {
                if (!inDone) {
                    int ib = dec.dequeueInputBuffer(10_000);
                    if (ib >= 0) {
                        ByteBuffer buf = dec.getInputBuffer(ib);
                        int size = x.readSampleData(buf, 0);
                        if (size < 0) { dec.queueInputBuffer(ib, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM); inDone = true; }
                        else { dec.queueInputBuffer(ib, 0, size, x.getSampleTime(), 0); x.advance(); }
                    }
                }
                int ob = dec.dequeueOutputBuffer(info, 10_000);
                if (ob == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                    inCh = dec.getOutputFormat().getInteger(MediaFormat.KEY_CHANNEL_COUNT);
                } else if (ob >= 0) {
                    ShortBuffer s = dec.getOutputBuffer(ob).order(ByteOrder.nativeOrder()).asShortBuffer();
                    s.position(info.offset / 2); s.limit((info.offset + info.size) / 2);
                    int n = s.remaining() / inCh;
                    if ((frames + n) * 2 > pcm.length) pcm = java.util.Arrays.copyOf(pcm, (frames + n) * 2 + SR * 2);
                    for (int k = 0; k < n; k++) {
                        short l = s.get(), r = inCh > 1 ? s.get() : l;
                        for (int extra = 2; extra < inCh; extra++) s.get();
                        pcm[(frames + k) * 2] = l; pcm[(frames + k) * 2 + 1] = r;
                    }
                    frames += n;
                    dec.releaseOutputBuffer(ob, false);
                    if ((info.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) outDone = true;
                }
            }
        } finally { dec.stop(); dec.release(); x.release(); }

        int a = (int) Math.round(pad * SR), n = (int) Math.round(meta.loop * SR);
        if (a + n + 2 > frames) throw new java.io.IOException("short file: " + f.getName());
        seal(pcm, a, n);
        return new Layer(pcm, a, n, gainFor(meta.volume), meta.speed, a + rnd.nextDouble() * n);
    }

    /** perceptual() in index.html: a level of 50 is a quarter of the gain. */
    static float gainFor(int volume) {
        float v = Math.max(0, Math.min(100, volume)) / 100f;
        return v * v;
    }

    /** sealLoop() in index.html: blend the loop's last 50 ms into the pad's
     *  copy of the same moment, so the jump back is continuous to the sample. */
    static void seal(short[] pcm, int a, int n) {
        int k = (int) Math.round(SEAL * SR);
        if (a < k) return;
        for (int c = 0; c < 2; c++) {
            for (int i = 0; i < k; i++) {
                float w = (float) i / k;
                int j = (a + n - k + i) * 2 + c, src = (a - k + i) * 2 + c;
                pcm[j] = (short) Math.round(pcm[j] * (1 - w) + pcm[src] * w);
            }
        }
    }

    static Layer[] loadRoom(android.content.Context c, Library.Room room) throws Exception {
        List<Library.Layer> ls = room.layers;
        Layer[] out = new Layer[ls.size()];
        Random rnd = new Random();
        Exception[] err = new Exception[1];
        Thread[] th = new Thread[ls.size()];
        for (int i = 0; i < ls.size(); i++) {
            final int k = i;
            th[i] = new Thread(() -> {
                try { out[k] = load(Library.sound(c, ls.get(k)), ls.get(k), room.pad, rnd); }
                catch (Exception e) { err[0] = e; }
            });
            th[i].start();
        }
        for (Thread t : th) t.join();
        if (err[0] != null) throw err[0];
        return out;
    }
}
