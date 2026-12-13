/*
 * The logic behind the timer set's console panels (docs/assets/console-ui.js): telling which board a line
 * comes from, which lines need a plain-words hint, and keeping the log that can be saved.
 * No DOM in here, so Node can test it (tools/web_tests/console_core.test.mjs, which also checks that every
 * hint looks for words the firmware really prints).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else (root.DetBMX = root.DetBMX || {}).Console = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var KINDS = {
    display: /^(DETBMX timer=|Display MAC|button: |display battery |ESP-NOW ready|new checkpoint |no checkpoint heard|checkpoint \d|START by|FINISH by|reset -> ready|mode \d)/,
    checkpoint: /^(status battery=|TRIGGER seq=|Baseline = |Calibrating |Settings|Sensor OK|Sensor lost|VL53L0X not found|Registered to timer|Not registered|path clear|Triggers below|READY|NOT READY|not ready|Hold the board|timer does not answer)/
  };

  // `text` is what the program prints (a part of the line); `key` is the words shown for it (i18n.js).
  var HINTS = [
    { kind: 'display', key: 'hButton', text: 'button: already pressed' },
    { kind: 'display', key: 'hStart', text: 'START by checkpoint' },
    { kind: 'display', key: 'hFinish', text: 'FINISH by checkpoint' },
    { kind: 'display', key: 'hOffline', text: 'NOT READY, offline' },
    { kind: 'display', key: 'hRange', text: 'board not in place' },
    { kind: 'display', key: 'hFault', text: 'distance sensor not available' },
    { kind: 'display', key: 'hVersion', text: 'Install all three boards again' },
    { kind: 'display', key: 'hRadio', text: 'ESP-NOW init failed' },
    { kind: 'checkpoint', key: 'hNoAnswer', text: 'timer does not answer' },
    { kind: 'checkpoint', key: 'hNoSensor', text: 'SENSOR UNAVAILABLE' },
    { kind: 'checkpoint', key: 'hNoSensor', text: 'VL53L0X not found' },
    { kind: 'checkpoint', key: 'hSensorLost', text: 'Sensor lost' },
    { kind: 'checkpoint', key: 'hTrigger', text: 'TRIGGER seq=' },
    { kind: 'checkpoint', key: 'hNotReady', text: 'NOT READY: ' },      // before 'READY: ', which it contains
    { kind: 'checkpoint', key: 'hReady', text: 'READY: normal distance' },
    { kind: 'checkpoint', key: 'hRefused', text: 'Not accepted' },
    { kind: 'checkpoint', key: 'hNotRegistered', text: 'Not registered to a timer' },
    { kind: 'checkpoint', key: 'hRadio', text: 'ESP-NOW init failed' }
  ];

  function pad(n, width) { return ('000' + n).slice(-width); }
  function stamp(d) {
    return pad(d.getHours(), 2) + ':' + pad(d.getMinutes(), 2) + ':' + pad(d.getSeconds(), 2) + '.' + pad(d.getMilliseconds(), 3);
  }
  function fileName(name, d) {
    return 'detbmx-' + name + '-' + d.getFullYear() + '-' + pad(d.getMonth() + 1, 2) + '-' + pad(d.getDate(), 2) + '-' +
      pad(d.getHours(), 2) + pad(d.getMinutes(), 2) + pad(d.getSeconds(), 2) + '.txt';
  }

  // 'display', 'checkpoint', or null when the line does not say
  function kindOf(line) {
    for (var kind in KINDS) if (KINDS[kind].test(line)) return kind;
    return null;
  }

  // The lines that come every second or two and report nothing wrong: the panel can hide them.
  function isRoutine(line) {
    return /^DETBMX timer=/.test(line) || (/^status battery=/.test(line) && line.indexOf('SENSOR UNAVAILABLE') < 0);
  }

  function hintFor(kind, line) {
    for (var i = 0; i < HINTS.length; i++) {
      if (HINTS[i].kind === kind && line.indexOf(HINTS[i].text) >= 0) return HINTS[i].key;
    }
    return null;
  }

  function Log(max) { this.max = max; this.lines = []; }
  Log.prototype.add = function (date, line) {
    var entry = stamp(date) + '  ' + line;
    this.lines.push(entry);
    if (this.lines.length > this.max) this.lines.shift();
    return entry;
  };
  Log.prototype.clear = function () { this.lines = []; };
  Log.prototype.text = function () { return this.lines.length ? this.lines.join('\n') + '\n' : ''; };

  return { HINTS: HINTS, stamp: stamp, fileName: fileName, kindOf: kindOf, isRoutine: isRoutine, hintFor: hintFor, Log: Log };
});
