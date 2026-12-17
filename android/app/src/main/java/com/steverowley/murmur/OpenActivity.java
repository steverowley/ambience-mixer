package com.steverowley.murmur;

import android.net.Uri;
import android.os.Bundle;
import com.google.androidbrowserhelper.trusted.LauncherActivity;

/** Opening the app. If a room is playing from the home screen, the app takes
 *  it over: the home-screen sound stops (two of the same room would be
 *  mud) and the app opens in that room. */
public class OpenActivity extends LauncherActivity {
    private Rooms.Room handover;

    @Override protected void onCreate(Bundle b) {
        if (getIntent().getData() == null && !PlaybackService.IDLE.equals(PlaybackService.state(this)))
            handover = Rooms.find(PlaybackService.room(this));
        if (handover != null) PlaybackService.send(this, PlaybackService.ACTION_STOP, null);
        super.onCreate(b);
    }

    @Override protected Uri getLaunchingUrl() {
        return handover != null ? Rooms.uri(handover) : super.getLaunchingUrl();
    }
}
