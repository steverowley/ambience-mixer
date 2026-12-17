package com.steverowley.murmur;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import com.google.androidbrowserhelper.trusted.LauncherActivity;

/** The app's rooms, as the web app names them (PRESETS in index.html; a test
 *  there fails if this list drifts). A room opens at ?room=slug. */
final class Rooms {
    static final class Room {
        final String name, slug, cue;
        Room(String name, String slug, String cue) { this.name = name; this.slug = slug; this.cue = cue; }
        /** lowercase, like everything else the app says */
        String label() { return name.toLowerCase(java.util.Locale.ROOT); }
    }

    static final Room[] ALL = {
        new Room("Indoor pool", "indoor-pool", "pool · locker room · showers · river"),
        new Room("Rainy night", "rainy-night", "rain · thunder · wind · clock"),
        new Room("Fireside", "fireside", "fire · blizzard · purring · clock"),
        new Room("Corner café", "corner-cafe", "chatter · rain · piano"),
        new Room("Night train", "night-train", "carriage · rails · rain · thunder"),
        new Room("Dawn chorus", "dawn-chorus", "birdsong · river · wind"),
        new Room("Beneath the surface", "beneath-the-surface", "deep water · whales · bubbles"),
        new Room("The tavern", "the-tavern", "fire · chatter · plates · rain"),
        new Room("Idling starship", "idling-starship", "engines · bridge · hull")
    };

    static final String ORIGIN = "https://" + BuildConfig.HOST + "/";

    static Room find(String slug) {
        for (Room r : ALL) if (r.slug.equals(slug)) return r;
        return null;
    }

    static Uri uri(Room r) { return Uri.parse(ORIGIN + "?room=" + r.slug); }

    /** Straight into the room, in the app, not a browser tab. */
    static Intent open(Context c, Room r) {
        Intent i = new Intent(Intent.ACTION_VIEW, uri(r), c, LauncherActivity.class);
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return i;
    }

    private Rooms() {}
}
