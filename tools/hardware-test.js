// node tools/hardware-test.js
// Checks the Hardware page of the website (docs/index.html #hardware, docs/assets/hw-ui.js, docs/hardware/):
//   - the files: every picture, PDF and STL the page can ask for exists, the PDFs are the ones in hardware/, every STL is a
//     binary STL of the size case.json says, the site folder is not bigger than it should be;
//   - the words: every key the page uses exists in both languages, with the same {placeholders}, and none is unused;
//   - the page in a real Chromium: the boards of each set, the picture tabs, the PDFs, the case viewer (the 3D drawing is
//     really drawn: pixels are counted), the three views, the language, a phone width, and no failed request or script error.
// The browser part needs Chromium or Chrome with software WebGL (CHROME=path to use a particular one); without one it says
// SKIPPED and the files and words are still checked.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');
const http = require('http');
const crypto = require('crypto');
const vm = require('vm');

const root = path.join(__dirname, '..');
const docs = path.join(root, 'docs');
const hwdir = path.join(docs, 'hardware');
let pass = 0, fail = 0;
const ok = (c, name) => { if (c) pass++; else { fail++; console.log('FAIL: ' + name); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const sha = f => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
// the names of the files in a zip, read from its central directory
const zipNames = buf => {
  let e = buf.length - 22;
  while (e >= 0 && buf.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < 0) return null;
  const n = buf.readUInt16LE(e + 10);
  let p = buf.readUInt32LE(e + 16);
  const names = [];
  for (let i = 0; i < n; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) return null;
    const ln = buf.readUInt16LE(p + 28), lx = buf.readUInt16LE(p + 30), lc = buf.readUInt16LE(p + 32);
    names.push(buf.toString('utf8', p + 46, p + 46 + ln));
    p += 46 + ln + lx + lc;
  }
  return names;
};

// ============================================================ the files
const data = JSON.parse(fs.readFileSync(path.join(hwdir, 'hardware.json'), 'utf8'));
const DEVICES = ['detbmx-gate', 'detbmx-light', 'detbmx-display', 'detbmx-checkpoint'];
const VIEWS = ['iso', 'top', 'bottom', 'pcb', 'copper', 'schematic'];
ok(JSON.stringify(Object.keys(data.variants)) === '["modular","raw"]', 'two sets of boards: modular and raw');
ok(data.variants.modular.boards.map(b => b.id).join() === 'detbmx-gate,detbmx-light,detbmx-display,detbmx-checkpoint', 'the modular set has the four boards');
ok(data.variants.raw.boards.map(b => b.id).join() === 'detbmx-gate,detbmx-light,detbmx-light-ring,detbmx-display,detbmx-checkpoint', 'the raw set has the five boards, with the LED ring');
let imgBytes = 0;
for (const [v, set] of Object.entries(data.variants)) {
  for (const b of set.boards) {
    for (const w of VIEWS) {
      const f = path.join(hwdir, b.files[w]);
      ok(fs.existsSync(f) && /\.webp$/.test(f), `${v}/${b.id}: picture ${w} exists as WebP`);
      if (fs.existsSync(f)) {
        const head = fs.readFileSync(f).subarray(0, 12);
        ok(head.toString('latin1', 0, 4) === 'RIFF' && head.toString('latin1', 8, 12) === 'WEBP', `${v}/${b.id}: ${w} is a real WebP file`);
        imgBytes += fs.statSync(f).size;
      }
    }
    for (const k of ['schematic_pdf', 'layers_pdf']) {
      const f = path.join(hwdir, b.files[k]);
      const src = path.join(root, 'hardware', v, b.id, b.files[k].endsWith('schematic.pdf') ? `${b.id}-schematic.pdf` : `${b.id}-pcb-layers.pdf`);
      ok(fs.existsSync(f) && fs.readFileSync(f).subarray(0, 4).toString() === '%PDF', `${v}/${b.id}: ${k} is a PDF`);
      ok(fs.existsSync(f) && fs.existsSync(src) && sha(f) === sha(src), `${v}/${b.id}: ${k} is the file in hardware/`);
    }
    ok(b.qty >= 1 && b.layers >= 2 && b.parts > 5 && b.nets > 5 && /^(\d+ x \d+|\d+ round)$/.test(b.size) && b.drc === 'clean' && b.netlist === 'matches', `${v}/${b.id}: the numbers of the board`);
    // the files for JLCPCB
    const fabDir = path.join(root, 'hardware', 'fabrication', v, b.id);
    ok(b.fab && ['hasl', 'enig'].includes(b.fab.finish) && b.fab.layers === b.layers && b.fab.thickness === 1.6, `${v}/${b.id}: the order facts (layers ${b.fab && b.fab.layers}, finish ${b.fab && b.fab.finish})`);
    const zf = path.join(hwdir, b.files.fab_zip), zs = path.join(fabDir, path.basename(b.files.fab_zip));
    ok(fs.existsSync(zf) && fs.existsSync(zs) && sha(zf) === sha(zs), `${v}/${b.id}: the JLCPCB zip is the one in hardware/fabrication`);
    if (fs.existsSync(zf)) {
      const names = zipNames(fs.readFileSync(zf)) || [];
      const want = ['F_Cu.gbr', 'B_Cu.gbr', 'F_Mask.gbr', 'B_Mask.gbr', 'F_Silkscreen.gbr', 'B_Silkscreen.gbr', 'Edge_Cuts.gbr', 'PTH.drl'].concat(b.layers === 4 ? ['In1_Cu.gbr', 'In2_Cu.gbr'] : []);
      ok(want.every(w => names.some(n => n === b.id + '-' + w)), `${v}/${b.id}: the zip holds copper, mask, silkscreen, outline and drill files (${names.length} files)`);
      ok(names.every(n => !n.includes('/')) && names.length === want.length + (names.some(n => n.endsWith('-NPTH.drl')) ? 1 : 0), `${v}/${b.id}: the zip is flat and holds nothing else`);
      ok(Math.abs(b.fab.zip_kb - Math.floor(fs.statSync(zf).size / 1024)) <= 1, `${v}/${b.id}: the size of the zip on the page`);
    }
    const parts = fs.existsSync(path.join(hwdir, b.files.fab_parts)) ? fs.readFileSync(path.join(hwdir, b.files.fab_parts), 'utf8').split(/\r?\n/).filter(Boolean) : [];
    ok(parts[0] === 'Value,Designators,Quantity,Footprint,Mounting' && parts.length > 2, `${v}/${b.id}: a parts list (${parts.length - 1} lines)`);
    const checks = fs.existsSync(path.join(hwdir, b.files.fab_checks)) ? fs.readFileSync(path.join(hwdir, b.files.fab_checks), 'utf8') : '';
    ok(/JLCPCB limits \(tools\/jlc\.py\): 0 errors/.test(checks) && /RESULT: all checks passed/.test(checks) && !/FAIL/.test(checks), `${v}/${b.id}: the check report says no errors and nothing failed in the read-back`);
  }
  for (const d of set.docs) {
    const f = path.join(hwdir, d.file), src = path.join(root, 'hardware', path.basename(d.file));
    ok(fs.existsSync(f) && sha(f) === sha(src), `${d.file} is the PDF in hardware/`);
    ok(Math.abs(d.kb - Math.floor(fs.statSync(f).size / 1024)) <= 1, `${d.file}: the size on the page`);
  }
}
ok(imgBytes < 22e6, `the pictures are not too big for a web page (${(imgBytes / 1e6).toFixed(1)} MB)`);

let stlBytes = 0, nStl = 0;
const partNames = new Set(), bomKeys = new Set(), noteKeys = new Set();
for (const [v, list] of Object.entries(data.cases)) {
  ok(list.join() === DEVICES.join(), `${v}: a case for each of the four devices`);
  for (const dev of list) {
    const dir = path.join(hwdir, 'cases', v, dev);
    const info = JSON.parse(fs.readFileSync(path.join(dir, 'case.json'), 'utf8'));
    ok(info.device === dev && info.variant === v, `${v}/${dev}: case.json names itself`);
    ok(info.size.length === 3 && info.size.every(x => x > 10 && x < 400), `${v}/${dev}: the size is sensible`);
    ok(info.screw >= 20 && info.screw <= 60 && info.inner_height >= 10, `${v}/${dev}: the screw and the room above the board`);
    ok(info.parts.some(p => p.name === 'tray') && info.parts.some(p => p.name === 'lid'), `${v}/${dev}: a tray and a lid`);
    ok(info.envelopes.length >= 3 && info.envelopes.every(e => e.length === 7 && e[2] > e[0] && e[3] > e[1] && e[5] > e[4]), `${v}/${dev}: the board's tall parts`);
    ok(info.openings.length >= 3 && info.openings.every(o => ['+x', '-x', '+y', '-y'].includes(o.wall) && o.width > 5), `${v}/${dev}: openings in the walls`);
    ok(info.openings.some(o => o.kind === 'usb'), `${v}/${dev}: an opening for the USB-C cable`);
    ok(info.openings.some(o => o.label === 'BAT'), `${v}/${dev}: an opening for the battery`);
    if (dev === 'detbmx-light') ok(info.parts.filter(p => p.name === 'tier').length === 4 && info.parts.some(p => p.name === 'cap'), `${v}/${dev}: four tiers and a cap`);
    if (dev === 'detbmx-display') ok(info.parts.some(p => p.name === 'button') && info.windows.length >= 4, `${v}/${dev}: a button and a window for every digit`);
    if (dev === 'detbmx-gate') ok(info.speaker && info.speaker.d >= 30, `${v}/${dev}: a place for the speaker`);
    for (const b of info.bom) bomKeys.add(b.k === 'ring' ? 'ring_' + b.variant : b.k);
    for (const n of info.notes) noteKeys.add(n.k);
    ok(!info.notes.some(n => n.k === 'text'), `${v}/${dev}: no label had to be left out`);
    for (const p of info.parts) {
      partNames.add(p.name);
      const f = path.join(dir, p.file);
      ok(fs.existsSync(f), `${v}/${dev}: ${p.file} exists`);
      if (!fs.existsSync(f)) continue;
      const buf = fs.readFileSync(f);
      const n = buf.readUInt32LE(80);
      ok(84 + n * 50 === buf.length, `${v}/${dev}: ${p.file} is a binary STL`);
      // the size of the part, from its triangles
      const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
      for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) for (let a = 0; a < 3; a++) {
        const x = buf.readFloatLE(84 + i * 50 + 12 + k * 12 + a * 4);
        if (x < lo[a]) lo[a] = x; if (x > hi[a]) hi[a] = x;
      }
      const ext = hi.map((h, a) => h - lo[a]);
      ok(ext.every((e, a) => Math.abs(e - p.size[a]) < 0.6), `${v}/${dev}: ${p.file} is ${p.size.join(' x ')} mm as case.json says (it is ${ext.map(e => e.toFixed(1)).join(' x ')})`);
      ok(lo[2] > -0.01 && lo[2] < 0.01, `${v}/${dev}: ${p.file} stands on the print bed (lowest point ${lo[2].toFixed(2)})`);
      stlBytes += buf.length; nStl++;
    }
    for (const f of new Set(info.parts.map(p => p.file))) ok(info.stl_kb[f] > 5, `${v}/${dev}: the size of ${f} for the page`);
    for (const s of info.step) ok(fs.existsSync(path.join(root, 'hardware', 'enclosure', v, dev, s)), `${v}/${dev}: ${s} is in the repository`);
  }
}
// the files the page can show must not grow without notice
ok(stlBytes < 32e6, `the STL files are not too big for a web page (${(stlBytes / 1e6).toFixed(1)} MB in ${nStl} files)`);

// ============================================================ the words
const html = fs.readFileSync(path.join(docs, 'index.html'), 'utf8');
const hwjs = fs.readFileSync(path.join(docs, 'assets', 'hw-ui.js'), 'utf8');
const sandbox = { window: {}, document: { addEventListener() {}, querySelectorAll: () => [], documentElement: {} }, localStorage: {}, navigator: {}, location: { search: '' } };
sandbox.window = sandbox;
vm.createContext(sandbox);
for (const f of ['i18n.js', 'i18n-gate.js', 'i18n-gate-build.js', 'i18n-signals.js', 'i18n-net.js', 'i18n-hw.js']) vm.runInContext(fs.readFileSync(path.join(docs, 'assets', f), 'utf8'), sandbox, { filename: f });
const T = sandbox.DetBMX.T;
const hwKeys = Object.keys(T).filter(k => /^hw_/.test(k) || k === 'navHardware');
ok(hwKeys.length > 90, 'the page has its words (' + hwKeys.length + ')');
const holes = s => (s.match(/\{[a-z]+\}/g) || []).sort().join();
for (const k of hwKeys) {
  ok(Array.isArray(T[k]) && T[k].length === 2 && T[k][0].trim() && T[k][1].trim(), `${k}: both languages are filled`);
  ok(holes(T[k][0]) === holes(T[k][1]), `${k}: the same {placeholders} in both languages (${holes(T[k][0])} / ${holes(T[k][1])})`);
  ok(T[k][0] !== T[k][1] || /^(hw_v_iso|hw_size|hw_mb|hw_modular|hw_downloadStl|hw_downloadStep|hw_kicker|hw_homeKicker|hw_v_pcb|hw_oBoard|hw_[bd]_(detbmx-gate|detbmx-light|detbmx-display|detbmx-light-ring|detbmx-checkpoint))$/.test(k), `${k}: the Indonesian differs from the English`);
}
// every key the html asks for
const used = new Set();
for (const m of html.matchAll(/data-t(?:-aria|-alt)?="([^"]+)"/g)) used.add(m[1]);
for (const k of used) ok(T[k], `index.html asks for the word ${k} and it exists`);
// every key hw-ui.js asks for, written out in full or built from a prefix
const dyn = { 'hw_b_': ['detbmx-gate', 'detbmx-light', 'detbmx-display', 'detbmx-checkpoint', 'detbmx-light-ring'], 'hw_v_': VIEWS, 'hw_d_': DEVICES, 'hw_p_': [...partNames],
  'hw_k_': [...bomKeys].filter(k => !k.startsWith('ring_')).concat(['ring_raw', 'ring_modular']), 'hw_n_': [...noteKeys, 'gate', 'light', 'display', 'checkpoint', 'reset'] };
const keysInJs = new Set();
for (const m of hwjs.matchAll(/'((?:hw_|nav)[A-Za-z_]*[A-Za-z])'/g)) keysInJs.add(m[1]);
for (const m of hwjs.matchAll(/'(hw_[a-z]+_)'/g)) if (!dyn[m[1]]) ok(false, `hw-ui.js builds keys from the prefix ${m[1]}, which this test does not know`);
for (const m of hwjs.matchAll(/'(hw_n_(?:gate|light|display|checkpoint|reset))'/g)) keysInJs.add(m[1]);
for (const m of hwjs.matchAll(/'(detbmx-gate|detbmx-light|detbmx-display|detbmx-checkpoint)': '(hw_n_[a-z]+)'/g)) keysInJs.add(m[2]);
for (const k of keysInJs) ok(T[k], `hw-ui.js asks for the word ${k} and it exists`);
for (const [pre, names] of Object.entries(dyn)) for (const n of names) ok(T[pre + n], `the word ${pre}${n} exists (built from the case and board data)`);
// and no word is left over
const covered = new Set([...used, ...keysInJs]);
for (const [pre, names] of Object.entries(dyn)) for (const n of names) covered.add(pre + n);
covered.add('hw_n_usbext'); covered.add('hw_n_far'); covered.add('hw_n_text');
for (const k of hwKeys) ok(covered.has(k), `the word ${k} is used`);

// the page and its scripts
ok(/<a href="#hardware" data-route="hardware hardware-cases" data-t="navHardware">/.test(html), 'the menu has a Hardware link');
ok(html.includes('id="step-hardware"') && html.includes('id="hw-stage"') && html.includes('id="hw-canvas"') && html.includes('href="#hardware-cases"'), 'the page, the stage and the link to the cases are there');
const at = s => html.indexOf(s);
ok(at('i18n-hw.js') > at('i18n.js') && at('i18n-hw.js') < at('steps.js'), 'the words load after the dictionary and before the code that uses them');
ok(at('hw-ui.js') > at('i18n-hw.js') && at('hw-ui.js') < at('assets/app.js'), 'hw-ui.js loads after its words and before app.js');
const app = fs.readFileSync(path.join(docs, 'assets', 'app.js'), 'utf8');
ok(/PAGES = \['home', 'timer', 'gate', 'signals', 'hardware'\]/.test(app) && /hardware-cases/.test(app), 'the router knows the page');
// nothing from outside the page's own files is fetched
ok(!/https?:\/\/(?!github\.com\/dviviantoro\/detbmx)/.test(hwjs.replace(/new URL\([^)]*\)/g, '')), 'hw-ui.js fetches nothing from another site');

// ============================================================ the page in a browser
function findChrome() {
  if (process.env.CHROME && fs.existsSync(process.env.CHROME)) return process.env.CHROME;
  const base = path.join(os.homedir(), '.cache', 'ms-playwright');
  if (!fs.existsSync(base)) return null;
  const found = [];
  for (const d of fs.readdirSync(base)) {
    if (!/^chromium(_headless_shell)?-\d+$/.test(d)) continue;
    const walk = (dir, depth) => {
      if (depth > 3) return;
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) walk(p, depth + 1); else if (/^(chrome|chrome-headless-shell)$/.test(e.name)) found.push(p);
      }
    };
    walk(path.join(base, d), 0);
  }
  return found.sort().reverse()[0] || null;
}
class Cdp {
  constructor(ws) { this.ws = ws; this.n = 0; this.wait = {}; this.handlers = []; ws.addEventListener('message', m => { const d = JSON.parse(m.data); if (d.id && this.wait[d.id]) { this.wait[d.id](d); delete this.wait[d.id]; } else if (d.method) this.handlers.forEach(h => h(d)); }); }
  send(method, params, sessionId) {
    const id = ++this.n;
    return new Promise((res, rej) => { this.wait[id] = d => (d.error ? rej(new Error(method + ': ' + d.error.message)) : res(d.result)); this.ws.send(JSON.stringify({ id, method, params: params || {}, sessionId })); });
  }
}
const MIME = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.webp': 'image/webp', '.pdf': 'application/pdf', '.stl': 'model/stl', '.svg': 'image/svg+xml', '.png': 'image/png', '.wav': 'audio/wav', '.bin': 'application/octet-stream' };
function serve() {
  return new Promise(res => {
    const server = http.createServer((req, rsp) => {
      let p = decodeURIComponent(req.url.split('?')[0]);
      if (p.endsWith('/')) p += 'index.html';
      const f = path.join(docs, p);
      if (!f.startsWith(docs) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { rsp.writeHead(404); rsp.end('no'); return; }
      rsp.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' });
      fs.createReadStream(f).pipe(rsp);
    });
    server.listen(0, '127.0.0.1', () => res(server));
  });
}

async function browser() {
  const chrome = findChrome();
  if (!chrome) { console.log('SKIPPED: no Chromium or Chrome found (set CHROME). The page was not checked in a browser.'); return; }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'detbmx-hw-'));
  const server = await serve();
  const port = server.address().port;
  const proc = cp.spawn(chrome, ['--no-sandbox', '--headless', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--remote-debugging-port=0', '--user-data-dir=' + dir, '--window-size=1400,1000', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const wsUrl = await new Promise((res, rej) => {
    let text = '';
    proc.stderr.on('data', d => { text += d; const m = /DevTools listening on (ws:\/\/\S+)/.exec(text); if (m) res(m[1]); });
    proc.on('exit', () => rej(new Error('the browser did not start: ' + text.slice(-300))));
    setTimeout(() => rej(new Error('the browser did not start in time')), 15000);
  });
  const ws = new WebSocket(wsUrl);
  await new Promise(r => ws.addEventListener('open', r));
  const cdp = new Cdp(ws);
  const shots = process.env.SHOTS || null;

  const open = async (url, width, height) => {
    const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
    const s = (m, p) => cdp.send(m, p, sessionId);
    const problems = [];
    cdp.handlers.push(d => {
      if (d.sessionId !== sessionId) return;
      if (d.method === 'Runtime.exceptionThrown') problems.push('script error: ' + (d.params.exceptionDetails.exception && d.params.exceptionDetails.exception.description || d.params.exceptionDetails.text));
      if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') problems.push('console error: ' + d.params.args.map(a => a.value || a.description).join(' '));
      if (d.method === 'Network.responseReceived' && d.params.response.status >= 400) problems.push('HTTP ' + d.params.response.status + ' ' + d.params.response.url);
      if (d.method === 'Network.loadingFailed' && !d.params.canceled) problems.push('request failed: ' + d.params.errorText + ' ' + d.params.requestId);
    });
    await s('Page.enable'); await s('Runtime.enable'); await s('Network.enable');
    await s('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 600 });
    await s('Page.navigate', { url: 'http://127.0.0.1:' + port + '/' + url });
    const ev = async expr => {
      const r = await s('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error('page error: ' + (r.exceptionDetails.exception && r.exceptionDetails.exception.description || r.exceptionDetails.text) + ' in ' + expr);
      return r.result.value;
    };
    const until = async (expr, what, ms) => {
      const end = Date.now() + (ms || 15000);
      while (Date.now() < end) { try { if (await ev(expr)) return true; } catch (e) { /* loading */ } await sleep(50); }
      ok(false, 'timed out waiting for: ' + what);
      return false;
    };
    const shot = async name => {
      if (!shots) return;
      const r = await s('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
      fs.writeFileSync(path.join(shots, name + '.png'), Buffer.from(r.data, 'base64'));
    };
    // what the 3D drawing shows: a screenshot of the canvas, counted in a second page (a page can decode a PNG, node cannot)
    const stage = async () => {
      const rect = await ev('(function(){var r=document.getElementById("hw-canvas").getBoundingClientRect();return {x:r.x+window.scrollX,y:r.y+window.scrollY,w:r.width,h:r.height}})()');
      const r = await s('Page.captureScreenshot', { format: 'png', clip: { x: rect.x, y: rect.y, width: rect.w, height: rect.h, scale: 1 }, captureBeyondViewport: true });
      return r.data;
    };
    const close = () => cdp.send('Target.closeTarget', { targetId }).catch(() => {});
    return { s, ev, until, shot, stage, problems, close };
  };

  // counts the pixels of a PNG: how many are the background, how many are yellow (the lid), grey (the tray), blue and green (inside)
  const counter = await open('index.html', 400, 300);
  const countPixels = async b64 => counter.ev(`(function(){return new Promise(function(res){var im=new Image();im.onload=function(){var c=document.createElement('canvas');c.width=im.width;c.height=im.height;var g=c.getContext('2d');g.drawImage(im,0,0);var d=g.getImageData(0,0,c.width,c.height).data,n=0,bg=0,yel=0,blue=0,green=0,other=0;for(var i=0;i<d.length;i+=4){n++;var r=d[i],gg=d[i+1],b=d[i+2];if(r<24&&gg<28&&b<36)bg++;else if(r>170&&gg>140&&b<90)yel++;else if(b>150&&r<140&&gg>90)blue++;else if(gg>r+20&&gg>b&&r<60)green++;else other++}res({n:n,bg:bg,yel:yel,blue:blue,green:green,other:other})};im.src='data:image/png;base64,${b64}'})})()`);

  // ---- the page, wide
  const h = await open('index.html?lang=en#hardware', 1400, 1000);
  await h.until('document.querySelectorAll(".hw-board").length>0', 'the boards of the first set');
  ok(await h.ev('document.querySelectorAll(".hw-board").length') === 4, 'modular: four board cards');
  ok(await h.ev('document.getElementById("step-hardware").hidden') === false && await h.ev('document.getElementById("step-home").hidden') === true, 'only the hardware page is open');
  ok(await h.ev('document.querySelector("nav.main a[href=\\"#hardware\\"]").getAttribute("aria-current")') === 'page', 'the menu marks Hardware');
  await h.until('Array.from(document.querySelectorAll(".hw-board img")).every(function(i){return i.complete&&i.naturalWidth>0})', 'every board picture to load');
  ok(await h.ev('Array.from(document.querySelectorAll(".hw-board img")).every(function(i){return i.complete&&i.naturalWidth>400})'), 'all four 3D pictures loaded');
  ok(await h.ev('document.querySelector(".hw-board h4").textContent') === 'detbmx-gate', 'the first board is detbmx-gate');
  ok(/Build 2/.test(await h.ev('document.querySelector(".hw-board .badge").textContent')), 'it says to build 2');
  ok(await h.ev('document.querySelectorAll("#hw-order tbody tr").length') === 4 && /Order the PCBs from JLCPCB/.test(await h.ev('document.getElementById("hw-order-h").textContent')), 'modular: the order table has a row for each PCB');
  ok(await h.ev('Array.from(document.querySelectorAll("#hw-order tbody tr")).every(function(r){return /-jlcpcb\\.zip$/.test(r.querySelector("a[download]").getAttribute("href"))})'), 'every row links its ZIP');
  ok(/Lead-free HASL/.test(await h.ev('document.getElementById("hw-order").textContent')) && !/ENIG/.test(await h.ev('document.getElementById("hw-order").textContent')) && await h.ev('document.getElementById("hw-finnote").textContent') === '', 'modular: plain HASL, no ENIG note');
  ok(await h.ev('document.querySelectorAll(".hw-order-steps li").length') === 6, 'six steps for ordering');
  ok(/130 × 92 mm/.test(await h.ev('document.querySelector(".hw-facts").textContent')) && /design rules: clean/.test(await h.ev('document.querySelector(".hw-facts").textContent')), 'its facts: size and checks');
  // the picture tabs
  await h.ev('document.querySelector(".hw-board .hw-tabs button[data-view=schematic]").click()');
  await h.until('/schematic\\.webp$/.test(document.querySelector(".hw-board img").getAttribute("src"))', 'the schematic picture');
  await h.until('document.querySelector(".hw-board img").complete && document.querySelector(".hw-board img").naturalWidth>1500', 'the schematic to load');
  ok(await h.ev('document.querySelector(".hw-board .hw-tabs button[aria-pressed=true]").getAttribute("data-view")') === 'schematic', 'the tab stays pressed');
  ok(await h.ev('document.activeElement && document.activeElement.getAttribute("data-view")') === 'schematic', 'the focus stays on the tab');
  ok(await h.ev('document.querySelector(".hw-board figure").classList.contains("wide")'), 'a schematic is shown on white');
  // every link on the page works
  const links = await h.ev('Array.from(document.querySelectorAll("#step-hardware a[href]")).map(function(a){return a.getAttribute("href")}).filter(function(u){return /^hardware\\//.test(u)})');
  ok(links.length >= 8 + 2, 'links to the PDFs: ' + links.length);
  let broken = 0;
  for (const u of links) { const r = await h.ev(`fetch(${JSON.stringify(u)},{method:"HEAD"}).then(function(r){return r.status})`); if (r !== 200) { broken++; console.log('  broken link: ' + u + ' ' + r); } }
  ok(broken === 0, 'every PDF link on the page opens');
  ok(await h.ev('document.querySelectorAll(".hw-doc").length') === 2, 'two big PDFs for this set');
  // the raw set
  await h.ev('document.querySelector("[data-hw-variant=raw]").click()');
  await h.until('document.querySelectorAll(".hw-board").length===5', 'the boards of the raw set');
  ok(await h.ev('document.querySelectorAll("#hw-order tbody tr").length') === 5 && /ENIG/.test(await h.ev('document.getElementById("hw-order").textContent')) && /0\.50 mm between pads/.test(await h.ev('document.getElementById("hw-finnote").textContent')), 'raw: five rows, ENIG for the fine-pitch boards, and the note says why');
  ok(await h.ev('document.querySelector("#hw-order tbody tr:nth-child(4) td:nth-child(3)").textContent') === '4' && /164 × 92/.test(await h.ev('document.querySelector("#hw-order tbody tr:nth-child(4)").textContent')), 'raw: the display is the four-layer board, 164 × 92');
  ok(await h.ev('Array.from(document.querySelectorAll(".hw-board h4")).map(function(e){return e.textContent}).join("|")') === 'detbmx-gate|detbmx-light|detbmx-light-ring (12 × WS2812B)|detbmx-display|detbmx-checkpoint', 'raw: five boards, with the ring');
  ok(await h.ev('document.querySelector("[data-hw-variant=raw]").getAttribute("aria-pressed")') === 'true' && await h.ev('document.querySelector("[data-hw-variant=modular]").getAttribute("aria-pressed")') === 'false', 'the set switch shows which set');
  await h.ev('document.querySelector("[data-hw-variant=modular]").click()');
  await h.until('document.querySelectorAll(".hw-board").length===4', 'back to the modular set');

  // ---- the cases and the viewer
  await h.until('document.querySelectorAll("#hw-devices button").length===4', 'four device buttons');
  await h.until('document.getElementById("hw-loading").hidden===true && /Outside/.test(document.getElementById("hw-side").textContent)', 'the first case to load');
  ok(!await h.ev('document.getElementById("hw-fallback").hidden===false'), 'the 3D view is not replaced by the no-WebGL message');
  const side = await h.ev('document.getElementById("hw-side").textContent');
  ok(/Outside: 138\.8 × 100\.8 × 30\.2 mm/.test(side) && /Tray/.test(side) && /Lid/.test(side) && /M3 screw, 30 mm/.test(side) && /speaker/.test(side), 'the gate case: size, parts, screws, speaker');
  ok(await h.ev('document.querySelectorAll("#hw-side .hw-dl a[download]").length') === 2, 'two STL downloads');
  const stl = await h.ev('document.querySelector("#hw-side .hw-dl a[download]").getAttribute("href")');
  ok((await h.ev(`fetch(${JSON.stringify(stl)}).then(function(r){return r.arrayBuffer().then(function(b){return r.status+":"+b.byteLength})})`)).startsWith('200:'), 'an STL link opens');
  ok(/github\.com\/dviviantoro\/detbmx\/blob\/master\/hardware\/enclosure\/modular\/detbmx-gate\/detbmx-gate-tray\.step$/.test(await h.ev('document.querySelectorAll("#hw-side .hw-dl a")[1].href')), 'the STEP link points at the repository');
  await sleep(700);
  const px = await countPixels(await h.stage());
  ok(px.n > 100000 && px.bg < px.n * 0.97, `the 3D view is drawn, not empty (${px.bg} of ${px.n} pixels are background)`);
  ok(px.yel > 800, `the lid is yellow in the picture (${px.yel} yellow pixels)`);
  await h.shot('hw-closed');
  // views
  await h.ev('document.querySelector("#hw-views button[data-view=open]").click()');
  await sleep(1200);
  const lidOff = await countPixels(await h.stage());
  ok(lidOff.green > 300 && lidOff.blue > 100, `lid off: the board (green ${lidOff.green}) and its tall parts (blue ${lidOff.blue}) show`);
  ok(lidOff.yel < px.yel * 0.25, `lid off: the yellow lid is gone (${lidOff.yel} yellow pixels, was ${px.yel})`);
  await h.shot('hw-open');
  await h.ev('document.querySelector("#hw-views button[data-view=exploded]").click()');
  await sleep(1200);
  const exp = await countPixels(await h.stage());
  ok(exp.yel > 400 && exp.green > 200, `exploded: lid and board both show (yellow ${exp.yel}, green ${exp.green})`);
  await h.shot('hw-exploded');
  ok(await h.ev('document.querySelector("#hw-views button[aria-pressed=true]").getAttribute("data-view")') === 'exploded', 'the view button shows the view');
  // turning by hand changes the picture
  const before = await h.stage();
  const box = await h.ev('(function(){var r=document.getElementById("hw-canvas").getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()');
  await h.s('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button: 'left', clickCount: 1 });
  await h.s('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x + 160, y: box.y - 40, button: 'left' });
  await h.s('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x + 160, y: box.y - 40, button: 'left', clickCount: 1 });
  await sleep(500);
  ok(before !== await h.stage(), 'dragging turns the model');
  // each device
  for (const [dev, want] of [['detbmx-light', /Ring tier/], ['detbmx-display', /MODE button/], ['detbmx-checkpoint', /1\/4"-20/]]) {
    await h.ev(`document.querySelector("#hw-devices button[data-device=${dev}]").click()`);
    await h.until(`document.getElementById("hw-loading").hidden===true && ${want}.test(document.getElementById("hw-side").textContent)`, 'the ' + dev + ' case');
    await h.ev('document.querySelector("#hw-views button[data-view=closed]").click()');
    await sleep(1000);
    const p = await countPixels(await h.stage());
    ok(p.bg < p.n * 0.985 && p.other > 3000, `${dev}: the model is drawn (${p.other} lit pixels)`);
    await h.shot('hw-' + dev);
    if (dev === 'detbmx-display') {
      await h.ev('document.querySelector("#hw-views button[data-view=open]").click()');
      await sleep(1000);
      await h.shot('hw-display-open');
      await h.ev('document.querySelector("#hw-views button[data-view=closed]").click()');
    }
  }
  // the raw set's cases
  await h.ev('document.querySelector("[data-hw-variant=raw]").click()');
  await h.until('document.querySelectorAll(".hw-board").length===5 && document.getElementById("hw-loading").hidden===true && /Outside/.test(document.getElementById("hw-side").textContent)', 'the raw set and a case');
  ok(await h.ev('document.querySelector("#hw-devices button[aria-pressed=true]").getAttribute("data-device")') === 'detbmx-checkpoint', 'the device stays when the set changes');
  ok(/60 mm round LED ring|RESET and BOOT/.test(await h.ev('document.getElementById("hw-side").textContent')), 'the raw case says its own things');
  for (const dev of ['detbmx-gate', 'detbmx-display', 'detbmx-checkpoint']) {
    await h.ev(`document.querySelector("#hw-devices button[data-device=${dev}]").click()`);
    await h.until(`document.querySelector("#hw-devices button[aria-pressed=true]").getAttribute("data-device")==="${dev}" && document.getElementById("hw-loading").hidden===true`, 'the raw ' + dev + ' case');
    await h.ev('document.querySelector("#hw-views button[data-view=closed]").click()');
    await sleep(1000);
    const p = await countPixels(await h.stage());
    ok(p.bg < p.n * 0.985 && p.other > 3000, `raw ${dev}: the model is drawn (${p.other} lit pixels)`);
    await h.shot('hw-raw-' + dev);
    if (dev === 'detbmx-display') {
      await h.ev('document.querySelector("#hw-views button[data-view=open]").click()');
      await sleep(1000);
      await h.shot('hw-raw-display-open');
      await h.ev('document.querySelector("#hw-views button[data-view=closed]").click()');
    }
  }
  await h.ev('document.querySelector("#hw-devices button[data-device=detbmx-light]").click()');
  await h.until('/Ring tier/.test(document.getElementById("hw-side").textContent) && document.getElementById("hw-loading").hidden', 'the raw light case');
  await h.ev('document.querySelector("#hw-views button[data-view=exploded]").click()');
  await sleep(1000);
  await h.shot('hw-raw-light-exploded');
  await h.ev('document.querySelector("#hw-views button[data-view=closed]").click()');
  ok(/60 mm round LED ring PCB/.test(await h.ev('document.getElementById("hw-side").textContent')), 'the raw light uses the 60 mm ring PCB');
  // the language
  await h.ev('document.querySelector("[data-lang=id]").click()');
  await sleep(200);
  ok(/Daftar PCB/.test(await h.ev('document.getElementById("hw-boards-h").textContent')) && /Baca ini dulu/.test(await h.ev('document.querySelector(".hw-status").textContent')), 'Indonesian: the headings');
  ok(/^detbmx-gate$/.test(await h.ev('document.querySelector(".hw-board h4").textContent')) && /Bagian yang dicetak/.test(await h.ev('document.getElementById("hw-side").textContent')), 'Indonesian: the boards and the side panel are built again');
  ok(/Pesan PCB dari JLCPCB/.test(await h.ev('document.getElementById("hw-order-h").textContent')) && /Lapisan permukaan/.test(await h.ev('document.getElementById("hw-order").textContent')) && /File JLCPCB/.test(await h.ev('document.getElementById("hw-order").textContent')), 'Indonesian: the order table is built again');
  ok(await h.ev('Array.from(document.querySelectorAll("[data-t]")).every(function(n){return n.textContent!==n.getAttribute("data-t")})'), 'no word is shown as its key');
  await h.shot('hw-id');
  await h.ev('document.querySelector("[data-lang=en]").click()');
  ok(h.problems.length === 0, 'no script error, failed request or console error: ' + JSON.stringify(h.problems.slice(0, 4)));
  await h.close();

  // ---- the same page on a phone
  const m = await open('index.html?lang=en#hardware', 390, 800);
  await m.until('document.querySelectorAll(".hw-board").length>0 && document.getElementById("hw-loading").hidden===true && /Outside/.test(document.getElementById("hw-side").textContent)', 'the page on a phone');
  await m.until('(function(){var i=document.querySelector(".hw-board img");return i&&i.complete&&i.naturalWidth>400})()', 'the first board picture on a phone');
  ok(await m.ev('(function(){var i=document.querySelector(".hw-board img"),r=i.getBoundingClientRect();return r.width>300&&r.height>150})()'), 'a phone: the board picture has a size');
  ok(await m.ev('document.documentElement.scrollWidth<=window.innerWidth+1'), 'a phone: nothing sticks out sideways (' + await m.ev('document.documentElement.scrollWidth + " > " + window.innerWidth') + ')');
  ok(await m.ev('(function(){var r=document.getElementById("hw-stage").getBoundingClientRect();return r.width>300&&r.height>300})()'), 'a phone: the 3D view is big enough');
  ok(await m.ev('(function(){var w=document.getElementById("hw-order");return w.querySelectorAll("tbody tr").length===4&&w.scrollWidth>w.clientWidth&&getComputedStyle(w).overflowX==="auto"})()'), 'a phone: the order table scrolls sideways inside its box, the page does not');
  await m.shot('hw-phone');
  // a picture that is "complete" must also be drawn: decode it, bring it into view, and look at the pixels of a plain capture
  await m.ev('(function(){var i=document.querySelector(".hw-board img");return i.decode().then(function(){i.scrollIntoView({block:"center"});return true})})()');
  await sleep(500);
  const phoneShot = await m.s('Page.captureScreenshot', { format: 'png' });
  if (shots) fs.writeFileSync(path.join(shots, 'hw-phone-board.png'), Buffer.from(phoneShot.data, 'base64'));
  const pp = await countPixels(phoneShot.data);
  ok(pp.other > 20000, `a phone: the board picture is drawn (${pp.other} pixels that are not page background)`);
  ok(m.problems.length === 0, 'a phone: no error: ' + JSON.stringify(m.problems.slice(0, 3)));
  await m.close();

  // ---- the home page and the menu
  const home = await open('index.html?lang=en', 1400, 900);
  await home.until('document.querySelector(".hw-teaser img") && document.querySelector(".hw-teaser img").complete && document.querySelector(".hw-teaser img").naturalWidth>0', 'the teaser picture');
  ok(await home.ev('document.querySelector(".hw-teaser a.btn.primary").getAttribute("href")') === '#hardware' && await home.ev('document.querySelector(".hw-teaser a.btn.ghost").getAttribute("href")') === '#hardware-cases', 'the home page links to the boards and to the cases');
  await home.ev('document.querySelector(".hw-teaser a.btn.ghost").click()');
  await home.until('document.getElementById("step-hardware").hidden===false', 'the cases link opens the page');
  await home.until('document.getElementById("hw-loading").hidden===true && /Outside/.test(document.getElementById("hw-side").textContent)', 'the case after the link');
  // the page scrolls smoothly: wait for it to arrive instead of guessing how long that takes (300 ms was not always enough)
  ok(await home.until('Math.abs(document.getElementById("hw-cases-sec").getBoundingClientRect().top)<200', 'the cases link scrolls to the cases', 5000), 'the cases link scrolls to the cases');
  ok(await home.ev('document.title') === 'Hardware · Cases · DetBMX', 'the tab title');
  await home.ev('location.hash="#timer"');
  await home.until('document.getElementById("step-hardware").hidden===true', 'leaving the page hides it');
  ok(home.problems.length === 0, 'home: no error: ' + JSON.stringify(home.problems.slice(0, 3)));
  await home.close();

  // ---- the whole site: Indonesian first, light and dark
  await counter.ev('localStorage.clear()');                       // a browser that has never been here
  const site = await open('index.html', 1200, 800);
  await site.s('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
  await site.s('Page.reload');
  await site.until('document.querySelector("[data-t=heroH1a]") && document.querySelector("[data-t=heroH1a]").textContent.length>0', 'the home page words');
  ok(await site.ev('document.documentElement.lang') === 'id' && await site.ev('document.querySelector("[data-lang=id]").getAttribute("aria-pressed")') === 'true' && await site.ev('document.querySelector("[data-lang=en]").getAttribute("aria-pressed")') === 'false', 'a new visitor gets Indonesian (the ID button is on)');
  ok(/Mulai setiap lari/.test(await site.ev('document.querySelector("[data-t=heroH1a]").textContent')), 'and the headline is Indonesian');
  ok(await site.ev('localStorage.getItem("detbmx-lang")') === null, 'the default is not stored as a choice');
  const lum = c => { const v = c.match(/[\d.]+/g).slice(0, 3).map(n => { n /= 255; return n <= .03928 ? n / 12.92 : Math.pow((n + .055) / 1.055, 2.4); }); return .2126 * v[0] + .7152 * v[1] + .0722 * v[2]; };
  const ratio = async (sel, bg) => { const f = lum(await site.ev(`getComputedStyle(document.querySelector(${JSON.stringify(sel)})).color`)), b = lum(await site.ev(`getComputedStyle(document.querySelector(${JSON.stringify(bg)})).backgroundColor`)); return (Math.max(f, b) + .05) / (Math.min(f, b) + .05); };
  const readable = async mode => {
    ok(await ratio('.hero h1 .l1', 'body') >= 7, mode + ': the headline is easy to read (' + (await ratio('.hero h1 .l1', 'body')).toFixed(1) + ':1)');
    ok(await ratio('.hero .lead', 'body') >= 4.5, mode + ': the intro text has enough contrast (' + (await ratio('.hero .lead', 'body')).toFixed(1) + ':1)');
    ok(await ratio('.hero h1 .l2', 'body') >= 3, mode + ': the second headline line has enough contrast for large type (' + (await ratio('.hero h1 .l2', 'body')).toFixed(1) + ':1)');
    ok(await ratio('.kicker', 'body') >= 4.5, mode + ': the small caps label has enough contrast (' + (await ratio('.kicker', 'body')).toFixed(1) + ':1)');
  };
  ok(await site.ev('document.documentElement.getAttribute("data-theme")') === 'light', 'a light device gets the light look');
  ok(await site.ev('document.querySelectorAll("[data-theme-btn]").length') === 1 && await site.ev('document.querySelector("[data-theme-btn]").getAttribute("aria-label")') === 'Mode gelap' && await site.ev('document.querySelector("[data-theme-btn]").getAttribute("aria-pressed")') === 'false', 'one toggle button, named in Indonesian, not pressed');
  await readable('light');
  await site.ev('document.querySelector("[data-theme-btn]").click()');
  ok(await site.ev('document.documentElement.getAttribute("data-theme")') === 'dark' && await site.ev('document.querySelector("[data-theme-btn]").getAttribute("aria-pressed")') === 'true', 'the toggle switches to dark');
  ok(await site.ev('localStorage.getItem("detbmx-theme")') === 'dark', 'and the choice is kept');
  await sleep(500);
  ok(lum(await site.ev('getComputedStyle(document.body).backgroundColor')) < .05 && lum(await site.ev('getComputedStyle(document.body).color')) > .5, 'dark: a dark page with light text');
  await readable('dark');
  await site.shot('site-dark');
  await site.s('Page.reload');
  await site.until('document.querySelector("[data-t=heroH1a]") && document.querySelector("[data-t=heroH1a]").textContent.length>0', 'the page after a reload');
  ok(await site.ev('document.documentElement.getAttribute("data-theme")') === 'dark' && await site.ev('document.querySelector("[data-theme-btn]").getAttribute("aria-pressed")') === 'true', 'a reload keeps dark');
  await site.ev('document.querySelector("[data-lang=en]").click()');
  ok(await site.ev('document.querySelector("[data-theme-btn]").getAttribute("aria-label")') === 'Dark mode' && await site.ev('document.documentElement.getAttribute("data-theme")') === 'dark', 'English: the toggle is named in English and the look stays dark');
  await site.s('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
  await sleep(200);
  ok(await site.ev('document.documentElement.getAttribute("data-theme")') === 'dark', 'a chosen look is not changed by the device');
  await site.ev('document.querySelector("[data-theme-btn]").click()');
  ok(await site.ev('document.documentElement.getAttribute("data-theme")') === 'light' && await site.ev('localStorage.getItem("detbmx-theme")') === 'light', 'the toggle goes back to light');
  await site.ev('localStorage.removeItem("detbmx-theme")');
  await site.s('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
  await site.s('Page.reload');
  await site.until('document.querySelector("[data-t=heroH1a]") && document.querySelector("[data-t=heroH1a]").textContent.length>0', 'the page on a dark device');
  ok(await site.ev('document.documentElement.getAttribute("data-theme")') === 'dark', 'with no choice made, a dark device gets the dark look');
  await site.s('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
  await site.until('document.documentElement.getAttribute("data-theme")==="light"', 'the page follows the device back to light');
  ok(await site.ev('document.documentElement.scrollWidth<=window.innerWidth+1'), 'the header does not push the page sideways');
  // ---- one Installation tab per set, one settings form on each Load programs page, and no "board" in the words
  const noBoard = /\bboards?\b|\bpapan/i;
  for (const k of Object.keys(T)) ok(!T[k].some(x => noBoard.test(x.replace(/\{[a-zA-Z0-9_]+\}/g, ''))), `${k}: says microcontroller, not board/papan`);
  for (const lang of ['id', 'en']) {
    await site.ev(`document.querySelector("[data-lang=${lang}]").click()`);
    const sets = [['gate', 'gate-place', 'gate-start', ['gate', 'gate-build', 'gate-install', 'gate-place', 'gate-update', 'signals'], 'gate-install', ['idle-gate', 'wait-min', 'wait-max', 'net-gate-ssid', 'net-gate-pass']],
                  ['timer', 'place', 'race', ['timer', 'build', 'install', 'place', 'update', 'signals-timer'], 'install', ['idle-timer', 'net-timer-ssid', 'net-timer-pass', 'set-min', 'set-max', 'set-pct', 'set-auto']]];
    for (const [set, merged, old, routes, load, ids] of sets) {
      await site.ev(`location.hash="#${merged}"`); await sleep(150);
      const tabs = JSON.parse(await site.ev(`JSON.stringify([...document.querySelectorAll("#stepper-${set} li a")].map(a => a.getAttribute("data-route")))`));
      ok(JSON.stringify(tabs) === JSON.stringify(routes), `${lang} ${set}: the tabs are try, build, load programs, installation, update, help (no Start or Race tab)`, tabs);
      const cur = await site.ev(`document.querySelector("#stepper-${set} a[aria-current=step]").textContent`);
      ok(new RegExp(lang === 'id' ? 'Instalasi' : 'Installation').test(cur), `${lang} ${set}: the third tab is called ${lang === 'id' ? 'Instalasi' : 'Installation'}`, cur);
      ok(await site.ev(`document.querySelectorAll("#step-${merged} .part").length`) === 2 && await site.ev(`document.getElementById("step-${merged}").hidden`) === false, `${lang} ${set}: that page holds both parts (set up, then ${set === 'gate' ? 'start' : 'race'})`);
      await site.ev(`location.hash="#${old}"`); await sleep(150);
      ok(await site.ev('location.hash') === '#' + merged && await site.ev(`document.getElementById("step-${merged}").hidden`) === false, `${lang} ${set}: an old #${old} link lands on the Installation tab`);
      await site.ev(`location.hash="#${load}"`); await sleep(150);
      ok(await site.ev(`document.querySelectorAll("#step-${load} fieldset.settings").length`) === 1, `${lang} ${set}: one settings form on the Load programs page`);
      for (const id of ids) ok(await site.ev(`!!document.querySelector("#step-${load} fieldset.settings #${id}")`), `${lang} ${set}: the form holds ${id}`);
    }
  }
  ok(site.problems.length === 0, 'the site: no error: ' + JSON.stringify(site.problems.slice(0, 3)));
  await site.close();
  await counter.ev('localStorage.clear()');
  await counter.close();
  ws.close(); server.close();
  await new Promise(r => { proc.once('exit', r); proc.kill(); });          // only the browser started here
  try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 }); } catch (e) { /* a leftover temp folder is harmless */ }
}

browser().then(() => {
  console.log((fail ? 'FAILED ' : 'OK ') + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
}).catch(e => { console.log('FAILED: ' + (e && e.stack || e)); process.exit(1); });
