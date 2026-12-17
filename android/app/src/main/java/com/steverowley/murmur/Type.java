package com.steverowley.murmur;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Typeface;
import android.text.Layout;
import android.text.StaticLayout;
import android.text.TextPaint;
import android.text.TextUtils;
import android.util.TypedValue;

/** Words for the widgets, set in Figtree.
 *
 *  A widget is drawn by the launcher, not by murmur, and launchers ignore
 *  fonts that ship inside an app: a TextView asking for Figtree is shown in
 *  the phone's default face instead. So the widgets' words are set here,
 *  in murmur, and handed over as pictures (each with its words as its
 *  description, for TalkBack). */
final class Type {
    static final int MEDIUM = R.font.figtree_medium, REGULAR = R.font.figtree_regular;

    /** The text, wrapped to at most maxWidthPx and maxLines, no wider than it needs. */
    static Bitmap set(Context c, CharSequence s, int font, float sp, int color, int maxWidthPx, int maxLines) {
        TextPaint p = new TextPaint(TextPaint.ANTI_ALIAS_FLAG | TextPaint.SUBPIXEL_TEXT_FLAG);
        p.setTypeface(c.getResources().getFont(font));
        p.setTextSize(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, sp, c.getResources().getDisplayMetrics()));
        p.setColor(color);
        int w = Math.max(1, maxWidthPx);
        StaticLayout l = StaticLayout.Builder.obtain(s, 0, s.length(), p, w)
            .setAlignment(Layout.Alignment.ALIGN_NORMAL).setIncludePad(false)
            .setEllipsize(TextUtils.TruncateAt.END).setMaxLines(maxLines).build();
        int used = 1;
        for (int i = 0; i < l.getLineCount(); i++) used = Math.max(used, (int) Math.ceil(l.getLineWidth(i)));
        /* the full line box, descenders included */
        int h = Math.max(1, l.getLineBottom(l.getLineCount() - 1));
        Bitmap b = Bitmap.createBitmap(Math.min(w, used + 2), h, Bitmap.Config.ARGB_8888);
        b.setDensity(c.getResources().getDisplayMetrics().densityDpi);
        l.draw(new Canvas(b));
        return b;
    }

    static int dp(Context c, float dp) {
        return Math.round(dp * c.getResources().getDisplayMetrics().density);
    }

    private Type() {}
}
