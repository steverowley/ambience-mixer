#!/usr/bin/env node
/* Verifies the app logic against the real index.html by running its actual
   IIFE in a stub DOM. No dependencies. Run: node .dev/verify.js */

const fs = require("fs");
const vm = require("vm");
const path = require("path");

const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log("  PASS  " + name); }
  else { fail++; console.log("  FAIL  " + name + (extra ? "  :: " + extra : "")); }
}

/* ---------- 1. Static assertions ---------- */
console.log("\n[static]");

ok("nothing animates on its own", !/animation:[^;}]*infinite/.test(html));
/* The control's class is rewritten on every paint, so it must keep its base
   class. Assigning "wave" here silently deleted .band from the element on
   first paint and collapsed the row onto one clipped line. */
ok("paintWave keeps the control's base class",
   /w\.className=L\.volume>0\?"band":"band off"/.test(html));
ok("extractId catch-all removed", !/m=input\.match\(\/\(\[a-zA-Z0-9_-\]\{11\}\)\/\)/.test(html));
/* None in the stylesheet. The field paints soft bands on a canvas, which
   is the subject of the screen rather than decoration on a control. */
ok("no CSS gradients anywhere", !/(linear|radial|conic)-gradient\(/.test(html));
ok("no backdrop-filter is left to pay for", !/backdrop-filter:\s*blur/.test(html));
ok("manifest linked", /<link rel="manifest"/.test(html));
ok("service worker registered", /navigator\.serviceWorker\.register/.test(html));
ok("perceptual volume curve", /function perceptual\(v\)\{ return v\*v\/100; \}/.test(html));
ok("fade engine uses one rAF loop", /rampRAF=requestAnimationFrame\(stepRamps\)/.test(html));
ok("equal-power fade curve", /Math\.sin\(p\*Math\.PI\/2\)/.test(html));
ok("media session handlers registered", /setActionHandler/.test(html));
ok("hashchange listener", /addEventListener\("hashchange"/.test(html));
ok("retry control in the row", /id="retry_'\+L\.uid/.test(html));
ok("proprietary licence header in html", /All rights reserved/.test(html));
ok("renderTitle exists for narrow updates", /function renderTitle\(L\)\{/.test(html));
ok("fetchTitle uses renderTitle not renderLayers", /L\.title=d\.title; renderTitle\(L\)/.test(html));
ok("no native prompt() calls", !/(?:^|[^a-zA-Z.])(?:window\.)?prompt\(/m.test(html.replace(/promptCopy/g,"X").replace(/Native prompt\(\)\/confirm\(\)/g,"X")));
ok("no native confirm() calls", !/(?:^|[^a-zA-Z.])(?:window\.)?confirm\(/m.test(html.replace(/askConfirm/g,"X").replace(/Native prompt\(\)\/confirm\(\)/g,"X")));
ok("in-app dialog markup present", /id="dlg"[^>]*role="dialog"/.test(html));
ok("dialog is aria-modal", /aria-modal="true"/.test(html));
ok("one typeface, actually loaded", /family=Figtree:wght@300;400;500/.test(html));
ok("no second family is loaded", !/family=(Inter|Fraunces)/.test(html));
ok("play/pause are SVG, not text glyphs", !/>\s*[▶⏸]\s*</.test(html) && !/textContent\s*=\s*[^;]*[▶⏸]/.test(html));
ok("play icon is defined once as a constant", /var ICON_PLAY=/.test(html));
ok("pause icon is defined once as a constant", /var ICON_PAUSE=/.test(html));
ok("setPlayIcon keeps the accessible name in sync",
   /btn\.setAttribute\("aria-label",playing\?"Pause":"Play"\)/.test(html));
ok("theatre play button is initialised", /setPlayIcon\(tplay,false\)/.test(html));
/* [hidden] at 0,1,0 lost to any class that set display, twice. */
ok("[hidden] always wins", /\[hidden\]\{display:none !important\}/.test(html));
ok("icons inherit their control's colour", /button svg\{fill:currentColor\}/.test(html));
ok("no em dashes anywhere in the shipped file", html.indexOf("\u2014") === -1);

console.log("\n[fresh start]");
/* Every visit starts fresh: nothing about the last soundscape is written,
   and anything an older build wrote is cleared on arrival. */
ok("no session is written", !/setItem\(\s*SESSION_KEY/.test(html) && !/SESSION_KEY/.test(html));
ok("a stale session from an older build is cleared",
   /localStorage\.removeItem\("ambience\.session\.v1"\)/.test(html));
ok("there is no restore path", !/restoreSession|showResume|id="resume"/.test(html));
ok("a shared link is stripped from the address bar once read",
   /history\.replaceState\(null,"",location\.pathname\+location\.search\)/.test(html));

console.log("\n[simplified]");
ok("solo is gone", !/soloLayer|toggleSolo|id="solo_/.test(html));
ok("the loop switch is gone", !/id="loop_'/.test(html));
ok("JSON export and import are gone", !/exportMixes|importMixes|id="fileImport"/.test(html));
ok("clear all is gone", !/btnClearAll|clearAll\(/.test(html));
ok("the settings sheet is gone", !/sheetMore|btnOpenMore/.test(html));
ok("per-sound play buttons are gone", !/id="pp_'\+L\.uid/.test(html));
ok("exactly two sheets", (html.match(/<section class="sheet"/g) || []).length === 2);
ok("the transport row is one round button and two words",
   /<div class="acts">[\s\S]*?id="btnOpenSounds"[\s\S]*?id="btnSleep"[\s\S]*?<\/div>/.test(html) &&
   !/<div class="acts">[\s\S]{0,1200}btnOpenMixes/.test(html));

/* ---------- 2. Runtime ---------- */
console.log("\n[runtime]");

const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
const app = scripts.find(s => s.includes("ambience.mixes.v1"));
if (!app) { console.log("  FAIL  could not extract app script"); process.exit(1); }

const byId = {};
function mkEl(tag) {
  const el = {
    tagName: (tag || "div").toUpperCase(),
    children: [], style: { setProperty(){} },
    _classes: new Set(), _listeners: {}, _attrs: {},
    /* A row is built with createElement and given an id afterwards, so the
       stub registers ids on assignment the way a real document finds them. */
    set id(v){ this._id = v; byId[v] = this; }, get id(){ return this._id; },
    set className(v){ this._classes = new Set(String(v).split(/\s+/).filter(Boolean)); },
    get className(){ return [...this._classes].join(" "); },
    set innerHTML(v){
      this._html = v; this.children = [];
      [...String(v).matchAll(/<[a-zA-Z][^>]*>/g)].forEach(t => {
        const id = (t[0].match(/id="([^"]+)"/) || [])[1]; if (!id) return;
        const c = mkEl((t[0].match(/^<(\w+)/) || [])[1]); c.id = id;
        if (/\shidden(?=[\s>])/.test(t[0])) c.hidden = true;
        this.appendChild(c); byId[id] = c;
      });
    },
    get innerHTML(){ return this._html || ""; },
    textContent: "", value: "", checked: false, hidden: false, title: "",
    addEventListener(ev, fn){ (this._listeners[ev] = this._listeners[ev] || []).push(fn); },
    dispatch(ev, arg){ (this._listeners[ev]||[]).forEach(f=>f(arg||{target:this,preventDefault(){}})); },
    click(){ this.dispatch("click"); },
    setAttribute(k,v){ this._attrs[k]=v; }, getAttribute(k){ return this._attrs[k]; },
    removeAttribute(k){ delete this._attrs[k]; if(k==="title") this.title=""; },
    appendChild(c){ this.children.push(c); c.parentNode = this; return c; },
    remove(){ if(this.parentNode){ const i=this.parentNode.children.indexOf(this); if(i>=0) this.parentNode.children.splice(i,1); } },
    _all(){ const out=[]; (function walk(n){ n.children.forEach(c=>{ out.push(c); walk(c); }); })(this); return out; },
    _match(sel, n){ return sel.split(",").map(s=>s.trim()).some(s =>
      s.startsWith("#") ? n.id === s.slice(1)
      : s.startsWith(".") ? n._classes.has(s.slice(1))
      : s.startsWith("[") ? (s === "[data-close]" ? n._attrs["data-close"] != null : false)
      : n.tagName === s.toUpperCase()); },
    querySelector(sel){ return this._all().find(n => this._match(sel, n)) || null; },
    querySelectorAll(sel){ return this._all().filter(n => this._match(sel, n)); },
    focus(){}
  };
  el.classList = {
    add:(...c)=>c.forEach(x=>el._classes.add(x)),
    remove:(...c)=>c.forEach(x=>el._classes.delete(x)),
    toggle:(c,f)=>{ (f===undefined ? !el._classes.has(c) : f) ? el._classes.add(c) : el._classes.delete(c); },
    contains:(c)=>el._classes.has(c)
  };
  return el;
}
const IDS = ["grid","empty","now","starters","presets","mixes","yours","mixActs","masterRow",
  "soundsHint","toast","urlInput","btnAdd","btnPlayAll","btnStopAll","btnWake","wakeRow","masterVol",
  "btnSave","btnShare","btnSleep","sleepLabel","btnOpenSounds","btnRooms","btnBuild","btnOpenAdd",
  "addPanel","sheetSounds","sheetRooms","mixname","sum","shade","catch","tbar","tname","tdim",
  "tplay","tfit","texit","dlg","dlgTitle","dlgBody","dlgInput","dlgOk","dlgCancel","synths",
  "update","btnUpdate","btnUpdateLater","videoCaveat","stage"];
IDS.forEach(id => { byId[id] = mkEl("div"); byId[id].id = id; });
["now","yours","mixActs","addPanel","sheetSounds","sheetRooms","dlg","update","videoCaveat","btnStopAll"]
  .forEach(id => { byId[id].hidden = true; });
byId.masterVol.value="100"; byId.masterVol.min="0"; byId.masterVol.max="100";
byId.tdim.value="35"; byId.tdim.min="0"; byId.tdim.max="85";

/* What an older build would have left behind. Arriving must clear it and
   must not bring any of it back. */
const store = { "ambience.session.v1": JSON.stringify({ v:2, name:"Rainy night",
  layers:[{ kind:"wa", synth:"rain", volume:60, tone:50 }] }) };
const localStorage = {
  getItem: k => (k in store ? store[k] : null),
  setItem: (k,v) => { store[k] = String(v); },
  removeItem: k => { delete store[k]; }
};
const body = mkEl("body");
const document_ = {
  body, hidden:false, visibilityState:"visible", activeElement:null,
  getElementById: id => byId[id] || null, createElement: mkEl,
  createTextNode: t => ({ textContent: String(t), children: [] }),
  addEventListener(){}, querySelector(){ return null; }, querySelectorAll(){ return []; }
};
const mediaActions = {};
const replaced = [];
const loc = { origin:"https://x", pathname:"/", search:"", protocol:"https:", hostname:"x", hash:"" };
let soundsDown = false, decodes = 0; const fetched = [];
const sandbox = {
  document: document_, localStorage,
  window: { innerWidth:1280, innerHeight:800, addEventListener(){}, location: loc },
  location: loc,
  history: { replaceState(s,t,u){ replaced.push(u); loc.hash = ""; const q = u.indexOf("?"); loc.search = q >= 0 ? u.slice(q).split("#")[0] : ""; } },
  navigator: {
    mediaSession: { metadata:null, playbackState:"none", setActionHandler(a,f){ mediaActions[a]=f; } },
    clipboard: { writeText: t => { sandbox.__copied = t; return Promise.resolve(); } }
  },
  MediaMetadata: function(o){ Object.assign(this,o); },
  /* Web Audio stub: records the graph so tests can assert it was built,
     without needing a real audio device. */
  AudioContext: function(){
    const mk = (type) => {
      const n = { type, _conns: [], connect(t){ this._conns.push(t); return t; }, disconnect(){},
        start(){ n._started = true; }, stop(){ n._stopped = true; } };
      return n;
    };
    this.state = "running"; this.currentTime = 0; this.sampleRate = 48000;
    this.destination = mk("destination");
    this.resume = () => { this.state = "running"; };
    this._created = [];
    const track = (n) => { this._created.push(n); return n; };
    this.createGain = () => track(Object.assign(mk("gain"), {
      gain: { value: 1, setTargetAtTime(v){ this.value = v; } } }));
    this.createOscillator = () => track(Object.assign(mk("osc"), {
      frequency: { value: 0 }, detune: { value: 0 } }));
    this.createBiquadFilter = () => track(Object.assign(mk("biquad"), {
      frequency: { value: 0 }, Q: { value: 0 }, gain: { value: 0 } }));
    this.createBufferSource = () => track(Object.assign(mk("bufsrc"), {
      buffer: null, loop: false, playbackRate: { value: 1 } }));
    this.createBuffer = (ch, len, rate) => ({
      length: len, sampleRate: rate, numberOfChannels: ch,
      getChannelData: () => new Float32Array(len) });
    /* A decoded recording: the loop plus half a second either side. */
    this.decodeAudioData = (bytes, ok) => {
      const meta = Object.values(sandbox.__SOUNDS || {})[0] || { loop: 60 };
      const len = Math.round((meta.loop + 1) * 48000), chans = [new Float32Array(len), new Float32Array(len)];
      const buf = { length: len, sampleRate: 48000, numberOfChannels: 2, duration: len / 48000,
        getChannelData: (c) => chans[c] };
      decodes++;
      if (ok) ok(buf);
      return Promise.resolve(buf);
    };
  },
  requestAnimationFrame: () => 1, cancelAnimationFrame(){},
  setTimeout: ()=>0, clearTimeout(){}, setInterval(){ return 0; }, clearInterval(){},
  /* Sound files answer; anything else (YouTube's oEmbed) does not. A test
     can make the sounds fail too. */
  fetch: (u) => String(u).indexOf("/sounds/") === 0 && !soundsDown
    ? (fetched.push(String(u)), Promise.resolve({ ok:true, arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)) }))
    : Promise.resolve({ ok:false, status: 503 }),
  console, Math, Date, JSON, Object, Array, String, Number, isFinite, parseInt, parseFloat,
  decodeURIComponent, encodeURIComponent, RegExp, Float32Array, URL,
  YT: { Player: function(id,opts){ this.opts=opts; this.destroy=()=>{}; this.setVolume=v=>{this._v=v;};
        this.getVideoData=()=>({ title:"A TEN HOUR UPLOAD | 4K | NO ADS" });
        this.playVideo=()=>{}; this.pauseVideo=()=>{};
        this.setPlaybackRate=()=>{}; this.seekTo=()=>{}; this.getDuration=()=>36000;
        this.getAvailablePlaybackRates=()=>[0.25,0.5,0.75,1,1.25,1.5,1.75,2]; },
       PlayerState:{ENDED:0,PLAYING:1,PAUSED:2} }
};
sandbox.window.document = document_;
sandbox.window.AudioContext = sandbox.AudioContext;
sandbox.globalThis = sandbox;
vm.createContext(sandbox);

const probe = app.replace(/\}\)\(\);\s*$/,
 `  globalThis.__t={extractId:extractId, PRESETS:PRESETS, effectiveVol:effectiveVol, perceptual:perceptual,
      setFade:function(v){fadeFactor=v;}, fade:function(){return fadeFactor;},
      addLayer:addLayer, layers:function(){return layers;},
      renderMixes:renderMixes, loadMixes:loadMixes, storeMixes:storeMixes, loadMix:loadMix,
      encodeMix:encodeMix, decodeMix:decodeMix, loadFromHash:loadFromHash, loadFromQuery:loadFromQuery, afterRoomAddress:afterRoomAddress, ctx:function(){ return audioCtx; }, roomSlug:roomSlug,
      enterTheatre:enterTheatre, exitTheatre:exitTheatre, theatre:function(){return theatreLayer;},
      toggleMute:toggleMute, loadPreset:loadPreset, name:function(){return currentMixName;},
      edited:function(v){ if(v!=null) edited=v; return edited; },
      SYNTHS:SYNTHS, synthMeta:synthMeta, isSynth:isSynth, toneLabel:toneLabel,
      applyTone:applyTone, ctx:function(){return audioCtx;}, applyVolume:applyVolume,
      removeLayer:removeLayer, removeAll:removeAll, playLayer:playLayer, stopLayer:stopLayer,
      shareMix:shareMix, updateMediaSession:updateMediaSession, syncTitleFromPlayer:syncTitleFromPlayer,
      currentMixData:currentMixData, nextSleep:nextSleep, setSleep:setSleep,
      sleepMins:function(){return sleepMins;}, sleepWords:sleepWords,
      SOUNDS:SOUNDS, soundMeta:soundMeta, forget:function(k){ delete soundBuffers[k]; }, sealLoop:sealLoop, retryLayer:retryLayer, bus:function(){return busNode;},
      apiArrive:function(){ apiReady=true; var q=pendingCreates.slice(); pendingCreates.length=0;
        q.forEach(function(f){ f(); }); }};
})();`);

try { vm.runInContext(probe, sandbox, { timeout: 5000 }); }
catch (e) { console.log("  FAIL  app threw on init :: " + e.message); process.exit(1); }
const T = sandbox.__t;
ok("app initialises without throwing", !!T);

/* ---- arriving ---- */
ok("arriving clears an older build's stored session", !("ambience.session.v1" in store));
ok("arriving loads nothing", T.layers().length === 0);
ok("arriving shows the rooms", byId.empty.hidden === false);
ok("arriving hides the player", byId.now.hidden === true);
ok("every room is offered on arrival",
   byId.starters.children.length === T.PRESETS.length, byId.starters.children.length + " rows");
ok("every room is offered in the rooms sheet too",
   byId.presets.children.length === T.PRESETS.length);
ok("with no mix there is nothing to save or share", byId.mixActs.hidden === true);
ok("the sleep timer starts off", T.sleepMins() === 0 && byId.sleepLabel.textContent === "sleep timer");

// extractId
ok("extractId: bare ID", T.extractId("x7SQaDTSrVg") === "x7SQaDTSrVg");
ok("extractId: watch URL", T.extractId("https://www.youtube.com/watch?v=x7SQaDTSrVg") === "x7SQaDTSrVg");
ok("extractId: youtu.be", T.extractId("https://youtu.be/x7SQaDTSrVg") === "x7SQaDTSrVg");
ok("extractId REJECTS Spotify", T.extractId("https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT") === null);
ok("extractId REJECTS prose", T.extractId("please play some rainfall for me") === null);

// perceptual curve
ok("perceptual(100) === 100", T.perceptual(100) === 100);
ok("perceptual(50) === 25 (not 50)", T.perceptual(50) === 25);
ok("perceptual(0) === 0", T.perceptual(0) === 0);

// volume + fade
const L1 = { volume: 100 };
ok("full volume at master 100", T.effectiveVol(L1) === 100, "got " + T.effectiveVol(L1));
T.setFade(0.5);
ok("fadeFactor halves output", T.effectiveVol(L1) === 50, "got " + T.effectiveVol(L1));
T.setFade(0);
ok("fade 0 silences", T.effectiveVol(L1) === 0);
T.setFade(1);
ok("muted layer is silent", T.effectiveVol({volume:100, muted:true}) === 0);
ok("per-layer fade multiplies", T.effectiveVol({volume:100, fade:0.25}) === 25);
ok("volume clamps to 0..100", T.effectiveVol({volume:100, fade:5}) === 100);

// share round-trip
const mix = [
  {videoId:"x7SQaDTSrVg", volume:76, speed:1,    muted:false},
  {videoId:"TpReQ1XXQzs", volume:42, speed:0.75, muted:true},
  {videoId:"4KzFe50RQkQ", volume:26, speed:1,    muted:false}
];
const enc = T.encodeMix(mix);
const dec = T.decodeMix(enc);
ok("share: encodes all layers", dec.length === 3, "got " + dec.length);
ok("share: preserves videoIds", dec.every((d,i) => d.videoId === mix[i].videoId));
ok("share: preserves volumes", dec.every((d,i) => d.volume === mix[i].volume));
ok("share: preserves speeds", dec.every((d,i) => d.speed === mix[i].speed), JSON.stringify(dec.map(d=>d.speed)));
ok("share: preserves muted flags", dec.every((d,i) => d.muted === mix[i].muted));
ok("share: URL-safe charset only", /^[A-Za-z0-9_\-.,]+$/.test(enc), enc);
ok("share: survives a full URL round-trip",
   T.decodeMix(new URL("https://x/#m=" + enc).hash.replace(/^#m=/, "")).length === 3);
ok("share: rejects junk ids", T.decodeMix("notanid.50.1.l,<script>.50.1.l").length === 0);
ok("share: clamps out-of-range volume", T.decodeMix("x7SQaDTSrVg.999.1.l")[0].volume === 100);
ok("share: tolerates empty input", T.decodeMix("").length === 0);

/* A shared link is the one thing that arrives with a mix in it. It loads
   paused, and is then taken out of the address bar so a reload is fresh. */
loc.hash = "#m=" + enc;
T.loadFromHash();
ok("a shared link loads its mix", T.layers().length === 3, T.layers().length + " layers");
ok("a shared mix waits for a tap", T.layers().every(L => !L.playing));
ok("a shared link is removed once read", replaced.length === 1 && loc.hash === "", JSON.stringify(replaced));
ok("a shared mix shows the player", byId.now.hidden === false && byId.empty.hidden === true);
T.removeAll();
ok("removing everything goes back to the rooms", byId.empty.hidden === false && byId.now.hidden === true);


/* The Android app plays the rooms itself and draws their fields, from
   files generated out of this page (.dev/android_gen.js). Same rooms, same
   recordings, same levels and speeds, or the phone plays something else. */
const fs_ = require("fs"), path_ = require("path");
const staleAndroid = require("./android_gen.js").stale();
ok("the Android app's rooms are generated from this page and up to date", staleAndroid.length === 0,
   staleAndroid.join(", ") + " (run node .dev/android_gen.js)");
const roomsJson = JSON.parse(fs_.readFileSync(path_.join(__dirname, "..", "rooms.json"), "utf8"));
ok("every room the phone plays matches the room here, layer for layer",
   roomsJson.rooms.length === T.PRESETS.length && roomsJson.rooms.every((r, i) =>
     r.name === T.PRESETS[i].name && r.layers.length === T.PRESETS[i].layers.length &&
     r.layers.every((l, j) => { const p = T.PRESETS[i].layers[j];
       return l.r === p.r && l.v === p.v && l.s === (p.s || 1) && l.f === T.SOUNDS[p.r].f && l.loop === T.SOUNDS[p.r].loop; })));
const links = JSON.parse(fs_.readFileSync(path_.join(__dirname, "..", ".well-known/assetlinks.json"), "utf8"));
const gradle = fs_.readFileSync(path_.join(__dirname, "..", "android/app/build.gradle"), "utf8");
ok("the website vouches for the Android app by its package name",
   links.some(l => l.target.package_name === (/applicationId "([^"]+)"/.exec(gradle) || [])[1] && l.target.sha256_cert_fingerprints.length === 1));
/* The Android app's home-screen tiles open a room by name: ?room=rainy-night. */
const slugs = T.PRESETS.map(p => T.roomSlug(p.name));
ok("every room has its own address name", new Set(slugs).size === slugs.length && slugs.every(s => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(s)), slugs.join(" "));
ok("an accent does not change a room's address name", slugs.includes("corner-cafe"), slugs.join(" "));
replaced.length = 0; loc.search = "?room=rainy-night";
T.loadFromQuery();
const tileRoom = T.PRESETS.find(p => p.name === "Rainy night");
ok("a room address opens that room", T.layers().length === tileRoom.layers.length &&
   T.layers().every((L, i) => L.rec === tileRoom.layers[i].r), T.layers().map(L => L.rec).join(" "));
ok("and plays it straight away", T.layers().every(L => L.playing));
ok("a room address is removed once read", loc.search === "" && replaced.length === 1, JSON.stringify(replaced));
T.afterRoomAddress();
ok("where sound is allowed, a room address just plays", T.layers().every(L => L.playing));
T.ctx().state = "suspended"; const resumeWas = T.ctx().resume; T.ctx().resume = () => {};
T.afterRoomAddress();
ok("where the phone wants a touch first, the room waits paused instead of playing silence",
   T.layers().length === tileRoom.layers.length && T.layers().every(L => !L.playing));
ok("and says how to start it", /tap play to start/.test(byId.toast.textContent || ""), byId.toast.textContent);
T.ctx().resume = resumeWas; T.ctx().state = "running";
T.removeAll(); loc.search = "?room=no-such-room";
ok("an unknown room opens nothing", T.loadFromQuery() === false && T.layers().length === 0);
loc.search = "";

// XSS: a saved mix's name is user data
T.storeMixes({});
const evil = '<img src=x onerror="globalThis.__pwned=1">';
T.storeMixes({ [evil]: [{ kind:"wa", synth:"rain", volume:50 }] });
T.renderMixes();
const row = byId.mixes.children.find(c => c.classList.contains("mix"));
const nameSpan = row && row.querySelector(".n");
ok("a saved mix renders as a row", !!row);
ok("its name is set via textContent", nameSpan && nameSpan.textContent === evil);
ok("no script executed", sandbox.__pwned === undefined);
ok("the yours list appears once something is saved", byId.yours.hidden === false);
ok("a saved mix says how many sounds it holds", row && row.querySelector(".c").textContent === "one sound");
T.storeMixes({}); T.renderMixes();
ok("the yours list hides again when empty", byId.yours.hidden === true);

// mute
const A = T.addLayer({videoId:"x7SQaDTSrVg", title:"A", volume:80});
const B = T.addLayer({videoId:"TpReQ1XXQzs", title:"B", volume:80});
T.toggleMute(B);
ok("mute: silences that layer", T.effectiveVol(B) === 0);
ok("mute: preserves its volume value", B.volume === 80);
ok("mute: leaves other layers alone", T.effectiveVol(A) > 0);
ok("mute: the word says what it will do", byId["mute_" + B.uid].textContent === "unmute");
T.toggleMute(B);
ok("unmute restores", T.effectiveVol(B) > 0);
ok("with a mix there is something to save and share", byId.mixActs.hidden === false);

// media session
T.updateMediaSession();
ok("media session metadata set", !!sandbox.navigator.mediaSession.metadata);
ok("media session has artwork", (sandbox.navigator.mediaSession.metadata.artwork||[]).length === 2);
ok("media session registers play", typeof mediaActions.play === "function");
ok("media session registers pause", typeof mediaActions.pause === "function");
ok("media session registers stop", typeof mediaActions.stop === "function");
T.removeAll();

/* ---- rooms ---- */
console.log("\n[rooms]");
const rainy = T.PRESETS.find(p => p.name === "Rainy night");
T.loadPreset(rainy);
ok("choosing a room loads its sounds", T.layers().length === rainy.layers.length);
ok("the room's name is the title", T.name() === "Rainy night" && byId.mixname.textContent === "Rainy night");
ok("its sounds carry short written names, not upload titles",
   T.layers().map(L => L.title).join("|") === rainy.layers.map(l => l.n).join("|"),
   T.layers().map(L => L.title).join("|"));
T.apiArrive();
const first = T.layers()[0];
T.syncTitleFromPlayer(first);
ok("YouTube's title never replaces a written name", first.title === "rain on the window", first.title);
ok("the rooms sheet marks the room you are in",
   byId.presets.children.some(li => li.querySelector(".c").textContent === "playing now"));
const fire = T.PRESETS.find(p => p.name === "Fireside");
T.loadPreset(fire);
ok("moving to another room is free: no question asked", byId.dlg.hidden === true && T.name() === "Fireside");
ok("and it replaces rather than stacks", T.layers().length === fire.layers.length);
T.edited(true);
T.loadPreset(rainy);
ok("a mix changed by hand gets one question before it goes", byId.dlg.hidden === false);
ok("and nothing is replaced until it is answered", T.name() === "Fireside");
byId.dlgCancel.click();
T.edited(false);
const saved = T.currentMixData();
ok("a saved mix keeps the written names", saved.every(d => d.named === true));
T.removeAll();
T.loadMix("mine", saved);
ok("loading a saved mix brings the names back",
   T.layers()[0].title === fire.layers[0].n && T.layers()[0].named === true);
ok("every room's sounds all have short names",
   T.PRESETS.every(p => p.layers.every(l => typeof l.n === "string" && l.n.length > 2 && l.n.length < 40)));
ok("loadMix skips a corrupt saved layer rather than throwing", (function(){
  try { T.loadMix("bad", [null, 7, { videoId:"nope" }, { synth:"nope" }, { synth:"rain", volume:40 }]); }
  catch (e) { console.log("      threw: " + e.message); return false; }
  if (T.layers().length !== 1) console.log("      layers: " + T.layers().length);
  return T.layers().length === 1;
})());
T.removeAll();

/* ---- sleep timer ---- */
console.log("\n[sleep timer]");
const steps = [];
for (let i = 0; i < 5; i++){ T.nextSleep(); steps.push(T.sleepMins()); }
ok("each tap moves to the next length and round to off", steps.join(",") === "15,30,60,120,0", steps.join(","));
T.setSleep(60);
ok("the label speaks the time left in words", byId.sleepLabel.textContent === "an hour", byId.sleepLabel.textContent);
ok("the label is never a number", !/\d/.test(byId.sleepLabel.textContent));
ok("the words never show a clock",
   [120,90,61,45,30,16,9,3,0.5].map(m => T.sleepWords(m*60000)).every(w => !/\d/.test(w)));
T.setFade(0.3); T.setSleep(0);
ok("cancelling the timer restores full level", T.fade() === 1);
ok("and the label returns to the timer's name", byId.sleepLabel.textContent === "sleep timer");

// ---- Web Audio synth layers ----
console.log("\n[web audio]");
ok("seven built-in sounds offered", T.SYNTHS.length === 7, "got " + T.SYNTHS.length);
ok("every synth has id, name and cue", T.SYNTHS.every(s => s.id && s.name && s.cue));
ok("synthMeta finds a known id", !!T.synthMeta("rain"));
ok("synthMeta rejects an unknown id", T.synthMeta("nope") === null);
ok("toneLabel is a word, not a number", T.toneLabel(50) === "balanced");
ok("toneLabel spans the range", new Set([0,25,50,75,100].map(T.toneLabel)).size === 5);
ok("every built-in sound is offered as a choice", byId.synths.children.length === 7);

let builtAll = true, reachedDest = true;
for (const s of T.SYNTHS) {
  const L = T.addLayer({ synth: s.id, volume: 60, autoplay: false });
  if (!L.wa) { builtAll = false; console.log("      " + s.id + ": no graph"); continue; }
  if (!L.wa.out._conns.length) { reachedDest = false; console.log("      " + s.id + ": not connected"); }
  if (!L.wa.srcs.length) { builtAll = false; console.log("      " + s.id + ": no sources"); }
}
ok("all seven synths build a graph", builtAll);
ok("every synth connects to the destination", reachedDest);
ok("every synth layer is immediately ready (no network wait)", T.layers().every(L => !T.isSynth(L) || L.ready));
ok("synth sources are started", T.layers().every(L => !L.wa || L.wa.srcs.every(s => s._started)));

const rain = T.layers().find(L => L.synth === "rain");
ok("synth layer is flagged as such", T.isSynth(rain));
ok("synth layer takes the sound's name, in the app's voice", rain.title === "rain", rain.title);
ok("synth layer has a tone, not a speed", rain.tone === 50);

const toneBefore = JSON.stringify(T.ctx()._created.map(n => n.frequency && n.frequency.value));
rain.tone = 95; T.applyTone(rain);
const toneAfter = JSON.stringify(T.ctx()._created.map(n => n.frequency && n.frequency.value));
ok("tone control changes the graph", toneBefore !== toneAfter);

rain.volume = 100; rain.fade = 1; T.applyVolume(rain);
const loud = rain.wa.out.gain.value;
rain.volume = 25; T.applyVolume(rain);
const quiet = rain.wa.out.gain.value;
ok("synth volume routes through its gain node", loud > quiet, `${loud} vs ${quiet}`);
ok("synth gain is normalised 0..1", loud <= 1 && loud > 0, String(loud));
T.toggleMute(rain);
ok("mute silences a synth layer", rain.wa.out.gain.value === 0);
T.toggleMute(rain);

const countBefore = T.layers().length;
T.removeLayer(rain);
ok("removing a synth layer drops it", T.layers().length === countBefore - 1);
ok("removing a synth layer stops its sources", rain.wa === null);

T.removeAll();
const mixed = T.encodeMix([
  { kind: "wa", synth: "waves", volume: 70, tone: 30, muted: false },
  { kind: "yt", videoId: "x7SQaDTSrVg", volume: 40, speed: 0.75, muted: false }
]);
const back = T.decodeMix(mixed);
ok("share encodes a mixed soundscape", back.length === 2, mixed);
ok("share round-trips the synth id", back[0].synth === "waves");
ok("share round-trips the tone", back[0].tone === 30, String(back[0].tone));
ok("share still round-trips the video layer", back[1].videoId === "x7SQaDTSrVg" && back[1].speed === 0.75);
ok("share stays URL-safe with synths", /^[A-Za-z0-9_\-.,]+$/.test(mixed), mixed);
ok("share rejects an unknown synth id", T.decodeMix("snotreal.50.50.l").length === 0);

console.log("\n[guards]");
ok("theatre refuses a synth layer", (function(){
  const s = T.addLayer({ synth:"rain", volume:50, autoplay:false });
  T.enterTheatre(s);
  const blocked = T.theatre() !== s;
  T.exitTheatre(); T.removeAll();
  return blocked;
})());
ok("every video layer loops", (function(){
  const v = T.addLayer({ videoId:"x7SQaDTSrVg", volume:50, autoplay:false });
  const r = v.loop === true; T.removeAll(); return r;
})());
ok("a finished non-looping video stops claiming to play",
   /ENDED\)\{[\s\S]{0,400}else\s*\{\s*L\.playing=false/.test(html));
ok("duplicate videos are refused", /already in the mix/.test(html));
ok("retry rebuilds the player inside the stage, where it lives",
   /function retryLayer\(L\)\{[\s\S]{0,700}var t=thumbOf\(L\);/.test(html));
ok("removing a video layer takes its player box out of the stage",
   /function removeLayer\(L\)\{[\s\S]{0,500}var t=thumbOf\(L\); if\(t&&t\.remove\) t\.remove\(\);/.test(html));

// ---- stale-build detection ----
console.log("\n[updates]");
const sw = fs.readFileSync(path.join(__dirname, "..", "sw.js"), "utf8");
ok("a waiting worker surfaces an update offer", /sw\.state==="installed" && navigator\.serviceWorker\.controller\) showUpdate\(\)/.test(html));
ok("updates are re-checked when the tab returns", /if\(!document\.hidden\) reg\.update\(\)/.test(html));
ok("the update offer never reloads on its own", /btnUpdate"\)\.addEventListener/.test(html) && !/showUpdate\(\)\{[\s\S]{0,200}location\.reload/.test(html));
ok("the offer is honest that reloading stops the sound", /reloading stops the sound/.test(html));
ok("the waiting worker is told to activate", /postMessage\("skipWaiting"\)/.test(html));
ok("the worker honours skipWaiting", /e\.data === "skipWaiting"/.test(sw));
/* The cache name is a hash of index.html, so the shell cannot change
   without sw.js changing too. Run node .dev/stamp.js after editing. */
const CR = String.fromCharCode(13);
const shellTag = "murmur-" + require("crypto").createHash("sha1")
  .update(html.split(CR).join("")).digest("hex").slice(0, 8);
ok("the service worker is stamped with the current shell",
   sw.indexOf('var CACHE = "' + shellTag + '"') !== -1, "stale stamp: run node .dev/stamp.js");
ok("later dismisses without reloading", /btnUpdateLater[\s\S]{0,140}hidden=true/.test(html));

// ---- iOS platform handling ----
console.log("\n[ios]");
ok("iOS is detected", /iPad\|iPhone\|iPod/.test(html));
ok("iPadOS masquerading as Mac is caught", /Macintosh.*maxTouchPoints>1/.test(html));
ok("audio is primed on first touch", /\["touchend","pointerdown","keydown"\]/.test(html));
ok("priming is passive so it never blocks scrolling", /primeAudio,\{passive:true\}/.test(html));
ok("autoplay is not attempted for iOS video layers", /if\(IS_IOS\)\{ L\.playing=false; renderPlaying\(L\); \}/.test(html));
ok("the volume control is inert for iOS video layers", /IS_IOS && !synth\)\?' aria-disabled="true"/.test(html));
ok("nobody is warned about YouTube on arrival: the rooms have neither problem", !/id="iosNote"/.test(html));
ok("the caveat sits beside the link box, hidden unless on a phone", /<p class="note" id="videoCaveat" hidden><\/p>/.test(html));
ok("it says both things an iPhone does to a video", /YouTube sounds stop when the screen locks, and play at full volume/.test(html));

// ---- start position ----
console.log("\n[start position]");
ok("every layer is seeked to the beginning", /seekTo\(0,true\)/.test(html));
ok("no random start offset remains", !/Math\.random\(\)\*\(d-30\)/.test(html));
ok("a loop restart returns to the beginning", /seekTo\(0\)/.test(html));
[["https://www.youtube.com/watch?v=x7SQaDTSrVg&t=120", "&t= seconds"],
 ["https://www.youtube.com/watch?v=x7SQaDTSrVg&t=1h20m5s", "&t= h/m/s"],
 ["https://youtu.be/x7SQaDTSrVg?t=3600", "youtu.be ?t="],
 ["https://youtu.be/x7SQaDTSrVg?si=abc&t=99", "share link with ?si= and &t="],
 ["https://www.youtube.com/watch?t=90&v=x7SQaDTSrVg", "timecode before v="],
 ["https://www.youtube.com/embed/x7SQaDTSrVg?start=240", "embed ?start="],
 ["https://www.youtube.com/live/x7SQaDTSrVg?t=55", "live ?t="],
 ["https://www.youtube.com/watch?v=x7SQaDTSrVg#t=30", "fragment #t="]
].forEach(([url, label]) => {
  ok("timecode ignored: " + label, T.extractId(url) === "x7SQaDTSrVg", "got " + T.extractId(url));
});

// ---- Indoor pool preset ----
console.log("\n[indoor pool]");
const pool = T.PRESETS.find(p => p.name === "Indoor pool");
ok("the preset exists", !!pool);
ok("it is offered first", T.PRESETS[0].name === "Indoor pool");
ok("it has five layers", pool && pool.layers.length === 5, pool && pool.layers.length);
ok("the blend keeps the levels and speeds it was built with", (function(){
  const want = { pool:[75,1], river_low:[89,0.75], swim_hall:[60,1], locker_room:[59,1], showers:[22,1] };
  return pool.layers.length === Object.keys(want).length &&
         pool.layers.every(l => want[l.r] && want[l.r][0] === l.v && want[l.r][1] === (l.s || 1));
})());
/* "Pool" also means snooker. Nothing in the pool room may be named so it
   reads that way, and its recordings are scored against billiard balls
   before they ship (.dev/sounds/brief.json). */
ok("nothing in the pool room reads as a snooker hall",
   !/pool hall|billiard|snooker/i.test(JSON.stringify(pool) + JSON.stringify(T.SOUNDS)));
ok("no room depends on YouTube any more", T.PRESETS.every(p => p.layers.every(l => !l.id)));
ok("a slowed layer is slowed on the recording itself", (() => {
  T.removeAll(); T.loadPreset(pool);
  const r = T.layers().find(L => L.rec === "river_low");
  return !!r && r.speed === 0.75; })());

// ---- battery / thermal ----
console.log("\n[battery]");
ok("video starts at the lowest quality", /vq:"tiny"/.test(html));
ok("the cap is re-asserted when YouTube raises it", /onPlaybackQualityChange:function\(\)\{ applyQuality\(L\); \}/.test(html));
ok("the visualised layer is allowed real resolution", /theatreLayer===L \? "default" : "tiny"/.test(html));
ok("leaving the visualiser drops quality again", /if\(was\) applyQuality\(was\)/.test(html));

// ---- the screen goes off ----
console.log("\n[screen off]");
const vercel = fs.readFileSync(path.join(__dirname, "..", "vercel.json"), "utf8");
ok("the site policy lets the page play the clip it makes (Android keep-awake)",
   /media-src 'self' blob:/.test(vercel) && /URL\.createObjectURL\(silentClip\(\)\)/.test(html));
ok("no built-in sound bypasses the bus that carries the sleep fade",
   !/\.connect\(ac\(\)\.destination\)/.test(html) && /g\.out\.connect\(bus\(\)\)/.test(html));

// ---- no toast for what the screen already shows ----
console.log("\n[quiet]");
const toasts = [...html.matchAll(/toast\(([^;]*)\);/g)].map(m => m[1]);
ok("no toast announces what a room or mix loaded", !toasts.some(t => /load/i.test(t)), toasts.join(" | "));
ok("no toast repeats the sleep timer's own label", !toasts.some(t => /fades out|timer off/.test(t)));
ok("no toast repeats a save the title already shows", !toasts.some(t => /saved/.test(t)));
ok("the sleep label is live, since no toast speaks for it", /id="sleepLabel" aria-live="polite"/.test(html));

// ---- recordings ----
/* Promises settle after the synchronous checks, so these run last. */
(async () => {
  console.log("\n[recordings]");
  const settle = () => new Promise(r => setImmediate(r));
  const keys = Object.keys(T.SOUNDS);
  sandbox.__SOUNDS = T.SOUNDS;
  ok("the app carries a table of recordings", keys.length > 0, keys.length + " sounds");
  const soundsDir = path.join(__dirname, "..", "sounds");
  ok("every recording it names is in sounds/",
     keys.every(k => fs.existsSync(path.join(soundsDir, T.SOUNDS[k].f))),
     keys.filter(k => !fs.existsSync(path.join(soundsDir, T.SOUNDS[k].f))).join(","));
  ok("every file name carries a fingerprint, so a cached copy is never stale",
     keys.every(k => new RegExp("^" + k + "\\.[0-9a-f]{8}\\.m4a$").test(T.SOUNDS[k].f)));
  const credits = fs.existsSync(path.join(soundsDir, "CREDITS.md")) ? fs.readFileSync(path.join(soundsDir, "CREDITS.md"), "utf8") : "";
  ok("every recording is credited, with its CC0 licence",
     keys.every(k => credits.includes(T.SOUNDS[k].f) && new RegExp(T.SOUNDS[k].f.replace(/\./g, "\\.") + ".*CC0").test(credits)));
  ok("no file in sounds/ is unaccounted for",
     fs.readdirSync(soundsDir).filter(f => f.endsWith(".m4a")).every(f => keys.some(k => T.SOUNDS[k].f === f)));
  ok("every room is built from recordings this app ships",
     T.PRESETS.every(p => p.layers.every(l => l.r && T.soundMeta(l.r))),
     T.PRESETS.flatMap(p => p.layers.filter(l => !(l.r && T.soundMeta(l.r))).map(l => p.name + ": " + (l.r || l.id))).join(", "));

  const k0 = keys[0];
  T.removeAll(); fetched.length = 0;
  const R = T.addLayer({ rec: k0, volume: 70, autoplay: true });
  ok("a recording is played on the device, like a built-in sound", R.kind === "wa" && T.isSynth(R));
  ok("it is named for what it is, not a file", R.title === T.SOUNDS[k0].n, R.title);
  await settle(); await settle(); await settle();
  ok("it fetches its own file", fetched[0] === "/sounds/" + T.SOUNDS[k0].f, fetched.join());
  const src = T.ctx()._created.filter(n => n.type === "bufsrc" && n.buffer && n.buffer.duration > 10).pop();
  ok("it loops", !!src && src.loop === true && src._started);
  ok("strictly inside the padding, on the sealed samples",
     !!src && Math.abs(src.loopStart - 0.5) < 1e-6 && Math.abs(src.loopEnd - (0.5 + T.SOUNDS[k0].loop)) < 1 / 48000,
     src && (src.loopStart + " .. " + src.loopEnd));
  ok("it reaches the speakers through the bus that carries the sleep fade",
     !!src && src._conns[0] === R.wa.out && R.wa.out._conns[0] === T.bus());
  ok("there is no tone control for a recording", !byId["tone_" + R.uid] && !byId["spd_" + R.uid]);

  const before = decodes;
  const R2 = T.addLayer({ rec: k0, volume: 40, autoplay: true });
  await settle(); await settle();
  ok("two rooms sharing a sound decode it once", decodes === before, (decodes - before) + " extra decodes");

  const enc = T.encodeMix(T.currentMixData());
  ok("a shared link carries a recording by name", enc.indexOf("r" + k0 + ".70") === 0, enc);
  const dec = T.decodeMix(enc);
  ok("and brings it back", dec.length === 2 && dec[0].rec === k0 && dec[0].volume === 70);
  ok("a YouTube id that happens to begin with r is still a video",
     T.decodeMix("rAbCdEfGhIj.50.100.l")[0].videoId === "rAbCdEfGhIj");
  ok("as is one that begins with s", T.decodeMix("sAbCdEfGhIj.50.100.l")[0].videoId === "sAbCdEfGhIj");
  ok("an unknown recording in a link is dropped, not guessed", T.decodeMix("rnotasound.50.0.l").length === 0);
  T.removeAll(); T.loadMix("x", [{ rec: k0, volume: 33, title: "kept", named: true }, { rec: "gone", volume: 10 }]);
  ok("a saved mix brings its recordings back, and skips one that no longer exists",
     T.layers().length === 1 && T.layers()[0].rec === k0 && T.layers()[0].volume === 33);

  /* The network is down: the row says so and offers to try again. */
  T.removeAll(); soundsDown = true;
  const k1 = keys[1] || k0;
  T.forget(k1);                       /* an earlier test may have it cached */
  const D = T.addLayer({ rec: k1, volume: 50, autoplay: true });
  await settle(); await settle(); await settle();
  ok("a recording that cannot load says so", !!D.unavailable && /connection/.test(D.unavailable), D.unavailable);
  ok("and offers to try again", byId["retry_" + D.uid] && byId["retry_" + D.uid].hidden === false);
  soundsDown = false;
  T.retryLayer(D);
  await settle(); await settle(); await settle();
  ok("trying again really tries again", !D.unavailable && D.wa && D.wa.srcs.length === 1);

  /* sealLoop: a loop whose two encoded copies of the loop point disagree. */
  const sr = 48000, loop = 2, n = loop * sr, pad = sr / 2, len = n + 2 * pad;
  const rnd = (seed => () => ((seed = (seed * 16807) % 2147483647) / 2147483647) - 0.5)(7);
  const base = Float32Array.from({ length: n }, () => rnd());
  const ch = new Float32Array(len);
  for (let i = 0; i < len; i++) ch[i] = base[((i - pad) % n + n) % n] + (i >= pad + n - 4000 ? 0.3 * rnd() : 0);
  const jump = (d) => Math.abs(d[pad + n - 1] - d[pad]) ;
  const step = (d) => { let s = 0; for (let i = pad + 1; i < pad + 5000; i++) s += Math.abs(d[i] - d[i - 1]); return s / 4999; };
  const buf = { sampleRate: sr, length: len, numberOfChannels: 1, getChannelData: () => ch };
  const raw = jump(ch) / step(ch);
  T.sealLoop(buf, loop);
  const sealed = jump(ch) / step(ch);
  ok("sealing makes the jump at the loop point an ordinary step", sealed < 1.5, raw.toFixed(2) + " -> " + sealed.toFixed(2));

  console.log("\n" + pass + " passed, " + fail + " failed\n");
  process.exit(fail ? 1 : 0);
})();
