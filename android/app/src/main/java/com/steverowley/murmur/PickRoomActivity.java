package com.steverowley.murmur;

import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.content.Intent;
import android.graphics.Typeface;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

/** Placing the one-room widget: which room should it be? */
public class PickRoomActivity extends Activity {
    private int id = AppWidgetManager.INVALID_APPWIDGET_ID;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        setResult(RESULT_CANCELED);
        Bundle x = getIntent().getExtras();
        if (x != null) id = x.getInt(AppWidgetManager.EXTRA_APPWIDGET_ID, id);
        if (id == AppWidgetManager.INVALID_APPWIDGET_ID) { finish(); return; }

        Typeface regular = getResources().getFont(R.font.figtree_regular);
        Typeface medium = getResources().getFont(R.font.figtree_medium);
        float t = Night.depth();
        int pad = dp(24);
        String current = RoomWidget.prefs(this).getString("w" + id, "");

        LinearLayout list = new LinearLayout(this);
        list.setOrientation(LinearLayout.VERTICAL);
        list.setPadding(pad, dp(40), pad, pad);

        TextView title = text("choose a room", medium, 22, Night.color(Night.INK, t));
        title.setPadding(0, 0, 0, dp(8));
        list.addView(title);
        TextView sub = text("tap the widget and murmur opens in it.", regular, 14, Night.color(Night.INK_SOFT, t));
        sub.setPadding(0, 0, 0, dp(16));
        list.addView(sub);

        for (Rooms.Room r : Rooms.ALL) {
            LinearLayout row = new LinearLayout(this);
            row.setOrientation(LinearLayout.VERTICAL);
            row.setPadding(0, dp(14), 0, dp(14));
            row.setMinimumHeight(dp(56));
            row.setGravity(Gravity.CENTER_VERTICAL);
            row.setBackgroundResource(R.drawable.pick_row);
            boolean on = r.slug.equals(current);
            /* The room it shows now is said in words, not colour. */
            TextView name = text(r.label(), medium, 17, Night.color(Night.INK, t));
            if (on) {
                android.text.SpannableString sp = new android.text.SpannableString(r.label() + "  · now");
                sp.setSpan(new android.text.style.ForegroundColorSpan(Night.color(Night.INK_SOFT, t)),
                    r.label().length(), sp.length(), 0);
                name.setText(sp);
            }
            row.addView(name);
            row.addView(text(r.cue, regular, 13, Night.color(Night.INK_SOFT, t)));
            row.setContentDescription(r.label());
            row.setOnClickListener(v -> choose(r));
            list.addView(row);
        }

        /* Android 15 draws every app edge to edge: keep the list clear of
           the status and navigation bars. */
        list.setOnApplyWindowInsetsListener((v, in) -> {
            int top = in.getSystemWindowInsetTop(), bottom = in.getSystemWindowInsetBottom();
            v.setPadding(pad, top + dp(32), pad, bottom + pad);
            return in;
        });
        ScrollView s = new ScrollView(this);
        s.setBackgroundColor(Night.color(Night.NIGHT, t));
        s.addView(list);
        setContentView(s);
        getWindow().setStatusBarColor(Night.color(Night.NIGHT, t));
        getWindow().setNavigationBarColor(Night.color(Night.NIGHT, t));
    }

    private void choose(Rooms.Room r) {
        RoomWidget.prefs(this).edit().putString("w" + id, r.slug).apply();
        RoomWidget.draw(this, AppWidgetManager.getInstance(this), id);
        setResult(RESULT_OK, new Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id));
        finish();
    }

    private TextView text(String s, Typeface f, int sp, int color) {
        TextView v = new TextView(this);
        v.setText(s); v.setTypeface(f); v.setTextColor(color);
        v.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp);
        v.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        return v;
    }

    private int dp(int v) { return Math.round(v * getResources().getDisplayMetrics().density); }
}
