package com.steverowley.murmur;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Bundle;
import android.view.View;
import android.widget.RemoteViews;

/** One room on the home screen. Tap it and it plays, right there: its field
 *  drifts while it plays and holds still when it does not. Tap again to
 *  stop. The mark opens the app. */
public class RoomWidget extends AppWidgetProvider {
    static final String PREFS = "room_widgets";

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE); }

    static RemoteViews field(Context c, Rooms.Room r, boolean moving) {
        if (moving) return new RemoteViews(c.getPackageName(), r.anim);
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.field_still);
        v.setImageViewResource(R.id.img, r.still);
        return v;
    }

    /** The words under a room's name: what it is, or what it is doing. */
    static String status(Context c, Rooms.Room r) {
        if (!r.slug.equals(PlaybackService.room(c))) return r.cue;
        switch (PlaybackService.state(c)) {
            case PlaybackService.LOADING: return "starting";
            case PlaybackService.PLAYING: return "playing";
            case PlaybackService.PAUSED: return "paused";
            case PlaybackService.ERROR: return "couldn't load. tap to try again.";
            default: return r.cue;
        }
    }

    static void draw(Context c, AppWidgetManager m, int id) {
        Rooms.Room room = Rooms.find(prefs(c).getString("w" + id, ""));
        if (room == null) room = Rooms.ALL[1];
        float t = Night.depth();
        boolean on = PlaybackService.active(c, room.slug);
        boolean moving = on && PlaybackService.PLAYING.equals(PlaybackService.state(c));
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_room);
        v.setInt(R.id.bg, "setColorFilter", Night.color(Night.NIGHT, t));
        v.removeAllViews(R.id.field);
        v.addView(R.id.field, field(c, room, moving));
        v.setInt(R.id.mark, "setColorFilter", Night.color(Night.HUE, t));
        Bundle o = m.getAppWidgetOptions(id);
        int h = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 120);
        int wd = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 120);
        int textW = Type.dp(c, wd - 32);
        v.setImageViewBitmap(R.id.name, Type.set(c, room.label(), Type.MEDIUM, 21, Night.color(Night.INK, t), textW, 2));
        /* state in brightness and words: playing is in ink, at rest it is soft */
        v.setImageViewBitmap(R.id.cue, Type.set(c, status(c, room), Type.REGULAR, 12,
            Night.color(on ? Night.INK : Night.INK_SOFT, t), textW, 2));
        v.setImageViewResource(R.id.glyph, on ? R.drawable.ic_pause : R.drawable.ic_play);
        v.setInt(R.id.glyph, "setColorFilter", Night.color(on ? Night.INK : Night.INK_SOFT, t));
        v.setContentDescription(R.id.root, (on ? "pause " : "play ") + room.label() + ". " + status(c, room));

        v.setViewVisibility(R.id.top, h >= 100 ? View.VISIBLE : View.GONE);
        v.setViewVisibility(R.id.cue, h >= 70 && wd >= 100 ? View.VISIBLE : View.GONE);

        v.setOnClickPendingIntent(R.id.root, PlaybackService.toggle(c, room, id));
        Intent open = new Intent(Intent.ACTION_VIEW, Rooms.uri(room), c, OpenActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        v.setOnClickPendingIntent(R.id.mark, PendingIntent.getActivity(c, 10000 + id, open,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
        m.updateAppWidget(id, v);
    }

    @Override public void onUpdate(Context c, AppWidgetManager m, int[] ids) {
        for (int id : ids) draw(c, m, id);
    }

    @Override public void onAppWidgetOptionsChanged(Context c, AppWidgetManager m, int id, Bundle o) {
        draw(c, m, id);
    }

    @Override public void onDeleted(Context c, int[] ids) {
        SharedPreferences.Editor e = prefs(c).edit();
        for (int id : ids) e.remove("w" + id);
        e.apply();
    }
}
