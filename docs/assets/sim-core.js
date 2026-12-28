/*
 * Race timer simulator core.
 *
 * A hand port of src/detbmx-display/main.cpp (state machine, status screens, rendering, segment
 * mapping) plus a small model of the two checkpoints. It runs on a virtual clock so the page
 * can fast-forward a 5 minute countdown. No DOM in here: it is also run under Node by a test.
 *
 * If you change the firmware, this file does not follow automatically.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RaceSimCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---- constants copied from the firmware ----
  var CFG = {
    COUNTDOWN_SECONDS: 300,
    MIN_RACE_MS: 200,
    RESTART_LOCKOUT_MS: 3000,   // after a finish, crossings this soon are the same rider: no new race
    LONG_PRESS_MS: 1500,
    LINK_TIMEOUT_MS: 3500,
    LOW_BATTERY_PCT: 15,
    LOW_BATTERY_CLEAR_PCT: 18,
    LOW_BATTERY_DOTS: false,
    NO_BATTERY_MV: 5000,
    DOT_BLINK_MS: 400,
    IDLE_MIN_MM: 300,           // checkpoint: default range the board may stand in
    IDLE_MAX_MM: 1800,
    RANGE_SLACK_MM: 50,         // checkpoint: RANGE_SLACK_MM
    READY_SLICES: 5,            // checkpoint: one value a second; ready when the last 5 agree ...
    STILL_MM: 50,               // ... within this
    MOVED_MM: 100,              // checkpoint: while ready, this far from "normal" ...
    MOVED_SLICES: 2,            // ... for this many seconds = the board was moved
    READY_INDICATOR: true,
    READY_BLINK_MS: 500,
    REVERSE_DIGITS: true,
    ROTATED_DIGITS_MASK: 0x04,
    STATUS_INTERVAL_MS: 1000,   // protocol.h
    SEND_REPEATS: 3,            // checkpoint
    REARM_MS: 500,              // checkpoint
    TRIGGER_PCT: 0,             // checkpoint: default setting. 0 = automatic (the margin below), else a crossing is closer than this share of "normal"
    AUTO_MARGIN_MIN_MM: 100,    // checkpoint, automatic: the margin below "normal" is at least this (triggerlimit.h) ...
    AUTO_MARGIN_MAX_PCT: 50,    // ... and at most this share of "normal". The simulated sensor does not jump, so it is always the smallest.
    SENSOR_FAULT_MS: 1500,      // checkpoint: no valid reading for this long = sensor unavailable
    SENSOR_RETRY_MS: 2000,      // checkpoint: how often a missing sensor is tried again
    LAMP_TEST_MS: 1500,         // display setup()
    CHECKPOINT_BOOT_MS: 1000    // checkpoint: sensor start-up and its first slice
  };
  var NUM_DIGITS = 4;
  var FONT = [0x3F, 0x06, 0x5B, 0x4F, 0x66, 0x6D, 0x7D, 0x07, 0x7F, 0x6F];
  var SEG = { P: 0x73, DP: 0x80, B: 0x7C, O: 0x5C, F: 0x71, U: 0x3E, MINUS: 0x40, E: 0x79, R: 0x50 };
  // logical segment (a b c d e f g dp) -> hardware bit, measured on the real display
  var HW_BIT = [6, 7, 0, 1, 2, 4, 3, 5];
  var PKT_TRIGGER = 1, PKT_STATUS = 2;
  var FLAG_SENSOR_FAULT = 0x01, FLAG_READY = 0x02;
  var SS_OFFLINE = 'offline', SS_FAULT = 'fault', SS_RANGE = 'range', SS_READY = 'ready';
  var MODE_STOPWATCH = 0, MODE_COUNTDOWN = 1, MODE_TEST = 2, MODE_COUNT = 3;
  var ST_READY = 0, ST_RUNNING = 1, ST_STOPPED = 2;
  var MODE_NAMES = ['Stopwatch', 'Countdown', 'Test'];
  var STATE_NAMES = ['READY', 'RUNNING', 'STOPPED'];

  // include/battery.h
  var BAT_V = [3300, 3600, 3700, 3750, 3800, 3850, 3900, 4000, 4100, 4200];
  var BAT_P = [0, 5, 12, 25, 40, 55, 63, 80, 90, 100];
  var BAT_CELLS = 3;                          // 3S pack: the curve is of one cell
  // include/triggerlimit.h: a reading closer than this is a crossing (the simulated sensor does not jump: smallest margin)
  function triggerLimit(normal) {
    if (CFG.TRIGGER_PCT) return normal * CFG.TRIGGER_PCT / 100;
    return normal - Math.min(CFG.AUTO_MARGIN_MIN_MM, normal * CFG.AUTO_MARGIN_MAX_PCT / 100);
  }

  function batteryPercentFromMv(packMv) {
    var mv = Math.floor(packMv / BAT_CELLS);
    var n = BAT_V.length;
    if (mv <= BAT_V[0]) return 0;
    if (mv >= BAT_V[n - 1]) return 100;
    for (var i = 1; i < n; i++) {
      if (mv <= BAT_V[i]) {
        return BAT_P[i - 1] + Math.floor((mv - BAT_V[i - 1]) * (BAT_P[i] - BAT_P[i - 1]) / (BAT_V[i] - BAT_V[i - 1]));
      }
    }
    return 100;
  }

  function rotate180(v) { return (v & 0xC0) | ((v & 0x07) << 3) | ((v >> 3) & 0x07); }

  function toHardware(idx, v) {
    if (CFG.ROTATED_DIGITS_MASK & (1 << idx)) v = rotate180(v);
    var out = 0;
    for (var s = 0; s < 8; s++) if (v & (1 << s)) out |= 1 << HW_BIT[s];
    return out;
  }

  function hex2(n) { n = n & 0xFF; return (n < 16 ? '0' : '') + n.toString(16).toUpperCase(); }

  function Sim(opts) {
    opts = opts || {};
    this.now = 0;
    this._q = [];
    this._id = 0;
    this.onLog = opts.onLog || function () {};
    this.lossPct = 0;                       // % of radio packets that never arrive
    this.ownMv = 11700;                      // battery of the display unit
    this.cps = [
      this._newCp('A', [0x24, 0x6F, 0x28, 0xB1, 0x3C, 0x9E], 12600),
      this._newCp('B', [0x24, 0x6F, 0x28, 0xA4, 0x71, 0x5C], 11400)
    ];
    this.pinLow = false;                    // physical button level
    this.reboot();
  }

  Sim.prototype._newCp = function (name, mac, mv) {
    return {
      name: name, mac: mac, on: false, gen: 0, seq: 0, mv: mv, lastTrig: -1e9,
      idleMm: 1750,          // distance the sensor sees while nobody crosses
      sensorWanted: true,    // physically connected
      sensorOk: true,        // what the checkpoint firmware currently believes
      sensorTok: 0,
      ready: false,          // the board has stood still in its range
      normal: 0,             // its distance, while ready
      recent: [],            // the latest one-second values
      moved: 0
    };
  };

  Sim.prototype.log = function (tag, msg) { this.onLog({ t: this.now, tag: tag, msg: msg }); };

  // ---------- scheduler (virtual time) ----------
  Sim.prototype.at = function (t, fn) {
    this._q.push({ t: t, id: ++this._id, fn: fn });
    this._q.sort(function (a, b) { return a.t - b.t || a.id - b.id; });
  };

  Sim.prototype.advanceTo = function (t) {
    t = Math.floor(t);                       // millis() is an integer
    while (this._q.length && this._q[0].t <= t) {
      var e = this._q.shift();
      if (e.t > this.now) this.now = e.t;
      this._handleButton();
      e.fn();
      this._handleButton();
    }
    if (t > this.now) this.now = t;
    this._loop();
  };

  // ---------- display firmware ----------
  Sim.prototype.reboot = function () {
    this.mode = MODE_STOPWATCH;
    this.state = ST_READY;
    this.startMs = 0;
    this.stopMs = 0;
    this.startSlot = -1;
    this.timeUp = false;
    this.bannerUntil = 0;
    this.sources = [];
    for (var i = 0; i < 4; i++) {
      this.sources.push({ used: false, mac: null, label: '', lastSeq: 0xFFFF, lastSeen: 0, mv: 0, pct: 0,
                          idleMm: 0, flags: 0 });
    }
    this._lastReadiness = [null, null];
    this.ownPct = 0;
    this.lowOwn = false;
    this.lowCp = [false, false];
    this._updateOwnBattery();
    this.lastBattery = this.now;
    this.btn = { down: false, longFired: false, downAt: 0, lastChange: -1e9 };
    this.frame = [0xFF, 0xFF, 0xFF, 0xFF];
    this.bootEnd = this.now + CFG.LAMP_TEST_MS;   // setup() blocks here, ESP-NOW starts after
    var self = this, token = this._boot = (this._boot || 0) + 1;
    this.log('display', 'Display firmware boot: lamp test');
    this.at(this.bootEnd, function () {
      if (self._boot !== token) return;           // rebooted again before this boot finished
      self.log('display', 'ESP-NOW ready');
      self.log('display', 'detbmx-display MAC: 7C:DF:A1:00:42:18');
      self._resetTimer();
    });
  };

  Sim.prototype._updateOwnBattery = function () {
    this.ownPct = batteryPercentFromMv(this.ownMv);
  };

  Sim.prototype._resetTimer = function () {
    this.state = ST_READY;
    this.timeUp = false;
    this.startSlot = -1;
    for (var i = 0; i < 4; i++) this.sources[i].lastSeq = 0xFFFF;
    this.log('display', 'reset -> ready');
  };

  Sim.prototype._nextMode = function () {
    this.mode = (this.mode + 1) % MODE_COUNT;
    this._resetTimer();
    this.bannerUntil = this.now + 1200;
    this.log('display', 'mode ' + (this.mode + 1));
  };

  Sim.prototype._sourceSlot = function (mac, label) {
    var i, s;
    for (i = 0; i < 4; i++) {
      s = this.sources[i];
      if (s.used && s.mac.join() === mac.join()) return i;
    }
    for (i = 0; i < 4; i++) {
      s = this.sources[i];
      if (!s.used) {
        s.used = true; s.mac = mac.slice(); s.label = label;
        s.lastSeq = 0xFFFF; s.lastSeen = 0;
        this.log('display', 'new detbmx-checkpoint ' + (i + 1) + ': ' + mac.map(hex2).join(':'));
        return i;
      }
    }
    return -1;
  };

  Sim.prototype.connected = function (slot) {
    var s = this.sources[slot];
    return s.used && this.now - s.lastSeen < CFG.LINK_TIMEOUT_MS;
  };

  // Why a checkpoint is (not) ready: 'offline' | 'fault' | 'range' (board not in place) | 'ready'
  Sim.prototype.sensorState = function (slot) {
    var s = this.sources[slot];
    if (!this.connected(slot)) return SS_OFFLINE;
    if (s.flags & FLAG_SENSOR_FAULT) return SS_FAULT;
    if (!(s.flags & FLAG_READY)) return SS_RANGE;
    return SS_READY;
  };

  Sim.prototype._handleEvent = function (e) {
    var s = this._sourceSlot(e.mac, e.label);
    if (s < 0) return;
    var src = this.sources[s];
    src.lastSeen = e.t;
    src.mv = e.mv;
    src.pct = e.pct;
    src.flags = e.flags;
    if (e.type === PKT_STATUS) src.idleMm = e.dist;   // heartbeat carries the idle distance
    if (e.type !== PKT_TRIGGER) return;
    if (src.lastSeq === e.seq) return;           // repeat of a trigger already handled
    src.lastSeq = e.seq;
    if (this.mode === MODE_TEST) return;
    var tail = hex2(e.mac[4]) + ':' + hex2(e.mac[5]);
    // After a finished race (or a countdown that ran out) the next crossing starts a new race by itself,
    // but not within RESTART_LOCKOUT_MS of the finish: that is the rider who just finished, still passing.
    var restart = this.state === ST_STOPPED;
    if (restart && e.t - this.stopMs <= CFG.RESTART_LOCKOUT_MS) {
      this.log('display', 'crossing ignored: ' + (e.t - this.stopMs) + ' ms after the finish, the same rider is still passing');
      return;
    }
    if (this.state === ST_READY || restart) {
      this.startSlot = s;
      this.startMs = e.t;
      this.timeUp = false;
      this.state = ST_RUNNING;
      this.log('display', 'START by detbmx-checkpoint ' + tail + (restart ? '  (the finished time is cleared)' : ''));
    } else if (this.state === ST_RUNNING && s !== this.startSlot && e.t - this.startMs > CFG.MIN_RACE_MS) {
      this.stopMs = e.t;
      this.state = ST_STOPPED;
      this.log('display', 'FINISH by detbmx-checkpoint ' + tail + '  time = ' + (this.stopMs - this.startMs) + ' ms');
    }
  };

  Sim.prototype._handleButton = function () {
    var now = this.now, b = this.btn, pressed = this.pinLow;
    if (pressed !== b.down && now - b.lastChange > 30) {   // debounce
      b.lastChange = now;
      b.down = pressed;
      if (b.down) { b.downAt = now; b.longFired = false; }
      else if (!b.longFired) this._resetTimer();           // short press
    }
    if (b.down && !b.longFired && now - b.downAt >= CFG.LONG_PRESS_MS) {
      b.longFired = true;
      this._nextMode();
    }
  };

  // ---------- rendering (renderMs / renderStatus / render) ----------
  function leading(tens) { return tens ? FONT[tens] : 0; }    // no zero in front of a time

  Sim.prototype._renderMs = function (f, ms, roundUp) {
    var s, hh, total, m;
    if (ms < 100000) {
      s = Math.floor(ms / 1000); hh = Math.floor((ms % 1000) / 10);
      f[0] = leading(Math.floor(s / 10));
      f[1] = FONT[s % 10] | SEG.DP;
      f[2] = FONT[Math.floor(hh / 10)];
      f[3] = FONT[hh % 10];
    } else {
      total = roundUp ? Math.floor((ms + 999) / 1000) : Math.floor(ms / 1000);
      if (total > 5999) total = 5999;
      m = Math.floor(total / 60); s = total % 60;
      f[0] = leading(Math.floor(m / 10));
      f[1] = FONT[m % 10] | SEG.DP;          // dp of digit 2 + dp of digit 3 = colon
      f[2] = FONT[Math.floor(s / 10)] | SEG.DP;
      f[3] = FONT[s % 10];
    }
  };

  Sim.prototype._renderReadyTime = function (f) {
    if (this.mode === MODE_COUNTDOWN) this._renderMs(f, CFG.COUNTDOWN_SECONDS * 1000, true);
    else this._renderMs(f, 0, false);
  };

  Sim.prototype._renderBattery = function (f, id, mv, pct) {
    var known = mv >= CFG.NO_BATTERY_MV;                        // 0 = not connected, or nothing to measure
    if (known && pct < CFG.LOW_BATTERY_PCT && Math.floor(this.now / 400) % 2 === 1) return;   // blink when low
    f[0] = SEG.B;
    f[1] = FONT[id] | SEG.DP;
    if (!known) {
      f[2] = SEG.MINUS | SEG.DP;
      f[3] = SEG.MINUS;
      return;
    }
    if (pct > 99) pct = 99;                                     // two places
    f[2] = leading(Math.floor(pct / 10)) | SEG.DP;
    f[3] = FONT[pct % 10];
  };

  // One letter for a checkpoint: o = ready, - = offline, E = sensor not available, r = out of range
  Sim.prototype._stateGlyph = function (slot) {
    switch (this.sensorState(slot)) {
      case SS_READY: return SEG.O;
      case SS_FAULT: return SEG.E;
      case SS_RANGE: return SEG.R;
      default: return SEG.MINUS;
    }
  };

  // Which status page is on screen now: 'link' | 'bat0' | 'bat1' | 'bat2' | 'ready'
  Sim.prototype._statusPage = function () {
    var pages = ['link', 'bat0', 'bat1', 'bat2', 'ready'], dur = [2000, 1500, 1500, 1500, 3000];
    var total = 0, i;
    for (i = 0; i < dur.length; i++) total += dur[i];
    var t = Math.floor(this.now % total);
    i = 0;
    while (t >= dur[i]) { t -= dur[i]; i++; }
    return pages[i];
  };

  Sim.prototype._renderStatus = function (f) {
    var page = this._statusPage();
    this.page = page;
    switch (page) {
      case 'link':
        f[0] = FONT[1];
        f[1] = this._stateGlyph(0);
        f[2] = FONT[2];
        f[3] = this._stateGlyph(1);
        break;
      case 'bat0': this._renderBattery(f, 0, this.ownMv, this.ownPct); break;
      case 'bat1': this._renderBattery(f, 1, this.connected(0) ? this.sources[0].mv : 0, this.sources[0].pct); break;
      case 'bat2': this._renderBattery(f, 2, this.connected(1) ? this.sources[1].mv : 0, this.sources[1].pct); break;
      default: this._renderReadyTime(f);
    }
  };

  // Blanks the half that belongs to a checkpoint that is not ready: digits 1-2 = cp 1, digits 3-4 = cp 2
  Sim.prototype._applyNotReadyBlink = function (f) {
    if (!CFG.READY_INDICATOR) return;
    if (Math.floor(this.now / CFG.READY_BLINK_MS) % 2 === 0) return;   // digits visible phase
    if (this.sensorState(0) !== SS_READY) f[0] = f[1] = 0;
    if (this.sensorState(1) !== SS_READY) f[2] = f[3] = 0;
  };

  // Log every change of a checkpoint's readiness (display firmware logReadiness())
  Sim.prototype._logReadiness = function () {
    for (var i = 0; i < 2; i++) {
      var st = this.sensorState(i);
      if (st === this._lastReadiness[i]) continue;
      this._lastReadiness[i] = st;
      var n = 'checkpoint ' + (i + 1) + ': ', idle = this.sources[i].idleMm;
      if (st === SS_READY) this.log('display', n + 'ready (idle ' + idle + ' mm)');
      else if (st === SS_RANGE) this.log('display', n + 'NOT READY, board not in place: idle ' + idle + ' mm (wanted ' + CFG.IDLE_MIN_MM + '-' + CFG.IDLE_MAX_MM + ' mm, still for 5 s)');
      else if (st === SS_FAULT) this.log('display', n + 'NOT READY, distance sensor not available');
      else this.log('display', n + 'NOT READY, offline');
    }
  };

  // ---------- low-battery dots ----------
  // dot 1 = checkpoint 1, dot 2 = checkpoint 2, dot 4 = this display. Dot 3 is never used.
  function lowFlag(flag, valid, pct) {
    if (!valid) return false;
    if (pct < CFG.LOW_BATTERY_PCT) return true;
    if (pct >= CFG.LOW_BATTERY_CLEAR_PCT) return false;
    return flag;
  }

  Sim.prototype._updateLowFlags = function () {
    this.lowOwn = lowFlag(this.lowOwn, true, this.ownPct);
    for (var i = 0; i < 2; i++) this.lowCp[i] = lowFlag(this.lowCp[i], this.connected(i), this.sources[i].pct);
  };

  Sim.prototype._applyLowDots = function () {
    if (!CFG.LOW_BATTERY_DOTS) return;
    var on = Math.floor(this.now / CFG.DOT_BLINK_MS) % 2 === 0, f = this.frame;
    function setDot(d, v) { if (v) f[d] |= SEG.DP; else f[d] &= ~SEG.DP; }
    if (this.lowCp[0]) setDot(0, on);
    if (this.lowCp[1]) setDot(1, on);
    if (this.lowOwn) setDot(3, on);
  };

  Sim.prototype._render = function () {
    this._renderBody();
    if (this.page !== 'lamp') this._applyLowDots();   // the lamp test is drawn by setup(), not render()
  };

  Sim.prototype._renderBody = function () {
    var now = this.now, f = [0, 0, 0, 0], d;
    this.page = '';
    if (now < this.bootEnd) { this.frame = [0xFF, 0xFF, 0xFF, 0xFF]; this.page = 'lamp'; return; }
    if (now < this.bannerUntil) {
      f[2] = SEG.P;
      f[3] = FONT[this.mode + 1];
      this.page = 'banner';
      this.frame = f; return;
    }
    if (this.mode === MODE_TEST) {
      var n = Math.floor(now / 1000) % 10;
      for (d = 0; d < NUM_DIGITS; d++) f[d] = FONT[n];
      this.page = 'test';
      this.frame = f; return;
    }
    if (this.state === ST_READY) {
      this._renderStatus(f);
      this._applyNotReadyBlink(f);
      this.frame = f; return;
    }
    var elapsed = 0;
    if (this.state === ST_RUNNING) elapsed = now - this.startMs;
    else if (this.state === ST_STOPPED) elapsed = this.stopMs - this.startMs;
    this.page = 'time';
    if (this.mode === MODE_STOPWATCH) {
      this._renderMs(f, elapsed, false);
    } else {
      var total = CFG.COUNTDOWN_SECONDS * 1000;
      if (this.state === ST_RUNNING && elapsed >= total) {   // time is up
        this.stopMs = this.startMs + total;
        this.state = ST_STOPPED;
        this.timeUp = true;
        elapsed = total;
      }
      var remaining = elapsed >= total ? 0 : total - elapsed;
      if (this.timeUp && Math.floor(now / 500) % 2 === 1) { this.frame = f; return; }   // blink
      this._renderMs(f, remaining, true);
    }
    this.frame = f;
  };

  Sim.prototype._loop = function () {
    this._handleButton();
    if (this.now - this.lastBattery >= 2000) {
      this.lastBattery = this.now;
      this._updateOwnBattery();
    }
    this._updateLowFlags();
    if (this.now >= this.bootEnd) this._logReadiness();    // loop() only runs after setup()
    this._render();
  };

  // ---------- radio + checkpoints ----------
  Sim.prototype._deliver = function (cp, type, seq, dist) {
    if (this.now < this.bootEnd) return;                       // ESP-NOW not started yet
    if (Math.random() * 100 < this.lossPct) return;            // lost in the air
    this._handleEvent({
      mac: cp.mac, label: cp.name, type: type, seq: seq, t: this.now,
      mv: cp.mv, pct: batteryPercentFromMv(cp.mv),
      dist: type === PKT_STATUS ? (cp.sensorOk ? cp.idleMm : 0) : dist,
      flags: (cp.sensorOk ? 0 : FLAG_SENSOR_FAULT) | (cp.ready ? FLAG_READY : 0)
    });
  };

  // Checkpoint firmware endSlice(): once a second, is a board standing still where it may?
  Sim.prototype._slice = function (cp) {
    if (!cp.sensorOk) { this._startOver(cp); return; }
    var seen = cp.idleMm > 0 && cp.idleMm < 8000, value = cp.idleMm;
    if (cp.ready) {
      if (seen && Math.abs(value - cp.normal) <= CFG.MOVED_MM) { cp.moved = 0; cp.normal += (value - cp.normal) * 0.2; }
      else if (++cp.moved >= CFG.MOVED_SLICES) {
        var was = Math.round(cp.normal);
        this._startOver(cp);
        this.log('cp' + cp.name, seen ? 'NOT READY: the board moved, from ' + was + ' to ' + value + ' mm' : 'NOT READY: no board seen');
      }
      return;
    }
    if (!seen) { cp.recent = []; return; }
    cp.recent.push(value);
    if (cp.recent.length > CFG.READY_SLICES) cp.recent.shift();
    if (cp.recent.length < CFG.READY_SLICES) return;
    var average = cp.recent.reduce(function (a, b) { return a + b; }, 0) / CFG.READY_SLICES;
    if (cp.recent.some(function (v) { return Math.abs(v - average) > CFG.STILL_MM; })) return;
    if (average + CFG.RANGE_SLACK_MM < CFG.IDLE_MIN_MM || average > CFG.IDLE_MAX_MM + CFG.RANGE_SLACK_MM) return;
    cp.ready = true;
    cp.normal = average;
    cp.moved = 0;
    this.log('cp' + cp.name, 'READY: normal distance ' + Math.round(average) + ' mm, triggers below ' + Math.round(triggerLimit(average)) + ' mm' +
      (CFG.TRIGGER_PCT ? '' : ' (automatic: readings jump about 0 mm, margin ' + Math.round(average - triggerLimit(average)) + ' mm)'));
  };

  Sim.prototype._startOver = function (cp) {
    cp.ready = false;
    cp.recent = [];
    cp.moved = 0;
  };

  Sim.prototype.setCpPower = function (i, on) {
    var cp = this.cps[i], self = this;
    if (cp.on === on) return;
    cp.on = on;
    cp.gen++;
    this._startOver(cp);
    if (!on) return;
    cp.sensorOk = cp.sensorWanted;     // setup() tries to start the sensor once
    var gen = cp.gen;
    function beat() {
      if (!cp.on || cp.gen !== gen) return;
      self._slice(cp);
      self._deliver(cp, PKT_STATUS, 0);
      self.at(self.now + CFG.STATUS_INTERVAL_MS, beat);
    }
    this.at(this.now + CFG.CHECKPOINT_BOOT_MS, beat);
  };

  // Checkpoint model: the distance the sensor sees while nobody crosses (mm). Reported at the next heartbeat.
  Sim.prototype.setIdleMm = function (i, mm) { this.cps[i].idleMm = mm; };

  // The 3D model: a board or a checkpoint was dragged somewhere else. The firmware notices that
  // within MOVED_SLICES seconds; a drag is a jump, so say it at once (or it would look like a rider).
  Sim.prototype.carried = function (i, mm) {
    var cp = this.cps[i];
    if (!cp.ready || Math.abs(mm - cp.normal) <= CFG.MOVED_MM) return;
    var was = Math.round(cp.normal);
    this._startOver(cp);
    this.log('cp' + cp.name, 'NOT READY: the board moved, from ' + was + ' to ' + mm + ' mm');
  };

  // Plug / unplug the distance sensor. The checkpoint firmware notices after SENSOR_FAULT_MS and
  // finds a plugged-in sensor again at its next retry (SENSOR_RETRY_MS) plus its start-up (about 1 s).
  Sim.prototype.setSensor = function (i, ok) {
    var cp = this.cps[i], self = this;
    if (cp.sensorWanted === ok) return;
    cp.sensorWanted = ok;
    var tok = ++cp.sensorTok;
    this.log('cp' + cp.name, ok ? 'sensor plugged in' : 'sensor unplugged');
    this.at(this.now + (ok ? CFG.SENSOR_RETRY_MS + CFG.CHECKPOINT_BOOT_MS : CFG.SENSOR_FAULT_MS), function () {
      if (cp.sensorTok !== tok) return;
      cp.sensorOk = ok;
      self._startOver(cp);
      if (cp.on) self.log('cp' + cp.name, ok ? 'Sensor OK' : 'Sensor lost');
    });
  };

  Sim.prototype.cross = function (i) {
    var cp = this.cps[i], self = this;
    if (!cp.on) return false;
    if (!cp.sensorWanted || !cp.sensorOk) return false;     // no sensor, nothing is detected
    if (!cp.ready) return false;                            // no board in place: there is no "normal" to compare with
    if (this.now - cp.lastTrig < CFG.REARM_MS) return false;
    cp.lastTrig = this.now;
    var seq = ++cp.seq;
    var normal = Math.round(cp.normal);
    var dist = Math.max(100, Math.round(normal * (0.35 + Math.random() * 0.25)));
    this.log('cp' + cp.name, 'TRIGGER seq=' + seq + ' distance=' + dist + ' baseline=' + normal +
      ' limit=' + Math.round(triggerLimit(normal)));
    for (var k = 0; k < CFG.SEND_REPEATS; k++) {
      this.at(this.now + 3 * k, function () { self._deliver(cp, PKT_TRIGGER, seq, dist); });
    }
    return true;
  };

  // Serial commands 'r' and 'm' on the real display
  Sim.prototype.serialReset = function () { this._resetTimer(); };
  Sim.prototype.serialNextMode = function () { this._nextMode(); };

  // ---------- button ----------
  Sim.prototype.pressButton = function () {
    if (this.pinLow) return;
    this.pinLow = true;
    this._handleButton();
  };
  Sim.prototype.releaseButton = function () {
    if (!this.pinLow) return;
    this.pinLow = false;
    this._handleButton();
  };
  Sim.prototype.shortPress = function () {
    var self = this;
    this.pressButton();
    this.at(this.now + 120, function () { self.releaseButton(); });
  };
  Sim.prototype.longPress = function () {
    var self = this;
    this.pressButton();
    this.at(this.now + CFG.LONG_PRESS_MS + 200, function () { self.releaseButton(); });
  };

  // ---------- what the shift registers receive ----------
  Sim.prototype.hardwareBytes = function () {
    var out = [];
    for (var i = 0; i < NUM_DIGITS; i++) {
      var idx = CFG.REVERSE_DIGITS ? i : (NUM_DIGITS - 1 - i);
      out.push(toHardware(idx, this.frame[idx]));
    }
    return out;
  };

  Sim.prototype.elapsedMs = function () {
    if (this.state === ST_RUNNING) return this.now - this.startMs;
    if (this.state === ST_STOPPED) return this.stopMs - this.startMs;
    return 0;
  };

  return {
    Sim: Sim, CFG: CFG, FONT: FONT, SEG: SEG, HW_BIT: HW_BIT,
    SS_OFFLINE: SS_OFFLINE, SS_FAULT: SS_FAULT, SS_RANGE: SS_RANGE, SS_READY: SS_READY,
    MODE_NAMES: MODE_NAMES, STATE_NAMES: STATE_NAMES,
    MODE_STOPWATCH: MODE_STOPWATCH, MODE_COUNTDOWN: MODE_COUNTDOWN, MODE_TEST: MODE_TEST,
    ST_READY: ST_READY, ST_RUNNING: ST_RUNNING, ST_STOPPED: ST_STOPPED,
    batteryPercentFromMv: batteryPercentFromMv, triggerLimit: triggerLimit, toHardware: toHardware, rotate180: rotate180, hex2: hex2
  };
});
