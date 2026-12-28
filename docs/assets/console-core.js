/*
 * The logic behind the console panels of both sets (docs/assets/console-ui.js): telling which board a line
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
    display: /^(detbmx-display=|detbmx-display MAC|detbmx-display auto sleep|detbmx-display battery |DETBMX timer=|Display MAC|Display auto sleep|display battery |button: |ESP-NOW ready|new (?:detbmx-)?checkpoint |no (?:detbmx-)?checkpoint heard|(?:detbmx-)?checkpoint \d|START by|FINISH by|crossing ignored|reset -> ready|mode \d)/,
    checkpoint: /^(status battery=|(?:detbmx-checkpoint|Checkpoint) auto sleep|TRIGGER seq=|Baseline = |Calibrating |Settings|Sensor OK|Sensor lost|VL53L0X not found|Registered to (?:detbmx-display|timer)|Not registered|path clear|Triggers below|READY|NOT READY|not ready|Hold the board|(?:detbmx-display|timer) does not answer)/,
    light: /^(\[BOOT\] (?:detbmx-light|light indicator)|\[BOOT\] on its (?:detbmx-gate|gate controller)|\[LIGHT\] go$|\[LIGHT\] (?:detbmx-gate|controller): |\[LIGHT\] battery check$|\[LIGHT\] auto sleep)/,
    controller: /^(\[BOOT\] (?:detbmx-gate|gate controller)|\[BOOT\] audio|\[(PAIR|INPUT|VOLUME|RUN|ROLE|BUS|PEDAL|AUDIO|SLEEP)\] |\[ESP-NOW\] (?:detbmx-light|light indicator|go |no (?:detbmx-)?light)|\[LIGHT\] battery check( requested|:))/
  };

  // `text` is what the program prints (a part of the line); `key` is the words shown for it (i18n.js).
  // `printed` is what the program's source holds, where it puts the line together.
  var HINTS = [
    { kind: 'display', key: 'hButton', text: 'button: already pressed' },
    { kind: 'display', key: 'hStart', text: 'START by detbmx-checkpoint' },
    { kind: 'display', key: 'hFinish', text: 'FINISH by detbmx-checkpoint' },
    { kind: 'display', key: 'hOffline', text: 'NOT READY, offline' },
    { kind: 'display', key: 'hRange', text: 'board not in place' },
    { kind: 'display', key: 'hFault', text: 'distance sensor not available' },
    { kind: 'display', key: 'hVersion', text: 'Install all three boards again' },
    { kind: 'display', key: 'hRadio', text: 'ESP-NOW init failed' },
    { kind: 'display', key: 'hSleep', text: 'detbmx-display auto sleep: nothing happened' },
    { kind: 'checkpoint', key: 'hSleep', text: 'detbmx-checkpoint auto sleep: nothing happened' },
    { kind: 'controller', key: 'hgSleep', text: '[SLEEP] nothing happened' },
    { kind: 'light', key: 'hSleep', text: '[LIGHT] auto sleep: nothing heard' },
    { kind: 'checkpoint', key: 'hNoAnswer', text: 'detbmx-display does not answer' },
    { kind: 'checkpoint', key: 'hNoSensor', text: 'SENSOR UNAVAILABLE' },
    { kind: 'checkpoint', key: 'hNoSensor', text: 'VL53L0X not found' },
    { kind: 'checkpoint', key: 'hSensorLost', text: 'Sensor lost' },
    { kind: 'checkpoint', key: 'hTrigger', text: 'TRIGGER seq=' },
    { kind: 'checkpoint', key: 'hNotReady', text: 'NOT READY: ' },      // before 'READY: ', which it contains
    { kind: 'checkpoint', key: 'hReady', text: 'READY: normal distance' },
    { kind: 'checkpoint', key: 'hRefused', text: 'Not accepted' },
    { kind: 'checkpoint', key: 'hNotRegistered', text: 'Not registered to a detbmx-display' },
    { kind: 'checkpoint', key: 'hRadio', text: 'ESP-NOW init failed' },
    { kind: 'controller', key: 'hgHears', text: 'detbmx-light connected', printed: '"connected" : "not answering"' },
    { kind: 'controller', key: 'hgSilent', text: 'detbmx-light not answering', printed: '"connected" : "not answering"' },
    { kind: 'controller', key: 'hgNoAddress', text: '[PAIR] no detbmx-light yet', printed: '[PAIR] no %s yet' },
    { kind: 'controller', key: 'hgNoAddress', text: 'no detbmx-light paired, go not sent' },
    { kind: 'controller', key: 'hgGoFailed', text: 'go FAILED', printed: '[ESP-NOW] go %s' },
    { kind: 'controller', key: 'hgAudio', text: 'audio unavailable' },
    { kind: 'controller', key: 'hRadio', text: 'ESP-NOW] init failed' },
    { kind: 'light', key: 'hgGo', text: '[LIGHT] go' },
    { kind: 'light', key: 'hgHeard', text: '[LIGHT] detbmx-gate: ' },
    { kind: 'light', key: 'hRadio', text: 'ESP-NOW] init failed' }
  ];

  function pad(n, width) { return ('000' + n).slice(-width); }
  function stamp(d) {
    return pad(d.getHours(), 2) + ':' + pad(d.getMinutes(), 2) + ':' + pad(d.getSeconds(), 2) + '.' + pad(d.getMilliseconds(), 3);
  }
  function fileName(name, d) {
    return 'detbmx-' + name + '-' + d.getFullYear() + '-' + pad(d.getMonth() + 1, 2) + '-' + pad(d.getDate(), 2) + '-' +
      pad(d.getHours(), 2) + pad(d.getMinutes(), 2) + pad(d.getSeconds(), 2) + '.txt';
  }

  // 'display', 'checkpoint', 'light', 'controller', or null when the line does not say
  function kindOf(line) {
    for (var kind in KINDS) if (KINDS[kind].test(line)) return kind;
    return null;
  }

  // The lines that come again and again and report nothing wrong: the panel can hide them.
  function isRoutine(line) {
    return /^(detbmx-display=|DETBMX timer=|\[BOOT\] (?:detbmx-light|light indicator), MAC |\[BATTERY\] [\d.]+ V$)/.test(line) ||
      (/^status battery=/.test(line) && line.indexOf('SENSOR UNAVAILABLE') < 0);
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
