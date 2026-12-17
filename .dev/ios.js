#!/usr/bin/env node
/* Run the real app under an iPhone user agent and assert the behaviour
   changes, rather than trusting that the code reads correctly.
   Run: node .dev/ios.js */

const fs = require("fs");
const vm = require("vm");
const path = require("path");
const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");

let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log("  PASS  " + name); }
  else { fail++; console.log("  FAIL  " + name + (extra ? "  :: " + extra : "")); }
}

const IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) " +
  "AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";
const MAC_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) " +
  "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";

function run(ua, touchPoints, opts) {
  let audioSession = null, sessionAtBirth = null;
  opts = opts || {};
  const byId = {};
  const listeners = {};
  const audios = [];
  /* Timers are held, not run, so a test can say when time passes. */
  const timers = [];
  let busGain = null;
  function mkEl(tag) {
    const el = {
      tagName: (tag || "div").toUpperCase(), children: [], style: { setProperty(){} },
      _classes: new Set(), _listeners: {}, _attrs: {},
    /* A row is built with createElement and given an id afterwards, so the
       stub registers ids on assignment the way a real document finds them. */
    set id(v){ this._id = v; byId[v] = this; }, get id(){ return this._id; },
      set className(v){ this._classes = new Set(String(v).split(/\s+/).filter(Boolean)); },
      get className(){ return [...this._classes].join(" "); },
      set innerHTML(v){
        this._html = v; this.children = [];
        /* Every id in the markup, with whether that tag carries `disabled`
           and any title: enough for the app to find and drive its controls. */
        const tags = String(v).match(/<[a-zA-Z][^>]*>/g) || [];
        for (const t of tags) {
          const id = (t.match(/id="([^"]+)"/) || [])[1];
          if (!id) continue;
          const c = mkEl((t.match(/^<(\w+)/) || [])[1]);
          c.id = id;
          if (/\sdisabled(?=[\s>])/.test(t)) c.disabled = true;
          const ti = t.match(/\stitle="([^"]*)"/);
          if (ti) c.title = ti[1];
          /* The per-layer level is a div, not an input: inertness is carried
             by aria-disabled now, and the drag wiring bails out on it. */
          const ad = t.match(/\saria-disabled="([^"]*)"/);
          if (ad) c.setAttribute("aria-disabled", ad[1]);
          this.appendChild(c); byId[id] = c;
        }
      },
      get innerHTML(){ return this._html || ""; },
      textContent: "", value: "", checked: false, hidden: false, title: "", disabled: false,
      addEventListener(ev, fn){ (this._listeners[ev] = this._listeners[ev] || []).push(fn); },
      setAttribute(k,v){ this._attrs[k]=v; }, getAttribute(k){ return this._attrs[k]; },
      removeAttribute(k){ delete this._attrs[k]; if(k==="title") this.title=""; },
      appendChild(c){ this.children.push(c); c.parentNode = this; return c; },
      remove(){ if(this.parentNode){ const i=this.parentNode.children.indexOf(this); if(i>=0) this.parentNode.children.splice(i,1); } },
      _all(){ const out=[]; (function walk(n){ n.children.forEach(c=>{ out.push(c); walk(c); }); })(this); return out; },
      _match(sel, n){ return sel.split(",").map(s=>s.trim()).some(s =>
        s.startsWith("#") ? n.id === s.slice(1)
        : s.startsWith(".") ? n._classes.has(s.slice(1)) : n.tagName === s.toUpperCase()); },
      querySelector(sel){ return this._all().find(n => this._match(sel, n)) || null; },
      querySelectorAll(sel){ return this._all().filter(n => this._match(sel, n)); },
      focus(){},
      /* For audio elements: whether it was asked to play, and is paused. */
      paused: true, loop: false, src: "",
      play(){ this.plays = (this.plays || 0) + 1; this.paused = false; return Promise.resolve(); },
      pause(){ this.paused = true; }
    };
    if (el.tagName === "AUDIO") audios.push(el);
    el.classList = {
      add:(...c)=>c.forEach(x=>el._classes.add(x)), remove:(...c)=>c.forEach(x=>el._classes.delete(x)),
      toggle:(c,f)=>{ f ? el._classes.add(c) : el._classes.delete(c); }, contains:(c)=>el._classes.has(c)
    };
    return el;
  }
  ["grid","empty","now","starters","presets","mixes","yours","mixActs","masterRow","soundsHint",
   "toast","urlInput","btnAdd","btnPlayAll","btnStopAll","btnWake","wakeRow","masterVol","btnSave",
   "btnShare","btnSleep","sleepLabel","btnOpenSounds","btnRooms","btnBuild","btnOpenAdd","addPanel",
   "sheetSounds","sheetRooms","mixname","sum","shade","catch","tbar","tname","tdim","tplay","tfit",
   "texit","dlg","dlgTitle","dlgBody","dlgInput","dlgOk","dlgCancel","synths","update","btnUpdate",
   "btnUpdateLater","videoCaveat","stage"
  ].forEach(id => { byId[id] = mkEl("div"); byId[id].id = id; });
  byId.masterVol.value="100"; byId.masterVol.min="0"; byId.masterVol.max="100";
  byId.tdim.value="35";
  /* These carry the `hidden` attribute in the real markup. */
  byId.videoCaveat.hidden = true; byId.update.hidden = true;

  const store = {};
  const body = mkEl("body");
  let ctxResumes = 0;
  const sandbox = {
    document: { body, hidden:false, visibilityState:"visible", activeElement:null,
      getElementById: id => byId[id] || null, createElement: mkEl,
      createTextNode: t => ({ textContent: String(t), children: [] }),
      addEventListener(ev,fn){ (listeners[ev]=listeners[ev]||[]).push(fn); },
      querySelector: () => null,
      querySelectorAll: () => [] },
    localStorage: { getItem: k => (k in store ? store[k] : null),
      setItem: (k,v) => { store[k]=String(v); }, removeItem: k => { delete store[k]; } },
    navigator: Object.assign({ userAgent: ua, maxTouchPoints: touchPoints,
      mediaSession:{ metadata:null, playbackState:"none", setActionHandler(){} },
      clipboard:{ writeText:()=>Promise.resolve() } },
      /* Only Chromium ships Wake Lock; Safari has never had it. */
      opts.wakeLock ? { wakeLock:{ request:()=>Promise.resolve({release(){}}) } } : {},
      /* Safari 17+ has the Audio Session API. The type a context was born
         under is recorded, because setting it afterwards does nothing. */
      opts.audioSession ? { audioSession: (audioSession = { type: "auto" }) } : {}),
    MediaMetadata: function(o){ Object.assign(this,o); },
    AudioContext: function(){
      sessionAtBirth = audioSession ? audioSession.type : null;
      const ctx = this;
      const mk=(t)=>{const n={type:t,connect(x){ if (x === ctx.destination && n.gain) busGain = n.gain; return x;},disconnect(){},start(){},stop(){}};return n;};
      this.state="suspended"; this.currentTime=0; this.sampleRate=48000;
      this.destination=mk("destination");
      this.resume=()=>{ ctxResumes++; this.state="running"; return Promise.resolve(); };
      /* Gains record what is scheduled on them, on the audio clock. */
      this.createGain=()=>Object.assign(mk("gain"),{gain:{value:1, log:[], setTargetAtTime(){},
        cancelScheduledValues(t){ this.log.push(["cancel",t]); },
        setValueAtTime(v,t){ this.log.push(["set",v,t]); },
        setValueCurveAtTime(c,t,d){ this.log.push(["curve",Array.from(c),t,d]); } }});
      this.createOscillator=()=>Object.assign(mk("osc"),{frequency:{value:0},detune:{value:0}});
      this.createBiquadFilter=()=>Object.assign(mk("bq"),{frequency:{value:0},Q:{value:0},gain:{value:0}});
      this.createBufferSource=()=>Object.assign(mk("bs"),{buffer:null,loop:false,playbackRate:{value:1}});
      this.createBuffer=(c,l,r)=>({length:l,sampleRate:r,numberOfChannels:c,getChannelData:()=>new Float32Array(l)});
    },
    requestAnimationFrame: ()=>1, cancelAnimationFrame(){},
    setTimeout: (f,ms)=>{ timers.push({ f, ms, live: true }); return timers.length; },
    clearTimeout(id){ if (timers[id-1]) timers[id-1].live = false; },
    setInterval:()=>0, clearInterval(){},
    fetch: () => Promise.resolve({ ok:false }),
    console: { log(){}, warn(){}, error(){} },
    Math, Date, JSON, Object, Array, String, Number, isFinite, parseInt, parseFloat,
    decodeURIComponent, encodeURIComponent, RegExp, Float32Array,
    prompt: ()=>null, confirm: ()=>true, alert(){},
    Blob: function(parts, o){ this.size = parts[0].byteLength; this.type = o && o.type; },
    FileReader: function(){},
    URL: { createObjectURL:(b)=>"blob:murmur/" + b.type + "/" + b.size, revokeObjectURL(){} }
  };
  sandbox.window = { innerWidth:390, innerHeight:844, addEventListener(){},
    location:{origin:"https://x",pathname:"/",search:"",protocol:"https:",hostname:"x",hash:""},
    AudioContext: sandbox.AudioContext, document: sandbox.document };
  sandbox.location = sandbox.window.location;
  sandbox.history = { replaceState(){} };
  sandbox.URL = sandbox.URL;
  /* A YouTube player that records whether playVideo was ever called. onReady
     fires only when the harness drains it: in life it arrives well after
     `L.player = new YT.Player(...)` has returned, and firing it synchronously
     would leave L.player unassigned: an artifact, not a real behaviour. */
  let played = 0;
  let quality = null;
  const pendingReady = [];
  sandbox.YT = { Player: function(id,opts){
      this.opts=opts; this.destroy=()=>{}; this.setVolume=()=>{};
      this.getVideoData=()=>({}); this.playVideo=()=>{ played++; };
      this.pauseVideo=()=>{}; this.setPlaybackRate=()=>{}; this.seekTo=()=>{};
      this.getDuration=()=>36000; this.getPlaybackRate=()=>1;
      this.getPlaybackQuality=()=>quality;
      this.setPlaybackQuality=(v)=>{ quality=v; };
      this.getAvailablePlaybackRates=()=>[0.25,0.5,0.75,1,1.25,1.5,1.75,2];
      const self=this;
      if(opts && opts.events && opts.events.onReady){
        pendingReady.push(()=>opts.events.onReady({ target:self }));
      }
    },
    PlayerState:{ENDED:0,PLAYING:1,PAUSED:2} };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);

  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
  const app = scripts.find(s => s.includes("ambience.mixes.v1"));
  const probe = app.replace(/\}\)\(\);\s*$/,
   `  globalThis.__t={addLayer:addLayer,layers:function(){return layers;},
       removeLayer:removeLayer,isIOS:function(){return IS_IOS;},
       primeAudio:primeAudio,ctx:function(){return audioCtx;},
       /* The YouTube API never loads in a stub, so createPlayer parks its work
          in pendingCreates. Running it is what the script's onload would do. */
       enterTheatre:enterTheatre, exitTheatre:exitTheatre,
       playLayer:playLayer, stopLayer:stopLayer, setSleep:setSleep, effectiveVol:effectiveVol,
       setFadeFactor:function(v){ fadeFactor=v; }, updateMediaSession:updateMediaSession,
       apiArrive:function(){ apiReady=true;
         var q=pendingCreates.slice(); pendingCreates.length=0;
         q.forEach(function(f){ f(); }); }};
    })();`);
  vm.runInContext(probe, sandbox, { timeout: 5000 });

  const sessionNow = () => ({ now: audioSession && audioSession.type, atBirth: sessionAtBirth });
  const passTime = () => { const due = timers.filter(t => t.live); due.forEach(t => { t.live = false; try { t.f(); } catch (e) {} }); };
  return { sessionNow, audios, passTime, bus: () => busGain, nav: sandbox.navigator, T: sandbox.__t, byId, store, listeners, ctx: () => sandbox,
           played: () => played, resumes: () => ctxResumes,
           quality: () => quality,
           forceQuality: (v) => { quality = v; },
           /* Deliver the onReady callbacks the YouTube API would have sent. */
           drainReady: () => { sandbox.__t.apiArrive();
                               while (pendingReady.length) pendingReady.shift()(); },
           suspend: () => { const c = sandbox.__t.ctx(); if (c) c.state = "suspended"; } };
}

console.log("\n=== behaviour under an iPhone user agent ===\n");
const ios = run(IPHONE_UA, 5);
ok("IS_IOS is true on iPhone", ios.T.isIOS() === true);
ok("an iPhone is told, beside the link box, what it does to YouTube",
   ios.byId.videoCaveat.hidden === false && /screen locks/.test(ios.byId.videoCaveat.textContent) && /full volume/.test(ios.byId.videoCaveat.textContent));
ok("nothing is written to remember a dismissal: there is none", !("ambience.iosNote" in ios.store));

const v = ios.T.addLayer({ videoId: "x7SQaDTSrVg", volume: 70, autoplay: true });
ios.drainReady();                       // the YouTube API reports ready
ok("a video layer does NOT claim to be playing", v.playing === false,
   "playing=" + v.playing);
ok("iOS never calls playVideo() off the gesture", ios.played() === 0,
   "playVideo called " + ios.played() + "×");
ok("its volume control is inert", ios.byId["vol_" + v.uid] &&
   ios.byId["vol_" + v.uid].getAttribute("aria-disabled") === "true");
ok("the disabled slider explains why", /iOS does not allow/.test(
   (ios.byId["vol_" + v.uid] || {}).title || ""));
ok("the row says so in words, because a touchscreen shows no tooltip",
   ios.byId["status_" + v.uid] && ios.byId["status_" + v.uid].hidden === false &&
   /full volume/.test(ios.byId["status_" + v.uid].textContent));

const s = ios.T.addLayer({ synth: "rain", volume: 55, autoplay: true });
ok("a built-in sound DOES play", s.playing === true, "playing=" + s.playing);
ok("its volume control stays live", ios.byId["vol_" + s.uid] &&
   !ios.byId["vol_" + s.uid].getAttribute("aria-disabled"));

/* The touch handlers must actually resume a suspended context. */
ios.suspend();
const before = ios.resumes();
(ios.listeners.touchend || []).forEach(f => f());
ok("a touch resumes a suspended AudioContext", ios.resumes() > before,
   "resumes " + before + " → " + ios.resumes());


console.log("\n=== the same app on desktop is unchanged ===\n");
const mac = run(MAC_UA, 0);
ok("IS_IOS is false on desktop", mac.T.isIOS() === false);
ok("a desktop is not warned", mac.byId.videoCaveat.hidden === true);
const dv = mac.T.addLayer({ videoId: "x7SQaDTSrVg", volume: 70, autoplay: true });
mac.drainReady();                       // the YouTube API reports ready
ok("a video layer autoplays as before", dv.playing === true, "playing=" + dv.playing);
ok("playVideo() was actually called", mac.played() > 0);
ok("its volume control is live", mac.byId["vol_" + dv.uid] &&
   !mac.byId["vol_" + dv.uid].getAttribute("aria-disabled"));

console.log("\n=== Android: full capability, must NOT take the iOS path ===\n");
const ANDROIDS = {
  "Chrome on Android": "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36",
  "Samsung Internet": "Mozilla/5.0 (Linux; Android 13; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/23.0 Chrome/115.0.0.0 Mobile Safari/537.36",
  "Firefox on Android": "Mozilla/5.0 (Android 14; Mobile; rv:127.0) Gecko/127.0 Firefox/127.0"
};
for (const [name, ua] of Object.entries(ANDROIDS)) {
  /* Touch points are high on Android too: the iPadOS heuristic must not
     catch it, which it only avoids by also requiring "Macintosh". */
  const a = run(ua, 5, { wakeLock: true });
  ok(name + ": not treated as iOS", a.T.isIOS() === false);
  ok(name + ": told that YouTube stops with the screen off, and nothing about volume",
     a.byId.videoCaveat.hidden === false && /screen turns off/.test(a.byId.videoCaveat.textContent) && !/volume/.test(a.byId.videoCaveat.textContent));
  const al = a.T.addLayer({ videoId: "x7SQaDTSrVg", volume: 70, autoplay: true });
  a.drainReady();
  ok(name + ": video layer autoplays", al.playing === true);
  ok(name + ": volume slider is enabled",
     a.byId["vol_" + al.uid] && !a.byId["vol_" + al.uid].disabled);
  ok(name + ": a healthy row carries no status line", a.byId["status_" + al.uid].hidden === true);
  ok(name + ": the keep-awake switch is offered", a.byId.wakeRow.hidden === false);
}

console.log("\n=== Wake Lock honesty (Safari has no Wake Lock API) ===\n");
const noWake = run(IPHONE_UA, 5);                 // no wakeLock in navigator
ok("a switch that cannot work is not offered", noWake.byId.wakeRow.hidden === true);
const withWake = run(MAC_UA, 0, { wakeLock: true });
ok("it is offered where Wake Lock exists", withWake.byId.wakeRow.hidden === false);

console.log("\n=== video quality cap (battery / heat) ===\n");
const q = run(MAC_UA, 0, { wakeLock: true });
const ql = q.T.addLayer({ videoId: "x7SQaDTSrVg", volume: 70, autoplay: true });
q.drainReady();
ok("the player is created asking for the lowest quality",
   ql.player && ql.player.opts.playerVars.vq === "tiny");
ok("quality was actually set on the player", q.quality() === "tiny",
   "got " + q.quality());
/* YouTube raising quality unprompted must be corrected. */
q.forceQuality("hd1080");
ql.player.opts.events.onPlaybackQualityChange({ target: ql.player });
ok("an unprompted quality rise is pulled back down", q.quality() === "tiny",
   "got " + q.quality());
q.T.enterTheatre(ql);
ok("the visualised layer is given real resolution", q.quality() === "default",
   "got " + q.quality());
q.T.exitTheatre();
ok("leaving the visualiser caps it again", q.quality() === "tiny",
   "got " + q.quality());

console.log("\n=== the screen goes off (Safari 17+ Audio Session) ===\n");
const lock = run(IPHONE_UA, 5, { audioSession: true });
ok("nothing claims the audio session before anything plays", lock.sessionNow().atBirth === null);
lock.T.addLayer({ synth: "rain", volume: 55, autoplay: true });
ok("the built-in sounds ask to keep playing with the screen off",
   lock.sessionNow().now === "playback", JSON.stringify(lock.sessionNow()));
ok("and ask before the audio starts, since asking later does nothing",
   lock.sessionNow().atBirth === "playback", JSON.stringify(lock.sessionNow()));
const old = run(IPHONE_UA, 5);                    // Safari 16 and earlier: no API
let threw = null;
try { old.T.addLayer({ synth: "rain", volume: 55, autoplay: true }); } catch (e) { threw = e.message; }
ok("a phone without the API still plays", threw === null, threw);

console.log("\n=== Android: the screen goes off ===\n");
const ANDROID_UA = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36";
const and = run(ANDROID_UA, 5);
ok("nothing extra plays before a sound does", and.audios.length === 0);
const as = and.T.addLayer({ synth: "rain", volume: 55, autoplay: true });
const keep = and.audios[0];
ok("a built-in sound brings an audio element with it, so Chrome keeps the page awake",
   !!keep && keep.plays >= 1 && keep.paused === false);
ok("it loops, so it lasts as long as the sound", !!keep && keep.loop === true);
ok("it is a clip the page made, not a download", !!keep && /^blob:murmur\/audio\/wav\/160044$/.test(keep.src), keep && keep.src);
and.T.stopLayer(as);
ok("it waits for the fade before letting go", keep.paused === false);
and.passTime();
ok("then pauses, so a paused mix costs nothing", keep.paused === true);
and.T.playLayer(as);
ok("and comes back when the sound does", keep.paused === false && keep.plays >= 2);
ok("the notification says the room, in the app's own voice",
   and.nav.mediaSession.metadata && and.nav.mediaSession.metadata.title === "your mix" &&
   and.nav.mediaSession.metadata.artist === "murmur");
ok("a YouTube-only mix does not hold the phone awake for nothing", (() => {
  const y = run(ANDROID_UA, 5);
  y.T.addLayer({ videoId: "x7SQaDTSrVg", volume: 70, autoplay: true }); y.drainReady();
  return y.audios.length === 0; })());
const iph = run(IPHONE_UA, 5, { audioSession: true });
iph.T.addLayer({ synth: "rain", volume: 55, autoplay: true });
ok("an iPhone does not need the extra element (the audio session does it)", iph.audios.length === 0);
const desk = run(MAC_UA, 0);
desk.T.addLayer({ synth: "rain", volume: 55, autoplay: true });
ok("nor does a desktop", desk.audios.length === 0);

console.log("\n=== the sleep timer, with the screen off ===\n");
/* With the screen off, page timers may not run. The fade has to be on the
   audio clock already, scheduled the moment the timer is set. */
const sl = run(ANDROID_UA, 5);
const sr = sl.T.addLayer({ synth: "rain", volume: 55, autoplay: true });
const bus = sl.bus();
ok("the built-in sounds reach the speakers through one bus", !!bus);
sl.T.setSleep(15);
const curve = bus && bus.log.filter(e => e[0] === "curve").pop();
ok("setting the timer writes the fade onto the audio clock", !!curve);
if (curve) {
  const [, values, start, dur] = curve;
  ok("the fade starts thirty seconds before the end", Math.abs(start - (15*60 - 30)) < 2, "start " + start);
  ok("and lasts thirty seconds", Math.abs(dur - 30) < 0.01, "dur " + dur);
  ok("it ends in silence", values[values.length - 1] === 0 && values[0] === 1);
}
sl.T.playLayer(sr, true);                           // no fade-in: the stub has no frames
const full = sl.T.effectiveVol(sr);
sl.T.setFadeFactor(0.2);
ok("a built-in sound is not faded twice by the old timer",
   full > 0 && sl.T.effectiveVol(sr) === full, full + " then " + sl.T.effectiveVol(sr));
sl.T.setFadeFactor(1);
const mark = bus.log.length;
sl.T.setSleep(0);
const after = bus.log.slice(mark);
ok("cancelling clears the schedule and restores full level",
   after.some(e => e[0] === "cancel") && after.some(e => e[0] === "set" && e[1] === 1) && !after.some(e => e[0] === "curve"));
const late = run(ANDROID_UA, 5);
late.T.setSleep(30);                                // timer first, sound later
late.T.addLayer({ synth: "waves", volume: 55, autoplay: true });
ok("a sound added after the timer is set still fades with it",
   !!late.bus() && late.bus().log.some(e => e[0] === "curve"));

console.log("\n" + pass + " passed, " + fail + " failed\n");
process.exit(fail ? 1 : 0);
