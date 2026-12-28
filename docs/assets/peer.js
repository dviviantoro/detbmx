/*
 * What the website writes into a board together with its program, in a small flash area called "peer":
 *   - checkpoint: the timer's address and the checkpoint's settings (include/protocol.h: PeerConfig)
 *   - detbmx-gate: the address of its detbmx-light (lib/device_status/installed_peer.h)
 * This file builds the 4 KB image for that area.
 * No DOM in here, so Node can test it (tools/peer-test.js also compiles protocol.h to prove both sides agree).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else (root.DetBMX = root.DetBMX || {}).Peer = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var PEER_FLASH_OFFSET = 0x310000;   // include/protocol.h, partitions_checkpoint.csv
  var PEER_SIZE = 0x1000;
  var PEER_VERSION = 2;
  // Settings as the page shows them: distance to the board in cm, trigger share in percent (protocol.h: the same in mm).
  // A share of 0 is "automatic": no fixed share, the checkpoint works out its own margin (include/triggerlimit.h).
  var AUTO = 0;
  var DEFAULTS = { minCm: 30, maxCm: 180, pct: AUTO };
  var LIMITS = { minCm: 10, maxCm: 250, pctMin: 10, pctMax: 95 };

  // "7c:df-a1 00:42:18" -> [0x7C,0xDF,0xA1,0x00,0x42,0x18], or null if it is not exactly 12 hex digits
  // or not a real device address (all zero, or the group/broadcast bit set).
  function parseMac(text) {
    var hex = String(text || '').replace(/[\s:\-.]/g, '');
    if (!/^[0-9a-fA-F]{12}$/.test(hex)) return null;
    var out = [];
    for (var i = 0; i < 12; i += 2) out.push(parseInt(hex.substr(i, 2), 16));
    if (out[0] & 0x01) return null;
    if (out.every(function (b) { return b === 0; })) return null;
    return out;
  }

  function formatMac(bytes) {
    return bytes.map(function (b) { return (b < 16 ? '0' : '') + b.toString(16).toUpperCase(); }).join(':');
  }

  function whole(v) {
    if (typeof v === 'string') v = /^\s*\d+\s*$/.test(v) ? Number(v) : NaN;
    return typeof v === 'number' && Number.isInteger(v) ? v : null;
  }

  // null = fine, else why not: 'number' (not a whole number), 'range' (distance the sensor cannot do),
  // 'order' (smaller distance not first), 'pct' (not automatic and not 10 to 95)
  function checkSettings(s) {
    var min = whole(s.minCm), max = whole(s.maxCm), pct = whole(s.pct);
    if (min === null || max === null || pct === null) return 'number';
    if (min < LIMITS.minCm || max > LIMITS.maxCm) return 'range';
    if (min >= max) return 'order';
    if (pct !== AUTO && (pct < LIMITS.pctMin || pct > LIMITS.pctMax)) return 'pct';
    return null;
  }

  function accepted(s) {
    s = s || DEFAULTS;
    if (checkSettings(s)) throw new Error('not valid settings');
    return { minCm: Number(s.minCm), maxCm: Number(s.maxCm), pct: Number(s.pct) };
  }

  // The same settings typed into a running checkpoint over USB
  function setCommand(settings) {
    var s = accepted(settings);
    return 'set ' + s.minCm + ' ' + s.maxCm + ' ' + (s.pct === AUTO ? 'auto' : s.pct);
  }

  // The 4096 bytes to write at PEER_FLASH_OFFSET: "DBMX", version, 6 address bytes, percent, board min and
  // max in mm (low byte first), check byte, then 0xFF.
  function buildImage(mac, settings) {
    var bytes = typeof mac === 'string' ? parseMac(mac) : mac;
    if (!bytes || bytes.length !== 6) throw new Error('not a valid address');
    var s = accepted(settings), min = s.minCm * 10, max = s.maxCm * 10;
    var img = new Uint8Array(PEER_SIZE);
    img.fill(0xFF);
    img.set([0x44, 0x42, 0x4D, 0x58], 0);   // "DBMX"
    img[4] = PEER_VERSION;
    img.set(bytes, 5);
    img.set([s.pct, min & 0xFF, min >> 8, max & 0xFF, max >> 8], 11);
    var x = 0xA5;                           // peerCheck() in include/protocol.h
    for (var i = 4; i < 16; i++) x ^= img[i];
    img[16] = x;
    return img;
  }

  // The same area of a detbmx-gate: "DBMG", version 1, the light's address, check byte, then 0xFF.
  function buildLightImage(mac) {
    var bytes = typeof mac === 'string' ? parseMac(mac) : mac;
    if (!bytes || bytes.length !== 6) throw new Error('not a valid address');
    var img = new Uint8Array(PEER_SIZE);
    img.fill(0xFF);
    img.set([0x44, 0x42, 0x4D, 0x47, 1], 0);   // "DBMG", version
    img.set(bytes, 5);
    var x = 0xA5;                              // readInstalledPeer() in installed_peer.h
    for (var i = 4; i < 11; i++) x ^= img[i];
    img[11] = x;
    return img;
  }

  // The installer manifest = the plain one (detbmx-checkpoint.json, detbmx-gate.json) plus the image as one more part.
  // `base` is the parsed detbmx-checkpoint.json, `baseUrl` where the program file lives, `imageUrl` the address image.
  function buildManifest(base, baseUrl, imageUrl) {
    var m = JSON.parse(JSON.stringify(base));
    m.builds.forEach(function (b) {
      b.parts = b.parts.map(function (p) {
        return { path: new URL(p.path, baseUrl).toString(), offset: p.offset };
      });
      b.parts.push({ path: imageUrl, offset: PEER_FLASH_OFFSET });
    });
    return m;
  }

  // Pull the address out of what the detbmx-display prints: "detbmx-display=7C:DF:A1:00:42:18" (an older program printed "DETBMX timer=...", still read)
  function findAddress(text) {
    var m = /(?:detbmx-display|DETBMX timer)=((?:[0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2})/.exec(text);
    return m ? parseMac(m[1]) : null;
  }

  return {
    PEER_FLASH_OFFSET: PEER_FLASH_OFFSET, PEER_SIZE: PEER_SIZE, DEFAULTS: DEFAULTS, LIMITS: LIMITS, AUTO: AUTO,
    checkSettings: checkSettings, setCommand: setCommand,
    parseMac: parseMac, formatMac: formatMac, buildImage: buildImage, buildLightImage: buildLightImage, buildManifest: buildManifest, findAddress: findAddress
  };
});
