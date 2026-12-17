/* Layout and behaviour checks that need a real browser.
 *
 * Why this exists. verify.js, layout.js, ios.js and audit.js all read the
 * source, and the preview harness writes markup by hand. Every one of them
 * passed while the shipped app was visibly broken, three separate times:
 *
 *   the level control was a <button>, so a generic button{height:44px} rule
 *   centred and clipped it and the waveform vanished on every row;
 *
 *   paintWave rewrote the control's class to "wave" on first paint, deleting
 *   .band from the element, so the name, the distance and the waveform
 *   collapsed onto one 30px line;
 *
 *   body.theatre-on .page{display:none} hid the page, and the visualiser's
 *   video is a descendant of the page, so the visualiser showed nothing.
 *
 * None of those are visible in the source. All three are obvious the moment
 * something measures a laid-out box. That is the entire job of this file.
 *
 * No dependencies: Chrome is driven over the DevTools protocol using the
 * WebSocket and fetch that Node already ships with.
 *
 * Usage:  node .dev/browser.js [url]      default: the local index.html
 */
'use strict';

const { spawn } = require('child_process');
const http = require('http');
const { fileURLToPath } = require('url');
const fs = require('fs');
const os = require('os');
const path = require('path');

const PORT = 9411;
const TARGET = process.argv[2] ||
  require('url').pathToFileURL(path.resolve(__dirname, '..', 'index.html')).href;

let pass = 0, fail = 0;
function ok(name, cond, detail){
  if (cond){ pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (detail ? '  :: ' + detail : '')); }
}

function findChrome(){
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH;
  const guesses = process.platform === 'win32'
    ? [ process.env['PROGRAMFILES'] + '\\Google\\Chrome\\Application\\chrome.exe',
        process.env['PROGRAMFILES(X86)'] + '\\Google\\Chrome\\Application\\chrome.exe',
        process.env.LOCALAPPDATA + '\\Google\\Chrome\\Application\\chrome.exe' ]
    : [ '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable',
        '/usr/bin/chromium-browser', '/usr/bin/chromium',
        '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' ];
  return guesses.find(p => p && fs.existsSync(p)) || null;
}

/* The smallest usable DevTools client. */
function connect(url){
  return new Promise((res, rej) => {
    const ws = new WebSocket(url);
    const waiting = new Map();
    const events = [];
    let next = 1;
    ws.onopen = () => res({
      send(method, params){
        const id = next++;
        ws.send(JSON.stringify({ id, method, params: params || {} }));
        return new Promise((done, no) => {
          waiting.set(id, { done, no });
          setTimeout(() => {
            if (waiting.has(id)){ waiting.delete(id); no(new Error(method + ' timed out')); }
          }, 20000);
        });
      },
      events,
      close(){ try { ws.close(); } catch (e){} }
    });
    ws.onerror = () => rej(new Error('cannot open ' + url));
    ws.onmessage = (m) => {
      const msg = JSON.parse(m.data);
      if (msg.id && waiting.has(msg.id)){
        const w = waiting.get(msg.id); waiting.delete(msg.id);
        if (msg.error) w.no(new Error(msg.error.message)); else w.done(msg.result);
      } else if (msg.method) events.push(msg);
    };
  });
}

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function main(){
  const chrome = findChrome();
  if (!chrome){
    const msg = 'Chrome not found. Set CHROME_PATH to run these checks.';
    if (process.env.CI){ console.log('  FAIL  ' + msg); process.exit(1); }
    console.log('\n  SKIP  ' + msg + '\n');
    return;
  }

  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'murmur-cdp-'));
  const proc = spawn(chrome, [
    '--headless=new', '--remote-debugging-port=' + PORT, '--user-data-dir=' + profile,
    '--no-first-run', '--no-default-browser-check', '--disable-gpu',
    '--disable-extensions', '--mute-audio', '--window-size=1280,900',
    '--allow-file-access-from-files', 'about:blank'
  ], { stdio: 'ignore' });

  let server = null;
  try {
    let page = null;
    for (let i = 0; i < 60 && !page; i++){
      await sleep(250);
      try {
        const list = await (await fetch('http://127.0.0.1:' + PORT + '/json/list')).json();
        page = list.find(t => t.type === 'page' && t.webSocketDebuggerUrl);
      } catch (e){ /* not up yet */ }
    }
    if (!page) throw new Error('Chrome did not expose a page target');

    const cdp = await connect(page.webSocketDebuggerUrl);
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');

    const evaluate = async (expr) => {
      const r = await cdp.send('Runtime.evaluate',
        { expression: expr, returnByValue: true, awaitPromise: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ' ' +
        ((r.exceptionDetails.exception || {}).description || ''));
      return r.result.value;
    };

    /* A file is served over http rather than opened as file://. YouTube
       will not build a player for a file:// page, so the visualiser could
       only ever be half tested that way, and http is what ships. */
    let url = TARGET;
    if (TARGET.startsWith('file:')){
      const file = path.resolve(fileURLToPath(TARGET));
      const root = path.dirname(file), base = path.basename(file);
      const TYPES = { '.html':'text/html', '.js':'text/javascript', '.svg':'image/svg+xml',
        '.png':'image/png', '.ico':'image/x-icon', '.json':'application/json',
        '.webmanifest':'application/manifest+json', '.m4a':'audio/mp4', '.md':'text/markdown' };
      server = http.createServer((req, res) => {
        let rel = decodeURIComponent(req.url.split('?')[0]);
        if (rel === '/') rel = '/' + base;
        const f = path.resolve(root, '.' + rel);
        if (!f.startsWith(root + path.sep) || !fs.existsSync(f) || fs.statSync(f).isDirectory()){
          res.writeHead(404); res.end(); return; }
        res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' });
        fs.createReadStream(f).pipe(res);
      });
      await new Promise(r => server.listen(0, '127.0.0.1', r));
      url = 'http://127.0.0.1:' + server.address().port + '/' + base;
    }

    /* Navigate and wait for the page itself, not a guess at how long it
       takes: a slow runner is still on about:blank after a fixed sleep, and
       about:blank has no storage to read. */
    const go = async () => {
      await cdp.send('Page.navigate', { url });
      let st = '';
      for (let i = 0; i < 200; i++){
        await sleep(150);
        st = await evaluate('(() => location.href + " " + document.readyState)()').catch(e => 'threw ' + e.message);
        /* Parsed is enough: the app's own script has run by then. Waiting
           for "complete" also waits on YouTube's scripts, which on a CI
           runner can take longer than the whole check. */
        if (st.startsWith(url) && !st.endsWith('loading')) return;
      }
      throw new Error('the page did not finish loading: ' + url + ' (last seen: ' + st + ')');
    };

    console.log('\n=== murmur browser checks ===');
    console.log('  ' + url + '\n');

    /* Something an older build would have left behind, planted before the
       app loads. Arriving must clear it and must not bring it back. */
    await go();
    await sleep(1500);
    await evaluate(`(() => { localStorage.setItem("ambience.session.v1",
      JSON.stringify({ v:2, name:"Rainy night", layers:[{ kind:"wa", synth:"rain", volume:60 }] }));
      return 1; })()`);
    await go();
    await sleep(2500);

    /* ---- arriving ---- */
    const arrive = await evaluate(`(() => {
      const f = document.getElementById("field"); const fr = f.getBoundingClientRect();
      return { rows: document.querySelectorAll("#grid li").length,
        rooms: document.querySelectorAll("#starters .blend").length,
        emptyShown: !document.getElementById("empty").hidden,
        nowShown: !document.getElementById("now").hidden,
        stale: localStorage.getItem("ambience.session.v1"),
        fieldW: Math.round(fr.width), fieldH: Math.round(fr.height), vw: innerWidth, vh: innerHeight };
    })()`);
    ok('a visit starts with nothing loaded', arrive.rows === 0, 'rows=' + arrive.rows);
    ok('an older build\'s stored session is cleared on arrival', arrive.stale === null, String(arrive.stale));
    ok('arriving offers the rooms', arrive.emptyShown && arrive.rooms === 9, JSON.stringify(arrive));
    ok('arriving does not show the player', !arrive.nowShown);
    ok('the field fills the viewport',
      arrive.fieldW >= arrive.vw - 1 && arrive.fieldH >= arrive.vh - 1,
      arrive.fieldW + 'x' + arrive.fieldH + ' in ' + arrive.vw + 'x' + arrive.vh);

    /* Every room is laid out as a row someone can actually press. */
    const roomRows = await evaluate(`(() => [...document.querySelectorAll("#starters .blend")].map(b => {
      const r = b.getBoundingClientRect(), n = b.querySelector(".n"), go = b.querySelector(".go");
      const gr = go.getBoundingClientRect();
      return { h: Math.round(r.height), w: Math.round(r.width), overflow: b.scrollWidth > b.clientWidth + 1,
        name: n.textContent, nameW: Math.round(n.getBoundingClientRect().width), goW: Math.round(gr.width),
        goInside: gr.right <= r.right + 1 }; }))()`);
    ok('every room is tall enough to press', roomRows.every(r => r.h >= 44),
      roomRows.map(r => r.h).join(','));
    ok('no room overflows its row', roomRows.every(r => !r.overflow && r.goInside));
    ok('every room shows its name', roomRows.every(r => r.nameW > 20));
    ok('every room carries a visible play mark', roomRows.every(r => r.goW >= 24));

    /* [hidden] at specificity 0,1,0 used to lose to any class that set
       display, so "hidden" controls stayed on screen. Nothing hidden may
       take up any room. */
    const hiddenCheck = `(() => [...document.querySelectorAll("[hidden]")]
      .map(el => { const r = el.getBoundingClientRect();
        return { id: el.id || el.className, w: r.width, h: r.height }; })
      .filter(x => x.w > 0 || x.h > 0))()`;
    const leaky = await evaluate(hiddenCheck);
    ok('nothing hidden takes up space', leaky.length === 0, JSON.stringify(leaky.slice(0, 3)));

    /* The idle field draws before anything is chosen, so arriving is not a
       blank screen. */
    const painted0 = await evaluate(`(() => {
      const f = document.getElementById("field"); const g = f.getContext("2d");
      const d = g.getImageData(0, 0, f.width, f.height).data; let lit = 0;
      for (let i = 3; i < d.length; i += 400) if (d[i] > 3) lit++;
      return lit; })()`);
    ok('the field is drawn before anything is chosen', painted0 > 20, 'lit=' + painted0);

    /* ---- a room loads ---- */
    /* Watch the audio engine: every looping recording that starts. */
    await evaluate(`(() => { window.__srcs = [];
      const S = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function(){
        if (this.loop && this.buffer && this.buffer.duration > 20) window.__srcs.push(this);
        return S.apply(this, arguments); };
      return 1; })()`);
    const roomName = await evaluate(`(() => { const b = document.querySelectorAll("#starters .blend")[1];
      const n = b.querySelector(".n").textContent; b.click(); return n; })()`);
    await sleep(3000);
    const now = await evaluate(`(() => ({
      title: document.getElementById("mixname").textContent,
      nowShown: !document.getElementById("now").hidden,
      emptyShown: !document.getElementById("empty").hidden,
      rows: document.querySelectorAll("#grid li").length }))()`);
    ok('choosing a room shows the player', now.nowShown && !now.emptyShown, JSON.stringify(now));
    ok('the room\'s name is the title', now.title === roomName, now.title + ' vs ' + roomName);
    ok('its sounds are loaded', now.rows > 0, now.rows + ' rows');
    const leaky2 = await evaluate(hiddenCheck);
    ok('nothing hidden takes up space while listening', leaky2.length === 0, JSON.stringify(leaky2.slice(0, 3)));

    /* ---- the room is recordings, played by the device ---- */
    let rec = null;
    for (let i = 0; i < 40; i++) {
      rec = await evaluate(`(() => {
        const files = performance.getEntriesByType("resource").filter(e => e.name.includes("/sounds/"));
        return { rows: document.querySelectorAll("#grid li").length, started: (window.__srcs || []).length,
          files: files.map(e => ({ f: e.name.split("/sounds/")[1], status: e.responseStatus })),
          players: document.querySelectorAll("#stage .thumb").length,
          unavailable: [...document.querySelectorAll("#grid .status")].filter(p => !p.hidden).map(p => p.textContent) }; })()`);
      if (rec.started >= rec.rows) break;
      await sleep(250);
    }
    ok('every sound in the room is a recording that loaded and started', rec.started === rec.rows && rec.rows > 0, JSON.stringify(rec));
    ok('each one fetched its file', rec.files.length === rec.rows && rec.files.every(f => f.status === 200 || f.status === 0), JSON.stringify(rec.files));
    ok('a room builds no YouTube players at all', rec.players === 0, rec.players + ' players');
    ok('no sound says it failed', rec.unavailable.length === 0, rec.unavailable.join(' | '));
    const loops = await evaluate(`(() => window.__srcs.map(s => {
      const b = s.buffer, sr = b.sampleRate, a = Math.round(0.5 * sr), n = Math.round((s.loopEnd - s.loopStart) * sr);
      /* How ordinary the step across the loop point is, among the steps
         around it: the same measure the renderer uses before a file ships. */
      const d = b.getChannelData(0), W = Math.round(sr / 4), seq = [];
      for (let i = a + n - W; i < a + n; i++) seq.push(d[i]);
      for (let i = a; i < a + W; i++) seq.push(d[i]);
      const d2 = []; for (let i = 2; i < seq.length; i++) d2.push(Math.abs(seq[i] - 2 * seq[i - 1] + seq[i - 2]));
      const at = Math.max(d2[W - 2], d2[W - 3]);
      const rest = d2.filter((_, i) => i < W - 4 || i > W);
      return { loop: s.loop, start: +s.loopStart.toFixed(4), beaten: rest.filter(x => x >= at).length / rest.length,
        rate: s.playbackRate.value }; }))()`);
    ok('every recording loops from inside its padding', loops.every(l => l.loop && Math.abs(l.start - 0.5) < 0.001), JSON.stringify(loops));
    ok('every loop point is sealed: no step there stands out from the sound', loops.every(l => l.beaten >= 0.01),
      loops.map(l => (100 * l.beaten).toFixed(1) + '%').join(' '));

    const painted = await evaluate(`(() => {
      const f = document.getElementById("field"); const g = f.getContext("2d");
      const d = g.getImageData(0, 0, f.width, f.height).data; let lit = 0;
      for (let i = 3; i < d.length; i += 400) if (d[i] > 6) lit++;
      return lit; })()`);
    ok('the field has drawn the mix', painted > 20, 'lit=' + painted);

    /* ---- the sounds sheet ---- */
    await evaluate('(() => { document.getElementById("btnOpenSounds").click(); return 1; })()');
    await sleep(600);
    const rows = await evaluate(`(() => [...document.querySelectorAll("#grid li")].map((li, i) => {
      const g = (sel) => { const el = li.querySelector(sel); if (!el) return null;
        const r = el.getBoundingClientRect();
        return { tag: el.tagName, top: Math.round(r.top), bottom: Math.round(r.bottom),
          w: Math.round(r.width), h: Math.round(r.height) }; };
      return { i, band: g(".band"), cap: g(".cap"), wave: g(".wave"), more: g(".more"),
        title: li.querySelector(".name").textContent,
        strokes: li.querySelectorAll(".strokes i").length,
        overflows: li.scrollWidth > li.clientWidth + 1 }; }))()`);
    ok('the room produced rows', rows.length > 0, rows.length + ' rows');
    rows.forEach(r => {
      const n = 'row ' + (r.i + 1);
      ok(n + ': the level control exists', !!r.band);
      if (!r.band) return;
      ok(n + ': the control is not a button', r.band.tag !== 'BUTTON', 'is a ' + r.band.tag);
      ok(n + ': the control is tall enough for two lines', r.band.h >= 50, r.band.h + 'px');
      ok(n + ': the title and the waveform are stacked, not collapsed',
        !!r.cap && !!r.wave && r.wave.top >= r.cap.bottom - 1,
        r.cap && r.wave ? 'cap ends ' + r.cap.bottom + ', wave starts ' + r.wave.top : 'missing');
      ok(n + ': the waveform has its full height', !!r.wave && r.wave.h >= 24, r.wave ? r.wave.h + 'px' : 'missing');
      ok(n + ': the waveform drew its strokes', r.strokes > 100, r.strokes + ' strokes');
      ok(n + ': it has a chevron for the rest', !!r.more && r.more.w >= 32);
      ok(n + ': a long title does not overflow the row', !r.overflows);
    });
    ok('the rows use written names, not upload titles',
      rows.every(r => r.title.length < 40 && r.title === r.title.toLowerCase()),
      rows.map(r => r.title).join(' | '));

    /* No icon is invisible. An svg with no class does not inherit its
       button's colour, falls back to fill:black and disappears on these
       near-black surfaces. Measure the painted shapes, not the svg root. */
    const icons = await evaluate(`(() => {
      const lum = (c) => { const m = c.match(/\\d+/g); if (!m) return null;
        return Math.round(0.2126*m[0] + 0.7152*m[1] + 0.0722*m[2]); };
      const out = [];
      ['sheetSounds','sheetRooms'].forEach(id => {
        const s = document.getElementById(id); const was = s.hidden; s.hidden = false;
        s.querySelectorAll('svg path, svg rect, svg circle').forEach(sh => {
          const f = getComputedStyle(sh).fill; const h = sh.closest('button');
          out.push({ where: id + ' ' + (h ? (h.className || h.id) : 'loose'), fill: f, lum: lum(f) }); });
        s.hidden = was; });
      document.querySelectorAll('.page svg path, .page svg rect').forEach(sh => {
        const f = getComputedStyle(sh).fill; const h = sh.closest('button');
        out.push({ where: 'page ' + (h ? (h.className || h.id) : 'mark'), fill: f, lum: lum(f) }); });
      return out; })()`);
    const dark = icons.filter(i => i.lum !== null && i.lum <= 20);
    ok('no icon is invisible against the ground', dark.length === 0 && icons.length > 0,
      icons.length + ' measured, dark: ' + (dark.slice(0, 3).map(d => d.where + ' ' + d.fill).join(' | ') || 'none'));

    /* ---- a YouTube sound, added by hand ---- */
    await evaluate(`(() => { document.getElementById("btnOpenAdd").click();
      document.getElementById("urlInput").value = "https://www.youtube.com/watch?v=x7SQaDTSrVg";
      document.getElementById("btnAdd").click(); return 1; })()`);
    await sleep(3000);
    /* The players must survive the UI that controls them: a row sits in a
       sheet that closes, and a player that gets hidden stops producing
       sound. */
    const stage = await evaluate(`(() => {
      const st = document.getElementById("stage");
      return { inStage: st ? st.querySelectorAll(".thumb").length : 0,
        inRows: document.querySelectorAll("#grid li .thumb").length,
        stageHidden: st ? getComputedStyle(st).display === "none" : true }; })()`);
    ok("a YouTube sound's player lives in the stage", stage.inStage === 1, JSON.stringify(stage));
    ok('no player is trapped inside a row', stage.inRows === 0);
    ok('the stage is never display:none', !stage.stageHidden);

    /* ---- the visualiser actually shows the video ---- */
    await evaluate(`(() => { const row = [...document.querySelectorAll("#grid li")].pop();
      row.querySelector(".more").click();
      const tv = row.querySelector("[id^=tv_]"); if (tv) tv.click(); return 1; })()`);
    await sleep(2500);
    const th = await evaluate(`(() => {
      const t = document.querySelector(".thumb.theatre"); if (!t) return { present: false };
      const r = t.getBoundingClientRect();
      return { present: true, display: getComputedStyle(t).display,
        w: Math.round(r.width), h: Math.round(r.height),
        hasFrame: !!t.querySelector("iframe"), vw: innerWidth, vh: innerHeight,
        frames: document.querySelectorAll("#stage iframe").length, yt: typeof YT, ytp: typeof YT !== "undefined" && typeof YT.Player, scripts: [...document.scripts].map(s => s.src).join(" ") }; })()`);
    ok('the visualiser puts the video on screen', th.present && th.display !== 'none', JSON.stringify(th));
    ok('the visualised video fills the viewport',
      th.present && th.w >= th.vw * 0.9 && th.h >= th.vh * 0.9,
      th.present ? th.w + 'x' + th.h + ' in ' + th.vw + 'x' + th.vh : 'absent');
    ok('the visualiser keeps the player rendered', !!th.hasFrame, JSON.stringify(th));

    await evaluate('(() => { document.getElementById("texit").click(); return 1; })()');
    await sleep(1200);
    const back = await evaluate(`(() => ({ gone: !document.querySelector(".thumb.theatre"),
      sheetOpen: !document.getElementById("sheetSounds").hidden,
      rows: [...document.querySelectorAll("#grid li")].filter(el => el.getBoundingClientRect().height > 0).length }))()`);
    ok('leaving the visualiser returns to the sounds, every row intact',
      back.gone && back.sheetOpen && back.rows === rows.length + 1, JSON.stringify(back));

    const night = await evaluate(`(() => { const s = document.documentElement.style;
      return { ground: s.getPropertyValue("--night").trim(), ink: s.getPropertyValue("--ink").trim() }; })()`);
    ok('the surface has taken the time of night',
      /^#[0-9a-f]{6}$/i.test(night.ground) && /^#[0-9a-f]{6}$/i.test(night.ink), JSON.stringify(night));

    /* ---- a reload is a fresh start ---- */
    await go();
    await sleep(2500);
    const fresh = await evaluate(`(() => ({ rows: document.querySelectorAll("#grid li").length,
      emptyShown: !document.getElementById("empty").hidden,
      nowShown: !document.getElementById("now").hidden,
      keys: Object.keys(localStorage) }))()`);
    ok('reloading mid-mix starts fresh', fresh.rows === 0 && fresh.emptyShown && !fresh.nowShown, JSON.stringify(fresh));
    ok('listening wrote nothing that would bring the mix back',
      fresh.keys.every(k => k === 'ambience.mixes.v1'), fresh.keys.join(','));

    /* ---- on a phone ---- */
    await cdp.send('Emulation.setDeviceMetricsOverride',
      { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await go();
    await sleep(2500);
    const phone0 = await evaluate(`(() => ({ sw: document.documentElement.scrollWidth, vw: innerWidth }))()`);
    ok('on a phone, arriving never scrolls sideways', phone0.sw <= phone0.vw, phone0.sw + ' in ' + phone0.vw);
    await evaluate(`(() => { document.querySelectorAll("#starters .blend")[7].click(); return 1; })()`);
    await sleep(2000);
    /* The longest thing the sleep timer ever says, so the row is measured
       at its worst. */
    const acts = await evaluate(`(() => {
      document.getElementById("sleepLabel").textContent = "an hour and a half";
      const row = document.querySelector(".acts");
      const kids = [...row.children].filter(el => el.getBoundingClientRect().width > 0);
      const rs = kids.map(el => el.getBoundingClientRect());
      const round = rs[0];
      return { n: kids.length, oneLine: rs.every(r => r.top < round.bottom && r.bottom > round.top),
        sw: document.documentElement.scrollWidth, vw: innerWidth,
        tops: rs.map(r => Math.round(r.top)).join(',') }; })()`);
    ok('on a phone, the transport is one round button and two words', acts.n === 3, acts.n + ' controls');
    ok('on a phone, the transport row never wraps, even at its longest', acts.oneLine, 'tops ' + acts.tops);
    ok('on a phone, listening never scrolls sideways', acts.sw <= acts.vw, acts.sw + ' in ' + acts.vw);

    /* Nothing threw. A file:// run cannot load the YouTube iframe, which is
       a property of the test setup rather than a fault in the app. */
    const thrown = cdp.events
      .filter(e => e.method === 'Runtime.exceptionThrown')
      .map(e => (e.params.exceptionDetails.exception || {}).description || e.params.exceptionDetails.text)
      .filter(t => !/frame|X-Frame|refused to (display|connect)/i.test(String(t)));
    ok('no uncaught exceptions', thrown.length === 0, thrown.slice(0, 2).join(' | '));

    cdp.close();
  } finally {
    try { proc.kill(); } catch (e){}
    if (server) server.close();
  }

  console.log('\n  ' + pass + ' passed, ' + fail + ' failed\n');
  if (fail) process.exit(1);
}

main().catch(e => {
  console.error('\n  browser checks could not run: ' + e.message + '\n');
  process.exit(1);
});
