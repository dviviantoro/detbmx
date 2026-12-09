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
ok(Peer.findAddress('Display MAC: 7C:DF:A1:00:42:18') === null, 'the boot line alone is not enough');
ok(Peer.findAddress('DETBMX timer=7C:DF:A1:00:42') === null, 'a cut-off line is ignored');

// ---- the image ----
const mac = '7C:DF:A1:00:42:18';
const img = Peer.buildImage(mac);
ok(img.length === 4096, 'image is 4096 bytes');
ok(img[0] === 0x44 && img[1] === 0x42 && img[2] === 0x4D && img[3] === 0x58, 'magic DBMX');
ok(img.slice(12).every(b => b === 0xFF), 'rest of the image is erased flash');
let threw = false;
try { Peer.buildImage('nonsense'); } catch (e) { threw = true; }
ok(threw, 'refuses an invalid address');

// ---- C++ side: same bytes accepted by the firmware's own struct and check ----
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'detbmx-peer-'));
const exe = path.join(dir, 'peer-check');
const cxx = process.env.CXX || 'c++';
const build = cp.spawnSync(cxx, ['-std=c++11', '-Wall', '-o', exe, path.join(__dirname, 'peer-check.cpp')], { encoding: 'utf8' });
if (build.status !== 0) {
  console.log('SKIPPED C++ cross-check (no compiler?): ' + (build.stderr || build.error));
} else {
  for (const m of ['7C:DF:A1:00:42:18', '24:6F:28:B1:3C:9E', '02:00:00:00:00:01', 'FC:FF:FF:FF:FF:FE']) {
    const f = path.join(dir, 'peer.bin');
    fs.writeFileSync(f, Buffer.from(Peer.buildImage(m)));
    const r = cp.spawnSync(exe, [f], { encoding: 'utf8' });
    ok(r.status === 0 && r.stdout.split('\n')[0] === m, 'firmware accepts the image for ' + m + ' (' + r.stdout.trim() + ')');
    if (m === '7C:DF:A1:00:42:18') ok(/offset 0x150000/.test(r.stdout) && Peer.PEER_FLASH_OFFSET === 0x150000, 'offset agrees with protocol.h');
  }
  // a flipped bit must be rejected by the firmware's check
  const bad = Buffer.from(Peer.buildImage(mac));
  bad[7] ^= 0x10;
  const f2 = path.join(dir, 'bad.bin');
  fs.writeFileSync(f2, bad);
  ok(cp.spawnSync(exe, [f2], { encoding: 'utf8' }).status === 1, 'firmware rejects a corrupted image');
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
const base = { name: 'DetBMX checkpoint', version: '1', builds: [{ chipFamily: 'ESP32', parts: [{ path: 'checkpoint.bin', offset: 0 }] }] };
const man = Peer.buildManifest(base, 'https://example.org/detbmx/firmware/checkpoint.json', 'blob:https://example.org/abc');
ok(man.builds[0].parts.length === 2, 'manifest has two parts');
ok(man.builds[0].parts[0].path === 'https://example.org/detbmx/firmware/checkpoint.bin' && man.builds[0].parts[0].offset === 0, 'program part, absolute path');
ok(man.builds[0].parts[1].path === 'blob:https://example.org/abc' && man.builds[0].parts[1].offset === 0x150000, 'address part at the peer offset');
ok(base.builds[0].parts.length === 1, 'the base manifest is not modified');

// ---- the shipped checkpoint image is laid out for it ----
const imgFile = path.join(__dirname, '..', 'docs', 'firmware', 'checkpoint.bin');
if (fs.existsSync(imgFile)) {
  const bin = fs.readFileSync(imgFile);
  ok(bin.length <= Peer.PEER_FLASH_OFFSET, 'docs/firmware/checkpoint.bin ends before the peer area (' + bin.length + ' bytes)');
  let found = false;
  for (let o = 0x8000; o + 32 <= 0x8000 + 0xC00; o += 32) {
    if (bin[o] !== 0xAA || bin[o + 1] !== 0x50) break;
    const name = bin.slice(o + 12, o + 28).toString().replace(/\0.*$/, '');
    if (name === 'peer') found = bin.readUInt32LE(o + 4) === Peer.PEER_FLASH_OFFSET && bin[o + 3] === 0x40 && bin[o + 2] === 1;
  }
  ok(found, 'docs/firmware/checkpoint.bin contains the peer partition (data, 0x40, 0x150000)');
}

console.log((fail ? 'FAILED ' : 'OK ') + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
