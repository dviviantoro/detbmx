/*
 * The update file: a program together with the settings that go with it (lib/board_update/board_bundle.h is the firmware
 * side and describes the bytes). The Update page makes it in the browser from the program it published and what the
 * person chose, and the person sends it to the board's own page, which writes the program into the spare slot and the
 * settings into their flash areas. Technical settings (sleep time, random wait, range) go with every update unless the
 * person says no; basic settings (name, hotspot, partner address) only when the person asks for them.
 *
 *   "DBMU", version 1, kind of board, length of the settings (2), length of the program (4), the program's SHA-256 (32),
 *   the settings (items: tag, length, data), CRC-16/CCITT-FALSE of all of that (2, low byte first), then the program.
 *
 * No DOM in here, so Node can test it (tools/net-test.js builds files with this and has board_bundle.h read them).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(root);
  else (root.DetBMX = root.DetBMX || {}).Bundle = factory(root);
})(typeof self !== 'undefined' ? self : this, function (root) {
  'use strict';

  var VERSION = 1;
  var FIXED = 44;
  var SETTINGS_MAX = 480;
  var KIND_CODES = { gate: 1, light: 2, display: 3, checkpoint: 4 };
  var TAG = { SLEEP: 0x01, WAIT: 0x02, RANGE: 0x03, NET: 0x10, PARTNER: 0x11 };
  // What each kind of board can take (board_update.cpp: Hooks). The sleep time and the hotspot every board has.
  var HAS = {
    gate: { wait: true, partner: true },
    light: {},
    display: {},
    checkpoint: { range: true, partner: true }
  };

  // The other modules are looked up when they are needed, so the order the page loads them in does not matter.
  function dep(name, file) {
    if (typeof module === 'object' && module.exports) return require(file);
    var m = root && root.DetBMX;
    if (!m || !m[name]) throw new Error(name + ' is not loaded');
    return m[name];
  }

  function bad(text) { return new Error(text); }

  function item(tag, data) {
    var out = new Uint8Array(2 + data.length);
    out[0] = tag; out[1] = data.length;
    out.set(data, 2);
    return out;
  }
  function le16(v) { return [v & 0xFF, (v >> 8) & 0xFF]; }
  function utf8(text) {
    if (typeof TextEncoder !== 'undefined') return Array.prototype.slice.call(new TextEncoder().encode(text));
    var s = unescape(encodeURIComponent(text)), out = [];
    for (var i = 0; i < s.length; i++) out.push(s.charCodeAt(i));
    return out;
  }

  function sleepItem(minutes) {
    var m = dep('Idle', './idle.js').checkMinutes(minutes);
    if (m === null) throw bad('not a sleep time the page offers');
    return item(TAG.SLEEP, le16(m));
  }

  function waitItem(minMs, maxMs) {
    var r = dep('GateWait', './gate-wait.js').check(minMs / 1000, maxMs / 1000);
    if (!r) throw bad('not a wait the page offers');
    return item(TAG.WAIT, le16(r.minMs).concat(le16(r.maxMs)));
  }

  function rangeItem(minCm, maxCm, pct) {
    var P = dep('Peer', './peer.js'), s = { minCm: minCm, maxCm: maxCm, pct: pct };
    if (P.checkSettings(s)) throw bad('not a range the page offers');
    return item(TAG.RANGE, [Number(minCm), Number(maxCm), Number(pct)]);
  }

  // `mac` = "A4:CF:12:9B:7E:02" (or the 6 bytes), or null to forget the partner.
  function partnerItem(mac) {
    if (mac === null) return item(TAG.PARTNER, [0, 0, 0, 0, 0, 0]);
    var bytes = typeof mac === 'string' ? dep('Peer', './peer.js').parseMac(mac) : mac;
    if (!bytes || bytes.length !== 6) throw bad('not a board address');
    return item(TAG.PARTNER, bytes);
  }

  // What to change of the board's name and hotspot. `suffix` is the number after "detbmx-<kind>-" ('' = keep the name),
  // `ssid` the hotspot ('' = keep it; then the password must be empty too), `pass` its password ('' = an open network),
  // `backup` keeps the old hotspot as a second one.
  function netItem(change) {
    var Net = dep('Net', './net.js'), c = change || {};
    var suffix = c.suffix === undefined || c.suffix === '' ? '' : Net.checkSuffix(c.suffix);
    var ssid = c.ssid === undefined || c.ssid === '' ? '' : Net.checkSsid(c.ssid);
    var pass = c.pass === undefined ? '' : Net.checkPass(c.pass);
    if (suffix === null) throw bad('not a name number');
    if (ssid === null) throw bad('not a hotspot name');
    if (pass === null || (ssid === '' && pass !== '')) throw bad('not a hotspot password');
    if (suffix === '' && ssid === '') throw bad('nothing to change');
    var data = [];
    [suffix, ssid, pass].forEach(function (t) {
      var b = utf8(t);
      data.push(b.length);
      Array.prototype.push.apply(data, b);
    });
    data.push(c.backup ? 1 : 0);
    return item(TAG.NET, data);
  }

  // The header: everything in front of the program. `sha256` = 64 hex digits (what firmware/ota/<kind>.json says).
  function header(spec) {
    var code = KIND_CODES[spec.kind];
    if (!code) throw bad('not a kind of board');
    if (!/^[0-9a-fA-F]{64}$/.test(spec.sha256 || '')) throw bad('not a SHA-256');
    if (!Number.isInteger(spec.size) || spec.size <= 0 || spec.size > 0xFFFFFFFF) throw bad('not a program size');
    var seen = {}, len = 0, items = spec.items || [];
    items.forEach(function (it) {
      if (seen[it[0]]) throw bad('a setting twice');
      seen[it[0]] = true;
      len += it.length;
    });
    if (len > SETTINGS_MAX) throw bad('too many settings');
    var h = new Uint8Array(FIXED + len + 2);
    h.set([0x44, 0x42, 0x4D, 0x55, VERSION, code, len & 0xFF, len >> 8, spec.size & 0xFF, (spec.size >>> 8) & 0xFF, (spec.size >>> 16) & 0xFF, (spec.size >>> 24) & 0xFF], 0);
    for (var i = 0; i < 32; i++) h[12 + i] = parseInt(spec.sha256.substr(2 * i, 2), 16);
    var at = FIXED;
    items.forEach(function (it) { h.set(it, at); at += it.length; });
    var crc = dep('Net', './net.js').crc16(h.subarray(0, at));
    h[at] = crc & 0xFF;
    h[at + 1] = crc >> 8;
    return h;
  }

  // The whole file in one piece (the page gives the browser the two pieces instead, so the program is not copied).
  function build(spec) {
    var program = spec.program instanceof Uint8Array ? spec.program : new Uint8Array(spec.program);
    var h = header({ kind: spec.kind, size: program.length, sha256: spec.sha256, items: spec.items });
    var out = new Uint8Array(h.length + program.length);
    out.set(h, 0);
    out.set(program, h.length);
    return out;
  }

  function fileName(kind, version) { return 'detbmx-' + kind + '-' + String(version).replace(/[^A-Za-z0-9.+_-]/g, '') + '-update.bin'; }

  return {
    VERSION: VERSION, FIXED: FIXED, SETTINGS_MAX: SETTINGS_MAX, KIND_CODES: KIND_CODES, TAG: TAG, HAS: HAS,
    sleepItem: sleepItem, waitItem: waitItem, rangeItem: rangeItem, partnerItem: partnerItem, netItem: netItem,
    header: header, build: build, fileName: fileName
  };
});
