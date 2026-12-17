#!/usr/bin/env node
/* Bug hunt: drive the real app through hostile and edge-case sequences and
   assert invariants, rather than testing the happy path.

   This is deliberately adversarial: corrupt saved data, rapid toggling,
   removal mid-fade, states the UI cannot reach but data can.
   Run: node .dev/audit.js */

const fs = require("fs");
const vm = require("vm");
const path = require("path");

const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
let issues = [];
function bug(severity, area, what) { issues.push({ severity, area, what }); }

/* ---------- static invariants ---------- */

// 1. Every visit starts fresh: nothing may write the soundscape to storage.
const writes = [...html.matchAll(/localStorage\.setItem\(([^,]+),/g)].map(m => m[1].trim());
for (const k of writes) {
  if (!/^(LS_KEY|"ambience\.iosNote")$/.test(k)) {
    bug("HIGH", "fresh start", `localStorage.setItem(${k}) writes something other than saved mixes or the iOS dismissal: a visit would no longer start fresh`);
  }
}

// 2. Theatre mode is video-only; nothing should be able to target a synth.
if (!/function enterTheatre\(L\)\{[\s\S]{0,400}isSynth\(L\)\) return/.test(html)) {
  bug("HIGH", "theatre", "enterTheatre() has no guard against synth layers");
}

// 3. Unguarded element lookups, but only for IDs that some row variant omits.
const variantOnly = ["spd_", "tone_", "tv_", "retry_"];
const idRefs = [...html.matchAll(/document\.getElementById\("(\w+_)"\+L\.uid\)(\.\w+)/g)];
for (const m of idRefs) {
  if (variantOnly.includes(m[1])) {
    bug("HIGH", "render", `unguarded getElementById("${m[1]}") + ${m[2]}: that element is absent on the other row variant, so this throws`);
  }
}

// 4. Timers that must be cleared on teardown.
for (const t of ["sleepTimer", "sleepTick", "idleT", "toastT"]) {
  const set = (html.match(new RegExp(`${t}\\s*=\\s*set(Timeout|Interval)`, "g")) || []).length;
  const clear = (html.match(new RegExp(`clear(Timeout|Interval)\\(${t}\\)`, "g")) || []).length;
  if (set && !clear) bug("MEDIUM", "timers", `${t} is set but never cleared`);
}

// 5. ENDED with loop off leaves the row claiming to play.
if (/ENDED && L\.loop/.test(html) && !/ENDED[\s\S]{0,200}else[\s\S]{0,60}playing=false/.test(html)) {
  bug("MEDIUM", "playback", "when a video ends and does not loop, L.playing is never cleared");
}

/* ---------- runtime: drive the app ---------- */
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);
const app = scripts.find(s => s.includes("ambience.mixes.v1"));

const byId = {};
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
      [...String(v).matchAll(/id="([^"]+)"/g)].map(m => m[1]).forEach(id => {
        const c = mkEl("div"); c.id = id; this.appendChild(c); byId[id] = c;
      });
    },
    get innerHTML(){ return this._html || ""; },
    textContent: "", value: "", checked: false, hidden: false, title: "",
    addEventListener(ev, fn){ (this._listeners[ev] = this._listeners[ev] || []).push(fn); },
    click(){ (this._listeners.click || []).forEach(f => f({ target: this, preventDefault(){} })); },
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
    focus(){}
  };
  el.classList = {
    add:(...c)=>c.forEach(x=>el._classes.add(x)), remove:(...c)=>c.forEach(x=>el._classes.delete(x)),
    toggle:(c,f)=>{ (f===undefined ? !el._classes.has(c) : f) ? el._classes.add(c) : el._classes.delete(c); },
    contains:(c)=>el._classes.has(c)
  };
  return el;
}
["grid","empty","now","starters","presets","mixes","yours","mixActs","masterRow","soundsHint",
 "toast","urlInput","btnAdd","btnPlayAll","btnStopAll","btnWake","wakeRow","masterVol","btnSave",
 "btnShare","btnSleep","sleepLabel","btnOpenSounds","btnRooms","btnBuild","btnOpenAdd","addPanel",
 "sheetSounds","sheetRooms","mixname","sum","shade","catch","tbar","tname","tdim","tplay","tfit",
 "texit","dlg","dlgTitle","dlgBody","dlgInput","dlgOk","dlgCancel","synths","update","btnUpdate",
 "btnUpdateLater","iosNote","btnIosOk","stage"
].forEach(id => { byId[id] = mkEl("div"); byId[id].id = id; });
byId.masterVol.value="100"; byId.masterVol.min="0"; byId.masterVol.max="100";
byId.tdim.value="35"; byId.tdim.min="0"; byId.tdim.max="85";
["dlg","sheetSounds","sheetRooms","addPanel"].forEach(id => { byId[id].hidden = true; });

const store = {};
const body = mkEl("body");
const sandbox = {
  document: { body, hidden:false, visibilityState:"visible", activeElement:null,
    getElementById: id => byId[id] || null, createElement: mkEl,
    createTextNode: t => ({ textContent: String(t), children: [] }),
    addEventListener(){}, querySelector(){return null;}, querySelectorAll(){return [];} },
  localStorage: { getItem: k => (k in store ? store[k] : null),
    setItem: (k,v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
  window: { innerWidth:1280, innerHeight:800, addEventListener(){},
            location:{origin:"https://x",pathname:"/",search:"",protocol:"https:",hostname:"x",hash:""} },
  location: { origin:"https://x", pathname:"/", search:"", protocol:"https:", hostname:"x", hash:"" },
  history: { replaceState(){} },
  navigator: { mediaSession:{ metadata:null, playbackState:"none", setActionHandler(){} },
               clipboard:{ writeText:()=>Promise.resolve() } },
  MediaMetadata: function(o){ Object.assign(this,o); },
  AudioContext: function(){
    const mk=(t)=>{const n={type:t,_conns:[],connect(x){this._conns.push(x);return x;},disconnect(){n._disc=true;},
      start(){n._started=true;},stop(){n._stopped=true;}};return n;};
    this.state="running"; this.currentTime=0; this.sampleRate=48000;
    this.destination=mk("destination"); this.resume=()=>{this.state="running";};
    this.createGain=()=>Object.assign(mk("gain"),{gain:{value:1,setTargetAtTime(v){this.value=v;}}});
    this.createOscillator=()=>Object.assign(mk("osc"),{frequency:{value:0},detune:{value:0}});
    this.createBiquadFilter=()=>Object.assign(mk("biquad"),{frequency:{value:0},Q:{value:0},gain:{value:0}});
    this.createBufferSource=()=>Object.assign(mk("bufsrc"),{buffer:null,loop:false,playbackRate:{value:1}});
    this.createBuffer=(c,l,r)=>({length:l,sampleRate:r,numberOfChannels:c,getChannelData:()=>new Float32Array(l)});
  },
  requestAnimationFrame: () => 1, cancelAnimationFrame(){},
  setTimeout: ()=>0, clearTimeout(){}, setInterval(){ return 0; }, clearInterval(){},
  fetch: () => Promise.resolve({ ok:false }),
  console: { log(){}, warn(){}, error(){} },
  Math, Date, JSON, Object, Array, String, Number, isFinite, parseInt, parseFloat,
  decodeURIComponent, encodeURIComponent, RegExp, Float32Array, URL,
  YT: { Player: function(id,opts){ this.opts=opts; this.destroy=()=>{this._destroyed=true;};
        this.setVolume=v=>{this._v=v;}; this.getVideoData=()=>({}); this.playVideo=()=>{this._playing=true;};
        this.pauseVideo=()=>{this._playing=false;}; this.setPlaybackRate=()=>{}; this.seekTo=()=>{};
        this.getDuration=()=>36000; this.getAvailablePlaybackRates=()=>[0.25,0.5,0.75,1,1.25,1.5,1.75,2]; },
      PlayerState:{ENDED:0,PLAYING:1,PAUSED:2} }
};
sandbox.window.document = sandbox.document;
sandbox.window.AudioContext = sandbox.AudioContext;
sandbox.globalThis = sandbox;
vm.createContext(sandbox);

const probe = app.replace(/\}\)\(\);\s*$/,
 `  globalThis.__t={addLayer:addLayer,removeLayer:removeLayer,removeAll:removeAll,layers:function(){return layers;},
     playLayer:playLayer,stopLayer:stopLayer,playAll:playAll,stopAll:stopAll,
     effectiveVol:effectiveVol,applyVolume:applyVolume,toggleMute:toggleMute,
     enterTheatre:enterTheatre,exitTheatre:exitTheatre,
     theatre:function(){return theatreLayer;},setSleep:setSleep,fade:function(){return fadeFactor;},
     ramps:function(){return ramps;},encodeMix:encodeMix,decodeMix:decodeMix,
     storeMixes:storeMixes,loadMixes:loadMixes,loadMix:loadMix,renderMixes:renderMixes,
     loadPreset:loadPreset,PRESETS:PRESETS,name:function(){return currentMixName;},
     isSynth:isSynth,retryLayer:retryLayer,
     master:function(v){ if(v!=null) masterVolume=v; return masterVolume; }};
})();`);

try { vm.runInContext(probe, sandbox, { timeout: 5000 }); }
catch (e) { bug("CRITICAL", "init", "app threw on load: " + e.message); }
const T = sandbox.__t;

if (T) {
  const reset = () => { T.removeAll(); };

  // A. Theatre pointed at a synth layer.
  reset();
  const syn = T.addLayer({ synth: "rain", volume: 50, autoplay: false });
  try {
    T.enterTheatre(syn);
    if (T.theatre() === syn) bug("HIGH", "theatre", "enterTheatre() accepted a synth layer");
    T.exitTheatre();
  } catch (e) { bug("HIGH", "theatre", "enterTheatre() on a synth layer threw: " + e.message); }

  // B. Removing a layer mid-fade must not leave an orphaned ramp.
  reset();
  const a = T.addLayer({ videoId: "x7SQaDTSrVg", volume: 80, autoplay: false });
  a.ready = true;
  T.playLayer(a);
  const hadRamp = T.ramps().length > 0;
  T.removeLayer(a);
  if (hadRamp && T.ramps().some(r => r.L === a)) {
    bug("HIGH", "fade", "removeLayer() left a ramp pointing at a destroyed layer");
  }

  // C. Sleep timer then cancel: fadeFactor must not stick.
  reset();
  const d1 = T.addLayer({ videoId: "x7SQaDTSrVg", volume: 100, autoplay: false });
  d1.ready = true;
  T.setSleep(15);
  T.setSleep(0);
  if (T.fade() !== 1) bug("HIGH", "sleep", "cancelling the sleep timer left fadeFactor at " + T.fade());

  // D. A shared link naming a synth that does not exist.
  if (T.decodeMix("snotasynth.50.50.l").length) bug("MEDIUM", "share", "decodeMix accepted an unknown synth id");

  // E. Master volume 0 then mute/unmute: must not resurrect audio.
  reset();
  const g1 = T.addLayer({ videoId: "x7SQaDTSrVg", volume: 80, autoplay: false });
  T.master(0);
  if (T.effectiveVol(g1) !== 0) bug("HIGH", "volume", "master at 0 does not silence a layer");
  T.toggleMute(g1); T.toggleMute(g1);
  if (T.effectiveVol(g1) !== 0) bug("HIGH", "volume", "mute/unmute cycle ignores master at 0");
  T.master(100);

  // F. Retry on a layer that was never unavailable.
  reset();
  const j1 = T.addLayer({ videoId: "x7SQaDTSrVg", volume: 60, autoplay: false });
  try { T.retryLayer(j1); } catch (e) { bug("LOW", "retry", "retryLayer threw on a healthy layer: " + e.message); }

  // G. Synth layer paused then played: graph must survive.
  reset();
  const k1 = T.addLayer({ synth: "waves", volume: 60, autoplay: false });
  T.playLayer(k1, true); T.stopLayer(k1, true); T.playLayer(k1, true);
  if (!k1.wa) bug("HIGH", "synth", "pausing then playing a synth layer destroyed its graph");

  // H. Corrupt saved mixes from storage must not break the app.
  reset();
  store["ambience.mixes.v1"] = JSON.stringify({ "weird": "not a list", "nulls": [null, null], "ok": [{ synth:"rain" }] });
  try { T.renderMixes(); } catch (e) { bug("HIGH", "saved mixes", "a corrupt saved mix breaks the rooms sheet: " + e.message); }
  try { T.loadMix("weird", "not a list"); T.loadMix("nulls", [null, null]); }
  catch (e) { bug("HIGH", "saved mixes", "loading a corrupt saved mix threw: " + e.message); }
  store["ambience.mixes.v1"] = "{not json";
  try { T.renderMixes(); } catch (e) { bug("HIGH", "saved mixes", "unparseable storage breaks the rooms sheet: " + e.message); }
  delete store["ambience.mixes.v1"];

  // I. Loading a room twice in a row must not stack its layers.
  reset();
  const p = T.PRESETS[1];
  T.loadPreset(p); T.loadPreset(p);
  if (T.layers().length !== p.layers.length) {
    bug("HIGH", "rooms", "choosing the same room twice left " + T.layers().length + " layers, not " + p.layers.length);
  }

  // J. Removing the last sound must forget the room's name.
  T.removeAll();
  if (T.name() !== null) bug("MEDIUM", "rooms", "removing every sound left the old room's name behind: " + T.name());

  // K. Nothing the app did in this whole run wrote a session.
  const keys = Object.keys(store).filter(k => k !== "ambience.mixes.v1" && k !== "ambience.iosNote");
  if (keys.length) bug("HIGH", "fresh start", "the app wrote " + keys.join(", ") + " to storage");
}

/* ---------- report ---------- */
const order = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };
issues.sort((a, b) => order[a.severity] - order[b.severity]);
console.log("\n=== murmur bug audit ===\n");
if (!issues.length) console.log("  No issues found.\n");
for (const i of issues) console.log(`  [${i.severity}] ${i.area}: ${i.what}`);
console.log(`\n  ${issues.length} issue(s)\n`);
/* In CI a found bug must fail the build; locally it is a report to read. */
if (process.argv.includes("--ci") && issues.some(i => i.severity !== "LOW")) process.exit(1);
