// node tools/idle-test.js
// Checks auto sleep as the website sets it up: the 4 KB image the page builds (docs/assets/idle.js) against the C++
// side (include/idle_sleep.h, compiled here with the system C++ compiler), the flash layout of all four boards
// (partitions_*.csv, platformio.ini), the installer manifests, and that the page has its dropdown and its words.
const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');
const root = path.join(__dirname, '..');
const Idle = require('../docs/assets/idle.js');
const Peer = require('../docs/assets/peer.js');

let pass = 0, fail = 0, notes = 0;
function ok(cond, name) { if (cond) pass++; else { fail++; console.log('FAIL: ' + name); } }
function note(text) { notes++; console.log('NOTE: ' + text); }
const throws = f => { try { f(); return false; } catch (e) { return true; } };
const file = name => fs.readFileSync(path.join(root, name), 'utf8');

// ---- what the page offers ----
ok(JSON.stringify(Idle.CHOICES) === '[15,30,60]', 'the page offers 15 minutes, 30 minutes and 1 hour');
ok(Idle.DEFAULT_MINUTES === 15, 'the default is 15 minutes');
ok(Idle.checkMinutes('15') === 15 && Idle.checkMinutes(' 30 ') === 30 && Idle.checkMinutes(60) === 60, 'text from the dropdown is accepted');
for (const bad of ['', 'abc', 0, 5, 45, 61, 1440, -15, 15.5, NaN, null, undefined]) {
  ok(Idle.checkMinutes(bad) === null, 'not offered by the page: ' + String(bad));
}
ok(Idle.describe(15) === '15 min' && Idle.describe(30) === '30 min' && Idle.describe(60) === '1 h', 'how the installer names them');

// ---- the image ----
const img = Idle.buildImage(30);
ok(img.length === 4096 && Idle.IDLE_SIZE === 4096, 'image is 4096 bytes');
ok(Buffer.from(img.slice(0, 4)).toString() === 'DBMI' && img[4] === 1, 'magic DBMI, version 1');
ok(img[5] === 30 && img[6] === 0, 'minutes, low byte first');
ok(img.slice(8).every(b => b === 0xFF), 'rest of the image is erased flash');
ok(Idle.buildImage()[5] === 15, 'without a choice it is the default');
ok(throws(() => Idle.buildImage(45)) && throws(() => Idle.buildImage('x')), 'no image for a time the page does not offer');

// ---- C++ side: the firmware's own reader accepts exactly what the page builds ----
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'detbmx-idle-'));
const exe = path.join(dir, 'idle-check');
const build = cp.spawnSync(process.env.CXX || 'c++', ['-std=c++11', '-Wall', '-Wextra', '-Werror', '-o', exe, path.join(__dirname, 'idle-check.cpp')], { encoding: 'utf8' });
let layout = null;
if (build.status !== 0) {
  console.log('SKIPPED C++ cross-check (no compiler?): ' + (build.stderr || build.error));
} else {
  const read = bytes => {
    const f = path.join(dir, 'image.bin');
    fs.writeFileSync(f, Buffer.from(bytes));
    const r = cp.spawnSync(exe, [f], { encoding: 'utf8' });
    return { status: r.status, text: r.stdout.trim() };
  };
  for (const m of Idle.CHOICES) {
    const r = read(Idle.buildImage(m));
    ok(r.status === 0 && r.text === String(m), 'the firmware reads ' + m + ' minutes (' + r.text + ')');
  }
  layout = cp.spawnSync(exe, ['--layout'], { encoding: 'utf8' }).stdout.trim().split(' ');
  ok(parseInt(layout[0], 16) === Idle.IDLE_FLASH_OFFSET, 'offset agrees with idle_sleep.h (' + layout[0] + ')');
  ok(layout[3] === '8' && Idle.IDLE_SIZE >= 8, 'the record fits the area');
  ok(parseInt(layout[4], 10) >= Math.max.apply(null, Idle.CHOICES), 'the firmware accepts every time the page offers');
  const damaged = Buffer.from(Idle.buildImage(30)); damaged[5] ^= 0x04;
  ok(read(damaged).status === 1, 'the firmware rejects a damaged image');
  const blank = Buffer.alloc(4096, 0xFF);
  ok(read(blank).status === 1, 'and erased flash: a board that was never given a time never sleeps');
  ok(read(Peer.buildImage('7C:DF:A1:00:42:18')).status === 1 && read(Peer.buildLightImage('A4:CF:12:9B:7E:01')).status === 1,
     'and the other two records the page writes (timer address, light address)');
}

// ---- flash layout: every board has the area, in the same place, and nothing else sits on it ----
function table(name) {
  return file(name).split('\n').filter(l => /^\w/.test(l)).map(l => l.split(',').map(c => c.trim()))
    .map(r => ({ name: r[0], type: r[1], sub: r[2], offset: parseInt(r[3], 16), size: parseInt(r[4], 16) }));
}
const tables = { 'partitions_checkpoint.csv': 'checkpoint', 'partitions_gate.csv': 'detbmx-gate', 'partitions_idle.csv': 'display and detbmx-light' };
for (const name of Object.keys(tables)) {
  const rows = table(name), area = rows.find(r => r.name === 'idle');
  ok(area && area.type === 'data' && parseInt(area.sub, 16) === (layout ? parseInt(layout[1], 16) : 0x41), name + ' (' + tables[name] + '): an idle area, data, subtype 0x41');
  ok(area && area.offset === Idle.IDLE_FLASH_OFFSET && area.size === Idle.IDLE_SIZE, name + ': at 0x311000, 4 KB');
  const others = rows.filter(r => r !== area);
  ok(others.every(r => r.offset + r.size <= area.offset || r.offset >= area.offset + area.size), name + ': nothing else overlaps it');
  const app = rows.find(r => r.name === 'app0');
  ok(app && app.offset + app.size <= area.offset, name + ': the program area ends before it');
  const rowsSorted = rows.slice().sort((a, b) => a.offset - b.offset);
  ok(rowsSorted.every((r, i) => i === 0 || rowsSorted[i - 1].offset + rowsSorted[i - 1].size <= r.offset), name + ': no two areas overlap');
  ok(rows.every(r => r.offset + r.size <= 0x400000), name + ': everything fits in 4 MB');
}
ok(table('partitions_checkpoint.csv').some(r => r.name === 'peer' && r.offset === 0x310000), 'the checkpoint has its peer area after the two program slots');
ok(table('partitions_gate.csv').some(r => r.name === 'peer' && r.offset === 0x310000) &&
   table('partitions_gate.csv').some(r => r.name === 'spiffs' && r.offset === 0x320000 && r.size === 0xD0000) &&
   table('partitions_gate.csv').some(r => r.name === 'nvs' && r.offset === 0x9000), 'the detbmx-gate has its peer area and voice clips after the two program slots, and its saved settings where they were');

const ini = file('platformio.ini');
const envPartitions = env => {
  const m = new RegExp('\\[env:' + env + '\\]([^\\[]*)').exec(ini);
  const p = m && /^board_build\.partitions\s*=\s*(\S+)/m.exec(m[1]);
  return p ? p[1] : null;
};
ok(envPartitions('detbmx-display') === 'partitions_idle.csv', 'platformio.ini: the detbmx-display uses partitions_idle.csv');
ok(envPartitions('detbmx-light') === 'partitions_idle.csv', 'platformio.ini: the detbmx-light uses partitions_idle.csv');
ok(envPartitions('detbmx-checkpoint') === 'partitions_checkpoint.csv', 'platformio.ini: the detbmx-checkpoint uses partitions_checkpoint.csv');
ok(envPartitions('detbmx-gate') === 'partitions_gate.csv', 'platformio.ini: the detbmx-gate uses partitions_gate.csv');

// ---- manifests ----
const plain = { name: 'DetBMX display unit', version: '1', builds: [{ chipFamily: 'ESP32-C3', parts: [{ path: 'detbmx-display.bin', offset: 0 }] }] };
const man = Idle.buildManifest(plain, 'https://example.org/detbmx/firmware/detbmx-display.json', 'blob:https://example.org/abc');
ok(man.builds[0].parts.length === 2, 'display / light manifest: the program and the idle file');
ok(man.builds[0].parts[0].path === 'https://example.org/detbmx/firmware/detbmx-display.bin' && man.builds[0].parts[0].offset === 0, 'program part, absolute path');
ok(man.builds[0].parts[1].path === 'blob:https://example.org/abc' && man.builds[0].parts[1].offset === 0x311000, 'idle part at the idle offset');
ok(plain.builds[0].parts.length === 1 && plain.builds[0].parts[0].path === 'detbmx-display.bin', 'the plain manifest is not modified');

const cpBase = { name: 'DetBMX checkpoint', version: '1', builds: [{ chipFamily: 'ESP32-C3', parts: [{ path: 'detbmx-checkpoint.bin', offset: 0 }] }] };
const cpMan = Peer.buildManifest(cpBase, 'https://example.org/detbmx/firmware/detbmx-checkpoint.json', 'blob:https://example.org/peer');
Idle.addPart(cpMan, 'blob:https://example.org/idle');
const offsets = cpMan.builds[0].parts.map(p => p.offset);
ok(JSON.stringify(offsets) === '[0,3211264,3215360]', 'checkpoint manifest: program, then the peer file at 0x310000, then the idle file at 0x311000 (' + offsets + ')');
const gateBase = JSON.parse(file('docs/firmware/detbmx-gate.json'));
const gateMan = Peer.buildManifest(gateBase, 'https://example.org/detbmx/firmware/detbmx-gate.json', 'blob:https://example.org/peer');
Idle.addPart(gateMan, 'blob:https://example.org/idle');
const gp = gateMan.builds[0].parts;
ok(gp.some(p => p.offset === 0x310000) && gp.some(p => p.offset === 0x311000), 'detbmx-gate manifest: peer and idle files');
ok(gp.filter(p => p.offset !== 0x310000 && p.offset !== 0x311000).every(p => {
  const f = path.join(root, 'docs', 'firmware', p.path.replace(/^https:\/\/example\.org\/detbmx\/firmware\//, ''));
  const end = p.offset + fs.statSync(f).size;
  return end <= 0x190000 || p.offset >= 0x312000;
}), 'no detbmx-gate file overlaps the two small areas');

// ---- the page: dropdowns, scripts, words ----
const html = file('docs/index.html');
for (const id of ['idle-timer', 'idle-gate']) {
  const m = new RegExp('<select id="' + id + '">([\\s\\S]*?)</select>').exec(html);
  const values = m ? [...m[1].matchAll(/<option value="(\d+)"/g)].map(x => Number(x[1])) : [];
  ok(JSON.stringify(values) === JSON.stringify(Idle.CHOICES), 'the page has the dropdown #' + id + ' with ' + Idle.CHOICES.join(', ') + ' minutes (' + values + ')');
}
ok(/id="display-install"/.test(html) && /id="light-install"/.test(html), 'the display and light installers can be found by the script');
const at = name => html.indexOf('assets/' + name);
ok(at('peer.js') > 0 && at('peer.js') < at('idle.js') && at('idle.js') < at('idle-ui.js') && at('idle-ui.js') < at('pair.js') && at('idle-ui.js') < at('gate-install.js'),
   'scripts load in the order that works: peer, idle, idle-ui, then pair and gate-install');
ok(at('i18n.js') < at('idle-ui.js'), 'and after the words');
const words = file('docs/assets/i18n.js') + file('docs/assets/i18n-gate-build.js');
for (const key of ['idleLabel', 'idle15', 'idle30', 'idle60', 'idleHelp', 'g_idleHelp']) {
  const m = new RegExp('\\b' + key + ':\\s*\\[\\s*"([^"]+)",\\s*"([^"]+)"').exec(words);
  ok(m && m[1] && m[2] && m[1] !== m[2], 'words for ' + key + ' in English and Indonesian');
  ok(new RegExp('data-t="' + key + '"').test(html), key + ' is used on the page');
}

// ---- shipped installer images: they have to be rebuilt after a firmware change, and cannot be from here ----
function hasIdleArea(bin) {
  for (let o = 0x8000; o + 32 <= 0x8000 + 0xC00; o += 32) {
    if (bin[o] !== 0xAA || bin[o + 1] !== 0x50) break;
    if (bin.slice(o + 12, o + 28).toString().replace(/\0.*$/, '') === 'idle') return bin.readUInt32LE(o + 4) === Idle.IDLE_FLASH_OFFSET && bin[o + 2] === 1 && bin[o + 3] === 0x41;
  }
  return false;
}
const firmware = path.join(root, 'docs', 'firmware');
const shipped = [['detbmx-display.bin', null], ['detbmx-checkpoint.bin', null], ['detbmx-light/firmware.bin', null], ['detbmx-gate/partitions.bin', 'table']];
const stale = [];
for (const [name, kind] of shipped) {
  const f = path.join(firmware, name);
  if (!fs.existsSync(f)) continue;
  const bin = fs.readFileSync(f);
  let found;
  if (kind === 'table') {   // a partition table on its own: the entries start at the beginning
    found = false;
    for (let o = 0; o + 32 <= bin.length; o += 32) {
      if (bin[o] !== 0xAA || bin[o + 1] !== 0x50) break;
      if (bin.slice(o + 12, o + 28).toString().replace(/\0.*$/, '') === 'idle') found = bin.readUInt32LE(o + 4) === Idle.IDLE_FLASH_OFFSET;
    }
  } else found = hasIdleArea(bin);
  if (kind !== 'table') ok(bin.length <= 0x190000, 'docs/firmware/' + name + ' ends before the second program slot (' + bin.length + ' of ' + 0x190000 + ' bytes)');
  if (found) ok(true, 'docs/firmware/' + name + ' has the idle area');
  else stale.push(name);
}
if (stale.length) note('the installer images in docs/firmware/ (' + stale.join(', ') + ') were built before auto sleep: the page writes the choice, but those programs do not read it yet. Run tools/build-firmware.sh and tools/build-gate-firmware.sh (they need PlatformIO) and commit docs/firmware/.');

console.log((fail ? 'FAILED ' : 'OK ') + pass + ' passed, ' + fail + ' failed' + (notes ? ', ' + notes + ' note' + (notes > 1 ? 's' : '') : ''));
process.exit(fail ? 1 : 0);
