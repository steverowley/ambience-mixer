# Ambience

[![verify](https://github.com/steverowley/ambience-mixer/actions/workflows/verify.yml/badge.svg)](https://github.com/steverowley/ambience-mixer/actions/workflows/verify.yml)

A calm soundscape mixer. Pick a room and it plays; open the sounds to bring
any of them closer or push them away, add built-in sounds or YouTube, and set
a sleep timer.

**Live:** https://ambience-mixer.vercel.app

## How it works

- **Every visit starts fresh.** You arrive at the rooms. Nothing from last
  night is waiting to be resumed.
- **Rooms**: nine curated blends (Indoor pool, Rainy night, Fireside, Corner
  café, Night train, Dawn chorus, Beneath the surface, The tavern, Idling
  starship). One tap and it plays. Tap the room's name to move to another.
  Every room is built from field recordings the app ships itself (see
  [Sounds](#sounds)), so a room plays with the screen off, balances properly
  on an iPhone, and works offline once heard.
- **While listening** there is one transport button, **sounds**, and a
  **sleep timer** that steps through fifteen minutes, half an hour, an hour,
  two hours and off, fading out gently at the end.
- **Sounds**: each one is a row; drag across it to bring it closer or push it
  away. Behind its chevron are tone (built-in), speed (YouTube), mute, show
  the video (YouTube), and remove.
- **Built-in sounds**: seven sources synthesised in the browser with Web
  Audio: rain, waves, wind, stream, brown noise, pink noise and a drone. No
  download, no network. They, and the rooms' recordings, keep playing with
  the screen off: on iPhone
  through the Audio Session API (Safari 17 and later), on Android through a
  near-silent looping clip that makes Chrome treat the page as a media player.
  The sleep fade is scheduled on the audio clock, so it lands on time even when
  the phone has stopped running the page's timers.
- **YouTube sounds**: paste any link for anything the built-ins don't cover.
  Every video loops. On phones they stop when the screen turns off: iOS and
  Chrome on Android both pause embedded video in the background, and no page
  can override that.
- **Your mixes**: save the current mix by name, or share it as a link that
  carries the whole mix.
- **Lock-screen controls** via the Media Session API, and a keep-the-screen-on
  switch where the browser supports it.

Playback speed is used as a mixing tool: a few rooms slow a quiet layer to
0.75× or 0.5×, which lowers it as well, pushing it further down and further
off: thunder rolls further away, ice becomes a hull, a clock stops nagging.

## Android app

`android/` builds murmur as an Android app: the web app in a Trusted Web
Activity (Chrome, full screen, no address bar), so it plays with the screen
off exactly as it does in Chrome, and updates itself whenever the site does.
The site vouches for the app in `/.well-known/assetlinks.json`; without that
file Chrome shows an address bar over it.

Home-screen widgets play a room right there, without opening anything:

- **a room**: choose one when you place it (long-press it later to change).
  Tap it to play, tap again to pause. While it plays, the room's field (the
  player's drifting bands, warm on its loudest sound) moves; paused, it
  holds still and loses its colour. The mark opens the app.
- **every room**: all nine in a list. Tap one to play it, tap it again to
  pause; the strip at the top drifts with whatever is playing.

Both follow the app's night palette, darkening as the night goes on. Long
pressing the app icon offers the first four rooms as shortcuts.

The widgets have their own player (`PlaybackService`, `Engine`): the same
recordings from `sounds/`, downloaded once and kept, looped and sealed the
way the web app does it, mixed at the same levels and speeds, with a limiter
and fades. It keeps playing with the screen off, pauses for calls and when
headphones come out, and shows the usual controls on the lock screen.

`.dev/android_gen.js` writes everything the app knows about the rooms from
this page: `rooms.json`, `Rooms.java`, and each room's field as a drawable.
The test suite fails if any of it is stale. The field's motion is an
animation the launcher runs, so it costs murmur nothing.

Launchers ignore fonts bundled in an app, so the widgets set their words in
Figtree themselves (`Type.java`) and hand them over as pictures. The widget
picker shows images of the real widgets (`res/drawable-nodpi/preview_*`).

Build (JDK 17, Android SDK 36):

    cd android
    ./gradlew assembleRelease     # app/build/outputs/apk/release/app-release.apk

Release builds are signed with the key in `~/.murmur/` (never committed). Its
fingerprint is the one in `assetlinks.json`; a different key means Chrome
will not trust the app, and an update signed with another key will not
install over the old one. Back that folder up.

To try a branch, point a build at its preview:
`./gradlew assembleRelease -PmurmurHost=<preview host>`.

## Sounds

The rooms' recordings live in `sounds/`. Every one comes from
[Freesound](https://freesound.org) and is public domain (CC0 1.0);
[`sounds/CREDITS.md`](sounds/CREDITS.md) names the source, recordist and
window of each. They were chosen and prepared by the pipeline in
`.dev/sounds/`:

1. **Search** (`scrape.py`): Freesound, CC0 only, with the licence re-checked
   on each sound's own page. One request a second.
2. **Score** (`analyse.py`): a CLAP audio-text model scores every 10 s of each
   candidate against what the sound should be and what it must not contain
   (speech, music, wind on the microphone, passing cars...), and finds the
   steadiest, cleanest window with a start and end that sound alike.
3. **Choose** (`picks.json`): by a person, from that ranking and the
   uploader's own description. Copyrighted material uploaded as CC0 by
   someone who does not own it is excluded by hand (`brief.json` says why).
4. **Render** (`render.py`): a seamless loop (equal-power crossfade, length
   tuned so rhythms stay in step), half a second of its own continuation at
   either end, matched to -24 LUFS with a loop-aware peak limiter, AAC
   96 kb/s. The file name carries a fingerprint of its content.
5. **Verify**: the file is decoded again, sealed exactly as the app seals it,
   and the step across the loop point is measured against the steps around it.

AAC keeps how a sound sounds, not its exact waveform, so the app *seals* each
loop after decoding: the last 50 ms before the loop point are blended into the
padding's copy of the same moment, making the wrap continuous to the sample.

`publish.py` writes the table of recordings into `index.html` and regenerates
the credits.

## Running it

There is no build step. The entire app is one self-contained `index.html`.

```bash
# any static server works
python -m http.server 8000
# then open http://localhost:8000
```

Opening the file directly with `file://` also mostly works, but the YouTube
iframe API prefers a real origin, so a local server is the better bet.

## Deploying

Vercel serves `index.html` as a static file: no framework, no config, no build.

## Notes

- Audio starts only after your first interaction with the page (browser autoplay
  policy).
- Speed steps in 0.25× increments; that is the finest the YouTube player allows.
- YouTube sounds stop when a phone's screen turns off; the rooms and the
  built-in sounds do not.
- If the video stutters, switch it to **fit**: it letterboxes instead of
  cropping, which makes YouTube serve a stream sized to the device.
- Choosing a room replaces what is playing. If you have changed the mix by
  hand, you are asked first.

## Development

No build step. The app is one self-contained `index.html`.

```bash
python -m http.server 8000      # then open http://localhost:8000
node .dev/stamp.js              # after any change to index.html
node .dev/verify.js             # behaviour, in a stub DOM
node .dev/audit.js              # adversarial edge cases
node .dev/ios.js                # iPhone, Android and desktop paths
node .dev/browser.js            # laid-out boxes in real Chrome
node .dev/browser_selftest.js   # proves the browser checks still catch real bugs
python .dev/make_icons.py       # regenerate the PWA icon set
```

`.dev/verify.js` executes the app's real IIFE in a stub DOM and asserts on
behaviour (volume maths, share round-trip, the fresh start, rooms, the sleep
timer, XSS resistance) as well as the source itself. `.dev/browser.js`
measures the real page in Chrome, including that a reload starts fresh and
that the phone transport row never wraps. None of them has a dependency:
plain Node.

## Licence

**Copyright © 2026 Stephen Rowley. All rights reserved.**

This is proprietary software, not open source. The code is publicly visible
for reference only: viewing it grants you no licence to use, copy, modify,
host or distribute it. See [LICENSE](LICENSE) for the full terms, and contact
the owner for any licensing enquiry.

The exception is the recordings in `sounds/`: they are not ours to restrict.
Each was released into the public domain (CC0 1.0) by its recordist and stays
that way; see [`sounds/CREDITS.md`](sounds/CREDITS.md).
