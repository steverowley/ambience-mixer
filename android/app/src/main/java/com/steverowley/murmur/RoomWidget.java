package com.steverowley.murmur;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Bundle;
import android.view.View;
import android.widget.RemoteViews;

/** One room on the home screen. Tap it and murmur opens in that room. */
public class RoomWidget extends AppWidgetProvider {
    static final String PREFS = "room_widgets";

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE); }

    static void draw(Context c, AppWidgetManager m, int id) {
        Rooms.Room room = Rooms.find(prefs(c).getString("w" + id, ""));
        if (room == null) room = Rooms.ALL[1];
        float t = Night.depth();
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_room);
        v.setInt(R.id.bg, "setColorFilter", Night.color(Night.NIGHT, t));
        v.setInt(R.id.mark, "setColorFilter", Night.color(Night.HUE, t));
        v.setTextViewText(R.id.name, room.label());
        v.setTextColor(R.id.name, Night.color(Night.INK, t));
        v.setTextViewText(R.id.cue, room.cue);
        v.setTextColor(R.id.cue, Night.color(Night.INK_SOFT, t));
        v.setContentDescription(R.id.root, "open " + room.label());

        /* Small: the name only. Room to breathe: the mark and the cue too. */
        Bundle o = m.getAppWidgetOptions(id);
        int h = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 120);
        int wd = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 120);
        v.setViewVisibility(R.id.mark, h >= 100 ? View.VISIBLE : View.GONE);
        v.setViewVisibility(R.id.hills, h >= 100 ? View.VISIBLE : View.GONE);
        v.setViewVisibility(R.id.cue, h >= 70 && wd >= 100 ? View.VISIBLE : View.GONE);

        v.setOnClickPendingIntent(R.id.root, PendingIntent.getActivity(c, id, Rooms.open(c, room),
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
