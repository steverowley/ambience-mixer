/* A check that has never failed proves nothing. Reintroduce the real bugs
   into a throwaway copy and confirm the browser checks catch each one. */
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');

const SRC = path.resolve(__dirname, '..', 'index.html');
const html = fs.readFileSync(SRC, 'utf8');

const MUTANTS = [
  { name: 'paintWave deletes the control class (shipped in PR #43 to #46)',
    from: 'w.className=L.volume>0?"band":"band off";',
    to:   'w.className=L.volume>0?"wave":"wave off";' },
  /* The players live in the stage; hiding it would stop every video
     layer's audio and blank the visualiser. */
  { name: 'the stage holding the players is hidden, which stops the sound',
    from: '#stage{position:fixed; left:-10000px; top:0; width:1px; height:1px}',
    to:   '#stage{display:none}' },
  /* An svg with no class does not inherit its button's colour and falls
     back to fill:black. Every sheet's close cross shipped that way. */
  { name: 'icons stop inheriting their control colour and render black',
    from: 'button svg{fill:currentColor}',
    to:   'button svg{}' },
  /* [hidden] at 0,1,0 loses to any class that sets display. Twice a
     hidden control stayed on screen because of it. */
  { name: '[hidden] stops winning over classes that set display',
    from: '[hidden]{display:none !important}',
    to:   '[hidden]{}' },
  /* Every visit starts fresh. If the old session is not cleared, the
     stored soundscape sits there waiting for the next build to read it. */
  { name: 'a stale stored session is no longer cleared on arrival',
    from: 'try{ localStorage.removeItem("ambience.session.v1"); }catch(_){}',
    to:   '' },
  /* The phone transport row must stay one line at its longest. */
  { name: 'the phone transport row is allowed to grow until it wraps',
    from: '  .acts{gap:24px; margin-top:28px}',
    to:   '  .acts{gap:90px; margin-top:28px}' }
];

let caught = 0;
for (const m of MUTANTS){
  if (!html.includes(m.from)){ console.log('SKIP  anchor gone: ' + m.name); continue; }
  /* Beside the real file, so the page finds its own assets when served. */
  const file = path.join(path.dirname(SRC), '.mutant-' + Math.abs(m.name.length * 7919) + '.html');
  fs.writeFileSync(file, html.replace(m.from, m.to));

  let out = '', code = 0;
  try {
    out = execFileSync('node', [path.resolve(__dirname, 'browser.js'), pathToFileURL(file).href],
      { encoding: 'utf8', timeout: 240000 });
  } catch (e){ out = (e.stdout || '') + (e.stderr || ''); code = e.status || 1; }
  finally { try { fs.unlinkSync(file); } catch (e){} }

  const fails = (out.match(/^\s*FAIL/gm) || []).length;
  if (code !== 0 && fails > 0){
    caught++;
    const first = (out.match(/^\s*FAIL.*$/m) || [''])[0].trim();
    console.log('CAUGHT  ' + m.name);
    console.log('        ' + fails + ' failures, first: ' + first.slice(0, 110));
  } else {
    console.log('MISSED  ' + m.name + '   (exit ' + code + ', ' + fails + ' failures)');
  }
}

console.log('\n' + caught + '/' + MUTANTS.length + ' known bugs caught');
process.exit(caught === MUTANTS.length ? 0 : 1);
