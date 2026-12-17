package com.steverowley.murmur;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.support.v4.media.MediaMetadataCompat;
import android.support.v4.media.session.MediaSessionCompat;
import android.support.v4.media.session.PlaybackStateCompat;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Plays a room from the home screen, without opening anything. Runs as a
 *  media service, so it carries on with the screen off and shows the usual
 *  controls on the lock screen and in the notification shade. */
public class PlaybackService extends Service {
    static final String ACTION_TOGGLE = "murmur.TOGGLE", ACTION_PLAY = "murmur.PLAY",
        ACTION_PAUSE = "murmur.PAUSE", ACTION_STOP = "murmur.STOP", EXTRA_ROOM = "room";
    static final String IDLE = "idle", LOADING = "loading", PLAYING = "playing", PAUSED = "paused", ERROR = "error";
    private static final String CHANNEL = "playback";
    private static final int NOTE = 1;

    /* ---- what is playing, for the widgets (survives the service) ---- */
    static SharedPreferences prefs(Context c) { return c.getSharedPreferences("playback", MODE_PRIVATE); }
    static String state(Context c) { return prefs(c).getString("state", IDLE); }
    static String room(Context c) { return prefs(c).getString("room", null); }
    /** Is this room the one playing (or about to)? */
    static boolean active(Context c, String slug) {
        String st = state(c);
        return slug.equals(room(c)) && (PLAYING.equals(st) || LOADING.equals(st));
    }

    /** What a tap on a widget sends. */
    static PendingIntent toggle(Context c, Rooms.Room r, int code) {
        Intent i = new Intent(c, PlaybackService.class).setAction(ACTION_TOGGLE).putExtra(EXTRA_ROOM, r.slug);
        return PendingIntent.getForegroundService(c, code, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
    static void send(Context c, String action, String slug) {
        Intent i = new Intent(c, PlaybackService.class).setAction(action);
        if (slug != null) i.putExtra(EXTRA_ROOM, slug);
        c.startForegroundService(i);
    }

    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService loader = Executors.newSingleThreadExecutor();
    private Engine engine;
    private Thread engineThread;
    private MediaSessionCompat session;
    private AudioManager audio;
    private AudioFocusRequest focus;
    private PowerManager.WakeLock wake;
    private boolean resumeOnGain, noisyOn;
    private int generation;
    private Rooms.Room current;

    private final BroadcastReceiver noisy = new BroadcastReceiver() {
        @Override public void onReceive(Context c, Intent i) { pause(); }   // headphones out
    };

    @Override public void onCreate() {
        super.onCreate();
        NotificationManager nm = getSystemService(NotificationManager.class);
        NotificationChannel ch = new NotificationChannel(CHANNEL, "playing", NotificationManager.IMPORTANCE_LOW);
        ch.setShowBadge(false);
        nm.createNotificationChannel(ch);

        audio = getSystemService(AudioManager.class);
        focus = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
            .setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build())
            .setOnAudioFocusChangeListener(this::onFocus, main)
            .setWillPauseWhenDucked(false).build();
        wake = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "murmur:playing");
        wake.setReferenceCounted(false);

        session = new MediaSessionCompat(this, "murmur");
        session.setCallback(new MediaSessionCompat.Callback() {
            @Override public void onPlay() { if (current != null) play(current); }
            @Override public void onPause() { pause(); }
            @Override public void onStop() { stopAll(); }
        });
        session.setSessionActivity(openApp());

        engine = new Engine(in -> main.post(() -> { if (!in && !engine.wanted()) onSilent(); }));
        engineThread = new Thread(engine, "murmur-mixer");
        engineThread.setPriority(Thread.MAX_PRIORITY);
        engineThread.start();
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        /* Started as a foreground service: say so at once, whatever follows. */
        Rooms.Room asked = intent == null ? null : Rooms.find(intent.getStringExtra(EXTRA_ROOM));
        if (current == null) current = asked != null ? asked : Rooms.find(room(this));
        if (current == null) current = Rooms.ALL[0];
        foreground();
        String action = intent == null ? ACTION_PAUSE : intent.getAction();
        if (ACTION_TOGGLE.equals(action) && asked != null) {
            if (active(this, asked.slug)) pause(); else play(asked);
        } else if (ACTION_PLAY.equals(action) && asked != null) play(asked);
        else if (ACTION_PLAY.equals(action)) play(current);
        else if (ACTION_STOP.equals(action)) stopAll();
        else pause();
        /* Only a room that is playing holds the foreground. */
        String st = state(this);
        if (!PLAYING.equals(st) && !LOADING.equals(st) && !IDLE.equals(st))
            ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_DETACH);
        return START_NOT_STICKY;
    }

    /* ---- transport ---- */

    private void play(Rooms.Room r) {
        boolean same = r == current && PAUSED.equals(state(this)) && loaded == r;
        current = r;
        if (audio.requestAudioFocus(focus) != AudioManager.AUDIOFOCUS_REQUEST_GRANTED) { set(PAUSED); return; }
        resumeOnGain = false;
        wake.acquire(12 * 60 * 60 * 1000L);
        if (!noisyOn) { registerReceiver(noisy, new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY)); noisyOn = true; }
        if (same) { engine.resume(); set(PLAYING); return; }
        set(LOADING);
        final int gen = ++generation;
        loader.execute(() -> {
            try {
                Engine.Layer[] ls = Engine.loadRoom(this, Library.room(this, r.slug));
                main.post(() -> {
                    if (gen != generation) return;       // another tap since
                    loaded = r;
                    engine.play(ls);
                    set(PLAYING);
                });
            } catch (Exception e) {
                android.util.Log.w("murmur", "could not load " + r.slug, e);
                main.post(() -> { if (gen == generation) { set(ERROR); release(); } });
            }
        });
    }
    private Rooms.Room loaded;

    private void pause() {
        generation++;
        engine.pause();
        if (LOADING.equals(state(this)) || PLAYING.equals(state(this))) set(PAUSED);
        release();
    }

    private void stopAll() {
        generation++;
        engine.pause();
        set(IDLE);
        release();
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    /** Faded all the way out. */
    private void onSilent() {
        if (wake.isHeld()) wake.release();
    }

    private void release() {
        if (noisyOn) { unregisterReceiver(noisy); noisyOn = false; }
        if (!resumeOnGain) audio.abandonAudioFocusRequest(focus);
    }

    private void onFocus(int change) {
        switch (change) {
            case AudioManager.AUDIOFOCUS_GAIN:
                engine.duck(false);
                if (resumeOnGain && current != null) { resumeOnGain = false; play(current); }
                break;
            case AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK:
                engine.duck(true);
                break;
            case AudioManager.AUDIOFOCUS_LOSS_TRANSIENT:   // a call: back afterwards
                if (PLAYING.equals(state(this))) { resumeOnGain = true; pause(); }
                break;
            case AudioManager.AUDIOFOCUS_LOSS:             // another app took over
                resumeOnGain = false; pause();
                break;
        }
    }

    /* ---- what everything else shows ---- */

    private void set(String st) {
        prefs(this).edit().putString("state", st).putString("room", current.slug).apply();
        boolean on = PLAYING.equals(st) || LOADING.equals(st);
        session.setActive(!IDLE.equals(st));
        session.setPlaybackState(new PlaybackStateCompat.Builder()
            .setActions(PlaybackStateCompat.ACTION_PLAY | PlaybackStateCompat.ACTION_PAUSE
                | PlaybackStateCompat.ACTION_PLAY_PAUSE | PlaybackStateCompat.ACTION_STOP)
            .setState(on ? PlaybackStateCompat.STATE_PLAYING : PlaybackStateCompat.STATE_PAUSED,
                PlaybackStateCompat.PLAYBACK_POSITION_UNKNOWN, 1f).build());
        session.setMetadata(new MediaMetadataCompat.Builder()
            .putString(MediaMetadataCompat.METADATA_KEY_TITLE, current.label())
            .putString(MediaMetadataCompat.METADATA_KEY_ARTIST, "murmur").build());
        if (!IDLE.equals(st)) {
            foreground();
            /* Paused: the notification can be swiped away, which stops it. */
            if (!on) ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_DETACH);
        }
        WidgetState.refresh(this);
    }

    private void foreground() {
        ServiceCompat.startForeground(this, NOTE, notification(), ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
    }

    private Notification notification() {
        String st = state(this);
        boolean on = (PLAYING.equals(st) || LOADING.equals(st)) && current != null
            && current.slug.equals(room(this));
        String text = LOADING.equals(st) ? "starting" : ERROR.equals(st)
            ? "couldn't load. check the connection." : on ? current.cue : "paused";
        NotificationCompat.Action act = on
            ? new NotificationCompat.Action(R.drawable.ic_pause, "pause", service(ACTION_PAUSE, 1))
            : new NotificationCompat.Action(R.drawable.ic_play, "play", service(ACTION_PLAY, 2));
        return new NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.mark)
            .setContentTitle(current == null ? "murmur" : current.label())
            .setContentText(text)
            .setContentIntent(openApp())
            .setDeleteIntent(service(ACTION_STOP, 3))
            .addAction(act)
            .setStyle(new androidx.media.app.NotificationCompat.MediaStyle()
                .setMediaSession(session.getSessionToken()).setShowActionsInCompactView(0))
            .setOngoing(on).setSilent(true).setShowWhen(false)
            .setCategory(NotificationCompat.CATEGORY_TRANSPORT)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .build();
    }

    private PendingIntent service(String action, int code) {
        Intent i = new Intent(this, PlaybackService.class).setAction(action);
        if (current != null) i.putExtra(EXTRA_ROOM, current.slug);
        return PendingIntent.getForegroundService(this, code, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private PendingIntent openApp() {
        Intent i = new Intent(this, OpenActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return PendingIntent.getActivity(this, 9, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    @Override public void onTaskRemoved(Intent root) {
        if (!PLAYING.equals(state(this))) stopAll();
    }

    @Override public void onDestroy() {
        generation++;
        release();
        if (wake.isHeld()) wake.release();
        engine.quit();
        loader.shutdownNow();
        session.release();
        if (!IDLE.equals(state(this))) { prefs(this).edit().putString("state", IDLE).apply(); WidgetState.refresh(this); }
        super.onDestroy();
    }

    @Override public IBinder onBind(Intent intent) { return null; }
}
