#!/usr/bin/env node
// A pretend board in update mode, on this computer: the page the board serves (lib/board_update/update_page.h, the very
// same bytes) and the same requests, answered by Node instead of the ESP32. For looking at the page, and for
// tools/board-page-test.js, which drives it in a real browser.
//
//   node tools/mock-board.js gate            then open http://localhost:8080
//   node tools/mock-board.js checkpoint 8081
//
// The page shows the board and takes one update file (a program with settings in front of it) or a plain program, and
// "Finish". It has no settings form: a board's settings only change through an update file.
//
// The rules (what the board accepts, what it refuses) are the ones of lib/board_update/board_update.cpp, board_net.h and
// board_bundle.h (the update file: a program with settings in front of it).
// This is a model of them, not the firmware: the C++ is only compiled for the real boards.
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const root = path.join(__dirname, '..');
const KINDS = {
  gate: { label: 'detbmx-gate', partner: { label: 'detbmx-light', kind: 'light' }, wait: true },
  light: { label: 'detbmx-light' },
  display: { label: 'detbmx-display' },
  checkpoint: { label: 'detbmx-checkpoint', partner: { label: 'detbmx-display', kind: 'display' }, range: true }
};
const MIN_IMAGE = 256 * 1024, SLOT = 0x180000;

function pageHtml() {
  const src = fs.readFileSync(path.join(root, 'lib', 'board_update', 'update_page.h'), 'utf8');
  const m = /R"HTML\(([\s\S]*?)\)HTML"/.exec(src);
  if (!m) throw new Error('page not found in update_page.h');
  return m[1];
}

// A program image that looks like one to the board: ESP32-C3 header, the kind text inside, bytes that do not matter.
function makeImage(kind, size, version, chip) {
  const img = Buffer.alloc(size);
  let x = 99;
  for (let i = 0; i < size; i++) { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; img[i] = x >>> 24; }
  img[0] = 0xE9;
  img.writeUInt16LE(chip === undefined ? 5 : chip, 12);
  img.write('DETBMX-FW:' + kind + ':' + version, 5000);
  return img;
}

function createBoard(kind, opts) {
  opts = opts || {};
  const spec = KINDS[kind];
  const mac = 'A4:CF:12:9B:7E:01';
  const state = {
    name: 'detbmx-' + kind + '-001', ssid: 'DetBMX-Hotspot', pass: 'race2026', ssid2: '', pass2: '',
    joined: 'DetBMX-Hotspot', version: '2026.12.19-168ec18', build: opts.build || 187, slot: 'app0',
    idle: opts.idle === undefined ? 15 : opts.idle,
    wait: spec.wait ? { min: 1200, max: 2700 } : null,
    partner: spec.partner ? { mac: opts.partnerMac || '' } : null,
    range: spec.range ? { min: 30, max: 180, pct: 70 } : null,
    batteryMv: opts.batteryMv === undefined ? 11800 : opts.batteryMv, batteryLow: !!opts.batteryLow,
    left: false, updated: null, log: [], statusCount: 0
  };
  const log = t => state.log.push(t);

  const send = (res, code, body, type) => {
    res.writeHead(code, { 'Content-Type': type || 'application/json', 'Cache-Control': 'no-store' });
    res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
  };
  const fail = (res, code, error) => send(res, code, { ok: false, error });
  const parseMac = t => {
    const hex = String(t).replace(/[:\-\s]/g, '');
    if (!/^[0-9a-fA-F]{12}$/.test(hex)) return null;
    const b = hex.match(/../g).map(h => parseInt(h, 16));
    return (b[0] & 1) || b.every(v => v === 0) ? null : b;
  };

  function status() {
    state.statusCount++;
    const j = {
      ok: true, name: state.name, kind, label: spec.label, version: state.version, build: state.build, mac,
      ip: '172.20.10.4', ssid: state.joined, rssi: -52, slot: state.slot,
      battery: { mv: state.batteryMv, low: state.batteryLow }, idle: state.idle
    };
    if (state.wait) j.wait = state.wait;
    if (state.partner) j.partner = { label: spec.partner.label, kind: spec.partner.kind, mac: state.partner.mac };
    if (state.range) j.range = state.range;
    return j;
  }

  // The name and the hotspot, changed (board_update.cpp: changeNet). What is empty stays.
  // Returns an error text, or null when it is saved. The board keeps joining the hotspot it joined until it restarts.
  function changeNet(suffix, ssid, pass, backup) {
    let name = state.name;
    if (suffix) {
      if (!/^[a-z0-9]([a-z0-9-]{0,6}[a-z0-9])?$/.test(suffix)) return 'name: 1 to 8 letters a-z, digits or -';
      name = 'detbmx-' + kind + '-' + suffix;
    }
    if (ssid) {
      if (Buffer.byteLength(ssid) > 32) return 'hotspot name: 1 to 32 characters';
      if (pass && (pass.length < 8 || pass.length > 63)) return 'hotspot password: 8 to 63 characters, or none';
    }
    if (ssid) {
      if (backup) { state.ssid2 = state.ssid; state.pass2 = state.pass; } else { state.ssid2 = ''; state.pass2 = ''; }
      state.ssid = ssid; state.pass = pass;
    }
    state.name = name;
    return null;
  }

  // The update file (board_bundle.h), read from its bytes as the description says. Returns {error} or {items, program, sha}.
  function parseBundle(body) {
    const CODE = { gate: 1, light: 2, display: 3, checkpoint: 4 }[kind];
    if (body.length < 46) return { error: 'this is not an update file (too small)' };
    if (body.toString('latin1', 0, 4) !== 'DBMU') return { error: 'the update file is damaged' };
    if (body[4] !== 1) return { error: 'this update file is newer than this program understands: update this microcontroller by USB or with a plain program file' };
    if (body[5] !== CODE) return { error: body[5] >= 1 && body[5] <= 4 ? 'this is an update file for another kind of microcontroller' : 'the update file is damaged' };
    const sLen = body.readUInt16LE(6), pLen = body.readUInt32LE(8);
    if (sLen > 480) return { error: 'the update file is damaged' };
    if (body.length !== 46 + sLen + pLen) return { error: 'the update file is not as big as it says' };
    const crc = bytes => { let c = 0xFFFF; for (const x of bytes) { c ^= x << 8; for (let i = 0; i < 8; i++) c = c & 0x8000 ? ((c << 1) ^ 0x1021) & 0xFFFF : (c << 1) & 0xFFFF; } return c; };
    if (crc(body.subarray(0, 44 + sLen)) !== body.readUInt16LE(44 + sLen)) return { error: 'the update file is damaged' };
    const items = {};
    let at = 44;
    const end = 44 + sLen;
    const own = parseMac(mac);
    while (at < end) {
      if (at + 2 > end) return { error: 'the update file is damaged' };
      const tag = body[at], len = body[at + 1], d = body.subarray(at + 2, at + 2 + len);
      if (at + 2 + len > end) return { error: 'the update file is damaged' };
      at += 2 + len;
      if (![1, 2, 3, 0x10, 0x11].includes(tag)) return { error: 'the update file has a setting this program does not know' };
      if (items[tag]) return { error: 'the update file is damaged' };
      const wrong = { error: 'the update file has a setting that is not allowed' }, notHere = { error: 'the update file has a setting this microcontroller does not have' };
      if (tag === 1) {
        if (len !== 2 || ![15, 30, 60].includes(d.readUInt16LE(0))) return wrong;
        items[1] = { minutes: d.readUInt16LE(0) };
      } else if (tag === 2) {
        if (!spec.wait) return notHere;
        if (len !== 4) return wrong;
        const lo = d.readUInt16LE(0), hi = d.readUInt16LE(2);
        if (lo < 500 || hi > 8000 || lo > hi) return wrong;
        items[2] = { min: lo, max: hi };
      } else if (tag === 3) {
        if (!spec.range) return notHere;
        if (len !== 3 || d[0] < 10 || d[1] > 250 || d[0] >= d[1] || d[2] < 10 || d[2] > 95) return wrong;
        items[3] = { min: d[0], max: d[1], pct: d[2] };
      } else if (tag === 0x11) {
        if (!spec.partner) return notHere;
        if (len !== 6) return wrong;
        const zero = d.every(v => v === 0);
        if (!zero && (d[0] & 1)) return wrong;
        if (!zero && Buffer.compare(d, Buffer.from(own)) === 0) return { error: "the partner address in the file is this microcontroller's own address" };
        items[0x11] = { mac: zero ? '' : Array.from(d).map(v => (v < 16 ? '0' : '') + v.toString(16).toUpperCase()).join(':') };
      } else {
        let q = 0;
        const texts = [];
        for (let i = 0; i < 3; i++) {
          if (q >= len) return wrong;
          const l = d[q++];
          if (q + l > len) return wrong;
          texts.push(d.toString('utf8', q, q + l));
          q += l;
        }
        if (q + 1 !== len || (d[q] & ~1)) return wrong;
        const [suffix, ssid, pass] = texts;
        if (!suffix && !ssid) return wrong;
        if (suffix && !/^([a-z0-9]|[a-z0-9][a-z0-9-]{0,6}[a-z0-9])$/.test(suffix)) return wrong;
        if (ssid ? (Buffer.byteLength(ssid) > 32 || (pass && (pass.length < 8 || pass.length > 63))) : pass) return wrong;
        items[0x10] = { suffix, ssid, pass, backup: !!(d[q] & 1) };
      }
    }
    return { items, program: body.subarray(46 + sLen), sha: body.subarray(12, 44).toString('hex') };
  }

  // Judging a program: board_net.h UploadCheck, in the same order.
  function judge(body, shaHeader) {
    if (shaHeader && !/^[0-9a-fA-F]{64}$/.test(shaHeader)) return 'the checksum of the program is not valid';
    if (state.batteryLow) return 'the battery is too low to update safely';
    if (body.length < MIN_IMAGE) return 'this is not a program (empty or too small)';
    if (body.length > SLOT) return 'this program does not fit';
    if (body[0] !== 0xE9) return 'this file is not a program for this kind of microcontroller';
    if (body.readUInt16LE(12) !== 5) return 'this program is for another chip';
    if (!body.includes('DETBMX-FW:' + kind + ':')) return 'this is a program for another kind of microcontroller';
    if (shaHeader && crypto.createHash('sha256').update(body).digest('hex') !== shaHeader.toLowerCase()) return 'the program does not match its checksum';
    return null;
  }

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://board');
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks);
      if (req.method === 'GET' && url.pathname === '/') return send(res, 200, pageHtml(), 'text/html');
      if (req.method === 'GET' && url.pathname === '/api/status') return send(res, 200, status());
      if (req.method === 'POST' && url.pathname === '/api/leave') { state.left = true; log('left'); return send(res, 200, { ok: true }); }
      if (req.method === 'POST' && url.pathname === '/api/update') {
        let program = body, sha = req.headers['x-sha256'], bundle = null;
        if (body.length && body[0] === 0x44) {                       // an update file: a header with settings, then the program
          bundle = parseBundle(body);
          if (bundle.error) { log('refused: ' + bundle.error); return fail(res, 400, bundle.error); }
          program = bundle.program; sha = bundle.sha;
        }
        const why = judge(program, sha);
        if (why) { log('refused: ' + why); return fail(res, 400, why); }
        state.updated = { size: program.length, sha256: crypto.createHash('sha256').update(program).digest('hex'), checked: !!sha, bundle: !!bundle };
        state.slot = state.slot === 'app0' ? 'app1' : 'app0';
        const answer = { ok: true };
        if (bundle) {                                                 // the settings are written after the program is in place
          const it = bundle.items, applied = [], failed = [];
          if (it[1]) { state.idle = it[1].minutes; applied.push('sleep'); }
          if (it[2]) { state.wait = { min: it[2].min, max: it[2].max }; applied.push('wait'); }
          if (it[3]) { state.range = { min: it[3].min, max: it[3].max, pct: it[3].pct }; applied.push('range'); }
          if (it[0x11]) { state.partner.mac = it[0x11].mac; applied.push('partner'); }
          if (it[0x10]) {
            const n = it[0x10], bad = changeNet(n.suffix, n.ssid, n.pass, n.backup);
            if (bad) failed.push('net'); else { applied.push('net'); answer.name = state.name; }
          }
          answer.applied = applied.join(','); answer.failed = failed.join(',');
          state.updated.applied = applied;
        }
        log('updated');
        return send(res, 200, answer);
      }
      send(res, 404, 'not found', 'text/plain');
    });
  });
  return { server, state };
}

module.exports = { createBoard, makeImage, KINDS, pageHtml };

if (require.main === module) {
  const kind = process.argv[2] || 'gate', port = Number(process.argv[3] || 8080);
  if (!KINDS[kind]) { console.error('kind: ' + Object.keys(KINDS).join(', ')); process.exit(2); }
  const board = createBoard(kind);
  board.server.listen(port, () => console.log('board:    http://localhost:' + port + '/   (a pretend ' + kind + ', Ctrl-C to stop)'));
}
