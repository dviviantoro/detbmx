/*
 * Local update: what the website writes into a board together with its program, in a small flash area called "net":
 * the board's name (detbmx-gate-001), the hotspot it joins to be updated, and the website the new program comes from.
 * lib/board_update/board_net.h is the firmware side and reads exactly these bytes; partitions_*.csv put the area at
 * the same place on every board. This file checks the texts, builds the 4 KB image and puts it into an installer
 * manifest. No DOM in here, so Node can test it (tools/net-test.js also compiles board_net.h to prove both sides agree).
 *
 * The record: "DBMN", version 1, six texts (name, hotspot, password, old hotspot, its password, website), each as one
 * length byte and its bytes, then CRC-16/CCITT-FALSE of everything from the version on, low byte first.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else (root.DetBMX = root.DetBMX || {}).Net = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var FLASH_OFFSET = 0x313000;      // board_net.h, partitions_*.csv
  var SIZE = 0x1000;
  var LIMITS = { suffix: 8, ssid: 32, passMin: 8, passMax: 63, site: 120, name: 26 };
  var KINDS = ['gate', 'light', 'display', 'checkpoint'];
  // What the hotspot fields of the USB pages start with: set the phone's hotspot to this and every board loaded here can find it.
  // It is public (it is on the page): see net_passNote.
  var DEFAULT_SSID = 'detbmx', DEFAULT_PASS = 'detbmx123';

  function utf8(text) {
    if (typeof TextEncoder !== 'undefined') return Array.prototype.slice.call(new TextEncoder().encode(text));
    var s = unescape(encodeURIComponent(text)), out = [];
    for (var i = 0; i < s.length; i++) out.push(s.charCodeAt(i));
    return out;
  }

  function prefix(kind) {
    if (KINDS.indexOf(kind) < 0) throw new Error('not a kind of board');
    return 'detbmx-' + kind + '-';
  }

  // What the person typed after "detbmx-gate-": "001", " A2 " -> "a2". null when it is not allowed:
  // 1 to 8 of a to z, 0 to 9 and "-", not starting or ending with "-".
  function checkSuffix(text) {
    var s = String(text === undefined || text === null ? '' : text).trim().toLowerCase();
    if (s.length < 1 || s.length > LIMITS.suffix || !/^[a-z0-9-]+$/.test(s) || s[0] === '-' || s[s.length - 1] === '-') return null;
    return s;
  }

  function nameFor(kind, suffix) {
    var s = checkSuffix(suffix);
    return s === null ? null : prefix(kind) + s;
  }

  // The number after the prefix of a name, or null if the name is not one of this kind.
  function suffixOf(kind, name) {
    var p = prefix(kind);
    return typeof name === 'string' && name.indexOf(p) === 0 ? checkSuffix(name.slice(p.length)) : null;
  }

  // The next number that is not in `used` (names or numbers as they are kept in this browser): 001, 002, ...
  function nextSuffix(kind, used) {
    var taken = {};
    (used || []).forEach(function (n) { var s = suffixOf(kind, n) || checkSuffix(n); if (s) taken[s] = true; });
    for (var i = 1; i < 1000; i++) {
      var s = (i < 10 ? '00' : i < 100 ? '0' : '') + i;
      if (!taken[s]) return s;
    }
    return '1000';
  }

  function checkSsid(text) {
    var s = String(text === undefined || text === null ? '' : text), b = utf8(s);
    if (b.length < 1 || b.length > LIMITS.ssid) return null;
    for (var i = 0; i < b.length; i++) if (b[i] < 0x20 || b[i] === 0x7F) return null;
    return s;
  }

  // "" = an open network. Else 8 to 63 printable ASCII characters.
  function checkPass(text) {
    var s = String(text === undefined || text === null ? '' : text);
    if (s.length === 0) return s;
    if (s.length < LIMITS.passMin || s.length > LIMITS.passMax || !/^[\x20-\x7E]+$/.test(s)) return null;
    return s;
  }

  // "https://name.github.io/detbmx" -> "https://name.github.io/detbmx/". "" = none. null = not an address.
  function checkSite(text) {
    var s = String(text === undefined || text === null ? '' : text).trim();
    if (s === '') return '';
    if (!/^https?:\/\/[^\s\x00-\x20\x7F-￿]+$/.test(s) || s.length < 9) return null;
    if (s[s.length - 1] !== '/') s += '/';
    if (s.length > LIMITS.site || !/^https?:\/\/[^\/]+/.test(s)) return null;
    return s;
  }

  // null = fine, else which text is wrong: 'name', 'ssid', 'pass', 'ssid2', 'pass2' or 'site'.
  // `net` = { name, ssid, pass, ssid2, pass2, site }; the two "2" ones are the old hotspot and are normally empty.
  function check(net, kind) {
    var n = net || {};
    var want = suffixOf(kind, n.name);
    if (want === null) return 'name';
    if (checkSsid(n.ssid) === null) return 'ssid';
    if (checkPass(n.pass) === null) return 'pass';
    if (checkSite(n.site) === null) return 'site';
    var s2 = n.ssid2 || '', p2 = n.pass2 || '';
    if (s2 === '') return p2 === '' ? null : 'pass2';
    if (checkSsid(s2) === null) return 'ssid2';
    if (checkPass(p2) === null) return 'pass2';
    return null;
  }

  function crc16(bytes) {
    var crc = 0xFFFF;
    for (var i = 0; i < bytes.length; i++) {
      crc ^= bytes[i] << 8;
      for (var b = 0; b < 8; b++) crc = (crc & 0x8000) ? ((crc << 1) ^ 0x1021) & 0xFFFF : (crc << 1) & 0xFFFF;
    }
    return crc;
  }

  // The 4096 bytes to write at FLASH_OFFSET.
  function buildImage(net, kind) {
    var why = check(net, kind);
    if (why) throw new Error('not valid: ' + why);
    var body = [1];
    [net.name, net.ssid, net.pass, net.ssid2 || '', net.pass2 || '', checkSite(net.site)].forEach(function (t) {
      var b = utf8(t);
      body.push(b.length);
      Array.prototype.push.apply(body, b);
    });
    var crc = crc16(body);
    var img = new Uint8Array(SIZE);
    img.fill(0xFF);
    img.set([0x44, 0x42, 0x4D, 0x4E], 0);   // "DBMN"
    img.set(body, 4);
    img[4 + body.length] = crc & 0xFF;
    img[5 + body.length] = crc >> 8;
    return img;
  }

  // "detbmx-gate-001 · hotspot Name": for the installer's version line (never the password)
  function describe(net) { return net.name + ' · hotspot ' + net.ssid; }

  function addPart(manifest, imageUrl) {
    manifest.builds.forEach(function (b) { b.parts.push({ path: imageUrl, offset: FLASH_OFFSET }); });
    return manifest;
  }

  return {
    FLASH_OFFSET: FLASH_OFFSET, SIZE: SIZE, LIMITS: LIMITS, KINDS: KINDS, DEFAULT_SSID: DEFAULT_SSID, DEFAULT_PASS: DEFAULT_PASS,
    prefix: prefix, checkSuffix: checkSuffix, nameFor: nameFor, suffixOf: suffixOf, nextSuffix: nextSuffix,
    checkSsid: checkSsid, checkPass: checkPass, checkSite: checkSite,
    check: check, crc16: crc16, buildImage: buildImage, describe: describe, addPart: addPart
  };
});
