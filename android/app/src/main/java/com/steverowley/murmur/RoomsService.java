package com.steverowley.murmur;

import android.content.Context;
import android.content.Intent;
import android.widget.RemoteViews;
import android.widget.RemoteViewsService;

/** Rows for the every-room widget. */
public class RoomsService extends RemoteViewsService {
    @Override public RemoteViewsFactory onGetViewFactory(Intent intent) {
        return new Factory(getApplicationContext(),
            intent.getIntExtra(android.appwidget.AppWidgetManager.EXTRA_APPWIDGET_ID, 0));
    }

    static final class Factory implements RemoteViewsFactory {
        private final Context c;
        private final int id;
        private float t;
        private int textW;
        Factory(Context c, int id) { this.c = c; this.id = id; }
        @Override public void onCreate() {}
        @Override public void onDataSetChanged() {
            t = Night.depth();
            int wd = android.appwidget.AppWidgetManager.getInstance(c).getAppWidgetOptions(id)
                .getInt(android.appwidget.AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 250);
            textW = Type.dp(c, wd - 16 - 12 - 8 - 24);   // row padding and the glyph
        }
        @Override public void onDestroy() {}
        @Override public int getCount() { return Rooms.ALL.length; }
        @Override public RemoteViews getViewAt(int i) {
            Rooms.Room r = Rooms.ALL[i];
            boolean on = PlaybackService.active(c, r.slug);
            RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_rooms_row);
            v.setImageViewBitmap(R.id.name, Type.set(c, r.label(), Type.MEDIUM, 16, Night.color(Night.INK, t), textW, 1));
            v.setImageViewBitmap(R.id.cue, Type.set(c, RoomWidget.status(c, r), Type.REGULAR, 12,
                Night.color(on ? Night.INK : Night.INK_SOFT, t), textW, 1));
            v.setImageViewResource(R.id.glyph, on ? R.drawable.ic_pause : R.drawable.ic_play);
            v.setInt(R.id.glyph, "setColorFilter", Night.color(on ? Night.INK : Night.INK_SOFT, t));
            v.setContentDescription(R.id.row, (on ? "pause " : "play ") + r.label() + ". " + RoomWidget.status(c, r));
            v.setOnClickFillInIntent(R.id.row, new Intent().putExtra(PlaybackService.EXTRA_ROOM, r.slug));
            return v;
        }
        @Override public RemoteViews getLoadingView() { return null; }
        @Override public int getViewTypeCount() { return 1; }
        @Override public long getItemId(int i) { return i; }
        @Override public boolean hasStableIds() { return true; }
    }
}
