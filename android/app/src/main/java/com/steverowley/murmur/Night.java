package com.steverowley.murmur;

import java.util.Calendar;

/** The app gets darker as the night goes on (applyNight in index.html); the
 *  widgets follow the same curve and the same two palettes. */
final class Night {
    static final int[] NIGHT = {0x131211, 0x0D0C0B};
    static final int[] INK = {0xE8E6E1, 0xE2DFDA};
    static final int[] INK_SOFT = {0x9D9A94, 0x8F8C86};
    static final int[] HUE = {0xC9975C, 0xA8794A};
    static final int[] LINE = {0x2E2B27, 0x262320};

    /** 0 by day, deepest at half past three, back to 0 by eight. */
    static float depth() {
        Calendar c = Calendar.getInstance();
        float h = c.get(Calendar.HOUR_OF_DAY) + c.get(Calendar.MINUTE) / 60f;
        if (h >= 8 && h < 18) return 0;
        float x = h >= 18 ? h - 18 : h + 6;
        return x <= 9.5f ? x / 9.5f : Math.max(0, 1 - (x - 9.5f) / 4.5f);
    }

    static int color(int[] pair, float t) {
        int a = pair[0], b = pair[1], out = 0xFF000000;
        for (int s = 16; s >= 0; s -= 8) {
            int x = (a >> s) & 0xFF, y = (b >> s) & 0xFF;
            out |= Math.round(x + (y - x) * t) << s;
        }
        return out;
    }

    private Night() {}
}
