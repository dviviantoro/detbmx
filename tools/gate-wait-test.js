// node tools/gate-wait-test.js
// Checks the random wait as the website sets it up: the 4 KB image the page builds (docs/assets/gate-wait.js) against the
// C++ side (lib/gate_protocol/gate_wait.h, compiled here with the system C++ compiler), the flash layout of the gate
// controller (partitions_gate.csv, the shipped partition table), the page's fields, and the words.
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), cp = require('child_process');
const GW = require('../docs/assets/gate-wait.js');

let passed = 0, failed = 0;
function ok(cond, name, extra) { if (cond) passed++; else { failed++; console.log('FAIL: ' + name + (extra !== undefined ? ' ' + JSON.stringify(extra) : '')); } }
const file = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const throws = (fn) => { try { fn(); return false; } catch (e) { return true; } };

// ---- what the page accepts ----
ok(GW.DEFAULT_MIN_MS === 1200 && GW.DEFAULT_MAX_MS === 2700, 'the defaults are 1.2 and 2.7 seconds');
ok(/GATE_WAIT_MIN_MS\s+1200/.test(file('src/gate_controller/config.h')) && /GATE_WAIT_MAX_MS\s+2700/.test(file('src/gate_controller/config.h')),
   'config.h has the same defaults');
ok(GW.check('1.2', '2.7') && GW.check('1.2', '2.7').minMs === 1200 && GW.check('1.2', '2.7').maxMs === 2700, 'text from the fields is accepted');
ok(GW.check('1,2', '2,7') && GW.check('1,2', '2,7').maxMs === 2700, 'a comma as the decimal mark too');
ok(GW.check(' 0.5 ', 8) && GW.check(0.5, 0.5) && GW.check(8, 8), 'the ends of the range, and equal times');
for (const [lo, hi] of [['0.4', '2'], ['1', '8.1'], ['3', '2'], ['', '2'], ['1', ''], ['abc', '2'], ['1.2345', '3'], ['-1', '2'], ['1e3', '2'], [NaN, 2], [null, 2]]) {
  ok(GW.check(lo, hi) === null, 'not offered by the page: ' + String(lo) + ' to ' + String(hi));
}
ok(GW.describe({ minMs: 1200, maxMs: 2700 }) === '1.2–2.7 s' && GW.describe() === '1.2–2.7 s', 'how the installer names it');

// ---- the image ----
const img = GW.buildImage({ minMs: 1500, maxMs: 4000 });
ok(img.length === 4096 && GW.SIZE === 4096, 'image is 4096 bytes');
ok(String.fromCharCode(img[0], img[1], img[2], img[3]) === 'DBMW' && img[4] === 1, 'it starts with DBMW and the version');
ok(img[5] + (img[6] << 8) === 1500 && img[7] + (img[8] << 8) === 4000, 'shortest and longest, low byte first');
ok(img[9] === (0xA5 ^ img[4] ^ img[5] ^ img[6] ^ img[7] ^ img[8]), 'check byte');
ok(img.slice(10).every((b) => b === 0xFF), 'the rest is erased flash');
ok(GW.buildImage()[5] + (GW.buildImage()[6] << 8) === 1200, 'without a choice it is the default');
ok(throws(() => GW.buildImage({ minMs: 100, maxMs: 4000 })) && throws(() => GW.buildImage({ minMs: 3000, maxMs: 2000 })) && throws(() => GW.buildImage('x')),
   'no image for a wait the page does not offer');

// ---- the same bytes through the firmware's own code ----
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'detbmx-gwait-'));
const exe = path.join(dir, 'gate-wait-check');
const build = cp.spawnSync(process.env.CXX || 'c++', ['-std=c++11', '-Wall', '-Wextra', '-Werror', '-o', exe, path.join(__dirname, 'gate-wait-check.cpp')], { encoding: 'utf8' });
if (build.status !== 0) {
  console.log('SKIP the C++ side: no C++ compiler (' + (build.stderr || build.error || '').toString().split('\n')[0] + ')');
} else {
  const run = (...args) => cp.spawnSync(exe, args, { encoding: 'utf8' });
  const layout = run('--layout').stdout.trim().split(' ');
  ok(parseInt(layout[0], 16) === GW.FLASH_OFFSET, 'offset agrees with gate_wait.h (' + layout[0] + ')');
  ok(layout[2] === 'wait' && parseInt(layout[1], 16) === 0x42, 'name and subtype');
  ok(layout[3] === '10', 'the record is 10 bytes');
  ok(+layout[4] === GW.MIN_ALLOWED_MS && +layout[5] === GW.MAX_ALLOWED_MS, 'the allowed range agrees on both sides (' + layout.slice(4) + ')');
  const read = (bytes) => { const f = path.join(dir, 'img.bin'); fs.writeFileSync(f, Buffer.from(bytes)); const r = run(f); return { code: r.status, out: r.stdout.trim() }; };
  for (const [lo, hi] of [[1200, 2700], [500, 500], [8000, 8000], [500, 8000], [1999, 2001]]) {
    const r = read(GW.buildImage({ minMs: lo, maxMs: hi }));
    ok(r.code === 0 && r.out === lo + ' ' + hi, 'the firmware reads ' + lo + ' to ' + hi, r);
  }
  const damaged = Buffer.from(GW.buildImage({ minMs: 1200, maxMs: 2700 })); damaged[5] ^= 0x04;
  ok(read(damaged).code === 1, 'a damaged record is not accepted');
  ok(read(new Uint8Array(4096).fill(0xFF)).code === 1, 'erased flash is not accepted: the config.h defaults stay');
  // records the page would never write, but flash can hold anything
  const raw = (lo, hi) => { const b = Buffer.from(GW.buildImage()); b[5] = lo & 255; b[6] = lo >> 8; b[7] = hi & 255; b[8] = hi >> 8; b[9] = 0xA5 ^ b[4] ^ b[5] ^ b[6] ^ b[7] ^ b[8]; return b; };
  ok(read(raw(3000, 2000)).code === 1, 'a shortest wait above the longest is not accepted');
  ok(read(raw(100, 2000)).code === 1 && read(raw(1000, 9000)).code === 1, 'a wait outside the allowed range is not accepted');
}

// ---- flash layout: the partition table the source and the shipped images use ----
const rows = file('partitions_gate.csv').split('\n').filter((l) => l.trim() && !l.startsWith('#')).map((l) => l.split(',').map((s) => s.trim()))
  .map((c) => ({ name: c[0], type: c[1], sub: c[2], offset: parseInt(c[3], 16), size: parseInt(c[4], 16) }));
const area = rows.find((r) => r.name === 'wait');
ok(area && area.type === 'data' && parseInt(area.sub, 16) === 0x42 && area.offset === GW.FLASH_OFFSET && area.size === GW.SIZE, 'partitions_gate.csv: a wait area, data, subtype 0x42, 0x312000, 4 KB');
const sorted = rows.slice().sort((a, b) => a.offset - b.offset);
ok(sorted.every((r, i) => i === 0 || sorted[i - 1].offset + sorted[i - 1].size <= r.offset), 'no two areas of the gate controller overlap');
const app = rows.find((r) => r.name === 'app0');
ok(app && app.offset + app.size <= GW.FLASH_OFFSET, 'the program area ends before the wait area');
const bin = fs.readFileSync(path.join(__dirname, '..', 'docs/firmware/gate-controller/partitions.bin'));
let found = false;
for (let o = 0; o + 32 <= bin.length && bin[o] === 0xAA && bin[o + 1] === 0x50; o += 32) {
  if (bin.slice(o + 12, o + 28).toString().replace(/\0.*$/, '') === 'wait') found = bin.readUInt32LE(o + 4) === GW.FLASH_OFFSET && bin[o + 2] === 1 && bin[o + 3] === 0x42;
}
ok(found, 'docs/firmware/gate-controller/partitions.bin has the wait area (rebuild with tools/build-gate-firmware.sh if not)');

// ---- the manifest ----
const base = JSON.parse(file('docs/firmware/gate-controller.json'));
const man = GW.addPart(JSON.parse(JSON.stringify(base)), 'blob:https://example.org/wait');
const wp = man.builds[0].parts.filter((p) => p.offset === GW.FLASH_OFFSET);
ok(wp.length === 1 && wp[0].path === 'blob:https://example.org/wait', 'gate controller manifest: one wait file at the wait offset');
ok(!base.builds[0].parts.some((p) => p.offset >= 0x310000 && p.offset < 0x320000), 'the plain installer writes nothing into the areas the page fills (0x310000 to 0x320000)');

// ---- the page ----
const html = file('docs/index.html');
ok(/id="wait-min"/.test(html) && /id="wait-max"/.test(html) && /id="wait-msg"/.test(html) && /id="wait-default"/.test(html), 'the page has the two fields, a message line and a reset button');
const at = (name) => html.indexOf('assets/' + name);
ok(at('gate-wait.js') > 0 && at('gate-wait.js') < at('gate-wait-ui.js') && at('i18n-gate-build.js') < at('gate-wait-ui.js') && at('gate-wait-ui.js') < at('gate-install.js'),
   'scripts load in the order that works: gate-wait, the words, gate-wait-ui, then gate-install');
const words = file('docs/assets/i18n-gate-build.js');
for (const key of ['gw_title', 'gw_min', 'gw_max', 'gw_help', 'gw_default', 'gw_bad', 'g_s4WaitBad']) {
  const m = new RegExp('\\b' + key + ':\\s*\\[\\s*"([^"]+)",\\s*"([^"]+)"').exec(words);
  ok(m && m[1] && m[2] && m[1] !== m[2], 'words for ' + key + ' in English and Indonesian');
  if (key !== 'gw_bad' && key !== 'g_s4WaitBad') ok(new RegExp('data-t="' + key + '"').test(html), key + ' is used on the page');
}
const inputs = ['wait-min', 'wait-max'].map((id) => new RegExp('id="' + id + '"[^>]*>').exec(html)[0]);
ok(inputs.every((t) => /min="0\.5"/.test(t) && /max="8"/.test(t) && /step="0\.1"/.test(t)), 'the fields offer 0.5 to 8 seconds in steps of 0.1');
ok(/value="1\.2"/.test(inputs[0]) && /value="2\.7"/.test(inputs[1]), 'and start at 1.2 and 2.7');

fs.rmSync(dir, { recursive: true, force: true });
console.log((failed ? 'FAILED ' : 'OK ') + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
