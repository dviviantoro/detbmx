/*
 * The random wait before "go": what the website writes into a gate controller, together with its program, so that the
 * controller knows the shortest and the longest wait. A small flash area called "wait" (lib/gate_protocol/gate_wait.h is
 * the firmware side; partitions_gate.csv puts the area at 0x312000). This file checks the two times, builds the 4 KB
 * image for that area and puts it into an installer manifest.
 * No DOM in here, so Node can test it (tools/gate-wait-test.js also compiles gate_wait.h to prove both sides agree).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else (root.DetBMX = root.DetBMX || {}).GateWait = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var FLASH_OFFSET = 0x312000;     // gate_wait.h, partitions_gate.csv
  var SIZE = 0x1000;
  var VERSION = 1;
  var MIN_ALLOWED_MS = 500;        // gate_wait.h: what the firmware accepts
  var MAX_ALLOWED_MS = 8000;
  var DEFAULT_MIN_MS = 1200;       // src/gate_controller/config.h
  var DEFAULT_MAX_MS = 2700;

  // Seconds as typed ("1.2", "1,2", 1.2) to whole milliseconds, or null when it is not a number with at most three decimals.
  function toMs(v) {
    if (typeof v === 'string') {
      var s = v.replace(',', '.').trim();
      if (!/^\d+(\.\d{1,3})?$/.test(s)) return null;
      v = Number(s);
    }
    if (typeof v !== 'number' || !isFinite(v) || v < 0) return null;
    var ms = Math.round(v * 1000);
    return Math.abs(ms - v * 1000) < 1e-6 ? ms : null;
  }

  // The two times in seconds (text from the form fields, or numbers) checked: {minMs, maxMs} when the page may offer them,
  // else null. Both must be in range, and the shortest cannot be longer than the longest.
  function check(minSeconds, maxSeconds) {
    var lo = toMs(minSeconds), hi = toMs(maxSeconds);
    if (lo === null || hi === null) return null;
    if (lo < MIN_ALLOWED_MS || hi > MAX_ALLOWED_MS || lo > hi) return null;
    return { minMs: lo, maxMs: hi };
  }

  function accepted(range) {
    var r = range === undefined ? { minMs: DEFAULT_MIN_MS, maxMs: DEFAULT_MAX_MS } : range;
    var ok = r && check(r.minMs / 1000, r.maxMs / 1000);
    if (!ok) throw new Error('not a wait the page offers');
    return ok;
  }

  // The 4096 bytes to write at FLASH_OFFSET: "DBMW", version, shortest and longest (ms, low byte first), check byte, then 0xFF.
  function buildImage(range) {
    var r = accepted(range);
    var img = new Uint8Array(SIZE);
    img.fill(0xFF);
    img.set([0x44, 0x42, 0x4D, 0x57], 0);   // "DBMW"
    img[4] = VERSION;
    img[5] = r.minMs & 0xFF; img[6] = r.minMs >> 8;
    img[7] = r.maxMs & 0xFF; img[8] = r.maxMs >> 8;
    var x = 0xA5;                           // recordCheck() in gate_wait.h
    for (var i = 4; i < 9; i++) x ^= img[i];
    img[9] = x;
    return img;
  }

  function seconds(ms) { return String(ms / 1000); }

  // "1.2 to 2.7 s": for the installer's version line
  function describe(range) {
    var r = accepted(range);
    return seconds(r.minMs) + '–' + seconds(r.maxMs) + ' s';
  }

  // Adds the image as one more part of every build of an installer manifest. The manifest is changed and returned.
  function addPart(manifest, imageUrl) {
    manifest.builds.forEach(function (b) { b.parts.push({ path: imageUrl, offset: FLASH_OFFSET }); });
    return manifest;
  }

  return {
    FLASH_OFFSET: FLASH_OFFSET, SIZE: SIZE, MIN_ALLOWED_MS: MIN_ALLOWED_MS, MAX_ALLOWED_MS: MAX_ALLOWED_MS,
    DEFAULT_MIN_MS: DEFAULT_MIN_MS, DEFAULT_MAX_MS: DEFAULT_MAX_MS,
    toMs: toMs, check: check, buildImage: buildImage, describe: describe, addPart: addPart
  };
});
