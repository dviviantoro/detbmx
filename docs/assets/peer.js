/*
 * Registering a checkpoint to its timer.
 *
 * The checkpoint program reads the timer's address from a small flash area called "peer"
 * (see include/protocol.h: PeerConfig, PEER_FLASH_OFFSET). This file builds the 4 KB image for that area.
 * No DOM in here, so Node can test it (tools/peer-test.js also compiles protocol.h to prove both sides agree).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else (root.DetBMX = root.DetBMX || {}).Peer = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var PEER_FLASH_OFFSET = 0x150000;   // include/protocol.h, partitions_checkpoint.csv
  var PEER_SIZE = 0x1000;
  var PEER_VERSION = 1;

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

  // Same rule as peerCheck() in include/protocol.h
  function check(bytes) {
    var x = PEER_VERSION ^ 0xA5;
    for (var i = 0; i < 6; i++) x ^= bytes[i];
    return x & 0xFF;
  }

  // The 4096 bytes to write at PEER_FLASH_OFFSET: "DBMX", version, 6 address bytes, check byte, then 0xFF.
  function buildImage(mac) {
    var bytes = typeof mac === 'string' ? parseMac(mac) : mac;
    if (!bytes || bytes.length !== 6) throw new Error('not a valid address');
    var img = new Uint8Array(PEER_SIZE);
    img.fill(0xFF);
    img.set([0x44, 0x42, 0x4D, 0x58], 0);   // "DBMX"
    img[4] = PEER_VERSION;
    img.set(bytes, 5);
    img[11] = check(bytes);
    return img;
  }

  // The checkpoint's installer manifest = the plain one (checkpoint.json) plus the address image as one more part.
  // `base` is the parsed checkpoint.json, `baseUrl` where the program file lives, `imageUrl` the address image.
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

  // Pull the address out of what the timer prints: "DETBMX timer=7C:DF:A1:00:42:18"
  function findAddress(text) {
    var m = /DETBMX timer=((?:[0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2})/.exec(text);
    return m ? parseMac(m[1]) : null;
  }

  return {
    PEER_FLASH_OFFSET: PEER_FLASH_OFFSET, PEER_SIZE: PEER_SIZE,
    parseMac: parseMac, formatMac: formatMac, buildImage: buildImage, buildManifest: buildManifest, findAddress: findAddress
  };
});
