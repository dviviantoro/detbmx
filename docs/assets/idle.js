/*
 * Auto sleep: what the website writes into a board, together with its program, so that the board knows how long it
 * may be quiet before it switches itself off. A small flash area called "idle", the same on all four boards
 * (include/idle_sleep.h is the firmware side; partitions_*.csv put the area at the same place on every board).
 * This file builds the 4 KB image for that area and puts it into an installer manifest.
 * No DOM in here, so Node can test it (tools/idle-test.js also compiles idle_sleep.h to prove both sides agree).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else (root.DetBMX = root.DetBMX || {}).Idle = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var IDLE_FLASH_OFFSET = 0x311000;   // include/idle_sleep.h, partitions_*.csv
  var IDLE_SIZE = 0x1000;
  var IDLE_VERSION = 1;
  var CHOICES = [15, 30, 60];         // what the page offers, in minutes
  var DEFAULT_MINUTES = 15;

  function whole(v) {
    if (typeof v === 'string') v = /^\s*\d+\s*$/.test(v) ? Number(v) : NaN;
    return typeof v === 'number' && Number.isInteger(v) ? v : null;
  }

  // The minutes as a number if the page offers them (15, 30 or 60, also as text from the dropdown), else null.
  function checkMinutes(v) {
    var m = whole(v);
    return m !== null && CHOICES.indexOf(m) >= 0 ? m : null;
  }

  function accepted(v) {
    var m = checkMinutes(v === undefined ? DEFAULT_MINUTES : v);
    if (m === null) throw new Error('not an idle time the page offers');
    return m;
  }

  // The 4096 bytes to write at IDLE_FLASH_OFFSET: "DBMI", version, minutes (low byte first), check byte, then 0xFF.
  function buildImage(minutes) {
    var m = accepted(minutes);
    var img = new Uint8Array(IDLE_SIZE);
    img.fill(0xFF);
    img.set([0x44, 0x42, 0x4D, 0x49], 0);   // "DBMI"
    img[4] = IDLE_VERSION;
    img[5] = m & 0xFF;
    img[6] = m >> 8;
    var x = 0xA5;                           // recordCheck() in include/idle_sleep.h
    for (var i = 4; i < 7; i++) x ^= img[i];
    img[7] = x;
    return img;
  }

  // "15 min", "30 min", "1 h": for the installer's version line
  function describe(minutes) {
    var m = accepted(minutes);
    return m % 60 === 0 ? (m / 60) + ' h' : m + ' min';
  }

  // Adds the image as one more part of every build of an installer manifest. The manifest is changed and returned.
  function addPart(manifest, imageUrl) {
    manifest.builds.forEach(function (b) { b.parts.push({ path: imageUrl, offset: IDLE_FLASH_OFFSET }); });
    return manifest;
  }

  // The installer manifest of a board that has nothing else of its own to write (display, detbmx-light): the plain
  // one (detbmx-display.json, detbmx-light.json) plus the image as one more part. `base` is the parsed manifest, `baseUrl`
  // where its files live, `imageUrl` the image. Nothing is changed in `base`.
  function buildManifest(base, baseUrl, imageUrl) {
    var m = JSON.parse(JSON.stringify(base));
    m.builds.forEach(function (b) {
      b.parts = b.parts.map(function (p) { return { path: new URL(p.path, baseUrl).toString(), offset: p.offset }; });
    });
    return addPart(m, imageUrl);
  }

  return {
    IDLE_FLASH_OFFSET: IDLE_FLASH_OFFSET, IDLE_SIZE: IDLE_SIZE, CHOICES: CHOICES, DEFAULT_MINUTES: DEFAULT_MINUTES,
    checkMinutes: checkMinutes, buildImage: buildImage, describe: describe, addPart: addPart, buildManifest: buildManifest
  };
});
