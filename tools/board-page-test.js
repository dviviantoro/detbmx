// node tools/board-page-test.js
// Opens the page a board in update mode serves (lib/board_update/update_page.h, the very same bytes) in a real Chromium,
// against tools/mock-board.js, which answers like the board does. Checks what a person sees and does: the page shows what
// the board is and has one thing to do (choose a file), the update from a plain program and from an update file (the
// program with its settings), the refusals, leaving, and both languages. What it cannot check is the C++ web server of
// the board (that is only compiled).
// Needs a Chromium or Chrome: set CHROME to its path, or it looks in ~/.cache/ms-playwright. Without one it says so and
// exits with 0 (the page is then not checked).
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');
const crypto = require('crypto');
const { createBoard, makeImage } = require('./mock-board.js');
const Bundle = require('../docs/assets/bundle.js');

let pass = 0, fail = 0;
const ok = (c, name) => { if (c) pass++; else { fail++; console.log('FAIL: ' + name); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));

function findChrome() {
  if (process.env.CHROME && fs.existsSync(process.env.CHROME)) return process.env.CHROME;
  const base = path.join(os.homedir(), '.cache', 'ms-playwright');
  if (!fs.existsSync(base)) return null;
  const found = [];
  for (const dir of fs.readdirSync(base)) {
    if (!/^chromium(_headless_shell)?-\d+$/.test(dir)) continue;
    const walk = (d, depth) => {
      if (depth > 3) return;
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) walk(p, depth + 1);
        else if (/^(chrome|chrome-headless-shell)$/.test(e.name)) found.push(p);
      }
    };
    walk(path.join(base, dir), 0);
  }
  return found.sort().reverse()[0] || null;
}

class Cdp {
  constructor(ws) { this.ws = ws; this.n = 0; this.wait = {}; ws.addEventListener('message', m => { const d = JSON.parse(m.data); if (d.id && this.wait[d.id]) { this.wait[d.id](d); delete this.wait[d.id]; } }); }
  send(method, params, sessionId) {
    const id = ++this.n;
    return new Promise((res, rej) => {
      this.wait[id] = d => (d.error ? rej(new Error(method + ': ' + d.error.message)) : res(d.result));
      this.ws.send(JSON.stringify({ id, method, params: params || {}, sessionId }));
    });
  }
}

const listen = server => new Promise(res => server.listen(0, '127.0.0.1', () => res(server.address().port)));

async function main() {
  const chrome = findChrome();
  if (!chrome) { console.log('SKIPPED: no Chromium or Chrome found (set CHROME). The board page was not checked in a browser.'); return; }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'detbmx-page-'));
  const proc = cp.spawn(chrome, ['--no-sandbox', '--disable-gpu', '--headless', '--remote-debugging-port=0', '--user-data-dir=' + dir, '--window-size=900,1400', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const wsUrl = await new Promise((res, rej) => {
    let text = '';
    proc.stderr.on('data', d => { text += d; const m = /DevTools listening on (ws:\/\/\S+)/.exec(text); if (m) res(m[1]); });
    proc.on('exit', () => rej(new Error('the browser did not start: ' + text.slice(-300))));
    setTimeout(() => rej(new Error('the browser did not start in time')), 15000);
  });
  const ws = new WebSocket(wsUrl);
  await new Promise(r => ws.addEventListener('open', r));
  const cdp = new Cdp(ws);
  const shots = process.env.SHOTS ? process.env.SHOTS : null;

  // One page against one pretend board. `run` gets helpers.
  async function scenario(kind, boardOpts, run) {
    const board = createBoard(kind, boardOpts || {});
    const port = await listen(board.server);
    const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
    const s = (m, p) => cdp.send(m, p, sessionId);
    await s('Page.enable'); await s('Runtime.enable'); await s('DOM.enable');
    await s('Emulation.setDeviceMetricsOverride', { width: 760, height: 1500, deviceScaleFactor: 1, mobile: false });
    const ev = async expr => {
      const r = await s('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error('page error: ' + (r.exceptionDetails.exception && r.exceptionDetails.exception.description || r.exceptionDetails.text) + ' in ' + expr);
      return r.result.value;
    };
    const until = async (expr, what, ms) => {
      const end = Date.now() + (ms || 6000);
      while (Date.now() < end) { try { if (await ev(expr)) return true; } catch (e) { /* the page is still loading */ } await sleep(40); }
      ok(false, 'timed out waiting for: ' + what);
      return false;
    };
    const text = id => ev('document.getElementById("' + id + '").textContent');
    const val = id => ev('document.getElementById("' + id + '").value');
    const setVal = (id, v) => ev('(function(){var e=document.getElementById("' + id + '");e.value=' + JSON.stringify(v) + ';e.dispatchEvent(new Event("input"));e.dispatchEvent(new Event("change"))})()');
    const click = id => ev('document.getElementById("' + id + '").click()');
    const visible = id => ev('!document.getElementById("' + id + '").hidden');
    const shot = async name => {
      if (!shots) return;
      const r = await s('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
      fs.writeFileSync(path.join(shots, name + '.png'), Buffer.from(r.data, 'base64'));
    };
    const errors = [];
    s('Runtime.enable');
    await s('Page.navigate', { url: 'http://127.0.0.1:' + port + '/' });
    await until('document.getElementById("nm").textContent.indexOf("detbmx")===0', 'the board name on the page');
    const h = { board, s, ev, until, text, val, setVal, click, visible, shot, errors, sessionId, port };
    try { await run(h); } finally {
      await cdp.send('Target.closeTarget', { targetId }).catch(() => {});
      board.server.close();
    }
  }

  const chooseFile = async (h, bytes, name) => {
    const file = path.join(dir, name || 'update.bin');
    fs.writeFileSync(file, bytes);
    const { root } = await h.s('DOM.getDocument');
    const { nodeId } = await h.s('DOM.querySelector', { nodeId: root.nodeId, selector: '#file' });
    await h.s('DOM.setFileInputFiles', { files: [file], nodeId });
  };
  const updateFile = (kind, items, opts) => {
    const image = (opts && opts.image) || makeImage(kind, 320 * 1024, '2026.12.21-abc1234');
    const sha = crypto.createHash('sha256').update(image).digest('hex');
    return { file: Buffer.from(Bundle.build({ kind, program: image, sha256: (opts && opts.sha) || sha, items })), image, sha };
  };
  const waitMsg = h => h.until('/update file/.test(document.getElementById("upd-msg").textContent)', 'the page to be ready');

  // ---- what the page shows: the board, and one thing to do ----
  await scenario('gate', {}, async h => {
    ok(await h.text('nm') === 'detbmx-gate-001', 'the page is headed with the board name');
    const info = await h.text('info');
    ok(/detbmx-gate/.test(info) && /A4:CF:12:9B:7E:01/.test(info) && /2026\.12\.19-168ec18/.test(info) && /11\.8 V/.test(info) && /DetBMX-Hotspot/.test(info) && /172\.20\.10\.4/.test(info), 'it shows kind, address, program, battery, hotspot and IP');
    ok(/detbmx-gate-001\.local/.test(info), 'and the .local address');
    ok(/Choose the update file from the DetBMX website/.test(await h.text('upd-msg')) && /Choose the update file/.test(await h.text('b-file-l')), 'it asks for the update file');
    // nothing else: no settings, no name and hotspot, no website, no search for other boards
    ok(await h.ev('document.querySelectorAll("input:not([type=file]),select,textarea").length') === 0, 'there is no field to type in');
    ok(JSON.stringify(await h.ev('Array.from(document.querySelectorAll("button")).map(function(b){return b.id})')) === '["lang","b-leave"]', 'the only buttons are the language and Finish');
    ok(await h.ev('["c-set","c-net","b-site","b-save","b-net","b-find","b-unpair"].every(function(i){return !document.getElementById(i)})'), 'the settings, the name and hotspot and the website parts are gone');
    ok(await h.ev('document.querySelectorAll(".card").length') === 3, 'three cards: the board, the update, finish');
    await h.shot('gate-page');
    // the board answers only what the page needs
    for (const route of ['/api/save', '/api/net', '/api/find']) {
      const code = await h.ev('fetch("' + route + '",{method:"POST",body:"idle=30"}).then(function(r){return r.status})');
      ok(code === 404, route + ' is not there any more: nothing changes a setting except an update file');
    }
    ok(h.board.state.idle === 15, 'and the sleep time is still what it was');
    // both languages
    await h.click('lang');
    ok(/MODE UPDATE/.test(await h.ev('document.body.innerText')) && await h.text('lang') === 'EN', 'Indonesian after the toggle');
    ok(/Pilih file update dari website DetBMX/.test(await h.text('upd-msg')) && /Pilih file update/.test(await h.text('b-file-l')), 'the file prompt is in Indonesian');
    await h.shot('gate-page-id');
    await h.click('lang');
    ok(/UPDATE MODE/.test(await h.ev('document.body.innerText')), 'and back to English');
  });

  // ---- a plain program (no settings) ----
  await scenario('gate', {}, async h => {
    const image = makeImage('gate', 300 * 1024, '2026.12.22-fff0000');
    await chooseFile(h, image, 'gate.bin');
    await h.until('/Updated/.test(document.getElementById("upd-res").textContent)', 'the update from a plain program', 15000);
    const u = h.board.state.updated, res = await h.text('upd-res');
    ok(u && !u.checked && !u.bundle && u.sha256 === crypto.createHash('sha256').update(image).digest('hex'), 'a plain program is sent as it is, and the board knows it was not checked against a checksum');
    ok(/Settings are kept/.test(res) && /Plain program/.test(await h.text('upd-msg')), 'the page says the settings are kept, and that a plain program carries none');
    ok(h.board.state.slot === 'app1', 'it went to the other slot');
    ok(await h.ev('document.getElementById("b-leave").disabled && document.getElementById("file").disabled'), 'the buttons are off after the update: the board restarts');
    await h.shot('gate-updated');
  });

  // ---- refusals of a plain program ----
  await scenario('gate', {}, async h => {
    await chooseFile(h, makeImage('light', 320 * 1024, '2026.12.21-abc1234'), 'light.bin');
    await h.until('/another kind of microcontroller/.test(document.getElementById("upd-res").textContent)', 'a refusal of a program for another kind');
    ok(!h.board.state.updated && await h.ev('!document.getElementById("file").disabled && !document.getElementById("b-leave").disabled'), 'a light\'s program is refused by a gate controller, and the page is usable again');
  });
  await scenario('gate', { batteryLow: true }, async h => {
    ok(/too low to update/.test(await h.text('info')), 'a low battery is shown');
    await chooseFile(h, makeImage('gate', 300 * 1024, '2026.12.22-fff0000'), 'gate.bin');
    await h.until('/battery is too low/.test(document.getElementById("upd-res").textContent)', 'a low battery refusal');
    ok(!h.board.state.updated, 'an update on a low battery is refused');
  });
  await scenario('gate', {}, async h => {
    await chooseFile(h, Buffer.from('not a program'), 'tiny.bin');
    await h.until('/not a program|too small/.test(document.getElementById("upd-res").textContent)', 'a refusal of a small file');
    ok(!h.board.state.updated, 'a file that is not a program is refused');
  });

  // ---- an update file: the program with the settings the Update page put in it ----
  await scenario('gate', { partnerMac: 'A4:CF:12:9B:7E:99' }, async h => {
    const u = updateFile('gate', [Bundle.sleepItem(60), Bundle.waitItem(1500, 3000)]);
    await chooseFile(h, u.file);
    await h.until('/Updated/.test(document.getElementById("upd-res").textContent)', 'the update from an update file', 15000);
    const st = h.board.state, res = await h.text('upd-res');
    ok(st.updated && st.updated.bundle && st.updated.checked && st.updated.sha256 === u.sha && st.updated.size === u.image.length, 'the board got exactly the program in the file, checked against the checksum in its header');
    ok(/Update file: checked against its checksum/.test(await h.text('upd-msg')), 'the page says it is checked against the checksum inside the file');
    ok(st.idle === 60 && st.wait.min === 1500 && st.wait.max === 3000, 'the technical settings of the file are in the board (sleep 60 min, wait 1.5 to 3 s)');
    ok(st.partner.mac === 'A4:CF:12:9B:7E:99' && st.name === 'detbmx-gate-001' && st.ssid === 'DetBMX-Hotspot' && !st.ssid2, 'the basic settings are not touched: partner, name, hotspot');
    ok(/Saved from the file: sleep time, random wait\./.test(res) && /Other settings are kept/.test(res) && !/NOT saved/.test(res) && !/New address/.test(res), 'the page says what was saved and that the rest is kept (' + res.replace(/\n/g, ' / ') + ')');
    await h.shot('gate-updated-with-settings');
  });
  await scenario('gate', { partnerMac: 'A4:CF:12:9B:7E:99' }, async h => {
    const u = updateFile('gate', [Bundle.sleepItem(30), Bundle.waitItem(1200, 2700), Bundle.partnerItem('A4:CF:12:9B:7E:03'), Bundle.netItem({ suffix: '005', ssid: 'NewPhone', pass: 'newpass123', backup: true })]);
    await chooseFile(h, u.file);
    await h.until('/Updated/.test(document.getElementById("upd-res").textContent)', 'the update with the basic settings', 15000);
    const st = h.board.state, res = await h.text('upd-res');
    ok(st.partner.mac === 'A4:CF:12:9B:7E:03' && st.name === 'detbmx-gate-005' && st.ssid === 'NewPhone' && st.pass === 'newpass123' && st.ssid2 === 'DetBMX-Hotspot' && st.pass2 === 'race2026', 'asked for: the partner, the name and the hotspot change, and the old hotspot stays as a backup');
    ok(/sleep time, random wait, partner address, name and hotspot/.test(res) && /New address: http:\/\/detbmx-gate-005\.local/.test(res), 'the page lists them and says the new address (' + res.replace(/\n/g, ' / ') + ')');
    await h.until('document.getElementById("nm").textContent==="detbmx-gate-005"', 'the page to ask the board for its new name');
    ok(/detbmx-gate-005\.local/.test(await h.text('info')) && /DetBMX-Hotspot/.test(await h.text('info')), 'the page then shows the new name; the hotspot it is on now is still the old one until the restart');
    await h.shot('gate-updated-with-basic');
  });
  await scenario('gate', { partnerMac: 'A4:CF:12:9B:7E:99' }, async h => {
    await h.click('lang');
    const u = updateFile('gate', [Bundle.partnerItem(null), Bundle.netItem({ ssid: 'Other', pass: '', backup: false })]);
    await chooseFile(h, u.file);
    await h.until('/Selesai/.test(document.getElementById("upd-res").textContent)', 'the update, in Indonesian', 15000);
    const st = h.board.state, res = await h.text('upd-res');
    ok(st.partner.mac === '' && st.ssid === 'Other' && st.pass === '' && !st.ssid2 && st.name === 'detbmx-gate-001', 'the partner is forgotten, an open hotspot with no backup, the name stays');
    ok(/alamat pasangan, nama dan hotspot/.test(res), 'the result is in Indonesian (' + res.replace(/\n/g, ' / ') + ')');
    const said = await h.text('upd-msg') + '|' + res;
    await h.click('lang');
    ok(await h.text('upd-msg') + '|' + await h.text('upd-res') === said && /File update/.test(await h.text('upd-msg')), 'changing the language after the update does not wipe what the page said about it');
  });
  await scenario('checkpoint', {}, async h => {
    const info = await h.text('info');
    ok(/detbmx-checkpoint/.test(info) && /detbmx-checkpoint-001\.local/.test(info), 'a checkpoint shows what it is');
    ok(await h.ev('document.querySelectorAll("input:not([type=file]),select").length') === 0 && !/cm|%/.test(await h.ev('document.body.innerText')), 'and no range or partner on the page');
    const u = updateFile('checkpoint', [Bundle.sleepItem(30), Bundle.rangeItem(40, 150, 60)]);
    await chooseFile(h, u.file);
    await h.until('/Updated/.test(document.getElementById("upd-res").textContent)', 'the update of a checkpoint', 15000);
    const st = h.board.state;
    ok(st.range.min === 40 && st.range.max === 150 && st.range.pct === 60 && st.idle === 30 && st.partner.mac === '', 'the checkpoint gets its range and sleep time; the display address is untouched');
    ok(/sleep time, range/.test(await h.text('upd-res')), 'and says so');
    await h.shot('checkpoint-updated');
  });
  for (const [what, make, why] of [
    ['an update file for another kind of board', () => updateFile('light', [Bundle.sleepItem(60)]).file, /another kind of microcontroller/],
    ['a program that does not match the checksum in its header', () => updateFile('gate', [Bundle.sleepItem(60)], { sha: '0'.repeat(64) }).file, /does not match its checksum/],
    ['a damaged header', () => { const f = updateFile('gate', [Bundle.sleepItem(60)]).file; f[7] ^= 1; return f; }, /damaged|not as big/],
    ['an update file that is cut short', () => { const f = updateFile('gate', [Bundle.sleepItem(60)]).file; return f.subarray(0, f.length - 100); }, /not as big/],
  ]) {
    await scenario('gate', { idle: 15 }, async h => {
      await chooseFile(h, make());
      await h.until('/' + why.source + '/.test(document.getElementById("upd-res").textContent)', 'a refusal of ' + what);
      ok(!h.board.state.updated && h.board.state.idle === 15 && await h.ev('!document.getElementById("b-leave").disabled'), what + ': refused, nothing written (not the program, not the settings), the page is usable again');
    });
  }
  // a setting the board does not have: built by hand, the website would not offer it
  await scenario('display', { idle: 15 }, async h => {
    await chooseFile(h, updateFile('display', [Bundle.sleepItem(60), Bundle.waitItem(1200, 2700)]).file);
    await h.until('/does not have/.test(document.getElementById("upd-res").textContent)', 'a refusal of a setting the board does not have');
    ok(!h.board.state.updated && h.board.state.idle === 15, 'a display refuses an update file with a random wait, and keeps its sleep time');
  });

  // ---- leaving ----
  await scenario('gate', {}, async h => {
    await h.click('b-leave');
    await h.until('/restarted/.test(document.getElementById("leave-msg").textContent)', 'the leave message');
    ok(h.board.state.left, 'Finish tells the board to restart into normal work');
    ok(await h.ev('document.getElementById("file").disabled'), 'and the file choice is off after it');
  });

  // ---- the other boards show the same: what they are, and the file ----
  for (const kind of ['light', 'display', 'checkpoint']) {
    await scenario(kind, {}, async h => {
      await waitMsg(h);
      ok(await h.text('nm') === 'detbmx-' + kind + '-001' && await h.ev('document.querySelectorAll("input:not([type=file]),select").length') === 0, 'a ' + kind + ' shows its name and has nothing to type in');
      await h.shot(kind + '-page');
    });
  }

  ws.close();
  proc.kill();
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) {}
  console.log((fail ? 'FAILED ' : 'OK ') + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
}

main().catch(e => { console.log('FAILED: ' + (e && e.stack || e)); process.exit(1); });
