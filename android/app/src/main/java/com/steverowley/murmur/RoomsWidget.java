package com.steverowley.murmur;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.widget.RemoteViews;

/** Every room in one list. Tap a name and it plays, right there; the field
 *  at the top drifts with whatever is playing. */
public class RoomsWidget extends AppWidgetProvider {
    @Override public void onUpdate(Context c, AppWidgetManager m, int[] ids) {
        float t = Night.depth();
        Rooms.Room playing = Rooms.find(PlaybackService.room(c));
        boolean on = playing != null && PlaybackService.active(c, playing.slug);
        boolean moving = on && PlaybackService.PLAYING.equals(PlaybackService.state(c));
        for (int id : ids) {
            RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_rooms);
            v.setInt(R.id.bg, "setColorFilter", Night.color(Night.NIGHT, t));
            v.removeAllViews(R.id.field);
            if (on) v.addView(R.id.field, RoomWidget.field(c, playing, moving));
            else {
                RemoteViews still = new RemoteViews(c.getPackageName(), R.layout.field_still);
                still.setImageViewResource(R.id.img, R.drawable.field_idle_still);
                v.addView(R.id.field, still);
            }
            v.setInt(R.id.mark, "setColorFilter", Night.color(Night.HUE, t));
            int wd = m.getAppWidgetOptions(id).getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 250);
            v.setImageViewBitmap(R.id.title, Type.set(c, on ? playing.label() : "murmur", Type.MEDIUM, 13,
                Night.color(on ? Night.INK : Night.INK_SOFT, t), Type.dp(c, wd - 60), 1));

            Intent svc = new Intent(c, RoomsService.class);
            svc.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id);
            svc.setData(Uri.parse(svc.toUri(Intent.URI_INTENT_SCHEME)));
            v.setRemoteAdapter(R.id.list, svc);

            /* Each row fills in its own room. */
            Intent tmpl = new Intent(c, PlaybackService.class).setAction(PlaybackService.ACTION_TOGGLE);
            v.setPendingIntentTemplate(R.id.list, PendingIntent.getForegroundService(c, 0, tmpl,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_MUTABLE));

            v.setOnClickPendingIntent(R.id.mark, PendingIntent.getActivity(c, 1,
                new Intent(c, OpenActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
            m.updateAppWidget(id, v);
            m.notifyAppWidgetViewDataChanged(id, R.id.list);
        }
    }

    /* Resized: the words are set to the widget's width, so set them again. */
    @Override public void onAppWidgetOptionsChanged(Context c, AppWidgetManager m, int id, android.os.Bundle o) {
        onUpdate(c, m, new int[]{id});
    }
}
