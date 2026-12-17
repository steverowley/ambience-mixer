package com.steverowley.murmur;

import android.content.Context;
import android.content.Intent;
import android.widget.RemoteViews;
import android.widget.RemoteViewsService;

/** Rows for the every-room widget. */
public class RoomsService extends RemoteViewsService {
    @Override public RemoteViewsFactory onGetViewFactory(Intent intent) {
        return new Factory(getApplicationContext());
    }

    static final class Factory implements RemoteViewsFactory {
        private final Context c;
        private float t;
        Factory(Context c) { this.c = c; }
        @Override public void onCreate() {}
        @Override public void onDataSetChanged() { t = Night.depth(); }
        @Override public void onDestroy() {}
        @Override public int getCount() { return Rooms.ALL.length; }
        @Override public RemoteViews getViewAt(int i) {
            Rooms.Room r = Rooms.ALL[i];
            RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_rooms_row);
            v.setTextViewText(R.id.name, r.label());
            v.setTextColor(R.id.name, Night.color(Night.INK, t));
            v.setTextViewText(R.id.cue, r.cue);
            v.setTextColor(R.id.cue, Night.color(Night.INK_SOFT, t));
            v.setContentDescription(R.id.row, "open " + r.label());
            v.setOnClickFillInIntent(R.id.row, new Intent().setData(Rooms.uri(r)));
            return v;
        }
        @Override public RemoteViews getLoadingView() { return null; }
        @Override public int getViewTypeCount() { return 1; }
        @Override public long getItemId(int i) { return i; }
        @Override public boolean hasStableIds() { return true; }
    }
}
