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
            boolean on = PlaybackService.active(c, r.slug);
            RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_rooms_row);
            v.setTextViewText(R.id.name, r.label());
            v.setTextColor(R.id.name, Night.color(Night.INK, t));
            v.setTextViewText(R.id.cue, RoomWidget.status(c, r));
            v.setTextColor(R.id.cue, Night.color(on ? Night.INK : Night.INK_SOFT, t));
            v.setImageViewResource(R.id.glyph, on ? R.drawable.ic_pause : R.drawable.ic_play);
            v.setInt(R.id.glyph, "setColorFilter", Night.color(on ? Night.INK : Night.INK_SOFT, t));
            v.setContentDescription(R.id.row, (on ? "pause " : "play ") + r.label());
            v.setOnClickFillInIntent(R.id.row, new Intent().putExtra(PlaybackService.EXTRA_ROOM, r.slug));
            return v;
        }
        @Override public RemoteViews getLoadingView() { return null; }
        @Override public int getViewTypeCount() { return 1; }
        @Override public long getItemId(int i) { return i; }
        @Override public boolean hasStableIds() { return true; }
    }
}
