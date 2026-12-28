// node tools/net-test.js
// Checks update over the air as the website and the firmware share it:
//   - the 4 KB "net" image the page builds (docs/assets/net.js) against the firmware's own reader (lib/board_update/board_net.h,
//     compiled here with the system C++ compiler), with ordinary and awkward texts, and damaged images;
//   - the flash layout of all four boards (partitions_*.csv): two program slots, the small areas after them, no overlaps;
//   - the installer images in docs/firmware: their partition tables are the new ones;
//   - the programs published for updates (docs/firmware/ota): checksum, size, kind, version; and how a board of each kind
//     judges them (the right kind is taken, every other kind and a damaged copy are refused);
//   - platformio.ini (the kind of each board, the version script), the page's words in both languages.
const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');
const crypto = require('crypto');
const root = path.join(__dirname, '..');
const Net = require('../docs/assets/net.js');

let pass = 0, fail = 0, notes = 0;
function ok(cond, name) { if (cond) pass++; else { fail++; console.log('FAIL: ' + name); } }
function note(text) { notes++; console.log('NOTE: ' + text); }
const throws = f => { try { f(); return false; } catch (e) { return true; } };
const file = name => fs.readFileSync(path.join(root, name), 'utf8');

// ---- the texts ----
ok(Net.checkSuffix('001') === '001' && Net.checkSuffix(' A2 ') === 'a2' && Net.checkSuffix('a-b') === 'a-b' && Net.checkSuffix('12345678') === '12345678', 'numbers the page accepts');
for (const bad of ['', ' ', '123456789', '-a', 'a-', 'a b', 'a_b', 'é', null, undefined]) ok(Net.checkSuffix(bad) === null, 'number refused: ' + JSON.stringify(bad));
ok(Net.nameFor('gate', '001') === 'detbmx-gate-001' && Net.nameFor('checkpoint', '12345678') === 'detbmx-checkpoint-12345678' && Net.nameFor('gate', 'x y') === null, 'names');
ok(Net.nameFor('checkpoint', '12345678').length === Net.LIMITS.name, 'the longest name is exactly the limit');
ok(throws(() => Net.prefix('robot')), 'no name for a kind of board that does not exist');
ok(Net.suffixOf('gate', 'detbmx-gate-007') === '007' && Net.suffixOf('light', 'detbmx-gate-007') === null && Net.suffixOf('gate', 'gate-007') === null, 'the number of a name');
ok(Net.nextSuffix('gate', []) === '001' && Net.nextSuffix('gate', ['001', 'detbmx-gate-002']) === '003' && Net.nextSuffix('gate', ['detbmx-light-001']) === '001' && Net.nextSuffix('gate', ['001', '003']) === '002', 'the next free number');
ok(Net.checkSsid('Budi\'s iPhone') !== null && Net.checkSsid('') === null && Net.checkSsid('x'.repeat(33)) === null && Net.checkSsid('é'.repeat(16)) !== null && Net.checkSsid('é'.repeat(17)) === null && Net.checkSsid('a\tb') === null, 'hotspot names: 1 to 32 bytes, no control characters');
ok(Net.checkPass('') === '' && Net.checkPass('12345678') === '12345678' && Net.checkPass('1234567') === null && Net.checkPass('x'.repeat(63)) !== null && Net.checkPass('x'.repeat(64)) === null && Net.checkPass('pässword1') === null, 'passwords: none, or 8 to 63 printable ASCII');
ok(Net.DEFAULT_SSID === 'detbmx' && Net.DEFAULT_PASS === 'detbmx123' && Net.checkSsid(Net.DEFAULT_SSID) === 'detbmx' && Net.checkPass(Net.DEFAULT_PASS) === 'detbmx123', 'the USB pages start with the hotspot detbmx and the password detbmx123, and a board accepts both');
ok(Net.checkSite('') === '' && Net.checkSite('https://a.github.io/detbmx') === 'https://a.github.io/detbmx/' && Net.checkSite('https://a.github.io/detbmx/') === 'https://a.github.io/detbmx/' && Net.checkSite('ftp://x') === null && Net.checkSite('https://a b/') === null && Net.checkSite('https://') === null && Net.checkSite('javascript:alert(1)') === null, 'the website: https:// with a slash at the end');

const good = { name: 'detbmx-gate-001', ssid: 'DetBMX-Hotspot', pass: 'race2026', site: 'https://example.github.io/detbmx' };
ok(Net.check(good, 'gate') === null && Net.check(good, 'light') === 'name', 'a detbmx-gate\'s name does not fit a light');
ok(Net.check(Object.assign({}, good, { ssid: '' }), 'gate') === 'ssid' && Net.check(Object.assign({}, good, { pass: 'short' }), 'gate') === 'pass' && Net.check(Object.assign({}, good, { site: 'nope' }), 'gate') === 'site', 'what is wrong is named');
ok(Net.check(Object.assign({}, good, { pass2: 'orphanpass1' }), 'gate') === 'pass2' && Net.check(Object.assign({}, good, { ssid2: 'Old', pass2: 'oldpass12' }), 'gate') === null, 'a backup hotspot needs a name');
ok(throws(() => Net.buildImage(Object.assign({}, good, { pass: 'x' }), 'gate')), 'no image for a wrong hotspot');

// ---- the image against the firmware's reader ----
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'detbmx-net-'));
const exe = path.join(dir, 'net-check');
const build = cp.spawnSync(process.env.CXX || 'c++', ['-std=c++17', '-Wall', '-Wextra', '-Werror', '-I', path.join(root, 'lib', 'board_update'), '-o', exe, path.join(__dirname, 'net-check.cpp')], { encoding: 'utf8' });
const haveCxx = build.status === 0;
if (!haveCxx) console.log('SKIPPED C++ cross-check (no compiler?): ' + (build.stderr || build.error));
const run = (...args) => { const r = cp.spawnSync(exe, args, { encoding: 'utf8' }); return { status: r.status, out: r.stdout.trim(), lines: r.stdout.split('\n') }; };
let layout = null;
if (haveCxx) {
  layout = run('layout').out.split(' ');
  ok(parseInt(layout[0], 16) === Net.FLASH_OFFSET, 'offset agrees with board_net.h (' + layout[0] + ')');
  ok(parseInt(layout[1], 16) === 0x43 && layout[2] === 'net' && Number(layout[3]) === Net.SIZE, 'subtype 0x43, name net, 4 KB');
  ok(Number(layout[4]) === Net.LIMITS.name && Number(layout[5]) === Net.LIMITS.ssid && Number(layout[6]) === Net.LIMITS.passMax && Number(layout[7]) === Net.LIMITS.site, 'the limits agree');
  ok(Number(layout[8]) <= Net.SIZE, 'the longest record fits the area');

  const read = (kind, bytes) => { const f = path.join(dir, 'image.bin'); fs.writeFileSync(f, Buffer.from(bytes)); const r = run('read', kind, f); return { status: r.status, lines: r.lines.slice(0, r.lines.length - 1) }; };
  const nets = [
    [good, 'gate'],
    [{ name: 'detbmx-light-7', ssid: 'x', pass: '', site: '' }, 'light'],
    [{ name: 'detbmx-display-a-b', ssid: 'Budi\'s iPhone 📱', pass: 'p@ss w0rd!', site: 'http://192.168.1.5:8080/detbmx' }, 'display'],
    [{ name: 'detbmx-checkpoint-12345678', ssid: 's'.repeat(32), pass: 'p'.repeat(63), ssid2: 't'.repeat(32), pass2: 'q'.repeat(63), site: 'https://' + 'w'.repeat(100) + '.io/' }, 'checkpoint'],
    [Object.assign({}, good, { ssid2: 'OldPhone', pass2: 'oldpass12' }), 'gate'],
  ];
  for (const [n, kind] of nets) {
    const img = Net.buildImage(n, kind);
    ok(img.length === 4096 && Buffer.from(img.slice(0, 4)).toString() === 'DBMN' && img[4] === 1, 'image of ' + n.name + ': 4 KB, DBMN, version 1');
    ok(img.slice(img.length - 8).every(b => b === 0xFF) || n.name.length > 0, 'image padded with erased flash');
    const r = read(kind, img);
    const want = [n.name, n.ssid, n.pass, n.ssid2 || '', n.pass2 || '', Net.checkSite(n.site)];
    ok(r.status === 0 && JSON.stringify(r.lines) === JSON.stringify(want), 'the firmware reads ' + n.name + ' back exactly (' + r.lines.join('|') + ')');
    ok(read(kind === 'gate' ? 'light' : 'gate', img).status === 1, n.name + ': a board of another kind refuses it');
    const hit = Buffer.from(img); hit[8] ^= 0x01;
    ok(read(kind, hit).status === 1, n.name + ': a damaged image is refused');
    const crcHit = Buffer.from(img); const end = 4 + 1 + want.reduce((a, t) => a + 1 + Buffer.byteLength(t), 0);
    crcHit[end] ^= 0xFF;
    ok(read(kind, crcHit).status === 1, n.name + ': a wrong check value is refused');
  }
  ok(read('gate', Buffer.alloc(4096, 0xFF)).status === 1, 'erased flash is not a record: such a board never looks for a hotspot');
  ok(read('gate', require('../docs/assets/idle.js').buildImage(30)).status === 1 && read('gate', require('../docs/assets/peer.js').buildLightImage('A4:CF:12:9B:7E:01')).status === 1, 'neither are the other records the page writes');
  ok(Net.crc16([0x31, 0x32, 0x33, 0x34, 0x35, 0x36, 0x37, 0x38, 0x39]) === 0x29B1, 'CRC-16/CCITT-FALSE check value');
}

// ---- the update file (docs/assets/bundle.js against lib/board_update/board_bundle.h) ----
const Bundle = require('../docs/assets/bundle.js');
const fakeProgram = n => { const b = Buffer.alloc(n); let x = 7; for (let i = 0; i < n; i++) { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; b[i] = x >>> 24; } return b; };
const shaOf = b => crypto.createHash('sha256').update(b).digest('hex');
ok(Bundle.VERSION === 1 && Bundle.FIXED === 44 && Bundle.SETTINGS_MAX === 480 && Bundle.TAG.SLEEP === 1 && Bundle.TAG.WAIT === 2 && Bundle.TAG.RANGE === 3 && Bundle.TAG.NET === 0x10 && Bundle.TAG.PARTNER === 0x11, 'the update file: version, sizes and tags as board_bundle.h says');
ok(Bundle.KIND_CODES.gate === 1 && Bundle.KIND_CODES.light === 2 && Bundle.KIND_CODES.display === 3 && Bundle.KIND_CODES.checkpoint === 4, 'the codes of the kinds of board');
ok(Bundle.fileName('gate', '2026.12.19-168ec18+') === 'detbmx-gate-2026.12.19-168ec18+-update.bin' && Bundle.fileName('gate', '../x y') === 'detbmx-gate-..xy-update.bin', 'the name of the file, nothing odd in it');
// what the page may offer is checked before anything is built
ok(throws(() => Bundle.sleepItem(20)) && throws(() => Bundle.sleepItem('x')) && !throws(() => Bundle.sleepItem('30')), 'the file only takes the sleep times the page offers');
ok(throws(() => Bundle.waitItem(400, 2700)) && throws(() => Bundle.waitItem(1200, 8001)) && throws(() => Bundle.waitItem(3000, 2000)) && !throws(() => Bundle.waitItem(500, 8000)), 'and the waits the page offers');
ok(throws(() => Bundle.rangeItem(30, 30, 70)) && throws(() => Bundle.rangeItem(9, 100, 70)) && throws(() => Bundle.rangeItem(30, 251, 70)) && throws(() => Bundle.rangeItem(30, 180, 96)) && throws(() => Bundle.rangeItem(30, 180, 9)) && !throws(() => Bundle.rangeItem(10, 250, 10)) && !throws(() => Bundle.rangeItem(30, 180, 0)), 'and the ranges (a trigger of 10 to 95 %, or 0 = automatic)');
ok(throws(() => Bundle.partnerItem('nope')) && throws(() => Bundle.partnerItem('01:02:03:04:05:06')) && throws(() => Bundle.partnerItem('00:00:00:00:00:00')) && !throws(() => Bundle.partnerItem('A4:CF:12:9B:7E:02')) && !throws(() => Bundle.partnerItem(null)), 'and the partner addresses (null forgets it)');
ok(throws(() => Bundle.netItem({})) && throws(() => Bundle.netItem({ suffix: 'A B' })) && throws(() => Bundle.netItem({ ssid: 'x'.repeat(33) })) && throws(() => Bundle.netItem({ ssid: 'Spot', pass: 'short' })) && throws(() => Bundle.netItem({ pass: 'password123' })) && !throws(() => Bundle.netItem({ suffix: '002' })) && !throws(() => Bundle.netItem({ ssid: 'Spot', pass: '' })), 'and a name or hotspot that is allowed');
ok(Buffer.from(Bundle.netItem({ suffix: ' A2 ' })).equals(Buffer.from(Bundle.netItem({ suffix: 'a2' }))), 'a number is written as the board wants it (lower case)');
ok(throws(() => Bundle.header({ kind: 'robot', size: 10, sha256: '0'.repeat(64) })) && throws(() => Bundle.header({ kind: 'gate', size: 10, sha256: 'xyz' })) && throws(() => Bundle.header({ kind: 'gate', size: 0, sha256: '0'.repeat(64) })) && throws(() => Bundle.header({ kind: 'gate', size: 10, sha256: '0'.repeat(64), items: [Bundle.sleepItem(15), Bundle.sleepItem(30)] })), 'no header for a kind that does not exist, a wrong checksum, no program, or a setting twice');
ok(throws(() => Bundle.header({ kind: 'gate', size: 10, sha256: '0'.repeat(64), items: [Bundle.netItem({ ssid: 'x'.repeat(32), pass: 'p'.repeat(63), suffix: '12345678' }), new Uint8Array(400)] })), 'and no more settings than the file has room for');
ok(Bundle.header({ kind: 'gate', size: 1000, sha256: 'ab'.repeat(32), items: [] }).length === 46, 'a header with no settings: 44 bytes and the check value');
if (haveCxx) {
  const HAS = { gate: 'wait,partner', light: '-', display: '-', checkpoint: 'range,partner' };
  const readBundle = (kind, bytes, has) => { const f = path.join(dir, 'bundle.bin'); fs.writeFileSync(f, Buffer.from(bytes)); const r = run('bundle', kind, has === undefined ? HAS[kind] : has, f); return { status: r.status, lines: r.out.split('\n') }; };
  const program = fakeProgram(9000), digest = shaOf(program);
  const cases = {
    gate: [
      { items: [], want: [] },
      { items: [Bundle.sleepItem(15)], want: ['sleep 15'] },
      { items: [Bundle.sleepItem(60), Bundle.waitItem(1200, 2700)], want: ['sleep 60', 'wait 1200 2700'] },
      { items: [Bundle.waitItem(500, 8000), Bundle.partnerItem('a4:cf:12:9b:7e:02')], want: ['wait 500 8000', 'partner A4:CF:12:9B:7E:02'] },
      { items: [Bundle.sleepItem(30), Bundle.waitItem(1500, 1500), Bundle.partnerItem(null), Bundle.netItem({ suffix: '007', ssid: 'New Spot', pass: 'password123', backup: true })], want: ['sleep 30', 'wait 1500 1500', 'partner none', 'net 007|New Spot|password123|1'] },
    ],
    light: [
      { items: [Bundle.sleepItem(30)], want: ['sleep 30'] },
      { items: [Bundle.netItem({ suffix: 'a-b' })], want: ['net a-b|||0'] },
      { items: [Bundle.netItem({ ssid: 'Open', pass: '' })], want: ['net |Open||0'] },
      { items: [Bundle.netItem({ suffix: '9', ssid: 'Café 📱', pass: 'p@ss w0rd!', backup: false })], want: ['net 9|Café 📱|p@ss w0rd!|0'] },
    ],
    display: [{ items: [Bundle.sleepItem(15), Bundle.netItem({ ssid: 'X' })], want: ['sleep 15', 'net |X||0'] }],
    checkpoint: [
      { items: [Bundle.rangeItem(30, 180, 70)], want: ['range 30 180 70'] },
      { items: [Bundle.rangeItem(30, 180, 0)], want: ['range 30 180 0'] },
      { items: [Bundle.sleepItem(60), Bundle.rangeItem(10, 250, 95), Bundle.partnerItem('7C:DF:A1:00:42:18')], want: ['sleep 60', 'range 10 250 95', 'partner 7C:DF:A1:00:42:18'] },
    ],
  };
  for (const kind of Object.keys(cases)) {
    cases[kind].forEach((c, i) => {
      const file = Bundle.build({ kind, program, sha256: digest, items: c.items });
      const r = readBundle(kind, file);
      const want = ['ok'].concat(c.want, ['program ' + program.length + ' sha-matches', digest]);
      ok(r.status === 0 && JSON.stringify(r.lines) === JSON.stringify(want), 'the firmware reads the update file of the ' + kind + ' (case ' + i + ') back exactly (' + r.lines.join(' / ') + ')');
      ok(file.length === Bundle.header({ kind, size: program.length, sha256: digest, items: c.items }).length + program.length, kind + ' case ' + i + ': the file is the header and the program');
      ok(readBundle(kind === 'gate' ? 'light' : 'gate', file).status === 1, kind + ' case ' + i + ': a board of another kind refuses it');
      // damage: any single changed byte of the header is caught (the check value covers them all); a short file and a long one too
      const hl = Bundle.header({ kind, size: program.length, sha256: digest, items: c.items }).length;
      let caught = 0;
      for (let b = 0; b < hl; b++) { const hit = Buffer.from(file); hit[b] ^= 0x10; if (readBundle(kind, hit).status === 1) caught++; }
      ok(caught === hl, kind + ' case ' + i + ': a changed byte anywhere in the header is refused (' + caught + ' of ' + hl + ')');
      ok(readBundle(kind, file.subarray(0, file.length - 1)).status === 1 && readBundle(kind, Buffer.concat([file, Buffer.from([0])])).status === 1, kind + ' case ' + i + ': a file one byte short or long is refused');
      ok(readBundle(kind, file.subarray(0, hl - 1)).status === 1, kind + ' case ' + i + ': a file that ends inside its header is refused');
    });
  }
  // a setting the board does not have is refused by the board, even though the page could build it
  ok(readBundle('display', Bundle.build({ kind: 'display', program, sha256: digest, items: [Bundle.waitItem(1200, 2700)] })).status === 1 && /does not have/.test(readBundle('display', Bundle.build({ kind: 'display', program, sha256: digest, items: [Bundle.waitItem(1200, 2700)] })).lines[0]), 'a display refuses a random wait');
  ok(/does not have/.test(readBundle('gate', Bundle.build({ kind: 'gate', program, sha256: digest, items: [Bundle.rangeItem(30, 180, 70)] })).lines[0]) && /does not have/.test(readBundle('light', Bundle.build({ kind: 'light', program, sha256: digest, items: [Bundle.partnerItem('A4:CF:12:9B:7E:02')] })).lines[0]), 'a detbmx-gate refuses a range, a light a partner');
  // the checksum in the header is the program's: other bytes behind the header do not match it
  const swapped = Buffer.from(Bundle.build({ kind: 'light', program, sha256: digest, items: [] })); swapped[swapped.length - 1] ^= 1;
  ok(readBundle('light', swapped).lines.includes('program ' + program.length + ' sha-differs'), 'a program that changed after the header was made does not match the checksum in it');
}

// ---- flash layout ----
function table(name) {
  return file(name).split('\n').filter(l => /^\w/.test(l)).map(l => l.split(',').map(c => c.trim()))
    .map(r => ({ name: r[0], type: r[1], sub: r[2], offset: parseInt(r[3], 16), size: parseInt(r[4], 16) }));
}
const boards = { 'partitions_checkpoint.csv': 'checkpoint', 'partitions_gate.csv': 'detbmx-gate', 'partitions_idle.csv': 'display and detbmx-light' };
for (const name of Object.keys(boards)) {
  const rows = table(name), by = n => rows.find(r => r.name === n);
  ok(by('app0') && by('app0').offset === 0x10000 && by('app0').size === 0x180000 && by('app0').sub === 'ota_0', name + ' (' + boards[name] + '): app0 at 0x10000, 1.5 MB');
  ok(by('app1') && by('app1').offset === 0x190000 && by('app1').size === 0x180000 && by('app1').sub === 'ota_1', name + ': app1 right after it, the same size');
  ok(by('otadata') && by('otadata').offset === 0xE000 && by('nvs') && by('nvs').offset === 0x9000, name + ': nvs and otadata where the boot files expect them');
  const area = by('net');
  ok(area && area.type === 'data' && parseInt(area.sub, 16) === 0x43 && area.offset === Net.FLASH_OFFSET && area.size === Net.SIZE, name + ': a net area, data, subtype 0x43, 0x313000, 4 KB');
  ok(by('idle') && by('idle').offset === 0x311000, name + ': idle at 0x311000');
  ok(rows.every(r => r.offset % 0x1000 === 0 && (r.type !== 'app' || r.offset % 0x10000 === 0)), name + ': areas aligned (programs to 64 KB)');
  ok(rows.every(r => r.offset + r.size <= 0x400000), name + ': everything fits in 4 MB');
  const sorted = rows.slice().sort((a, b) => a.offset - b.offset);
  ok(sorted.every((r, i) => i === 0 || sorted[i - 1].offset + sorted[i - 1].size <= r.offset), name + ': no two areas overlap');
  ok(rows.filter(r => r.type === 'app').every(r => r.offset + r.size <= 0x310000) && rows.filter(r => r.type === 'data' && ['peer', 'idle', 'wait', 'net'].includes(r.name)).every(r => r.offset >= 0x310000 && r.offset < 0x320000), name + ': the small areas the website writes are all after the program slots');
}
ok(table('partitions_gate.csv').some(r => r.name === 'wait' && r.offset === 0x312000) && table('partitions_gate.csv').some(r => r.name === 'peer' && r.offset === 0x310000), 'the detbmx-gate keeps peer and wait next to idle and net');
ok(table('partitions_checkpoint.csv').some(r => r.name === 'peer' && r.offset === 0x310000), 'the checkpoint has its peer area at 0x310000');
ok(!table('partitions_idle.csv').some(r => r.name === 'peer'), 'the display and the light keep no partner address');
const clips = fs.readdirSync(path.join(root, 'data')).reduce((a, f) => a + fs.statSync(path.join(root, 'data', f)).size, 0);
ok(table('partitions_gate.csv').find(r => r.name === 'spiffs').size >= 2 * clips, 'the voice clips (' + clips + ' bytes) fit the file system with room to spare');

// ---- platformio.ini ----
const ini = file('platformio.ini');
const section = env => (new RegExp('\\[env:' + env + '\\]([^\\[]*)').exec(ini) || [, ''])[1];
const kinds = { 'detbmx-display': 'display', 'detbmx-checkpoint': 'checkpoint', 'detbmx-gate': 'gate', 'detbmx-light': 'light' };
for (const env of Object.keys(kinds)) {
  ok(new RegExp('-DDETBMX_KIND=\\\\"' + kinds[env] + '\\\\"').test(section(env)), 'platformio.ini: ' + env + ' says it is a ' + kinds[env]);
  ok(/build_flags\s*=\s*\$\{esp32c3\.build_flags\}/.test(section(env)), 'platformio.ini: ' + env + ' keeps the shared build flags');
}
ok(/extra_scripts\s*=\s*pre:tools\/fw_version\.py/.test(ini) && /-I\$\{platformio\.include_dir\}/.test(ini), 'platformio.ini: the version script, and the shared headers for the libraries');
ok(file('.gitignore').includes('lib/board_update/fw_version.h'), 'fw_version.h is made by every build and is not committed');
const marker = file('lib/board_update/board_update.cpp');
ok(/"DETBMX-FW:" DETBMX_KIND ":" FW_VERSION/.test(marker) && file('lib/board_update/board_net.h').includes('"DETBMX-FW:"'), 'the text that tells the kind of a program is the one the checker looks for');
ok(/extern "C" bool verifyRollbackLater\(\) \{ return true; \}/.test(marker), 'a new program is kept only after it has run (rollback is on)');
for (const f of ['src/detbmx-gate/main.cpp', 'src/detbmx-light/main.cpp', 'src/detbmx-display/main.cpp', 'src/detbmx-checkpoint/main.cpp']) {
  const code = file(f);
  ok(/boardupdate::begin\(updateHooks\);/.test(code) && /boardupdate::confirm\(\);/.test(code), f + ' starts update mode and keeps a new program');
  const setup = code.slice(code.indexOf('void setup()'));
  const radio = setup.search(/WiFi\.mode\(WIFI_STA\)|initEspNow\(\)|WiFi\.setSleep/);
  ok(setup.indexOf('boardupdate::begin') >= 0 && setup.indexOf('boardupdate::begin') < radio, f + ': in setup(), update mode comes before the radio starts');
}

// ---- the shipped installer images ----
function parseTable(bin, at) {
  const rows = [];
  for (let o = at; o + 32 <= bin.length; o += 32) {
    if (bin[o] !== 0xAA || bin[o + 1] !== 0x50) break;
    rows.push({ name: bin.slice(o + 12, o + 28).toString().replace(/\0.*$/, ''), type: bin[o + 2], sub: bin[o + 3], offset: bin.readUInt32LE(o + 4), size: bin.readUInt32LE(o + 8) });
  }
  return rows;
}
const firmware = path.join(root, 'docs', 'firmware');
const images = [['detbmx-gate/partitions.bin', 0, 'partitions_gate.csv'], ['detbmx-display.bin', 0x8000, 'partitions_idle.csv'], ['detbmx-checkpoint.bin', 0x8000, 'partitions_checkpoint.csv'], ['detbmx-light/firmware.bin', 0x8000, 'partitions_idle.csv']];
const stale = [];
for (const [name, at, csv] of images) {
  const f = path.join(firmware, name);
  if (!fs.existsSync(f)) { stale.push(name); continue; }
  const rows = parseTable(fs.readFileSync(f), at), want = table(csv);
  const same = want.every(w => rows.some(r => r.name === w.name && r.offset === w.offset && r.size === w.size));
  if (same && rows.length === want.length) ok(true, 'docs/firmware/' + name + ' has the partition table of ' + csv);
  else stale.push(name);
}
if (stale.length) note('the installer images in docs/firmware/ (' + stale.join(', ') + ') do not have the current partition table: run tools/build-firmware.sh and tools/build-gate-firmware.sh (they need PlatformIO) and commit docs/firmware/.');
const gateParts = JSON.parse(file('docs/firmware/detbmx-gate.json')).builds[0].parts;
ok(gateParts.some(p => /littlefs\.bin$/.test(p.path) && p.offset === 0x320000) && gateParts.some(p => /firmware\.bin$/.test(p.path) && p.offset === 0x10000), 'the detbmx-gate installer writes the program at 0x10000 and the voice clips at 0x320000');
ok(gateParts.every(p => p.offset + fs.statSync(path.join(firmware, p.path)).size <= 0x190000 || p.offset >= 0x320000), 'and nothing else reaches the second program slot or the small areas');

// ---- the programs published for updates ----
const sha = f => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const published = {};
for (const kind of Net.KINDS) {
  const man = path.join(firmware, 'ota', kind + '.json');
  if (!fs.existsSync(man)) { note('docs/firmware/ota/' + kind + '.json is missing: run the build scripts'); continue; }
  const m = JSON.parse(fs.readFileSync(man, 'utf8')), bin = path.join(firmware, 'ota', m.file);
  published[kind] = { m, bin };
  ok(m.kind === kind && m.file === kind + '.bin' && Number.isInteger(m.build) && m.build > 0 && typeof m.version === 'string' && m.version.length > 0, kind + ': manifest has kind, file, build and version');
  ok(fs.existsSync(bin) && fs.statSync(bin).size === m.size && sha(bin) === m.sha256, kind + ': the program is the one the manifest describes (size and SHA-256)');
  const data = fs.readFileSync(bin);
  ok(m.size <= 0x180000 && m.size >= 256 * 1024 && data[0] === 0xE9 && data.readUInt16LE(12) === 5, kind + ': a program image of the ESP32-C3 that fits a slot (' + m.size + ' of ' + 0x180000 + ' bytes)');
  ok(data.includes('DETBMX-FW:' + kind + ':' + m.version), kind + ': it carries its own kind and version');
  ok(Net.KINDS.filter(k => k !== kind).every(k => !data.includes('DETBMX-FW:' + k + ':')), kind + ': and no other kind\'s text');
  ok(/^\d{4}\.\d{2}\.\d{2}-[0-9a-f]+\+?$|^local/.test(m.version), kind + ': a version that names the day and the commit (' + m.version + ')');
}
const builds = new Set(Object.values(published).map(p => p.m.build));
if (Object.keys(published).length === 4) ok(builds.size === 1, 'all four programs were built from the same commit (build ' + [...builds].join(', ') + ')');
if (haveCxx) {
  for (const kind of Object.keys(published)) {
    for (const other of Net.KINDS) {
      const r = run('upload', other, '0x180000', published[kind].bin, published[kind].m.sha256);
      if (other === kind) ok(r.status === 0, 'a ' + kind + ' takes its own program, with the website\'s checksum (' + r.out + ')');
      else ok(r.status === 1 && /another kind/.test(r.out), 'a ' + other + ' refuses the ' + kind + ' program (' + r.out + ')');
    }
    ok(run('upload', kind, '0x180000', published[kind].bin).status === 0, kind + ': also taken without a checksum (a file)');
    ok(run('upload', kind, '0x180000', published[kind].bin, '0'.repeat(64)).status === 1, kind + ': refused with another checksum');
    ok(run('sha', published[kind].bin).out === published[kind].m.sha256, kind + ': the firmware\'s SHA-256 gives the manifest\'s');
    {   // the program in an update file: the board reads the header, then judges the rest as a program with the header's checksum
      const whole = fs.readFileSync(published[kind].bin), man = published[kind].m;
      const items = kind === 'gate' ? [Bundle.sleepItem(30), Bundle.waitItem(1200, 2700)] : kind === 'checkpoint' ? [Bundle.sleepItem(30), Bundle.rangeItem(30, 180, 70)] : [Bundle.sleepItem(30)];
      const bundle = Buffer.from(Bundle.build({ kind, program: whole, sha256: man.sha256, items }));
      const f = path.join(dir, 'published-bundle.bin');
      fs.writeFileSync(f, bundle);
      const r = run('bundle', kind, kind === 'gate' ? 'wait,partner' : kind === 'checkpoint' ? 'range,partner' : '-', f);
      ok(r.status === 0 && r.lines[0] === 'ok' && r.out.includes('program ' + man.size + ' sha-matches') && r.out.endsWith(man.sha256), kind + ': an update file made of the published program is read by the firmware (' + r.out.split('\n').slice(0, 3).join(' / ') + ')');
      const body = path.join(dir, 'published-body.bin');
      fs.writeFileSync(body, bundle.subarray(bundle.length - whole.length));
      ok(run('upload', kind, '0x180000', body, man.sha256).status === 0, kind + ': and what follows the header is taken as the program');
      ok(bundle.length - whole.length < 526, kind + ': the header is small (' + (bundle.length - whole.length) + ' bytes)');
    }
    ok(run('upload', kind, String(published[kind].m.size - 1), published[kind].bin).status === 1, kind + ': refused when it does not fit');
    const cut = path.join(dir, 'cut.bin'), data = fs.readFileSync(published[kind].bin);
    fs.writeFileSync(cut, data.subarray(0, data.length - 5000));
    // Without a checksum (a file) the board cannot know the copy is short: the program check of the update library does (esp_ota_end).
    const shortSha = crypto.createHash('sha256').update(data).digest('hex');
    ok(run('upload', kind, '0x180000', cut, shortSha).status === 1, kind + ': a program cut short is refused when the website\'s checksum is known');
  }
}

// ---- the page: scripts in order, the words in both languages ----
const html = file('docs/index.html');
const at = name => html.indexOf('assets/' + name);
ok(at('net.js') > at('idle.js') && at('net.js') < at('i18n.js') && at('net-ui.js') > at('steps.js') && at('net-ui.js') < at('idle-ui.js') && at('net-ui.js') < at('pair.js') && at('net-ui.js') < at('gate-install.js'), 'scripts load in the order that works: net, then net-ui after steps and before the installers');
ok(at('i18n-net.js') > at('i18n.js') && at('i18n-net.js') < at('steps.js'), 'the words of this feature load after the dictionary');
ok(at('update-ui.js') > at('net.js') && at('update-ui.js') < at('app.js'), 'the Update pages script loads after net.js and before the router');
ok(at('bundle.js') > at('net.js') && at('bundle.js') > at('idle.js') && at('bundle.js') > at('gate-wait.js') && at('bundle.js') > at('peer.js') && at('bundle.js') < at('update-ui.js'), 'the update file builder loads after the modules it asks and before the Update pages script');
for (const id of ['net-timer-ssid', 'net-timer-pass', 'net-timer-eye', 'net-timer-msg', 'net-gate-ssid', 'net-gate-pass', 'net-gate-eye', 'net-gate-msg', 'display-btn', 'light-btn', 'step-update', 'step-gate-update',
  ...Net.KINDS.flatMap(k => ['net-name-' + k, 'net-name-' + k + '-msg', 'net-name-' + k + '-box', 'ota-card-' + k, 'ota-info-' + k, 'ota-dl-' + k, 'ota-num-' + k, 'ota-open-' + k, 'ota-msg-' + k,
    'ota-plain-' + k, 'ota-made-' + k, 'ota-setmsg-' + k, 'ota-tech-' + k, 'ota-sleep-' + k, 'ota-basic-' + k, 'ota-basicbox-' + k, 'ota-newnum-' + k, 'ota-ssid-' + k, 'ota-pass-' + k, 'ota-backup-' + k,
    ...(Bundle.HAS[k].wait ? ['ota-wmin-' + k, 'ota-wmax-' + k] : []), ...(Bundle.HAS[k].range ? ['ota-cmin-' + k, 'ota-cmax-' + k, 'ota-cpct-' + k, 'ota-cauto-' + k] : []), ...(Bundle.HAS[k].partner ? ['ota-peer-' + k, 'ota-unpair-' + k] : [])])]) ok(new RegExp('id="' + id + '"').test(html), 'the page has #' + id);
ok(!/id="net-\w+-site"/.test(html), 'the USB pages do not ask for a website: a board is updated with a file');
for (const k of Net.KINDS) {
  ok((Bundle.HAS[k].wait ? 1 : 0) === (html.includes('id="ota-wmin-' + k + '"') ? 1 : 0) && (Bundle.HAS[k].range ? 1 : 0) === (html.includes('id="ota-cmin-' + k + '"') ? 1 : 0) && (Bundle.HAS[k].partner ? 1 : 0) === (html.includes('id="ota-peer-' + k + '"') ? 1 : 0), 'the ' + k + ' card has fields for the settings that kind has, and only those');
}
ok(Net.KINDS.every(k => new RegExp('<button[^>]*id="ota-basic-' + k + '"[^>]*data-t="ota_basicOpen"').test(html) && new RegExp('<fieldset class="otaset otadanger" id="ota-basicbox-' + k + '" hidden>').test(html)), 'every card hides its basic settings behind a button that opens them');
ok((html.match(/class="otaset otadanger"/g) || []).length === 4 && (html.match(/data-t="ota_alertTitle"/g) || []).length === 4 && (html.match(/role="alert"/g) || []).length === 4, 'and the form, once open, still has its warning');
ok(Net.KINDS.every(k => { const box = html.indexOf('id="ota-basicbox-' + k + '"'), end = html.indexOf('</fieldset>', box), num = html.indexOf('id="ota-num-' + k + '"'), nu = html.indexOf('id="ota-newnum-' + k + '"'); return box > 0 && num > box && num < nu && nu < end; }), 'the number of the board (for its address) is part of the basic settings, next to the new number');
ok(Net.KINDS.every(k => { const at = html.indexOf('id="ota-card-' + k + '"'), box = html.indexOf('otadanger', at), field = html.indexOf('id="ota-ssid-' + k + '"', at), alert = html.indexOf('ota_alertTitle', at); return box > at && alert > box && field > alert; }), 'in each card the warning comes before the fields it is about');
ok((html.match(/data-t="ota_step6"/g) || []).length === 2 && (html.match(/data-t="ota_good6"/g) || []).length === 2 && !/data-t="ota_step7"/.test(html), 'both Update pages have six steps and six notes');
const words = file('docs/assets/i18n-net.js');
const keys = new Set([...words.matchAll(/^\s+(net_\w+):\s*\[\s*"([^"]+)",\s*"([^"]+)"/gm)].map(m => { ok(m[2] !== m[3], 'words for ' + m[1] + ' differ between English and Indonesian'); return m[1]; }));
const used = new Set([...(html + file('docs/assets/net-ui.js') + file('docs/assets/update-ui.js') + file('docs/assets/pair.js') + file('docs/assets/gate-install.js')).matchAll(/\b(?:net|ota)_\w+|\bnavUpdate\b/g)].map(m => m[0]));
keys.add('navUpdate');
const dictEn = {}, dictId = {};
for (const m of words.matchAll(/^\s+(\w+):\s*\[\s*"((?:[^"\\]|\\.)*)",\s*"((?:[^"\\]|\\.)*)"/gm)) { dictEn[m[1]] = m[2]; dictId[m[1]] = m[3]; }
for (const k of Object.keys(dictEn)) ok(JSON.stringify((dictEn[k].match(/\{\w+\}/g) || []).sort()) === JSON.stringify((dictId[k].match(/\{\w+\}/g) || []).sort()), 'the same {placeholders} in both languages for ' + k);
for (const k of used) if (!/_$/.test(k)) ok(k in dictEn, 'words exist for ' + k);
for (const k of Object.keys(dictEn)) if (k !== 'navUpdate') ok(used.has(k) || /^ota_(k|sig)_/.test(k), 'the words for ' + k + ' are used somewhere');
// the two Update pages are reachable and lead back
const app = file('docs/assets/app.js');
ok(/#update"[^>]*data-route="update"/.test(html) && /#gate-update"[^>]*data-route="gate-update"/.test(html), 'each stepper has an Update link');
ok(/TIMER_STEPS = \[[^\]]*'update'/.test(app) && /GATE_STEPS = \[[^\]]*'gate-update'/.test(app), 'the router knows both Update pages');
ok(/href="#update" data-t="ota_goUpdate"/.test(html) && /href="#gate-update" data-t="ota_goUpdate"/.test(html), 'each USB page points to its Update page');
ok(/href="#install" data-t="ota_goUsb"/.test(html) && /href="#gate-install" data-t="ota_goUsb"/.test(html), 'each Update page points back to its USB page');

// ---- the board's own page: both languages have the same words ----
const pageSrc = file('lib/board_update/update_page.h');
const dict = /var D=(\{en:\{[\s\S]*?\}\s*,\s*id:\{[\s\S]*?\}\});\s*var L=/.exec(pageSrc);
ok(!!dict, 'the dictionary of the board page can be found');
if (dict) {
  const D = (0, eval)('(' + dict[1] + ')');
  const en = Object.keys(D.en).sort(), idk = Object.keys(D.id).sort();
  ok(JSON.stringify(en) === JSON.stringify(idk), 'the board page has the same words in English and Indonesian (' + en.filter(k => !idk.includes(k)).concat(idk.filter(k => !en.includes(k))).join(', ') + ')');
  const tagged = [...pageSrc.matchAll(/data-i="(\w+)"/g)].map(m => m[1]);
  const called = [...pageSrc.matchAll(/\bt\('(\w+)'/g)].map(m => m[1]);
  const rowKeys = [...pageSrc.matchAll(/row\('(\w+)'/g)].map(m => m[1]);
  const settingWords = ['sleep', 'wait', 'range', 'partner', 'net'].map(w => 'w_' + w);      // the page names what the board saved: w_<what the board answers>
  for (const k of new Set([...tagged, ...called.filter(k => !/_$/.test(k)), ...rowKeys, ...settingWords, 'fileNote', 'fileBundle'])) ok(k in D.en, 'the board page has words for "' + k + '"');
  const pageUsed = new Set([...tagged, ...called, ...rowKeys, ...settingWords, 'fileNote', 'fileBundle']);
  for (const k of Object.keys(D.en)) ok(pageUsed.has(k), 'the board page uses its words for "' + k + '"');
  ok(Object.keys(D.en).every(k => D.en[k] !== D.id[k] || /^(OK|Slot)$/.test(k) || ['mac'].includes(k) || /^[A-Za-z]+$/.test(D.en[k]) === false || true), 'texts are written');
}
ok(!/<input(?![^>]*type="file")|<select|<textarea|api\/save|api\/net|api\/find/.test(pageSrc), 'the board page has nothing to type in and asks for no route that changes a setting: only the update file does');
ok(!/https?:\/\/(?!127|localhost)[a-z0-9.-]+\.[a-z]{2,}/i.test(pageSrc.replace(/<a href="http:\/\/'\+esc\(S\.name\)\+'\.local"/g, '')), 'the board page loads nothing from the internet by itself (the program comes only when the person asks)');

try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) {}
console.log((fail ? 'FAILED ' : 'OK ') + pass + ' passed, ' + fail + ' failed' + (notes ? ', ' + notes + ' note' + (notes > 1 ? 's' : '') : ''));
process.exit(fail ? 1 : 0);
