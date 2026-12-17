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
- **While listening** there is one transport button, **sounds**, and a
  **sleep timer** that steps through fifteen minutes, half an hour, an hour,
  two hours and off, fading out gently at the end.
- **Sounds**: each one is a row; drag across it to bring it closer or push it
  away. Behind its chevron are tone (built-in) or speed (YouTube), mute,
  show the video, and remove.
- **Built-in sounds**: seven sources synthesised in the browser with Web
  Audio: rain, waves, wind, stream, brown noise, pink noise and a drone. No
  download, no network, and they keep playing with the screen off: on iPhone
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

Playback speed is used as a mixing tool: YouTube preserves pitch when it changes
rate, so 0.75× or 0.5× lengthens and deepens a layer without sounding slowed:
thunder rolls further away, ice becomes a hull, a clock stops nagging.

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
- Mixing several videos works best with the screen on. Android may pause
  background audio when the screen sleeps.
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
