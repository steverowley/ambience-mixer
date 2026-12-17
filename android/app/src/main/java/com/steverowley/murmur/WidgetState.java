package com.steverowley.murmur;

import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;

/** Redraws every murmur widget after anything changes what is playing. */
final class WidgetState {
    static void refresh(Context c) {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        for (int id : m.getAppWidgetIds(new ComponentName(c, RoomWidget.class))) RoomWidget.draw(c, m, id);
        int[] all = m.getAppWidgetIds(new ComponentName(c, RoomsWidget.class));
        if (all.length > 0) new RoomsWidget().onUpdate(c, m, all);
    }
    private WidgetState() {}
}
