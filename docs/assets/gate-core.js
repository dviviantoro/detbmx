/*
 * Gate controller set simulator core.
 *
 * A hand port of what the two gate controllers (src/gate_controller/main.cpp, lib/gate_protocol/gate_run.h and
 * gate_role.h) and the two light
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
    MASTER_HOLD_MS: 3000,      // held this long with another controller connected: be the master
    SLAVE_AFTER_MS: 1000,      // a slave says so this long after the master has finished
    GATE_DROP_AT_MS: 860,      // where the long tone starts in the "go" clip
    GATE_LEAD_MS: 50,          // the magnet releases, and the light starts, this long before the long tone
    FOLLOW_TIMEOUT_MS: 15000,  // a slave gives up a run when no "go" comes
    BUTTON_DEBOUNCE_MS: 30,
    PEER_GRACE_MS: 5000,       // after power-up "no other controller" is purple, not yellow
    // gate_role.h and gate_run.h: the messages between controllers
    ROLE_PEER_TIMEOUT_MS: 3500, ROLE_SEND_MS: 1000, CLAIM_REPEATS: 2, CLAIM_REPEAT_MS: 50,
    BUS_QUIET_MS: 3, BUS_MAX_DEFER_MS: 50, RUN_REPEATS: 2, RUN_REPEAT_MS: 10,
    LIGHT_PING_MS: 1000,       // how often the light link is checked
    LIGHT_TIMEOUT_MS: 3500,    // the light is shown as missing after this long unanswered
    VOLUME_MIN: 1,
    VOLUME_MAX: 10,
    VOLUME_DEFAULT: 1,
    BAT_GOOD_V: 11.4, BAT_MEDIUM_V: 10.8, BAT_LOW_V: 10.2, BAT_HYSTERESIS_V: 0.15, BAT_PRESENT_V: 5.0,
    // gate_protocol.h
    RANDOM_DELAY_MIN_MS: 2000, RANDOM_DELAY_MAX_MS: 6000,
    // the clips in data/ and the silence that flushes the audio buffer
    READY_CLIP_MS: 5540, GO_CLIP_MS: 3044, MASTER_CLIP_MS: 1330, SLAVE_CLIP_MS: 1330, AUDIO_FLUSH_MS: 90,
    // about 25 bytes at 115200 baud, rounded up; the radio takes a few milliseconds to confirm
    WIRE_MS: 3, RADIO_MS: 4,
    // boot: three LED colours of 300 ms each, then the rest of setup()
    SELF_TEST_STEP_MS: 300, SETUP_REST_MS: 60,
    // light indicator
    LIGHT_STEP_MS: 100, LIGHT_HOLD_MS: 5000, LIGHT_BOOT_MS: 400, RING_TEST_STEP_MS: 300,
    // battery view on the rings (lib/gate_protocol/light_view.h, src/light_indicator/config.h)
    RING_LEDS: 12, CONTROLLER_RING: 3, OWN_RING: 2,
    STATUS_RING: 0, READY_RING: 1, STATUS_LEDS: 3, STATUS_BLINK_MS: 250,   // role on the top ring, ready below it
    CHECK_MS: 5000, CONTROLLER_STALE_MS: 3500, CRITICAL_BLINK_MS: 250, UNKNOWN_LEDS: 3,
    BAT_EMPTY_MV: 10200, BAT_FULL_MV: 12600, LIGHT_BAT_SAMPLE_MS: 250,
    CHECK_HOLD_MS: 1000        // both volume buttons held this long on a controller: the light shows the batteries
  };

  // ---- messages (lib/gate_protocol/gate_protocol.h) ----
  // what a controller is doing, as the numbers it sends its light (GateState)
  var STATE_WIRE = { unknown: 0, waiting: 1, alone: 2, noMaster: 3, master: 4, slave: 5, audioFault: 6, running: 7 };
  // as the light names them on its serial line
  var STATE_NAMES = ['not said', 'just switched on', 'no other controller', 'no master yet', 'master', 'slave', 'sound fault', 'start under way'];
  function hex8(n) { var s = (n >>> 0).toString(16); return '00000000'.slice(s.length) + s; }
  var Proto = {
    LIGHT_GO: 'bmx_light,1,',
    LIGHT_PING: 'bmx_light,0,',
    LIGHT_CHECK: 'bmx_light,2,',
    formatLightStatus: function (deciVolts, level, state) {
      return 'bmx_light,0,' + Math.min(999, deciVolts) + ',' + (level > 4 ? 0 : level) + ',' + (state ? state + ',' : '');
    },
    // a packet from the controller, as the light reads it: {kind:'Go'|'Ping'|'Check', deciVolts, level, state} or null
    parseLight: function (text) {
      text = String(text);
      var nul = text.indexOf('\0');
      if (nul >= 0) text = text.slice(0, nul);
      if (text.length < 12 || text.slice(0, 10) !== 'bmx_light,' || text.charAt(11) !== ',') return null;
      var rest = text.slice(12), k = text.charAt(10);
      if (k === '1') return { kind: 'Go', deciVolts: 0, level: 0, state: 0 };
      if (k === '2') return { kind: 'Check', deciVolts: 0, level: 0, state: 0 };
      if (k !== '0') return null;
      if (rest === '') return { kind: 'Ping', deciVolts: 0, level: 0, state: 0 };
      var m = /^(\d+),(\d+),(?:(\d+),)?$/.exec(rest);
      var state = m ? Number(m[3] || 0) : 0;
      if (!m || Number(m[1]) > 999 || Number(m[2]) > 4 || state > STATE_WIRE.running) return null;
      return { kind: 'Ping', deciVolts: Number(m[1]), level: Number(m[2]), state: state };
    },
    isLightGo: function (text) { return String(text).slice(0, Proto.LIGHT_GO.length) === Proto.LIGHT_GO; },
    formatRole: function (id, role, claim) { return 'bmx,' + hex8(id) + ',R,' + role + ',' + (claim >>> 0) + ','; },
    formatRun: function (id, run, step) { return 'bmx,' + hex8(id) + ',C,' + run + ',' + step + ','; },
    // {from, role, claim} or null
    parseRole: function (line) {
      var h = takeHeader(line, 'R');
      if (!h) return null;
      var role = h.number(2), claim = role === null ? null : h.number(0xFFFFFFFF);
      if (role === null || claim === null || !h.done()) return null;
      return { from: h.from, role: role, claim: claim >>> 0 };
    },
    // {from, run, step} or null
    parseRun: function (line) {
      var h = takeHeader(line, 'C');
      if (!h) return null;
      var run = h.number(65535), step = run === null ? null : h.number(2);
      if (run === null || step === null || step === 0 || !h.done()) return null;
      return { from: h.from, run: run, step: step };
    }
  };

  // "bmx,<id>,<kind>," and then numbers, each followed by a comma
  function takeHeader(line, kind) {
    var m = /^bmx,([0-9a-fA-F]{8}),(.),/.exec(line);
    if (!m || m[2] !== kind) return null;
    var rest = line.slice(m[0].length);
    return {
      from: parseInt(m[1], 16) >>> 0,
      number: function (max) {          // digits followed by a comma, no sign, no overflow
        var d = /^(\d+),/.exec(rest);
        if (!d) return null;
        var v = Number(d[1]);
        if (!(v <= max)) return null;
        rest = rest.slice(d[0].length);
        return v;
      },
      done: function () { return rest === ''; }
    };
  }

  // ---- master or slave (lib/gate_protocol/gate_role.h) ----
  var ROLE_NONE = 0, ROLE_MASTER = 1, ROLE_SLAVE = 2, NO_MASTER = 0xFFFFFFFF;
  var STEP_READY = 1, STEP_GO = 2;
  function RoleTracker(selfId) {
    this.self = (selfId || 0) >>> 0;
    this.role = ROLE_NONE; this.master = NO_MASTER; this.claimed = 0; this.newest = 0;
    this.heard = false; this.heardAt = 0; this.masterAt = 0;
  }
  RoleTracker.prototype.connected = function (now) { return this.heard && ((now - this.heardAt) >>> 0) < CFG.ROLE_PEER_TIMEOUT_MS; };
  RoleTracker.prototype._hear = function (now) { this.heard = true; this.heardAt = now >>> 0; };
  RoleTracker.prototype.onMessage = function (m, now) {
    if (m.from === this.self) return false;
    this._hear(now);
    if (m.claim > this.newest) this.newest = m.claim;
    if (m.role !== ROLE_MASTER) return false;
    if (m.from === this.master) this.masterAt = now >>> 0;
    var newer = m.claim > this.claimed || (m.claim === this.claimed && m.from < this.master);
    if (!newer) return false;
    this.claimed = m.claim; this.master = m.from; this.masterAt = now >>> 0; this.role = ROLE_SLAVE;
    return true;
  };
  RoleTracker.prototype.onRun = function (m, now) {
    if (m.from === this.self) return false;
    this._hear(now);
    if (this.role !== ROLE_SLAVE || m.from !== this.master) return false;
    this.masterAt = now >>> 0;
    return true;
  };
  RoleTracker.prototype.claim = function (now) {
    if (this.role === ROLE_SLAVE || !this.connected(now)) return false;
    this.newest = (this.newest + 1) >>> 0;
    this.claimed = this.newest; this.master = this.self; this.role = ROLE_MASTER;
    return true;
  };
  RoleTracker.prototype.update = function (now) {
    if (this.role !== ROLE_SLAVE || ((now - this.masterAt) >>> 0) < CFG.ROLE_PEER_TIMEOUT_MS) return false;
    this.role = ROLE_NONE; this.master = NO_MASTER; this.claimed = 0;
    return true;
  };
  RoleTracker.prototype.format = function () {
    return Proto.formatRole(this.self, this.role, this.role === ROLE_MASTER ? this.claimed : this.newest);
  };

  // ---- pedal, roles and the run (lib/gate_protocol/gate_run.h) ----
  var PH_IDLE = 'idle', PH_READY = 'ready', PH_WAIT = 'wait', PH_GO = 'go', PH_DROPPED = 'dropped';
  // io: send(line), play('none'|'ready'|'go'|'master'|'slave'), soundPlaying(), magnet(hold), lightGo(), randomMs(lo, hi), log(text)
  function RunController(io) {
    this.io = io;
    this.roles = new RoleTracker(0);
    this.self = 0; this.soundOk = false;
    this.down = false; this.seenUp = false; this.used = true; this.downAt = 0;
    this.phase = PH_IDLE; this.following = false; this.run = 0; this.since = 0; this.waitMs = 0;
    this.slaveDue = false; this.slaveAt = 0;
    this.lastRx = 0; this.roleSendAt = 0; this.claimRepeats = 0; this.runMsg = ''; this.runRepeats = 0; this.runSendAt = 0;
    this.wasConnected = false;
  }
  RunController.prototype.begin = function (selfId, soundOk, now) {
    this.self = selfId >>> 0;
    this.soundOk = !!soundOk;
    this.roles = new RoleTracker(this.self);
    this.roleSendAt = now >>> 0;
    this.lastRx = (now - CFG.BUS_QUIET_MS) >>> 0;
  };
  // another controller and no master yet: a long hold chooses the master, a shorter one does nothing
  RunController.prototype.choosing = function (now) { return this.roles.role === ROLE_NONE && this.roles.connected(now); };
  RunController.prototype.pedal = function (down, now) {
    down = !!down;
    var was = this.down;
    this.down = down;
    if (!down) this.seenUp = true;
    if (down && !was && this.seenUp) {
      this.downAt = now >>> 0;
      this.used = this.phase !== PH_IDLE;
      if (!this.soundOk) { this.used = true; this.io.log('[PEDAL] ignored: no sound, starts are disabled'); }
    }
    if (this.roles.role === ROLE_SLAVE) {
      if (down && !this.used) { this.used = true; this.io.log('[PEDAL] ignored: this is a slave. Unplug the RS-485 cable to use it on its own'); }
      return;
    }
    var choosing = this.choosing(now);
    if (was && !down && !this.used) {
      this.used = true;
      // before there is a master no gate starts: one rider's gate must never drop by itself
      this.io.log(choosing ? '[PEDAL] ignored: choose a master first, hold 3 s' : '[PEDAL] let go too early');
    }
    if (down && !this.used && ((now - this.downAt) >>> 0) >= (choosing ? CFG.MASTER_HOLD_MS : CFG.FOOT_HOLD_MS)) {
      this.used = true;
      if (choosing) this._becomeMaster(now);
      else this._start(now);
    }
  };
  RunController.prototype.heardByte = function (now) { this.lastRx = now >>> 0; };
  RunController.prototype.line = function (text, now) {
    var run = Proto.parseRun(text);
    if (run) { if (this.roles.onRun(run, now)) this._follow(run, now); return; }
    var m = Proto.parseRole(text);
    if (!m || !this.roles.onMessage(m, now)) return;
    this.io.log('[ROLE] SLAVE: controller ' + hex8(m.from) + ' is the master');
    if (this.following) this._abandon('another controller is the master');
    this.slaveDue = true;
    this.slaveAt = (now + CFG.MASTER_CLIP_MS + CFG.SLAVE_AFTER_MS) >>> 0;
  };
  RunController.prototype.update = function (now) {
    if (this.roles.update(now)) {
      this.io.log('[ROLE] the master is not heard any more: this controller is on its own again');
      this.slaveDue = false;
      if (this.following) this._abandon('the master is gone');
    }
    this._serviceBus(now);
    this._logConnection(now);
    if (this.slaveDue && ((now - this.slaveAt) | 0) >= 0 && this.phase === PH_IDLE) {
      this.slaveDue = false;
      if (this.soundOk) this.io.play('slave');
    }
    this._updateRun(now);
  };
  RunController.prototype._start = function (now) {
    if (this.phase !== PH_IDLE) return;
    this.following = false;
    this.run = (this.run + 1) & 0xFFFF;
    this._tellSlaves(STEP_READY, now);
    this.io.log('[RUN] ready voice');
    this._beginReady(now);
  };
  RunController.prototype._becomeMaster = function (now) {
    if (this.phase !== PH_IDLE) { this.io.log('[ROLE] not during a run'); return; }
    if (!this.roles.claim(now)) return;
    this.io.log('[ROLE] MASTER: only this pedal starts runs now');
    this.slaveDue = false;
    this.io.play('master');
    this.roleSendAt = now >>> 0;
    this.claimRepeats = CFG.CLAIM_REPEATS;
  };
  RunController.prototype._beginReady = function (now) {
    if (this.down) this.used = true;
    this.phase = PH_READY;
    this.since = now >>> 0;
    this.io.play('ready');
  };
  RunController.prototype._go = function (now) {
    this.io.log('[RUN] go tones');
    this.phase = PH_GO;
    this.since = now >>> 0;
    this.io.play('go');
  };
  RunController.prototype._follow = function (m, now) {
    if (m.step === STEP_READY) {
      if (this.following && this.phase !== PH_IDLE && m.run === this.run) return;
      if (this.phase === PH_GO || this.phase === PH_DROPPED) return;
      if (!this.soundOk) { this.io.log('[RUN] no sound here, so the gate stays held: riders would get no warning'); return; }
      this.slaveDue = false;
      this.following = true;
      this.run = m.run;
      this.io.log("[RUN] the master's ready voice");
      this._beginReady(now);
    } else if (this.following && this.phase === PH_READY && m.run === this.run) this._go(now);
  };
  RunController.prototype._abandon = function (why) {
    if (this.phase === PH_IDLE || this.phase === PH_DROPPED) return;
    this.phase = PH_IDLE;
    this.following = false;
    this.io.play('none');
    this.io.log('[RUN] stopped, ' + why + ': the gate stays held');
  };
  RunController.prototype._updateRun = function (now) {
    var gone = (now - this.since) >>> 0;
    switch (this.phase) {
      case PH_READY:
        if (this.following) { if (gone > CFG.FOLLOW_TIMEOUT_MS) this._abandon('no go from the master'); break; }
        if (this.io.soundPlaying()) break;
        this.waitMs = this.io.randomMs(CFG.RANDOM_DELAY_MIN_MS, CFG.RANDOM_DELAY_MAX_MS);
        this.phase = PH_WAIT; this.since = now >>> 0;
        this.io.log('[RUN] random wait ' + this.waitMs + ' ms');
        break;
      case PH_WAIT:
        if (gone < this.waitMs) break;
        this._tellSlaves(STEP_GO, now);
        this._go(now);
        break;
      case PH_GO:
        if (gone < CFG.GATE_DROP_AT_MS - CFG.GATE_LEAD_MS) break;
        this.io.magnet(false);
        this.io.lightGo();
        this.phase = PH_DROPPED; this.since = now >>> 0;
        this.io.log('[RUN] GO: gate released');
        break;
      case PH_DROPPED:
        if (gone < CFG.GATE_DROP_MS) break;
        this.io.magnet(true);
        this.phase = PH_IDLE;
        this.following = false;
        this.io.log('[RUN] finished, gate held again');
        break;
      default: break;
    }
  };
  RunController.prototype._tellSlaves = function (step, now) {
    if (this.roles.role !== ROLE_MASTER) return;
    this.runMsg = Proto.formatRun(this.self, this.run, step);
    this.io.send(this.runMsg);
    this.runRepeats = CFG.RUN_REPEATS;
    this.runSendAt = (now + CFG.RUN_REPEAT_MS) >>> 0;
  };
  RunController.prototype._serviceBus = function (now) {
    if (this.runRepeats > 0 && ((now - this.runSendAt) | 0) >= 0) {
      this.io.send(this.runMsg);
      this.runRepeats--;
      this.runSendAt = (now + CFG.RUN_REPEAT_MS) >>> 0;
    }
    if (!this.soundOk || ((now - this.roleSendAt) | 0) < 0) return;
    if (((now - this.lastRx) >>> 0) < CFG.BUS_QUIET_MS && ((now - this.roleSendAt) >>> 0) < CFG.BUS_MAX_DEFER_MS) return;
    this.io.send(this.roles.format());
    if (this.claimRepeats > 0) { this.claimRepeats--; this.roleSendAt = (now + CFG.CLAIM_REPEAT_MS) >>> 0; }
    else this.roleSendAt = (now + CFG.ROLE_SEND_MS + this.io.randomMs(0, 199)) >>> 0;
  };
  RunController.prototype._logConnection = function (now) {
    var connected = this.roles.connected(now);
    if (connected === this.wasConnected) return;
    this.wasConnected = connected;
    if (!connected) this.io.log('[BUS] no other controller heard');
    else if (this.roles.role === ROLE_NONE) this.io.log('[BUS] another controller is connected: hold the pedal 3 s to be the master');
    else this.io.log('[BUS] another controller is connected');
  };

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
  var GS_AUDIO_FAULT = 'audioFault', GS_MASTER = 'master', GS_SLAVE = 'slave', GS_NO_MASTER = 'noMaster', GS_ALONE = 'alone', GS_WAITING = 'waiting';
  var GS_RUNNING = 'running';
  function gateColor(state, on) {
    switch (state) {
      case GS_AUDIO_FAULT: return on ? 'red' : 'off';
      case GS_MASTER: return 'white';
      case GS_SLAVE: return 'blue';
      case GS_NO_MASTER: return 'green';
      case GS_ALONE: return 'yellow';
      default: return 'purple';
    }
  }

  // ---- what the rings show besides the start sequence: the batteries and the controller's state (lib/gate_protocol/light_view.h) ----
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
    this.heard = false; this.heardAt = 0; this.ctrlLevel = BAT_UNKNOWN; this.ctrlMv = 0; this.ctrlState = 0;
  }
  LightView.prototype.begin = function (now, emptyMv, fullMv) { this.emptyMv = emptyMv; this.fullMv = fullMv; this.requestCheck(now); };
  LightView.prototype.requestCheck = function (now) { this.checkUntil = (now + CFG.CHECK_MS) >>> 0; this.checking_ = true; };
  LightView.prototype.setOwn = function (level, mv) { this.ownLevel = level; this.ownMv = mv; };
  LightView.prototype.setController = function (now, deciVolts, level, state) {
    this.heard = true; this.heardAt = now >>> 0;
    this.ctrlMv = deciVolts * 100;
    this.ctrlLevel = (deciVolts === 0 || level > 4) ? BAT_UNKNOWN : level;
    this.ctrlState = state || 0;
  };
  LightView.prototype.checking = function (now) { return this.checking_ && ((this.checkUntil - now) | 0) > 0; };
  function mark(tint) { return tint === 'off' ? { tint: 'off', leds: 0 } : { tint: tint, leds: CFG.STATUS_LEDS }; }
  LightView.prototype._role = function (heard) {
    var tint = 'off';
    if (heard) {
      switch (this.ctrlState) {
        case STATE_WIRE.alone:    tint = 'yellow'; break;
        case STATE_WIRE.noMaster: tint = 'green'; break;
        case STATE_WIRE.master:   tint = 'white'; break;
        case STATE_WIRE.slave:    tint = 'blue'; break;
        default: break;
      }
    }
    return mark(tint);
  };
  LightView.prototype._ready = function (now, heard) {
    var on = Math.floor(now / CFG.STATUS_BLINK_MS) % 2 === 0;
    if (!heard) return mark(on ? 'purple' : 'off');
    switch (this.ctrlState) {
      case STATE_WIRE.waiting:    return mark('purple');
      case STATE_WIRE.alone:
      case STATE_WIRE.master:
      case STATE_WIRE.slave:      return mark('cyan');
      case STATE_WIRE.audioFault: return mark(on ? 'red' : 'off');
      default:                    return mark('off');          // no master yet, or a controller that does not say
    }
  };
  LightView.prototype._battery = function (now, level, mv) {
    if (level === BAT_UNKNOWN) return mark('purple');
    if (level === BAT_CRITICAL && Math.floor(now / CFG.CRITICAL_BLINK_MS) % 2 !== 0) return mark('off');
    var r = mark(tintFor(level));
    r.leds = gaugeLeds(mv, this.emptyMv, this.fullMv);
    return r;
  };
  // four rings, top first: [{tint, leds}, ...]
  LightView.prototype.frame = function (now) {
    var v = [mark('off'), mark('off'), mark('off'), mark('off')];
    var check = this.checking(now), known = this.heard && ((now - this.heardAt) >>> 0) < CFG.CONTROLLER_STALE_MS;
    if (known && this.ctrlState === STATE_WIRE.running) return v;      // a start is under way
    v[CFG.STATUS_RING] = this._role(known);
    v[CFG.READY_RING] = this._ready(now, known);
    v[CFG.OWN_RING] = this._battery(now, this.ownLevel, this.ownMv);
    if (known || check) v[CFG.CONTROLLER_RING] = this._battery(now, known ? this.ctrlLevel : BAT_UNKNOWN, this.ctrlMv);
    return v;
  };

  var RING_COLORS = ['green', 'yellow', 'yellow', 'red'];   // chain order, the top ring first; the lamp fills from the bottom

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
    this.onAudio = opts.onAudio || function () {};      // (gateIndex, 'ready'|'go'|'master'|'slave'|'beep', volume 1..10)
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
      else if (msg && msg.kind === 'Ping') light._rxPing(msg.deciVolts, msg.level, msg.state);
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

  // ======================================================================== a light indicator (ESP32-C3)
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
    this.pingPending = false; this.pingDV = 0; this.pingLevel = 0; this.pingState = 0; this.loggedState = 0; this.checkPending = false;
    this.volts_ = 0; this.level = BAT_UNKNOWN; this.lastSample = 0; this.lastBatLog = 0;
    this.gauge = [{ tint: 'off', leds: 0 }, { tint: 'off', leds: 0 }, { tint: 'off', leds: 0 }, { tint: 'off', leds: 0 }];   // the battery gauges
  };
  Light.prototype.ms = function () { return this.sim.now - this.bootAt; };      // millis()
  Light.prototype.setBattery = function (v) { this.volts = v; };
  // the divider and the ADC input: 0 or a saturated reading means "no battery here"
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
  Light.prototype._rxPing = function (deciVolts, level, state) {
    this.pingPending = true; this.pingDV = deciVolts; this.pingLevel = level; this.pingState = state;
  };
  Light.prototype._rxCheck = function () { this.checkPending = true; };
  Light.prototype._loop = function () {
    if (!this.on) return;
    var now = this.sim.now, since = now - this.bootAt;
    if (now < this.testUntil) {                                     // ring test: from the bottom up, rings stay on, then all off
      var n = since < CFG.LIGHT_BOOT_MS ? 0 : Math.min(4, Math.floor((since - CFG.LIGHT_BOOT_MS) / CFG.RING_TEST_STEP_MS) + 1);
      for (var k = 0; k < 4; k++) this.rings[k] = k >= 4 - n;
      return;
    }
    if (this.testUntil && now >= this.testUntil && this.lit === 0 && !this.goPending) { for (var j = 0; j < 4; j++) this.rings[j] = false; }
    var ms = this.ms();
    if (!this.viewBegun) { this.viewBegun = true; this.view.begin(ms, CFG.BAT_EMPTY_MV, CFG.BAT_FULL_MV); }
    if (this.pingPending) {
      this.pingPending = false;
      if (this.pingState !== this.loggedState) {
        this.loggedState = this.pingState;
        this.sim.onLog(-1 - this.index, '[LIGHT] controller: ' + STATE_NAMES[this.pingState], now);
      }
      this.view.setController(ms, this.pingDV, this.pingLevel, this.pingState);
    }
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
    if (this.goPending) {                                           // lightBarStart: all off, the bottom ring on
      this.goPending = false;
      this.lit = 1; this.lastChange = now; this.goCount++;
      this.rings = [false, false, false, true];
      this.sim.onEvent({ type: 'lightGo', i: this.index });
      this.sim.onLog(-1 - this.index, '[LIGHT] go', now);
    } else if (this.lit > 0) {                                      // lightBarUpdate
      if (this.lit < 4) {
        if (now - this.lastChange >= CFG.LIGHT_STEP_MS) { this.rings[3 - this.lit] = true; this.lit++; this.lastChange = now; }
      } else if (now - this.lastChange >= CFG.LIGHT_HOLD_MS) {
        this.rings = [false, false, false, false]; this.lit = 0;
      }
    }
    // the gauges and the controller's mark are drawn whenever the start sequence is not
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
    var self = this;
    this.ctrl = new RunController({
      send: function (line) { self.sim._transmit(self.index, line); },
      play: function (sound) { self._audioPlay(sound); },
      soundPlaying: function () { return self.audioPlaying(); },
      magnet: function (hold) { self._setMagnet(hold); },
      lightGo: function () { self._sendLightGo(); },
      randomMs: function (lo, hi) { return self.sim.random(lo, hi + 1); },
      log: function (text) { self.log(text); }
    });
    this.audioOk = false; this.peerSeen = false; this.lastPingMs = 0; this.sentState = STATE_WIRE.unknown;
    this.lightResultSeen = false; this.lightAnswered = false; this.lightAnsweredMs = 0; this.reportGoResult = false;
    this.lightPeerAdded = false;
    this.volts_ = 0; this.level = BAT_UNKNOWN; this.lastSample = 0;
    this.rx = [];
    this.foot = { raw: false, state: false, changedAt: 0 };                 // DebouncedButton
    this.audioBusyUntil = 0; this.clip = null;
    this.bootAt = 0; this.loopAt = 0;
    this.lastLight = LINK_UNKNOWN; this.lastBatLog = 0;
    this.volUpDown = false; this.volDownDown = false; this.bothSince = 0; this.bothSent = false;
    this.dropAt = -1; this.lastDropAt = -1; this.lastHeldAt = -1;
    this.runCount = 0;
    this.log_ = [];
  };
  Object.defineProperty(Gate.prototype, 'phase', { get: function () { return this.ctrl.phase; } });
  Object.defineProperty(Gate.prototype, 'role', { get: function () { return this.ctrl.roles.role; } });
  Object.defineProperty(Gate.prototype, 'randomDelay', { get: function () { return this.ctrl.waitMs; } });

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
      this.on = false; this.magnet = false; this.leds = ['off', 'off', 'off'];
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
      self.foot.raw = self.foot.state = self.pedalHigh;                   // foot.begin()
      self.ctrl.begin(self.id, self.audioOk, self.ms());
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
    var next = Math.max(CFG.VOLUME_MIN, Math.min(CFG.VOLUME_MAX, this.volume + dir)), changed = next !== this.volume;
    if (changed) {
      this.volume = next;
      this.log('[VOLUME] ' + next + '/' + CFG.VOLUME_MAX);
    }
    // every press beeps, also at either end; not during a start, and never over a voice
    if (this.audioOk && this.ctrl.phase === PH_IDLE && !this.playing()) this.sim.onAudio(this.index, 'beep', next);
    return changed;
  };

  // how long the pedal has to be held now, and how far a press has got
  Gate.prototype.pedalGoalMs = function () { return this.on && this.ctrl.choosing(this.ms()) ? CFG.MASTER_HOLD_MS : CFG.FOOT_HOLD_MS; };
  Gate.prototype.pedalHeldMs = function () {
    var c = this.ctrl;
    return c.down && !c.used && this.pedalHigh && c.roles.role !== ROLE_SLAVE ? Math.min(this.pedalGoalMs(), this.ms() - c.downAt) : 0;
  };
  Gate.prototype.audioPlaying = function () { return this.ms() < this.audioBusyUntil; };
  Gate.prototype.playing = function () { return this.audioPlaying() && this.clip !== 'none' ? this.clip : null; };
  Gate.prototype.gain = function () { return (this.volume * this.volume) / (CFG.VOLUME_MAX * CFG.VOLUME_MAX); };

  var CLIP_MS = { ready: 'READY_CLIP_MS', go: 'GO_CLIP_MS', master: 'MASTER_CLIP_MS', slave: 'SLAVE_CLIP_MS' };
  Gate.prototype._audioPlay = function (clip) {
    if (!this.audioOk) return;
    this.clip = clip;
    this.audioBusyUntil = this.ms() + (CLIP_MS[clip] ? CFG[CLIP_MS[clip]] : 0) + CFG.AUDIO_FLUSH_MS;
    if (clip === 'ready' && !this.ctrl.following) this.sim.runs++;
    this.sim.onAudio(this.index, clip, this.volume);
  };
  Gate.prototype._setMagnet = function (hold) {
    this.magnet = hold;
    if (hold) {
      this.lastHeldAt = this.sim.now;
      this.sim.onEvent({ type: 'held', i: this.index, why: 'run' });
    } else {
      this.dropAt = this.sim.now; this.lastDropAt = this.sim.now;
      this.runCount++;
      this.sim.onEvent({ type: 'dropped', i: this.index, why: 'go' });
    }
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
    // during a start the light's mark stays dark
    var state = STATE_WIRE[this.ctrl.phase === PH_IDLE ? this.gateState(now) : GS_RUNNING];
    if (state === this.sentState && now - this.lastPingMs < CFG.LIGHT_PING_MS) return;   // a new state goes at once
    if (this.ctrl.phase === PH_GO) return;                             // keep the radio free for "go"
    this.lastPingMs = now; this.sentState = state;
    var known = this.level !== BAT_UNKNOWN;                           // the link check carries this controller's battery
    this._sendToLight(Proto.formatLightStatus(known ? Math.floor(this.volts_ * 10 + 0.5) : 0, this.level, state));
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

  // ---- foot switch (lib/device_status/debounced_button.h) ----
  Gate.prototype._footDown = function (now) {
    var f = this.foot, reading = this.pedalHigh;
    if (reading !== f.raw) { f.raw = reading; f.changedAt = now; }
    if (f.raw !== f.state && now - f.changedAt >= CFG.BUTTON_DEBOUNCE_MS) f.state = f.raw;
    return f.state;
  };

  // ---- the three status LEDs ----
  Gate.prototype.peerPresent = function (now) { return this.ctrl.roles.connected(now); };
  Gate.prototype.gateState = function (now) {
    if (!this.audioOk) return GS_AUDIO_FAULT;
    if (this.ctrl.phase !== PH_IDLE) return this.ctrl.following ? GS_SLAVE : GS_MASTER;
    if (this.ctrl.roles.role === ROLE_SLAVE) return GS_SLAVE;
    if (this.peerPresent(now)) return this.ctrl.roles.role === ROLE_MASTER ? GS_MASTER : GS_NO_MASTER;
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
    if (this.peerPresent(now)) this.peerSeen = true;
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
    while (this.rx.length) { this.ctrl.heardByte(now); this.ctrl.line(this.rx.shift(), now); }
    this.ctrl.pedal(this._footDown(now), now);
    this.ctrl.update(now);
    this._pingLight(now);
    this._updateStatus(now);
    if (this.volUpDown && this.volDownDown) {                           // both volume buttons together: show the batteries
      if (this.bothSince === 0) this.bothSince = now;
      if (!this.bothSent && now - this.bothSince >= CFG.CHECK_HOLD_MS) { this.bothSent = true; this._sendLightCheck(); }
    } else { this.bothSince = 0; this.bothSent = false; }
  };

  return {
    CFG: CFG, Proto: Proto, RoleTracker: RoleTracker, RunController: RunController, Sim: Sim, Gate: Gate, Light: Light,
    classifyBattery: classifyBattery, nextBatteryLevel: nextBatteryLevel, mulberry32: mulberry32, gaugeLeds: gaugeLeds, LightView: LightView,
    ROLE_NONE: ROLE_NONE, ROLE_MASTER: ROLE_MASTER, ROLE_SLAVE: ROLE_SLAVE,
    BAT_UNKNOWN: BAT_UNKNOWN, BAT_CRITICAL: BAT_CRITICAL, BAT_LOW: BAT_LOW, BAT_MEDIUM: BAT_MEDIUM, BAT_GOOD: BAT_GOOD,
    LINK_UNKNOWN: LINK_UNKNOWN, LINK_CONNECTED: LINK_CONNECTED, LINK_LOST: LINK_LOST,
    PH_IDLE: PH_IDLE, PH_READY: PH_READY, PH_WAIT: PH_WAIT, PH_GO: PH_GO, PH_DROPPED: PH_DROPPED,
    GS_AUDIO_FAULT: GS_AUDIO_FAULT, GS_MASTER: GS_MASTER, GS_SLAVE: GS_SLAVE, GS_NO_MASTER: GS_NO_MASTER, GS_ALONE: GS_ALONE, GS_WAITING: GS_WAITING,
    GATE_IDS: GATE_IDS, LIGHT_MACS: LIGHT_MACS, RING_COLORS: RING_COLORS, hex8: hex8
  };
});
