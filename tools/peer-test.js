// node tools/peer-test.js
// Checks the address image the guide page builds for registering a checkpoint to its timer:
// the JavaScript side (docs/assets/peer.js) against the C++ side (include/protocol.h, compiled here with the
// system C++ compiler), the part offset against partitions_checkpoint.csv, and the installer manifest.
const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');
const Peer = require('../docs/assets/peer.js');

let pass = 0, fail = 0;
function ok(cond, name) { if (cond) pass++; else { fail++; console.log('FAIL: ' + name); } }

// ---- parsing ----
ok(JSON.stringify(Peer.parseMac('7C:DF:A1:00:42:18')) === '[124,223,161,0,66,24]', 'parse colon form');
ok(Peer.parseMac('7c-df-a1-00-42-18') !== null, 'parse dash form, lower case');
ok(Peer.parseMac(' 7CDFA1004218 ') !== null, 'parse without separators');
ok(Peer.parseMac('7C:DF:A1:00:42') === null, 'too short');
ok(Peer.parseMac('7C:DF:A1:00:42:18:99') === null, 'too long');
ok(Peer.parseMac('7C:DF:A1:00:42:1G') === null, 'not hex');
ok(Peer.parseMac('00:00:00:00:00:00') === null, 'all zero');
ok(Peer.parseMac('FF:FF:FF:FF:FF:FF') === null, 'broadcast');
ok(Peer.parseMac('01:00:5E:00:00:01') === null, 'group address');
ok(Peer.parseMac('') === null && Peer.parseMac(null) === null, 'empty');
ok(Peer.formatMac([1, 2, 255, 16, 0, 171]) === '01:02:FF:10:00:AB', 'format');

// ---- finding it in the timer's serial output ----
const log = 'ESP-NOW ready\r\nDisplay MAC: 7C:DF:A1:00:42:18\r\nDETBMX timer=7c:DF:a1:00:42:18\r\n';
ok(Peer.formatMac(Peer.findAddress(log)) === '7C:DF:A1:00:42:18', 'finds the line in a longer log, any letter case');
ok(Peer.formatMac(Peer.findAddress('x\nDETBMX timer=7C:DF:A1:00:42:18\n')) === '7C:DF:A1:00:42:18', 'find address in a log');
ok(Peer.formatMac(Peer.findAddress('x\ndetbmx-display=7C:DF:A1:00:42:18\n')) === '7C:DF:A1:00:42:18', 'finds the line the program prints now (detbmx-display=...)');
ok(Peer.findAddress('detbmx-display=7C:DF:A1:00:42') === null, 'a cut-off line of the new wording is ignored');
ok(Peer.findAddress('Display MAC: 7C:DF:A1:00:42:18') === null, 'the boot line alone is not enough');
ok(Peer.findAddress('DETBMX timer=7C:DF:A1:00:42') === null, 'a cut-off line is ignored');

// ---- the image ----
const mac = '7C:DF:A1:00:42:18';
const img = Peer.buildImage(mac);
ok(img.length === 4096, 'image is 4096 bytes');
ok(img[0] === 0x44 && img[1] === 0x42 && img[2] === 0x4D && img[3] === 0x58, 'magic DBMX');
ok(img[4] === 2, 'record version 2');
ok(img.slice(17).every(b => b === 0xFF), 'rest of the image is erased flash');
const throws = f => { try { f(); return false; } catch (e) { return true; } };
ok(throws(() => Peer.buildImage('nonsense')), 'refuses an invalid address');

// ---- settings: board range in cm, trigger share in percent ----
ok(JSON.stringify(Peer.DEFAULTS) === '{"minCm":30,"maxCm":180,"pct":0}' && Peer.AUTO === 0, 'defaults: 30 to 180 cm, automatic trigger (0)');
ok(Peer.checkSettings(Peer.DEFAULTS) === null, 'the defaults are accepted');
ok(Peer.checkSettings({ minCm: '60', maxCm: ' 90 ', pct: '50' }) === null, 'text from a form field is accepted');
ok(Peer.checkSettings({ minCm: 200, maxCm: 150, pct: 70 }) === 'order', 'the smaller distance must come first');
ok(Peer.checkSettings({ minCm: 150, maxCm: 150, pct: 70 }) === 'order', 'an empty range is refused');
ok(Peer.checkSettings({ minCm: 9, maxCm: 200, pct: 70 }) === 'range', 'closer than the sensor can be set');
ok(Peer.checkSettings({ minCm: 150, maxCm: 251, pct: 70 }) === 'range', 'farther than the sensor reaches');
ok(Peer.checkSettings({ minCm: 150, maxCm: 200, pct: 9 }) === 'pct', 'percent too small');
ok(Peer.checkSettings({ minCm: 150, maxCm: 200, pct: 96 }) === 'pct', 'percent too large');
for (const bad of ['', 'abc', 70.5, NaN, null, undefined]) {
  ok(Peer.checkSettings({ minCm: 150, maxCm: 200, pct: bad }) === 'number', 'not a whole number: ' + String(bad));
}
ok(throws(() => Peer.buildImage(mac, { minCm: 200, maxCm: 150, pct: 70 })), 'no image from settings that are refused');
ok(Peer.setCommand({ minCm: '60', maxCm: '90', pct: '50' }) === 'set 60 90 50', 'the same settings as a USB command');
ok(Peer.checkSettings({ minCm: 60, maxCm: 90, pct: 0 }) === null && Peer.checkSettings({ minCm: 60, maxCm: 90, pct: '0' }) === null, 'automatic (0) is accepted, as a number or as text');
ok(Peer.checkSettings({ minCm: 60, maxCm: 90, pct: 5 }) === 'pct' && Peer.checkSettings({ minCm: 60, maxCm: 90, pct: -1 }) === 'pct' && Peer.checkSettings({ minCm: 60, maxCm: 90, pct: '-1' }) === 'number', 'but 1 to 9 % is still refused, and so is a negative number');
ok(Peer.setCommand({ minCm: 60, maxCm: 90, pct: 0 }) === 'set 60 90 auto', 'automatic as a USB command');
ok(throws(() => Peer.setCommand({ minCm: 1, maxCm: 90, pct: 50 })), 'no command from settings that are refused');

// ---- C++ side: same bytes accepted by the firmware's own struct and check ----
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'detbmx-peer-'));
const exe = path.join(dir, 'peer-check');
const cxx = process.env.CXX || 'c++';
const build = cp.spawnSync(cxx, ['-std=c++11', '-Wall', '-o', exe, path.join(__dirname, 'peer-check.cpp')], { encoding: 'utf8' });
if (build.status !== 0) {
  console.log('SKIPPED C++ cross-check (no compiler?): ' + (build.stderr || build.error));
} else {
  const limits = cp.spawnSync(exe, ['--limits'], { encoding: 'utf8' }).stdout.trim();
  const L = Peer.LIMITS, D = Peer.DEFAULTS;
  ok(limits === [D.minCm * 10, D.maxCm * 10, D.pct, L.minCm * 10, L.maxCm * 10, L.pctMin, L.pctMax].join(' '),
     'defaults and limits agree with protocol.h (' + limits + ')');
  const read = bytes => {
    const f = path.join(dir, 'image.bin');
    fs.writeFileSync(f, Buffer.from(bytes));
    const r = cp.spawnSync(exe, [f], { encoding: 'utf8' });
    return { status: r.status, lines: r.stdout.trim().split('\n') };
  };
  ok(read(img).lines[2] === '300 1800 0', 'without settings the firmware reads the defaults (automatic trigger)');
  for (const [settings, want] of [[{ minCm: 60, maxCm: 90, pct: 50 }, '600 900 50'],
                                  [{ minCm: 60, maxCm: 90, pct: 0 }, '600 900 0'],
                                  [{ minCm: 30, maxCm: 180, pct: '0' }, '300 1800 0'],
                                  [{ minCm: 10, maxCm: 250, pct: 10 }, '100 2500 10'],
                                  [{ minCm: '249', maxCm: '250', pct: '95' }, '2490 2500 95']]) {
    const r = read(Peer.buildImage(mac, settings));
    ok(r.status === 0 && r.lines[0] === mac && r.lines[2] === want, 'firmware reads the settings ' + want + ' (' + r.lines + ')');
  }
  // the record older pages wrote (address only, version 1) is still accepted
  const old = Buffer.alloc(4096, 0xFF);
  old.set([0x44, 0x42, 0x4D, 0x58, 1, 0x7C, 0xDF, 0xA1, 0x00, 0x42, 0x18], 0);
  old[11] = old.slice(4, 11).reduce((x, b) => x ^ b, 0xA5);
  ok(read(old).lines[0] === mac && read(old).lines[2] === '300 1800 0', 'an address-only record still works, with the defaults');

  for (const m of ['7C:DF:A1:00:42:18', '24:6F:28:B1:3C:9E', '02:00:00:00:00:01', 'FC:FF:FF:FF:FF:FE']) {
    const f = path.join(dir, 'peer.bin');
    fs.writeFileSync(f, Buffer.from(Peer.buildImage(m)));
    const r = cp.spawnSync(exe, [f], { encoding: 'utf8' });
    ok(r.status === 0 && r.stdout.split('\n')[0] === m, 'firmware accepts the image for ' + m + ' (' + r.stdout.trim() + ')');
    if (m === '7C:DF:A1:00:42:18') ok(/offset 0x310000/.test(r.stdout) && Peer.PEER_FLASH_OFFSET === 0x310000, 'offset agrees with protocol.h');
  }
  // a flipped bit must be rejected by the firmware's check
  const bad = Buffer.from(Peer.buildImage(mac));
  bad[7] ^= 0x10;
  const f2 = path.join(dir, 'bad.bin');
  fs.writeFileSync(f2, bad);
  ok(cp.spawnSync(exe, [f2], { encoding: 'utf8' }).status === 1, 'firmware rejects a corrupted image');
  const badSetting = Buffer.from(Peer.buildImage(mac));
  badSetting[11] ^= 0x04;
  ok(read(badSetting).status === 1, 'and one with a corrupted setting');
  // an erased partition (never registered) must be rejected too
  const blank = path.join(dir, 'blank.bin');
  fs.writeFileSync(blank, Buffer.alloc(4096, 0xFF));
  ok(cp.spawnSync(exe, [blank], { encoding: 'utf8' }).status === 1, 'firmware treats erased flash as not registered');
}

// ---- partition table: the "peer" area really is where the page writes it ----
const csv = fs.readFileSync(path.join(__dirname, '..', 'partitions_checkpoint.csv'), 'utf8');
const row = csv.split('\n').find(l => /^peer\s*,/.test(l));
const cells = row ? row.split(',').map(s => s.trim()) : [];
ok(parseInt(cells[3], 16) === Peer.PEER_FLASH_OFFSET, 'partitions_checkpoint.csv: peer offset = ' + Peer.PEER_FLASH_OFFSET.toString(16));
ok(parseInt(cells[4], 16) === Peer.PEER_SIZE, 'partitions_checkpoint.csv: peer size = 4096');
const app = csv.split('\n').find(l => /^app0\s*,/.test(l)).split(',').map(s => s.trim());
ok(parseInt(app[3], 16) + parseInt(app[4], 16) <= Peer.PEER_FLASH_OFFSET, 'the program area ends before the peer area');

// ---- manifest ----
const base = { name: 'DetBMX checkpoint', version: '1', builds: [{ chipFamily: 'ESP32', parts: [{ path: 'detbmx-checkpoint.bin', offset: 0 }] }] };
const man = Peer.buildManifest(base, 'https://example.org/detbmx/firmware/detbmx-checkpoint.json', 'blob:https://example.org/abc');
ok(man.builds[0].parts.length === 2, 'manifest has two parts');
ok(man.builds[0].parts[0].path === 'https://example.org/detbmx/firmware/detbmx-checkpoint.bin' && man.builds[0].parts[0].offset === 0, 'program part, absolute path');
ok(man.builds[0].parts[1].path === 'blob:https://example.org/abc' && man.builds[0].parts[1].offset === 0x310000, 'address part at the peer offset');
ok(base.builds[0].parts.length === 1, 'the base manifest is not modified');

// ---- the shipped checkpoint image is laid out for it ----
const imgFile = path.join(__dirname, '..', 'docs', 'firmware', 'detbmx-checkpoint.bin');
if (fs.existsSync(imgFile)) {
  const bin = fs.readFileSync(imgFile);
  ok(bin.length <= Peer.PEER_FLASH_OFFSET, 'docs/firmware/detbmx-checkpoint.bin ends before the peer area (' + bin.length + ' bytes)');
  let found = false;
  for (let o = 0x8000; o + 32 <= 0x8000 + 0xC00; o += 32) {
    if (bin[o] !== 0xAA || bin[o + 1] !== 0x50) break;
    const name = bin.slice(o + 12, o + 28).toString().replace(/\0.*$/, '');
    if (name === 'peer') found = bin.readUInt32LE(o + 4) === Peer.PEER_FLASH_OFFSET && bin[o + 3] === 0x40 && bin[o + 2] === 1;
  }
  ok(found, 'docs/firmware/detbmx-checkpoint.bin contains the peer partition (data, 0x40, 0x310000)');
}

// ---- detbmx-gate: the light's address, written with its program ----
ok(typeof Peer.buildLightImage === 'function', 'peer.js builds the address image of a detbmx-gate');
if (typeof Peer.buildLightImage === 'function') {
  const light = 'A4:CF:12:9B:7E:01';
  const li = Peer.buildLightImage(light);
  ok(li.length === 4096 && Buffer.from(li.slice(0, 4)).toString() === 'DBMG', 'light image: 4096 bytes, magic DBMG');
  ok(li.slice(12).every(b => b === 0xFF), 'rest of it is erased flash');
  ok(throws(() => Peer.buildLightImage('nonsense')) && throws(() => Peer.buildLightImage('00:00:00:00:00:00')), 'no image from an invalid address');
  const read = bytes => {
    const f = path.join(dir, 'light.bin');
    fs.writeFileSync(f, Buffer.from(bytes));
    const r = cp.spawnSync(exe, ['--light', f], { encoding: 'utf8' });
    return { status: r.status, lines: r.stdout.trim().split('\n') };
  };
  if (build.status === 0) {
    for (const m of [light, '24:6F:28:B1:3C:9E', 'FC:FF:FF:FF:FF:FE']) {
      const r = read(Peer.buildLightImage(m));
      ok(r.status === 0 && r.lines[0] === m, 'the detbmx-gate reads the image for ' + m + ' (' + r.lines + ')');
    }
    ok(read(li).lines[1] === 'offset 0x310000', 'offset agrees with installed_peer.h');
    const damaged = Buffer.from(li); damaged[6] ^= 0x20;
    ok(read(damaged).status === 1, 'the detbmx-gate rejects a damaged image');
    ok(read(img).status === 1, 'and a checkpoint image');
  }
  const gateCsv = fs.readFileSync(path.join(__dirname, '..', 'partitions_gate.csv'), 'utf8').split('\n')
    .filter(l => /^\w/.test(l)).map(l => l.split(',').map(c => c.trim()));
  const part = name => gateCsv.find(r => r[0] === name);
  ok(part('peer') && parseInt(part('peer')[3], 16) === Peer.PEER_FLASH_OFFSET && parseInt(part('peer')[4], 16) === Peer.PEER_SIZE,
     'partitions_gate.csv: peer at 0x310000, 4 KB');
  ok(part('nvs')[3] === '0x9000' && part('spiffs')[3] === '0x320000' && part('spiffs')[4] === '0xD0000',
     'partitions_gate.csv: saved settings and voice clips stay where they were');

  const gateDir = path.join(__dirname, '..', 'docs', 'firmware');
  const table = fs.readFileSync(path.join(gateDir, 'detbmx-gate', 'partitions.bin'));
  let found = false;
  for (let o = 0; o + 32 <= table.length; o += 32) {
    if (table[o] !== 0xAA || table[o + 1] !== 0x50) break;
    if (table.slice(o + 12, o + 28).toString().replace(/\0.*$/, '') === 'peer') {
      found = table.readUInt32LE(o + 4) === Peer.PEER_FLASH_OFFSET && table[o + 3] === 0x40 && table[o + 2] === 1;
    }
  }
  ok(found, 'the shipped detbmx-gate partition table has the peer area');
  const gateMan = JSON.parse(fs.readFileSync(path.join(gateDir, 'detbmx-gate.json'), 'utf8'));
  ok(gateMan.builds[0].parts.every(p => {
    const end = p.offset + fs.statSync(path.join(gateDir, p.path)).size;
    return p.offset >= Peer.PEER_FLASH_OFFSET + Peer.PEER_SIZE || end <= Peer.PEER_FLASH_OFFSET;
  }), 'no shipped detbmx-gate file overlaps the peer area');
}

console.log((fail ? 'FAILED ' : 'OK ') + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
