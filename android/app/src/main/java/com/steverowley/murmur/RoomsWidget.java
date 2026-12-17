package com.steverowley.murmur;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.widget.RemoteViews;
import com.google.androidbrowserhelper.trusted.LauncherActivity;

/** Every room in one list. Tap a name and murmur opens in that room. */
public class RoomsWidget extends AppWidgetProvider {
    @Override public void onUpdate(Context c, AppWidgetManager m, int[] ids) {
        float t = Night.depth();
        for (int id : ids) {
            RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_rooms);
            v.setInt(R.id.bg, "setColorFilter", Night.color(Night.NIGHT, t));
            v.setInt(R.id.mark, "setColorFilter", Night.color(Night.HUE, t));
            v.setTextColor(R.id.title, Night.color(Night.INK_SOFT, t));

            Intent svc = new Intent(c, RoomsService.class);
            svc.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id);
            svc.setData(Uri.parse(svc.toUri(Intent.URI_INTENT_SCHEME)));
            v.setRemoteAdapter(R.id.list, svc);

            /* Each row fills in its own room's address. */
            Intent tmpl = new Intent(Intent.ACTION_VIEW, null, c, LauncherActivity.class);
            tmpl.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            v.setPendingIntentTemplate(R.id.list, PendingIntent.getActivity(c, 0, tmpl,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_MUTABLE));

            v.setOnClickPendingIntent(R.id.head, PendingIntent.getActivity(c, 1,
                new Intent(c, LauncherActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
            m.updateAppWidget(id, v);
            m.notifyAppWidgetViewDataChanged(id, R.id.list);
        }
    }
}
