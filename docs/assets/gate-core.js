/*
 * Gate controller set simulator core.
 *
 * A hand port of what the two gate controllers (src/gate_controller/main.cpp, lib/gate_protocol) and the two light
 * indicators (src/light_indicator) do, plus a small model of the world around them: the RS-485 cable between the
 * gates, the radio link from each gate to its light, the pedals, the magnets and the speakers. It runs on a virtual
 * clock in whole milliseconds, like the chips do, and has no DOM: the page uses it, and so does a test under Node
 * (tools/gate-test.js), which also compares it with the real C++ headers.
 *
 * If you change the firmware, this file does not follow automatically.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GateSimCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---- numbers copied from src/gate_controller/config.h, lib/gate_protocol and src/light_indicator/config.h ----
  var CFG = {
    GATE_DROP_MS: 4000,        // the magnet stays released this long after "go"
    FOOT_HOLD_MS: 500,         // the pedal must stay down this long to start a run
    PRESENCE_MS: 1000,         // each gate says "I am here" this often
    PEER_TIMEOUT_MS: 3500,     // the other gate is shown as missing after this much silence
    PEER_GRACE_MS: 5000,       // after power-up "not heard yet" is purple, not yellow
    BUS_BUSY_MS: 3,            // wait this long after any byte before sending
    MAX_DEFER_MS: 50,          // ...but never wait longer than this
    START_JITTER_MS: 4,        // random pause before the first START
    LIGHT_PING_MS: 1000,       // how often the light link is checked
    LIGHT_TIMEOUT_MS: 3500,    // the light is shown as missing after this long unanswered
    PING_GUARD_MS: 200,        // no ping this close before "go"
    VOLUME_MAX: 10,
    VOLUME_DEFAULT: 7,
    BAT_GOOD_V: 11.4, BAT_MEDIUM_V: 10.8, BAT_LOW_V: 10.2, BAT_HYSTERESIS_V: 0.15, BAT_PRESENT_V: 5.0,
    // gate_protocol.h
    RANDOM_DELAY_MIN_MS: 2000, RANDOM_DELAY_MAX_MS: 6000,
    RESEND_MS: 80, MAX_SENDS: 8, DUPLICATE_MS: 30000,
    // the clips in data/ (data/ready.wav is 5.539 s, data/go.wav 3.044 s) and the silence that flushes the audio buffer
    READY_CLIP_MS: 5540, GO_CLIP_MS: 3044, AUDIO_FLUSH_MS: 90,
    // about 25 bytes at 115200 baud, rounded up; the radio takes a few milliseconds to confirm
    WIRE_MS: 3, RADIO_MS: 4,
    // boot: three LED colours of 300 ms each, then the rest of setup()
    SELF_TEST_STEP_MS: 300, SETUP_REST_MS: 60,
    // light indicator
    LIGHT_STEP_MS: 100, LIGHT_HOLD_MS: 5000, LIGHT_BOOT_MS: 400, RING_TEST_STEP_MS: 300,
    // battery view on the rings (lib/gate_protocol/light_view.h, src/light_indicator/config.h)
    RING_LEDS: 12, CONTROLLER_RING: 3, OWN_RING: 2,
    CHECK_MS: 5000, CONTROLLER_STALE_MS: 3500, LOW_FLASH_PERIOD_MS: 2000, LOW_FLASH_ON_MS: 250, CRITICAL_BLINK_MS: 250, UNKNOWN_LEDS: 3,
    BAT_EMPTY_MV: 10200, BAT_FULL_MV: 12600, LIGHT_BAT_SAMPLE_MS: 250,
    CHECK_HOLD_MS: 1000        // both volume buttons held this long on a controller: the light shows the batteries
  };

  // ---- messages (lib/gate_protocol/gate_protocol.h) ----
  function hex8(n) { var s = (n >>> 0).toString(16); return '00000000'.slice(s.length) + s; }
  var Proto = {
    LIGHT_GO: 'bmx_light,1,',
    LIGHT_PING: 'bmx_light,0,',
    LIGHT_CHECK: 'bmx_light,2,',
    formatLightStatus: function (deciVolts, level) { return 'bmx_light,0,' + Math.min(999, deciVolts) + ',' + (level > 4 ? 0 : level) + ','; },
    // a packet from the controller, as the light reads it: {kind:'Go'|'Ping'|'Check', deciVolts, level} or null
    parseLight: function (text) {
      text = String(text);
      var nul = text.indexOf('\0');
      if (nul >= 0) text = text.slice(0, nul);
      if (text.length < 12 || text.slice(0, 10) !== 'bmx_light,' || text.charAt(11) !== ',') return null;
      var rest = text.slice(12), k = text.charAt(10);
      if (k === '1') return { kind: 'Go', deciVolts: 0, level: 0 };
      if (k === '2') return { kind: 'Check', deciVolts: 0, level: 0 };
      if (k !== '0') return null;
      if (rest === '') return { kind: 'Ping', deciVolts: 0, level: 0 };
      var m = /^(\d+),(\d+),$/.exec(rest);
      if (!m || Number(m[1]) > 999 || Number(m[2]) > 4) return null;
      return { kind: 'Ping', deciVolts: Number(m[1]), level: Number(m[2]) };
    },
    isLightGo: function (text) { return String(text).slice(0, Proto.LIGHT_GO.length) === Proto.LIGHT_GO; },
    formatPresence: function (id) { return 'bmx,' + hex8(id) + ',P,'; },
    formatStart: function (id, delayMs, nonce) { return 'bmx,' + hex8(id) + ',S,' + delayMs + ',' + nonce + ','; },
    formatAck: function (id, nonce) { return 'bmx,' + hex8(id) + ',A,' + nonce + ','; },
    // returns {kind:'Presence'|'Start'|'Ack', from, delayMs, nonce} or null
    parseBus: function (line) {
      if (line.slice(0, 4) !== 'bmx,') return null;
      var m = /^([0-9a-fA-F]{8}),(.),/.exec(line.slice(4));
      if (!m) return null;
      var from = parseInt(m[1], 16) >>> 0, kind = m[2], p = 4 + 8 + 3, rest = line.slice(p);
      function number(max) {          // digits followed by a comma, no sign, no overflow
        var d = /^(\d+),/.exec(rest);
        if (!d) return null;
        var v = Number(d[1]);
        if (!(v <= max)) return null;
        rest = rest.slice(d[0].length);
        return v;
      }
      if (kind === 'P') return rest === '' ? { kind: 'Presence', from: from, delayMs: 0, nonce: 0 } : null;
      if (kind === 'S') {
        var delay = number(CFG.RANDOM_DELAY_MAX_MS);
        if (delay === null || delay < CFG.RANDOM_DELAY_MIN_MS) return null;
        var nonce = number(65535);
        if (nonce === null || rest !== '') return null;
        return { kind: 'Start', from: from, delayMs: delay, nonce: nonce };
      }
      if (kind === 'A') {
        var n = number(65535);
        if (n === null || rest !== '') return null;
        return { kind: 'Ack', from: from, delayMs: 0, nonce: n };
      }
      return null;
    }
  };

  // ---- who runs the start (lib/gate_protocol/start_coordinator.h) ----
  var ROLE_NONE = 0, ROLE_MASTER = 1, ROLE_SLAVE = 2;
  function StartCoordinator(selfId) {
    this.self = (selfId || 0) >>> 0;
    this.role = ROLE_NONE; this.nonce = 0; this.delayMs = 0; this.acked = false; this.sends = 0; this.lastSendMs = 0;
    this.remembered = false; this.lastFrom = 0; this.lastNonce = 0; this.lastMs = 0;
  }
  StartCoordinator.prototype.beginAsMaster = function (nonce, delayMs, now) {
    if (this.role !== ROLE_NONE) return false;
    this.role = ROLE_MASTER; this.nonce = nonce & 0xFFFF; this.delayMs = delayMs; this.acked = false; this.sends = 0;
    this.lastSendMs = (now - CFG.RESEND_MS) >>> 0;       // the first send is due at once
    return true;
  };
  // returns {beginRun, delayMs, sendAck, ackNonce}
  StartCoordinator.prototype.onStart = function (from, nonce, delayMs, canYield, now) {
    var d = { beginRun: false, delayMs: 0, sendAck: false, ackNonce: 0 };
    from = from >>> 0;
    if (from === this.self) return d;
    var repeat = this.remembered && from === this.lastFrom && nonce === this.lastNonce && ((now - this.lastMs) >>> 0) < CFG.DUPLICATE_MS;
    if (repeat) { d.sendAck = true; d.ackNonce = nonce; return d; }        // our acknowledgement may have been lost
    var accept = this.role === ROLE_NONE || (this.role === ROLE_MASTER && canYield && from < this.self);
    if (!accept) return d;
    this.role = ROLE_SLAVE; this.remembered = true; this.lastFrom = from; this.lastNonce = nonce; this.lastMs = now;
    d.beginRun = true; d.delayMs = delayMs; d.sendAck = true; d.ackNonce = nonce;
    return d;
  };
  StartCoordinator.prototype.onAck = function (from, nonce) {
    if (this.role === ROLE_MASTER && (from >>> 0) !== this.self && nonce === this.nonce) this.acked = true;
  };
  StartCoordinator.prototype.shouldResend = function (now) {
    if (this.role !== ROLE_MASTER || this.acked || this.sends >= CFG.MAX_SENDS) return false;
    if (((now - this.lastSendMs) >>> 0) < CFG.RESEND_MS) return false;
    this.lastSendMs = now >>> 0;
    this.sends++;
    return true;
  };
  StartCoordinator.prototype.finish = function () { this.role = ROLE_NONE; };

  // ---- battery (lib/device_status/battery_level.h, battery_monitor.cpp) ----
  var BAT_UNKNOWN = 0, BAT_CRITICAL = 1, BAT_LOW = 2, BAT_MEDIUM = 3, BAT_GOOD = 4;
  function classifyBattery(v) {
    if (v < CFG.BAT_PRESENT_V) return BAT_UNKNOWN;
    if (v >= CFG.BAT_GOOD_V) return BAT_GOOD;
    if (v >= CFG.BAT_MEDIUM_V) return BAT_MEDIUM;
    if (v >= CFG.BAT_LOW_V) return BAT_LOW;
    return BAT_CRITICAL;
  }
  function nextBatteryLevel(current, v) {
    var plain = classifyBattery(v);
    if (current === BAT_UNKNOWN || plain < current) return plain;
    var withMargin = classifyBattery(v - CFG.BAT_HYSTERESIS_V);
    return withMargin > current ? withMargin : current;
  }

  // ---- LED colours (indicator_leds.h, status_led.cpp) ----
  var BLINK_MS = 250;
  function blinkOn(ms) { return Math.floor(ms / BLINK_MS) % 2 === 0; }
  function batteryColor(level, on) {
    switch (level) {
      case BAT_GOOD: return 'green';
      case BAT_MEDIUM: return 'yellow';
      case BAT_LOW: return 'red';
      case BAT_CRITICAL: return on ? 'red' : 'off';
      default: return 'purple';
    }
  }
  var LINK_UNKNOWN = 0, LINK_CONNECTED = 1, LINK_LOST = 2;
  function linkColor(link) { return link === LINK_CONNECTED ? 'green' : link === LINK_LOST ? 'red' : 'purple'; }
  // gate states
  var GS_AUDIO_FAULT = 'audioFault', GS_MASTER = 'master', GS_SLAVE = 'slave', GS_READY = 'ready', GS_ALONE = 'readyAlone', GS_WAITING = 'waiting';
  function gateColor(state, on) {
    switch (state) {
      case GS_AUDIO_FAULT: return on ? 'red' : 'off';
      case GS_MASTER: return 'white';
      case GS_SLAVE: return 'blue';
      case GS_READY: return 'green';
      case GS_ALONE: return 'yellow';
      default: return 'purple';
    }
  }

  // ---- what the rings show besides the start sequence: the batteries (lib/gate_protocol/light_view.h) ----
  // whole numbers only, so this agrees with the C++ to the LED
  function gaugeLeds(mv, emptyMv, fullMv) {
    if (fullMv <= emptyMv) return 1;
    var span = fullMv - emptyMv, above = Math.max(0, Math.min(span, mv - emptyMv));
    return 1 + Math.floor((above * (CFG.RING_LEDS - 1) + Math.floor(span / 2)) / span);
  }
  function tintFor(level) {
    switch (level) {
      case BAT_GOOD: return 'green';
      case BAT_MEDIUM: return 'yellow';
      case BAT_LOW: case BAT_CRITICAL: return 'red';
      default: return 'purple';
    }
  }
  function LightView() {
    this.emptyMv = 10200; this.fullMv = 12600;
    this.checkUntil = 0; this.checking_ = false;
    this.ownLevel = BAT_UNKNOWN; this.ownMv = 0;
    this.heard = false; this.heardAt = 0; this.ctrlLevel = BAT_UNKNOWN; this.ctrlMv = 0;
  }
  LightView.prototype.begin = function (now, emptyMv, fullMv) { this.emptyMv = emptyMv; this.fullMv = fullMv; this.requestCheck(now); };
  LightView.prototype.requestCheck = function (now) { this.checkUntil = (now + CFG.CHECK_MS) >>> 0; this.checking_ = true; };
  LightView.prototype.setOwn = function (level, mv) { this.ownLevel = level; this.ownMv = mv; };
  LightView.prototype.setController = function (now, deciVolts, level) {
    this.heard = true; this.heardAt = now >>> 0;
    this.ctrlMv = deciVolts * 100;
    this.ctrlLevel = (deciVolts === 0 || level > 4) ? BAT_UNKNOWN : level;
  };
  LightView.prototype.checking = function (now) { return this.checking_ && ((this.checkUntil - now) | 0) > 0; };
  LightView.prototype._gauge = function (now, check, level, mv) {
    var r = { tint: 'off', leds: 0 };
    if (level === BAT_UNKNOWN) { if (check) { r.tint = 'purple'; r.leds = CFG.UNKNOWN_LEDS; } return r; }
    var show = check;
    if (level === BAT_CRITICAL) show = Math.floor(now / CFG.CRITICAL_BLINK_MS) % 2 === 0;
    else if (!check && level === BAT_LOW) show = (now % CFG.LOW_FLASH_PERIOD_MS) < CFG.LOW_FLASH_ON_MS;
    if (!show) return r;
    r.tint = tintFor(level); r.leds = gaugeLeds(mv, this.emptyMv, this.fullMv);
    return r;
  };
  // four rings, top first: [{tint, leds}, ...]
  LightView.prototype.frame = function (now) {
    var v = [{ tint: 'off', leds: 0 }, { tint: 'off', leds: 0 }, { tint: 'off', leds: 0 }, { tint: 'off', leds: 0 }];
    var check = this.checking(now), known = this.heard && ((now - this.heardAt) >>> 0) < CFG.CONTROLLER_STALE_MS;
    v[CFG.CONTROLLER_RING] = this._gauge(now, check, known ? this.ctrlLevel : BAT_UNKNOWN, this.ctrlMv);
    v[CFG.OWN_RING] = this._gauge(now, check, this.ownLevel, this.ownMv);
    return v;
  };

  var PH_IDLE = 'idle', PH_READY = 'ready', PH_WAIT = 'wait', PH_GO = 'go';
  var RING_COLORS = ['red', 'yellow', 'yellow', 'green'];

  // A pseudo random number source that can be seeded, for repeatable tests.
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  var GATE_IDS = [0x1a2b3c4d, 0x5e6f7a8b];                            // the lower one wins a tie
  var LIGHT_MACS = ['A4:CF:12:9B:7E:01', 'A4:CF:12:9B:7E:02'];

  // ======================================================================== the world
  function Sim(opts) {
    opts = opts || {};
    this.now = 0;
    this._q = [];
    this.onLog = opts.onLog || function () {};          // (gateIndex, text, ms)
    this.onAudio = opts.onAudio || function () {};      // (gateIndex, 'ready'|'go', volume 0..10)
    this.onWire = opts.onWire || function () {};        // {kind:'bus'|'radio', from, to, text, lost}
    this.onEvent = opts.onEvent || function () {};      // {type:'go'|'dropped'|'held'|'lightGo', i}
    this.rng = opts.rng || mulberry32(opts.seed == null ? 1 : opts.seed);
    this.busPlugged = true;
    this.busLoss = 0;             // percent of RS-485 messages lost to noise
    this.radioLoss = 0;           // percent of radio packets lost
    this._wires = [];
    this._busyStart = 0; this._busyUntil = 0; this._busAny = false;
    this.lights = [new Light(this, 0), new Light(this, 1)];
    this.gates = [new Gate(this, 0), new Gate(this, 1)];
    this.runs = 0;
  }
  Sim.prototype.random = function (lo, hiExclusive) { return lo + Math.floor(this.rng() * (hiExclusive - lo)); };
  Sim.prototype.at = function (t, fn) {
    var q = this._q, i = q.length;
    while (i > 0 && q[i - 1].t > t) i--;
    q.splice(i, 0, { t: Math.floor(t), fn: fn });
  };
  Sim.prototype.advanceTo = function (t) {
    t = Math.floor(t);
    while (this.now < t) {
      this.now++;
      while (this._q.length && this._q[0].t <= this.now) this._q.shift().fn();
      this._deliver();
      this.lights[0]._loop(); this.lights[1]._loop();
      this.gates[0]._loop(); this.gates[1]._loop();
    }
  };
  Sim.prototype.advanceBy = function (ms) { this.advanceTo(this.now + ms); };

  // anything in a message that is lost, delayed or collided is decided here
  Sim.prototype._transmit = function (from, text) {
    var now = this.now;
    var collision = this._busAny && now === this._busStart && now < this._busUntil;      // two senders in the same millisecond
    var lost = collision || !this.busPlugged || this.rng() * 100 < this.busLoss;
    if (collision) for (var i = 0; i < this._wires.length; i++) if (this._wires[i].startedAt === now) this._wires[i].lost = true;
    this._wires.push({ from: from, text: text, startedAt: now, arrivesAt: now + CFG.WIRE_MS, lost: lost, echoOnly: false });
    this._busStart = now; this._busUntil = now + CFG.WIRE_MS; this._busAny = true;
    var until = now + CFG.WIRE_MS + CFG.BUS_BUSY_MS;
    this.gates[from]._hearBus(now + 1, until);
    if (this.busPlugged) this.gates[1 - from]._hearBus(now + 1, until);
    this.onWire({ kind: 'bus', from: from, to: 1 - from, text: text, lost: lost, plugged: this.busPlugged });
    return lost;
  };
  Sim.prototype._deliver = function () {
    var w = this._wires;
    for (var i = 0; i < w.length; i++) {
      if (w[i].arrivesAt === this.now) {
        var from = this.gates[w[i].from], to = this.gates[1 - w[i].from];
        from._rxLine(w[i].text, true);                         // the module hears itself, so it also hears "busy"
        if (!w[i].lost) to._rxLine(w[i].text, false);
      }
    }
    while (w.length && w[0].arrivesAt <= this.now) w.shift();
  };
  // gate i sends something over the radio to the light it is paired with. The radio confirms delivery (or not) a moment
  // later; the light acts on "go" only once its ring test is over.
  Sim.prototype._radio = function (gate, text) {
    var target = gate.pairTarget;
    var light = typeof target === 'number' ? this.lights[target] : null;
    var acked = !(this.rng() * 100 < this.radioLoss) && !!light && light.on && light.radioUp();
    this.onWire({ kind: 'radio', from: gate.index, to: typeof target === 'number' ? target : -1, text: text, lost: !acked });
    this.at(this.now + CFG.RADIO_MS, function () {
      var msg = acked && light.on ? Proto.parseLight(text) : null;
      if (msg && msg.kind === 'Go' && light.listening()) light._rxGo();
      else if (msg && msg.kind === 'Ping') light._rxPing(msg.deciVolts, msg.level);
      else if (msg && msg.kind === 'Check') light._rxCheck();
      gate._sendResult(acked && light.on);
    });
  };
  Sim.prototype.setGatePower = function (i, on) { this.gates[i].setPower(on); };
  Sim.prototype.setLightPower = function (i, on) { this.lights[i].setPower(on); };
  Sim.prototype.setLightBattery = function (i, v) { this.lights[i].setBattery(v); };
  // how far apart the last two drops were (ms), or null if the gates did not both drop in the last run
  Sim.prototype.dropSkew = function () {
    var a = this.gates[0].lastDropAt, b = this.gates[1].lastDropAt;
    if (a < 0 || b < 0 || Math.abs(a - b) > 8000) return null;
    return Math.abs(a - b);
  };

  // ---- things the page changes ----
  Sim.prototype.setBusPlugged = function (v) { this.busPlugged = !!v; };
  Sim.prototype.setBusLoss = function (p) { this.busLoss = Math.max(0, Math.min(100, p)); };
  Sim.prototype.setRadioLoss = function (p) { this.radioLoss = Math.max(0, Math.min(100, p)); };

  // ======================================================================== a light indicator (ESP-01)
  function Light(sim, index) {
    this.sim = sim; this.index = index; this.mac = LIGHT_MACS[index];
    this.on = false; this.bootAt = 0; this.lit = 0; this.lastChange = 0; this.testUntil = 0; this.goPending = false;
    this.rings = [false, false, false, false];       // the start sequence and the power-up ring test
    this.goCount = 0;
    this.volts = index === 0 ? 12.2 : 11.9;          // the true battery voltage (set by the page)
    this._resetView();
  }
  Light.prototype._resetView = function () {
    this.view = new LightView(); this.viewBegun = false;
    this.pingPending = false; this.pingDV = 0; this.pingLevel = 0; this.checkPending = false;
    this.volts_ = 0; this.level = BAT_UNKNOWN; this.lastSample = 0; this.lastBatLog = 0;
    this.gauge = [{ tint: 'off', leds: 0 }, { tint: 'off', leds: 0 }, { tint: 'off', leds: 0 }, { tint: 'off', leds: 0 }];   // the battery gauges
  };
  Light.prototype.ms = function () { return this.sim.now - this.bootAt; };      // millis()
  Light.prototype.setBattery = function (v) { this.volts = v; };
  // the divider and the ESP8266's analog input: 0 or a saturated reading means "no battery here"
  Light.prototype._readVolts = function () { return this.volts > 0.02 && this.volts < 15.97 ? this.volts : null; };
  Light.prototype.setPower = function (on) {
    on = !!on;
    if (on === this.on) return;
    this.on = on;
    this.rings = [false, false, false, false];
    this.lit = 0; this.goPending = false;
    this._resetView();
    if (on) {
      this.bootAt = this.sim.now; this.testUntil = this.sim.now + CFG.LIGHT_BOOT_MS + 4 * CFG.RING_TEST_STEP_MS;
      var v = this._readVolts();                                    // batteryBegin()
      this.volts_ = v === null ? 0 : v;
      this.level = nextBatteryLevel(BAT_UNKNOWN, this.volts_);
    }
  };
  // ESP-NOW is up (and confirms packets) from early in setup(); the ring test then runs inside setup(), so a "go" that
  // arrives during it is confirmed but ignored
  Light.prototype.radioUp = function () { return this.on && this.sim.now >= this.bootAt + CFG.LIGHT_BOOT_MS; };
  Light.prototype.listening = function () { return this.on && this.sim.now >= this.bootAt + CFG.LIGHT_BOOT_MS + 4 * CFG.RING_TEST_STEP_MS; };
  Light.prototype.testing = function () { return this.on && this.sim.now < this.testUntil; };
  Light.prototype._rxGo = function () { this.goPending = true; };
  Light.prototype._rxPing = function (deciVolts, level) { this.pingPending = true; this.pingDV = deciVolts; this.pingLevel = level; };
  Light.prototype._rxCheck = function () { this.checkPending = true; };
  Light.prototype._loop = function () {
    if (!this.on) return;
    var now = this.sim.now, since = now - this.bootAt;
    if (now < this.testUntil) {                                     // ring test: each ring in turn, rings stay on, then all off
      var n = since < CFG.LIGHT_BOOT_MS ? 0 : Math.min(4, Math.floor((since - CFG.LIGHT_BOOT_MS) / CFG.RING_TEST_STEP_MS) + 1);
      for (var k = 0; k < 4; k++) this.rings[k] = k < n;
      return;
    }
    if (this.testUntil && now >= this.testUntil && this.lit === 0 && !this.goPending) { for (var j = 0; j < 4; j++) this.rings[j] = false; }
    var ms = this.ms();
    if (!this.viewBegun) { this.viewBegun = true; this.view.begin(ms, CFG.BAT_EMPTY_MV, CFG.BAT_FULL_MV); }
    if (this.pingPending) { this.pingPending = false; this.view.setController(ms, this.pingDV, this.pingLevel); }
    if (this.checkPending) { this.checkPending = false; this.sim.onLog(-1 - this.index, '[LIGHT] battery check', now); this.view.requestCheck(ms); }
    if (now - this.lastSample >= CFG.LIGHT_BAT_SAMPLE_MS) {        // batteryUpdate()
      this.lastSample = now;
      var v = this._readVolts();
      if (v === null) { this.volts_ = 0; this.level = BAT_UNKNOWN; }
      else {
        this.volts_ = this.volts_ < CFG.BAT_PRESENT_V ? v : this.volts_ + 0.1 * (v - this.volts_);
        this.level = nextBatteryLevel(this.level, this.volts_);
      }
    }
    this.view.setOwn(this.level, Math.floor(this.volts_ * 1000 + 0.5));
    if (now - this.lastBatLog >= 30000) {
      this.lastBatLog = now;
      this.sim.onLog(-1 - this.index, this.level === BAT_UNKNOWN ? '[BATTERY] no reading' : '[BATTERY] ' + this.volts_.toFixed(2) + ' V', now);
    }
    if (this.goPending) {                                           // lightBarStart: all off, ring 1 on
      this.goPending = false;
      this.lit = 1; this.lastChange = now; this.goCount++;
      this.rings = [true, false, false, false];
      this.sim.onEvent({ type: 'lightGo', i: this.index });
      this.sim.onLog(-1 - this.index, '[LIGHT] go', now);
    } else if (this.lit > 0) {                                      // lightBarUpdate
      if (this.lit < 4) {
        if (now - this.lastChange >= CFG.LIGHT_STEP_MS) { this.rings[this.lit] = true; this.lit++; this.lastChange = now; }
      } else if (now - this.lastChange >= CFG.LIGHT_HOLD_MS) {
        this.rings = [false, false, false, false]; this.lit = 0;
      }
    }
    // the gauges are drawn whenever the start sequence is not
    this.gauge = this.lit === 0 ? this.view.frame(ms)
      : [{ tint: 'off', leds: 0 }, { tint: 'off', leds: 0 }, { tint: 'off', leds: 0 }, { tint: 'off', leds: 0 }];
  };

  // ======================================================================== a gate controller (ESP32-C3)
  function Gate(sim, index) {
    this.sim = sim; this.index = index; this.id = GATE_IDS[index];
    this.on = false;
    this.volts = index === 0 ? 12.3 : 12.0;               // the true battery voltage (set by the page)
    this.audioFiles = true;                                // false = the voice clips are missing
    this.volume = CFG.VOLUME_DEFAULT;                      // kept through power cycles
    this.pairTarget = index;                               // number: that light | null: not paired | 'wrong': a MAC nothing answers
    this.pedalHigh = false;
    this.magnet = false;                                   // true = energized, the gate is held
    this.leds = ['off', 'off', 'off'];
    this._reset();
  }
  Gate.prototype._reset = function () {
    this.coord = new StartCoordinator(this.id);
    this.nextNonce = Math.floor(this.sim.rng() * 65536);
    this.phase = PH_IDLE; this.phaseStart = 0; this.randomDelay = 0;
    this.audioOk = false; this.masterStartPending = false;
    this.peerSeen = false; this.lastPeerMs = 0; this.lastPingMs = 0;
    this.lightResultSeen = false; this.lightAnswered = false; this.lightAnsweredMs = 0; this.reportGoResult = false;
    this.lightPeerAdded = false;
    this.volts_ = 0; this.level = BAT_UNKNOWN; this.lastSample = 0;
    this.busyFrom = 0; this.busyUntil = 0; this.rx = [];
    this.tx = { start: null, ack: null, presence: null };
    this.presenceNext = 0;
    this.foot = { latched: true, counting: false, pressedAt: 0 };
    this.audioBusyUntil = 0; this.clip = null;
    this.bootAt = 0; this.loopAt = 0;
    this.lastLight = LINK_UNKNOWN; this.lastPeerPresent = false; this.lastBatLog = 0;
    this.volUpDown = false; this.volDownDown = false; this.bothSince = 0; this.bothSent = false;
    this.dropAt = -1; this.lastDropAt = -1; this.lastHeldAt = -1;
    this.runCount = 0;
    this.log_ = [];
  };

  Gate.prototype.ms = function () { return this.sim.now - this.bootAt; };       // millis()
  Gate.prototype.log = function (text) {
    var line = { t: this.ms(), text: text };
    this.log_.push(line);
    if (this.log_.length > 80) this.log_.shift();
    this.sim.onLog(this.index, text, this.ms());
  };

  Gate.prototype.setPower = function (on) {
    on = !!on;
    if (on === this.on) return;
    var was = this.magnet;
    if (!on) {
      this.on = false; this.magnet = false; this.leds = ['off', 'off', 'off']; this.phase = PH_IDLE;
      this._reset();
      if (was) this.sim.onEvent({ type: 'dropped', i: this.index, why: 'power' });
      return;
    }
    this.on = true;
    this._reset();
    this.bootAt = this.sim.now;
    this.magnet = true;                                                  // setup() holds the gate before anything else
    this.loopAt = this.sim.now + 3 * CFG.SELF_TEST_STEP_MS + CFG.SETUP_REST_MS;
    if (!was) this.sim.onEvent({ type: 'held', i: this.index, why: 'power' });
    // setup(): battery, volume, audio files, radio
    this.volts_ = this.volts;
    this.level = nextBatteryLevel(BAT_UNKNOWN, this.volts_);
    this.audioOk = this.audioFiles;
    this._syncLightPeer();
    var self = this;
    this.sim.at(this.loopAt, function () {
      if (!self.on) return;
      self.log('[BOOT] gate controller ' + hex8(self.id) + ', volume ' + self.volume + '/' + CFG.VOLUME_MAX);
      if (!self.audioOk) self.log('[BOOT] audio unavailable, starts are DISABLED');
    });
  };

  // the page changes these while the gate is running
  Gate.prototype.setAudioFiles = function (ok) { this.audioFiles = !!ok; };       // takes effect at the next power-up, like a re-flash
  Gate.prototype.setPairing = function (target) {                                  // typed "pair <mac>" / "unpair" on the serial monitor
    this.pairTarget = target;
    if (this.on) { this._syncLightPeer(); this.log(target === null ? '[PAIR] no light indicator yet. Type: pair AA:BB:CC:DD:EE:FF' : '[PAIR] light indicator: ' + (typeof target === 'number' ? LIGHT_MACS[target] : '00:11:22:33:44:55')); }
  };
  Gate.prototype.setBattery = function (v) { this.volts = v; };
  Gate.prototype.setPedal = function (down) { this.pedalHigh = !!down; };
  Gate.prototype.tapVolume = function (dir) {
    if (!this.on || this.sim.now < this.loopAt) return false;
    var next = Math.max(0, Math.min(CFG.VOLUME_MAX, this.volume + dir));
    if (next === this.volume) return false;
    this.volume = next;
    this.log('[VOLUME] ' + next + '/' + CFG.VOLUME_MAX);
    return true;
  };

  Gate.prototype.pedalHeldMs = function () {
    return this.foot.counting && this.pedalHigh ? Math.min(CFG.FOOT_HOLD_MS, this.ms() - this.foot.pressedAt) : 0;
  };
  Gate.prototype.audioPlaying = function () { return this.ms() < this.audioBusyUntil; };
  Gate.prototype.playing = function () { return this.audioPlaying() ? this.clip : null; };
  Gate.prototype.gain = function () { return (this.volume * this.volume) / (CFG.VOLUME_MAX * CFG.VOLUME_MAX); };

  Gate.prototype._audioPlay = function (clip) {
    if (!this.audioOk) return;
    this.clip = clip;
    this.audioBusyUntil = this.ms() + (clip === 'ready' ? CFG.READY_CLIP_MS : CFG.GO_CLIP_MS) + CFG.AUDIO_FLUSH_MS;
    this.sim.onAudio(this.index, clip, this.volume);
  };

  // ---- radio to the light ----
  Gate.prototype._syncLightPeer = function () {
    this.lightResultSeen = false; this.lightAnswered = false;
    this.lightPeerAdded = this.pairTarget !== null;
  };
  Gate.prototype._sendToLight = function (text) {
    if (!this.lightPeerAdded) return false;
    this.sim._radio(this, text);
    return true;
  };
  Gate.prototype._sendResult = function (delivered) {
    if (!this.on) return;
    if (delivered) { this.lightAnsweredMs = this.ms(); this.lightAnswered = true; }
    this.lightResultSeen = true;
    if (this.reportGoResult) { this.reportGoResult = false; this.log('[ESP-NOW] go ' + (delivered ? 'delivered' : 'FAILED')); }
  };
  Gate.prototype._lightLink = function () {
    if (!this.lightPeerAdded) return LINK_LOST;
    if (!this.lightResultSeen) return LINK_UNKNOWN;
    if (!this.lightAnswered) return LINK_LOST;
    return this.ms() - this.lightAnsweredMs < CFG.LIGHT_TIMEOUT_MS ? LINK_CONNECTED : LINK_LOST;
  };
  Gate.prototype._sendLightGo = function () {
    this.reportGoResult = true;
    if (!this._sendToLight(Proto.LIGHT_GO)) {
      this.reportGoResult = false;
      this.log(this.lightPeerAdded ? '[ESP-NOW] send error' : '[ESP-NOW] no light indicator paired, go not sent');
    }
  };
  Gate.prototype._pingLight = function (now) {
    if (now - this.lastPingMs < CFG.LIGHT_PING_MS) return;
    if (this.phase === PH_WAIT && now - this.phaseStart + CFG.PING_GUARD_MS >= this.randomDelay) return;   // keep the radio free before "go"
    this.lastPingMs = now;
    var known = this.level !== BAT_UNKNOWN;                           // the link check carries this controller's battery
    this._sendToLight(Proto.formatLightStatus(known ? Math.floor(this.volts_ * 10 + 0.5) : 0, this.level));
  };
  Gate.prototype._sendLightCheck = function () {
    this.log(this._sendToLight(Proto.LIGHT_CHECK) ? '[LIGHT] battery check requested' : '[LIGHT] battery check: no light indicator paired');
  };
  // both volume buttons held down for `ms` (the page's "show the batteries" button)
  Gate.prototype.holdBothVolume = function (ms) {
    if (!this.on) return;
    var g = this;
    this.volUpDown = true; this.volDownDown = true;
    this.sim.at(this.sim.now + (ms || CFG.CHECK_HOLD_MS + 200), function () { g.volUpDown = false; g.volDownDown = false; });
  };

  // ---- RS-485 ----
  Gate.prototype._rxLine = function (text, echo) {
    if (!this.on || this.sim.now < this.bootAt + 3 * CFG.SELF_TEST_STEP_MS) return;     // not listening during the LED test
    this.rx.push(text);
  };
  // the module hears every byte on the bus, its own included, from the first byte until a little after the last
  Gate.prototype._hearBus = function (from, until) { this.busyFrom = from; this.busyUntil = until; };
  Gate.prototype._queueTx = function (slot, text, sendAt) { this.tx[slot] = { text: text, sendAt: sendAt }; };
  Gate.prototype._serviceBusTx = function (now) {
    var busy = this.sim.now >= this.busyFrom && this.sim.now < this.busyUntil;          // a byte was heard lately
    var order = ['start', 'ack', 'presence'];
    for (var i = 0; i < order.length; i++) {
      var s = this.tx[order[i]];
      if (!s || now < s.sendAt) continue;
      if (busy && now - s.sendAt < CFG.MAX_DEFER_MS) continue;          // somebody is talking: wait a little
      this.sim._transmit(this.index, s.text);
      this.tx[order[i]] = null;
      if (order[i] === 'start' && this.masterStartPending) {            // the other gate has the START now, so both begin together
        this.masterStartPending = false;
        this._startRun(this.coord.delayMs);
      }
      return;
    }
  };
  Gate.prototype._servicePresence = function (now) {
    if (!this.audioOk || now < this.presenceNext) return;
    this.presenceNext = now + CFG.PRESENCE_MS + this.sim.random(0, 100);
    this._queueTx('presence', Proto.formatPresence(this.id), now);
  };
  Gate.prototype._handleBus = function (line, now) {
    var m = Proto.parseBus(line);
    if (!m || m.from === this.id) return;                               // not ours, or our own echo
    this.peerSeen = true; this.lastPeerMs = now;
    if (m.kind === 'Ack') { this.coord.onAck(m.from, m.nonce); return; }
    if (m.kind !== 'Start') return;
    if (!this.audioOk) { this.log('[RUN] start ignored: audio unavailable, gate stays held'); return; }
    var d = this.coord.onStart(m.from, m.nonce, m.delayMs, this.phase !== PH_GO, now);
    if (d.beginRun) {
      var tookOver = this.masterStartPending || this.phase !== PH_IDLE;
      this.masterStartPending = false;
      this.tx.start = null;
      this.foot.latched = true; this.foot.counting = false;
      this.log('[RUN] ' + (tookOver ? 'yielding to' : 'following') + " the other gate's start");
      this._startRun(d.delayMs);
    }
    if (d.sendAck) this._queueTx('ack', Proto.formatAck(this.id, d.ackNonce), now);
  };

  // ---- foot switch ----
  Gate.prototype._footTriggered = function (now, armed) {
    var f = this.foot;
    if (!this.pedalHigh) { f.latched = false; f.counting = false; return false; }
    if (f.latched) return false;                                        // still held from before
    if (!armed) { f.latched = true; f.counting = false; return false; } // pressed during a run, wait for release
    if (!f.counting) { f.counting = true; f.pressedAt = now; }
    if (now - f.pressedAt < CFG.FOOT_HOLD_MS) return false;
    f.latched = true; f.counting = false;
    return true;
  };

  // ---- the run: Ready -> Wait -> Go -> Idle ----
  Gate.prototype._startRun = function (delayMs) {
    this.randomDelay = delayMs;
    this.phase = PH_READY;
    this.phaseStart = this.ms();
    this.log('[RUN] ready voice, then random delay ' + delayMs + ' ms');
    this._audioPlay('ready');
  };
  Gate.prototype._fireGo = function (now) {
    this.magnet = false;                                                // release the gate first so nothing delays it
    this.dropAt = this.sim.now; this.lastDropAt = this.sim.now;
    this.runCount++;
    this.sim.onEvent({ type: 'dropped', i: this.index, why: 'go' });
    this._sendLightGo();
    this._audioPlay('go');
    this.phase = PH_GO; this.phaseStart = now;
    this.log('[RUN] GO');
  };
  Gate.prototype._updateRun = function (now) {
    switch (this.phase) {
      case PH_READY:
        if (!this.audioPlaying()) { this.phase = PH_WAIT; this.phaseStart = now; }
        break;
      case PH_WAIT:
        if (now - this.phaseStart >= this.randomDelay) this._fireGo(now);
        break;
      case PH_GO:
        if (now - this.phaseStart >= CFG.GATE_DROP_MS) {
          this.magnet = true;
          this.phase = PH_IDLE;
          this.coord.finish();
          this.lastHeldAt = this.sim.now;
          this.sim.onEvent({ type: 'held', i: this.index, why: 'run' });
          this.log('[RUN] finished, gate held again');
        }
        break;
      default: break;
    }
  };
  Gate.prototype._startAsMaster = function (now) {
    var delay = this.sim.random(CFG.RANDOM_DELAY_MIN_MS, CFG.RANDOM_DELAY_MAX_MS + 1);
    if (!this.coord.beginAsMaster(this.nextNonce++ & 0xFFFF, delay, now)) return;
    this.masterStartPending = true;
    this.sim.runs++;
    this.log('[FOOT] held ' + CFG.FOOT_HOLD_MS + ' ms, this controller starts the run');
  };
  Gate.prototype._queueStart = function (now) {
    var jitter = this.coord.sends === 1 ? this.sim.random(0, CFG.START_JITTER_MS + 1) : 0;
    this._queueTx('start', Proto.formatStart(this.id, this.coord.delayMs, this.coord.nonce), now + jitter);
  };

  // ---- the three status LEDs ----
  Gate.prototype.peerPresent = function (now) { return this.peerSeen && now - this.lastPeerMs < CFG.PEER_TIMEOUT_MS; };
  Gate.prototype.gateState = function (now) {
    if (!this.audioOk) return GS_AUDIO_FAULT;
    if (this.phase !== PH_IDLE || this.masterStartPending) return this.coord.role === ROLE_MASTER ? GS_MASTER : GS_SLAVE;
    if (this.peerPresent(now)) return GS_READY;
    if (!this.peerSeen && now < CFG.PEER_GRACE_MS) return GS_WAITING;
    return GS_ALONE;
  };
  Gate.prototype._updateStatus = function (now) {
    if (now - this.lastSample >= 250) {                                 // BatteryMonitor::update
      this.lastSample = now;
      this.volts_ += 0.1 * (this.volts - this.volts_);
      this.level = nextBatteryLevel(this.level, this.volts_);
    }
    var light = this._lightLink();
    if (light !== this.lastLight) {
      this.lastLight = light;
      this.log('[ESP-NOW] light indicator ' + (light === LINK_CONNECTED ? 'connected' : 'not answering'));
    }
    var present = this.peerPresent(now);
    if (present !== this.lastPeerPresent) {
      this.lastPeerPresent = present;
      this.log('[BUS] other gate ' + (present ? 'answering' : 'not heard'));
    }
    if (now - this.lastBatLog >= 30000) { this.lastBatLog = now; this.log('[BATTERY] ' + this.volts_.toFixed(2) + ' V'); }
    this._showLeds(now);
  };
  Gate.prototype._showLeds = function (now) {
    var on = blinkOn(now);
    this.leds = [batteryColor(this.level, on), linkColor(this._lightLink()), gateColor(this.gateState(now), on)];
  };

  Gate.prototype._loop = function () {
    if (!this.on) return;
    var now = this.ms();
    if (this.sim.now < this.loopAt) {                                   // setup(): red, green, blue on all three LEDs
      var step = Math.floor(now / CFG.SELF_TEST_STEP_MS);
      var c = ['red', 'green', 'blue'][Math.min(2, step)];
      this.leds = now < 3 * CFG.SELF_TEST_STEP_MS ? [c, c, c] : ['off', 'off', 'off'];
      return;
    }
    while (this.rx.length) this._handleBus(this.rx.shift(), now);
    var free = this.phase === PH_IDLE && this.coord.role === ROLE_NONE;
    if (this._footTriggered(now, free && this.audioOk)) this._startAsMaster(now);
    if (this.coord.shouldResend(now)) this._queueStart(now);
    this._servicePresence(now);
    this._serviceBusTx(now);
    this._updateRun(now);
    this._pingLight(now);
    this._updateStatus(now);
    if (this.volUpDown && this.volDownDown) {                           // both volume buttons together: show the batteries
      if (this.bothSince === 0) this.bothSince = now;
      if (!this.bothSent && now - this.bothSince >= CFG.CHECK_HOLD_MS) { this.bothSent = true; this._sendLightCheck(); }
    } else { this.bothSince = 0; this.bothSent = false; }
  };

  return {
    CFG: CFG, Proto: Proto, StartCoordinator: StartCoordinator, Sim: Sim, Gate: Gate, Light: Light,
    classifyBattery: classifyBattery, nextBatteryLevel: nextBatteryLevel, mulberry32: mulberry32, gaugeLeds: gaugeLeds, LightView: LightView,
    ROLE_NONE: ROLE_NONE, ROLE_MASTER: ROLE_MASTER, ROLE_SLAVE: ROLE_SLAVE,
    BAT_UNKNOWN: BAT_UNKNOWN, BAT_CRITICAL: BAT_CRITICAL, BAT_LOW: BAT_LOW, BAT_MEDIUM: BAT_MEDIUM, BAT_GOOD: BAT_GOOD,
    LINK_UNKNOWN: LINK_UNKNOWN, LINK_CONNECTED: LINK_CONNECTED, LINK_LOST: LINK_LOST,
    PH_IDLE: PH_IDLE, PH_READY: PH_READY, PH_WAIT: PH_WAIT, PH_GO: PH_GO,
    GS_AUDIO_FAULT: GS_AUDIO_FAULT, GS_MASTER: GS_MASTER, GS_SLAVE: GS_SLAVE, GS_READY: GS_READY, GS_ALONE: GS_ALONE, GS_WAITING: GS_WAITING,
    GATE_IDS: GATE_IDS, LIGHT_MACS: LIGHT_MACS, RING_COLORS: RING_COLORS, hex8: hex8
  };
});
