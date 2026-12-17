package com.steverowley.murmur;

import android.app.Activity;
import android.net.Uri;
import android.os.Bundle;

/** The app icon's shortcuts: play a room without opening anything. */
public class PlayActivity extends Activity {
    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        Uri u = getIntent().getData();
        Rooms.Room r = u == null ? null : Rooms.find(u.getQueryParameter("room"));
        if (r != null) PlaybackService.send(this, PlaybackService.ACTION_TOGGLE, r.slug);
        finish();
    }
}
