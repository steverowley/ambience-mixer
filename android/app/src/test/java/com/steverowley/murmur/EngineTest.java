package com.steverowley.murmur;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

/** The mixer's promises, checked on a signal whose right answer is known. */
public class EngineTest {
    static final int SR = Engine.SR;

    /** A file laid out like ours: half a second of the loop's end, the loop,
     *  half a second of its start. Content repeats every n frames. */
    static short[] periodic(int a, int n, double cyclesPerLoop) {
        int len = a + n + a;
        short[] p = new short[len * 2];
        for (int i = 0; i < len; i++) {
            double ph = 2 * Math.PI * cyclesPerLoop * (i - a) / n;
            p[i * 2] = p[i * 2 + 1] = (short) Math.round(16000 * Math.sin(ph));
        }
        return p;
    }

    /** The biggest step between neighbouring output samples. */
    static float worstStep(float[] mix, int frames) {
        float w = 0;
        for (int f = 1; f < frames; f++) w = Math.max(w, Math.abs(mix[f * 2] - mix[(f - 1) * 2]));
        return w;
    }

    @Test public void theLoopPointIsSeamless() {
        int a = SR / 2, n = SR;                     // a one-second loop
        short[] p = periodic(a, n, 220);            // a 220 Hz tone
        Engine.Layer L = new Engine.Layer(p, a, n, 1f, 1f, a + n - 500);
        float[] mix = new float[2000 * 2];
        Engine.render(new Engine.Layer[]{L}, mix, 2000);   // straddles the loop point
        float ordinary = (float) (2 * Math.PI * 220 / SR * 16000 / 32768.0);
        assertTrue("step at the seam " + worstStep(mix, 2000), worstStep(mix, 2000) <= ordinary * 1.05f);
        assertEquals(a + 1500, L.pos, 1e-6);
    }

    @Test public void aSlowedLayerIsSlowedAndStillSeamless() {
        int a = SR / 2, n = SR;
        short[] p = periodic(a, n, 220);
        Engine.Layer L = new Engine.Layer(p, a, n, 1f, 0.75f, a + n - 300);
        float[] mix = new float[2000 * 2];
        Engine.render(new Engine.Layer[]{L}, mix, 2000);
        float ordinary = (float) (2 * Math.PI * 220 * 0.75 / SR * 16000 / 32768.0);
        assertTrue("step " + worstStep(mix, 2000), worstStep(mix, 2000) <= ordinary * 1.05f);
        assertEquals(a + n - 300 + 2000 * 0.75 - n, L.pos, 1e-6);
    }

    @Test public void levelsFollowTheWebAppsCurve() {
        int a = 100, n = 1000;
        short[] p = new short[(a + n + a) * 2];
        java.util.Arrays.fill(p, (short) 16384);    // half scale, constant
        Engine.Layer L = new Engine.Layer(p, a, n, Engine.gainFor(50), 1f, a);
        float[] mix = new float[10 * 2];
        Engine.render(new Engine.Layer[]{L}, mix, 10);
        assertEquals(0.5f * 0.25f, mix[0], 1e-4);   // volume 50 is a quarter of the gain
    }

    @Test public void levelsAreClampedAndSquared() {
        assertEquals(1f, Engine.gainFor(100), 1e-6);
        assertEquals(0.0625f, Engine.gainFor(25), 1e-6);
        assertEquals(0f, Engine.gainFor(-5), 1e-6);
        assertEquals(1f, Engine.gainFor(140), 1e-6);
    }

    @Test public void layersAdd() {
        int a = 100, n = 1000;
        short[] p = new short[(a + n + a) * 2];
        java.util.Arrays.fill(p, (short) 8192);
        Engine.Layer x = new Engine.Layer(p, a, n, 1f, 1f, a), y = new Engine.Layer(p, a, n, 1f, 1f, a + 10);
        float[] mix = new float[4 * 2];
        Engine.render(new Engine.Layer[]{x, y}, mix, 4);
        assertEquals(0.5f, mix[0], 1e-4);
    }

    @Test public void sealingBlendsTheEndIntoThePadsCopy() {
        int a = SR / 2, n = SR, k = Math.round(0.05f * SR);
        short[] p = new short[(a + n + a) * 2];
        for (int i = a + n - k; i < a + n; i++) p[i * 2] = p[i * 2 + 1] = 1000;   // the end, off by 1000
        Engine.seal(p, a, n);
        assertEquals(1000, p[(a + n - k) * 2]);     // untouched where the blend starts
        assertTrue(Math.abs(p[(a + n - 1) * 2]) < 2); // and matching the pad at the jump
    }
}
