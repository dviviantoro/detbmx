// Checks the website's gate controller simulator (docs/assets/gate-core.js):
//   1. it gives the same answers as the REAL firmware headers (lib/gate_protocol) for a script of calls
//      (tools/gate-scenarios.txt, compared with tools/gate-scenarios.expected.txt and, when a C++ compiler is
//       there, with a fresh run of tools/gate-check.cpp)
//   2. a whole world of two gates, two lights, a cable and two pedals behaves as the README says
//   3. over thousands of starts it shows the same numbers as the C++ start simulation (tools/simulate_start.cpp)
//
//   node tools/gate-test.js
'use strict';
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const G = require('../docs/assets/gate-core.js');
const { CFG, Proto, StartCoordinator } = G;

let pass = 0, fail = 0;
const ok = (c, name, extra) => { if (c) pass++; else { fail++; console.log('FAIL:', name, extra === undefined ? '' : JSON.stringify(extra)); } };
const near = (a, b, tol) => Math.abs(a - b) <= tol;

// ------------------------------------------------------------------ 1. the script, against the C++ headers
function runScript(text) {
  const out = [], co = {}, views = {};
  for (let line of text.split('\n')) {
    line = line.replace(/\r$/, '');
    if (line === '' || line[0] === '#') { out.push(line); continue; }
    const w = line.split(/\s+/), op = w[0];
    const hex = (s) => parseInt(s, 16) >>> 0;
    if (op === 'new') co[w[1]] = new StartCoordinator(hex(w[2]));
    else if (op === 'master') out.push(`master ${w[1]} ${co[w[1]].beginAsMaster(+w[2], +w[3], +w[4]) ? 'ok' : 'no'}`);
    else if (op === 'start') {
      const d = co[w[1]].onStart(hex(w[2]), +w[3], +w[4], w[5] !== '0', +w[6]);
      out.push(`start ${w[1]} begin=${+d.beginRun} delay=${d.delayMs} ack=${+d.sendAck} nonce=${d.ackNonce}`);
    } else if (op === 'ack') { co[w[1]].onAck(hex(w[2]), +w[3]); out.push(`ack ${w[1]} acked=${+co[w[1]].acked}`); }
    else if (op === 'resend') { const r = co[w[1]].shouldResend(+w[2]); out.push(`resend ${w[1]} ${+r} sends=${co[w[1]].sends}`); }
    else if (op === 'finish') { co[w[1]].finish(); out.push(`finish ${w[1]} role=${co[w[1]].role}`); }
    else if (op === 'role') out.push(`role ${w[1]} ${co[w[1]].role}`);
    else if (op === 'parse') {
      const m = Proto.parseBus(line.length > 6 ? line.slice(6) : '');
      out.push(m ? `parse ${m.kind} from=${G.hex8(m.from)} delay=${m.delayMs} nonce=${m.nonce}` : 'parse invalid');
    } else if (op === 'fmt') {
      if (w[1] === 'presence') out.push('fmt ' + Proto.formatPresence(hex(w[2])));
      else if (w[1] === 'start') out.push('fmt ' + Proto.formatStart(hex(w[2]), +w[3], +w[4]));
      else out.push('fmt ' + Proto.formatAck(hex(w[2]), +w[3]));
    } else if (op === 'lightgo') out.push('lightgo ' + +Proto.isLightGo(line.length > 8 ? line.slice(8) : ''));
    else if (op === 'lightstatus') out.push('lightstatus ' + Proto.formatLightStatus(+w[1], +w[2]));
    else if (op === 'lightcheck') out.push('lightcheck ' + Proto.LIGHT_CHECK);
    else if (op === 'lightparse') {
      const m = Proto.parseLight(line.length > 11 ? line.slice(11) : '');
      out.push(m ? `lightparse ${m.kind} dv=${m.deciVolts} level=${m.level}` : 'lightparse invalid');
    } else if (op === 'gauge') out.push('gauge ' + G.gaugeLeds(+w[1], +w[2], +w[3]));
    else if (op === 'view') {
      const sub = w[1], name = w[2];
      if (sub === 'new') views[name] = new G.LightView();
      else if (sub === 'begin') views[name].begin(+w[3], +w[4], +w[5]);
      else if (sub === 'own') views[name].setOwn(+w[3], +w[4]);
      else if (sub === 'ctrl') views[name].setController(+w[3], +w[4], +w[5]);
      else if (sub === 'check') views[name].requestCheck(+w[3]);
      else if (sub === 'checking') out.push(`checking ${name} ${w[3]} ${+views[name].checking(+w[3])}`);
      else if (sub === 'frame') out.push(`frame ${name} ${w[3]} ` + views[name].frame(+w[3]).map((r) => `${r.tint}:${r.leds}`).join(' '));
    }
    else throw new Error('unknown op ' + op);
  }
  return out;
}
const script = fs.readFileSync(path.join(__dirname, 'gate-scenarios.txt'), 'utf8');
const expected = fs.readFileSync(path.join(__dirname, 'gate-scenarios.expected.txt'), 'utf8').replace(/\n$/, '').split('\n');
const mine = runScript(script.replace(/\n$/, ''));
ok(mine.length === expected.length, 'script: same number of lines as the C++ answers', [mine.length, expected.length]);
let shown = 0;
for (let i = 0; i < Math.min(mine.length, expected.length); i++) {
  if (mine[i] !== expected[i] && shown++ < 8) ok(false, `script line ${i + 1}: "${mine[i]}" should be "${expected[i]}"`);
}
ok(shown === 0, 'script: every line equals the C++ answer');
// is the stored C++ answer still what the real headers say?
try {
  const exe = path.join(require('os').tmpdir(), 'gate-check-' + process.pid);
  cp.execFileSync('c++', ['-std=c++17', '-I' + path.join(__dirname, '..', 'lib', 'gate_protocol'), path.join(__dirname, 'gate-check.cpp'), '-o', exe], { stdio: 'pipe' });
  const fresh = cp.execFileSync(exe, { input: script, encoding: 'utf8' }).replace(/\n$/, '').split('\n');
  ok(JSON.stringify(fresh) === JSON.stringify(expected), 'script: tools/gate-scenarios.expected.txt is what the current headers answer (rerun gate-check if not)');
  fs.unlinkSync(exe);
} catch (e) { console.log('note: no C++ compiler, the stored C++ answers were used'); }

// ------------------------------------------------------------------ 2. the world
function world(opts) {
  opts = opts || {};
  const log = [], audio = [], events = [], wires = [];
  const sim = new G.Sim({ seed: opts.seed || 1, onLog: (g, t, ms) => log.push([g, t, ms]), onAudio: (g, c, v) => audio.push([sim.now, g, c, v]),
                          onEvent: (e) => events.push(Object.assign({ at: sim.now }, e)), onWire: (w) => wires.push(Object.assign({ at: sim.now }, w)) });
  if (opts.volume0 != null) sim.gates[0].volume = opts.volume0;
  [0, 1].forEach((i) => { if (opts['gate' + i] !== false) sim.setGatePower(i, true); if (opts['light' + i] !== false) sim.setLightPower(i, true); });
  sim.advanceTo(opts.settle == null ? 8000 : opts.settle);
  return { sim, log, audio, events, wires, g: sim.gates, l: sim.lights };
}
const hold = (sim, i, ms) => { sim.gates[i].setPedal(true); sim.advanceBy(ms); sim.gates[i].setPedal(false); };
const until = (sim, fn, maxMs) => { const end = sim.now + maxMs; while (sim.now < end && !fn()) sim.advanceBy(1); return fn(); };
const drops = (w) => w.events.filter((e) => e.type === 'dropped' && e.why === 'go');

// --- boot and the status lights
{
  const w = world({ settle: 0 });
  w.sim.advanceTo(100); ok(w.g[0].leds.join() === 'red,red,red', 'boot test shows red', w.g[0].leds);
  w.sim.advanceTo(400); ok(w.g[0].leds.join() === 'green,green,green', 'boot test shows green', w.g[0].leds);
  w.sim.advanceTo(700); ok(w.g[0].leds.join() === 'blue,blue,blue', 'boot test shows blue', w.g[0].leds);
  ok(w.g[0].magnet === true, 'the gate is held from the start of setup()');
  w.sim.advanceTo(1500);
  ok(w.g[0].leds[1] === 'purple' || w.g[0].leds[1] === 'green', 'LED 2 purple or already green just after boot', w.g[0].leds);
  w.sim.advanceTo(8000);
  ok(w.g[0].leds.join() === 'green,green,green' && w.g[1].leds.join() === 'green,green,green', 'both gates: battery, light and gate all green', [w.g[0].leds, w.g[1].leds]);
  ok(w.l.every((l) => l.rings.every((r) => !r)), 'rings are dark when idle');
  ok(w.log.some((r) => /\[BOOT\] gate controller 1a2b3c4d/.test(r[1])), 'boot line with the id');
  ok(w.log.some((r) => /light indicator connected/.test(r[1])), 'log says the light answers');
}
{ // purple until the other gate is heard; without one, yellow after 5 s
  const w = world({ gate1: false, light1: false, settle: 2000 });
  ok(w.g[0].leds[2] === 'purple', 'alone: LED 3 purple at first', w.g[0].leds);
  w.sim.advanceTo(7000);
  ok(w.g[0].leds[2] === 'yellow', 'alone: LED 3 yellow after the grace time', w.g[0].leds);
}
{ // battery colours, with hysteresis
  const w = world({ settle: 3000 });
  const level = (v, settleMs) => { w.g[0].setBattery(v); w.sim.advanceBy(settleMs || 20000); return w.g[0].leds[0]; };
  ok(level(12.3) === 'green', 'battery 12.3 V green');
  ok(level(11.0) === 'yellow', 'battery 11.0 V yellow');
  ok(level(10.5) === 'red', 'battery 10.5 V red');
  let seen = new Set();
  w.g[0].setBattery(9.5); for (let k = 0; k < 40; k++) { w.sim.advanceBy(100); seen.add(w.g[0].leds[0]); }
  ok(seen.has('red') && seen.has('off'), 'battery 9.5 V blinks red', [...seen]);
  ok(level(0) === 'purple', 'no battery reading: purple');
  ok(level(11.0) === 'yellow', 'back on 11.0 V yellow');
  ok(level(11.45) === 'yellow', 'hysteresis: 11.45 V is not enough to be green again');
  ok(level(11.6) === 'green', 'hysteresis: 11.6 V is green');
}

// --- one pedal starts both gates
{
  const w = world({ seed: 3 });
  const t0 = w.sim.now;
  hold(w.sim, 0, 450);
  ok(w.g[0].phase === 'idle' && w.g[1].phase === 'idle', 'a tap shorter than 0.5 s starts nothing');
  w.sim.advanceBy(300);
  const t1 = w.sim.now;
  w.g[0].setPedal(true);
  w.sim.advanceBy(CFG.FOOT_HOLD_MS - 5); ok(w.g[0].phase === 'idle' && w.g[0].pedalHeldMs() > 400, 'held 495 ms: still nothing, the progress shows');
  w.sim.advanceBy(10);
  ok(w.g[0].leds[2] === 'white', 'gate 1 LED 3 white: this gate started the run', w.g[0].leds);
  w.sim.advanceBy(20);
  ok(w.g[1].leds[2] === 'blue', 'gate 2 LED 3 blue: following', w.g[1].leds);
  ok(w.g[0].phase === 'ready' && w.g[1].phase === 'ready', 'both gates play "ready"');
  ok(w.audio.filter((a) => a[2] === 'ready').length === 2, 'two speakers got the ready voice', w.audio);
  ok(w.g[0].magnet && w.g[1].magnet, 'the gates are still held');
  w.g[0].setPedal(false);
  w.sim.advanceTo(w.sim.now + 5000);
  ok(w.g[0].audioPlaying(), 'the voice is still talking after 5 s');
  const delay = w.g[0].randomDelay;
  ok(delay >= 2000 && delay <= 6000 && w.g[1].randomDelay === delay, 'one random delay for both gates, 2 to 6 s', [delay, w.g[1].randomDelay]);
  ok(until(w.sim, () => drops(w).length === 2, 20000), 'both gates drop');
  const d = drops(w);
  const sinceHold = d[0].at - (t1 + CFG.FOOT_HOLD_MS);
  ok(near(sinceHold, CFG.READY_CLIP_MS + CFG.AUDIO_FLUSH_MS + delay, 30), 'go comes after the voice and the random delay', [sinceHold, CFG.READY_CLIP_MS + CFG.AUDIO_FLUSH_MS + delay]);
  ok(Math.abs(d[0].at - d[1].at) <= 10, 'both gates drop within 10 ms', [d[0].at, d[1].at]);
  ok(!w.g[0].magnet && !w.g[1].magnet, 'both magnets let go');
  const goAt = d[0].at;
  w.sim.advanceTo(goAt + 20);
  ok(w.l[0].rings.join() === 'true,false,false,false', 'light 1: red first', w.l[0].rings);
  w.sim.advanceTo(goAt + 130); ok(w.l[0].rings.join() === 'true,true,false,false', 'light 1: then yellow', w.l[0].rings);
  w.sim.advanceTo(goAt + 230); ok(w.l[0].rings.join() === 'true,true,true,false', 'light 1: yellow again');
  w.sim.advanceTo(goAt + 330); ok(w.l[0].rings.join() === 'true,true,true,true', 'light 1: green');
  w.sim.advanceTo(goAt + 5200); ok(w.l[0].rings.every(Boolean), 'the rings stay on for 5 s after green');
  w.sim.advanceTo(goAt + 5400); ok(w.l[0].rings.every((r) => !r), 'the rings go out 5 s after green', w.l[0].rings);
  ok(w.l[0].goCount === 1 && w.l[1].goCount === 1, 'each light ran once');
  ok(w.log.some((r) => r[0] === 0 && /\[ESP-NOW\] go delivered/.test(r[1])), 'the gate logs that go was delivered');
  const held = w.events.filter((e) => e.type === 'held' && e.why === 'run');
  ok(held.length === 2 && near(held[0].at - goAt, CFG.GATE_DROP_MS, 5), 'the magnets hold again 4 s after go', held.map((e) => e.at - goAt));
  ok(w.g[0].magnet && w.g[1].magnet && w.g[0].phase === 'idle', 'idle again');
  ok(w.g[0].leds[2] === 'green' && w.g[1].leds[2] === 'green', 'LED 3 is green again');
  ok(w.audio.filter((a) => a[2] === 'go').length === 2, 'both speakers said go');
}

// --- the pedal must be released before the next run; pressing during a run does nothing
{
  const w = world({ seed: 5 });
  w.g[0].setPedal(true);
  w.sim.advanceBy(600);
  ok(until(w.sim, () => drops(w).length === 2, 20000), 'run 1 happens (pedal still held)');
  ok(until(w.sim, () => w.g[0].phase === 'idle', 6000), 'run 1 is over');
  w.sim.advanceBy(2000);
  ok(w.g[0].phase === 'idle' && w.g[0].foot.latched, 'a pedal that stayed down does not start another run');
  w.g[0].setPedal(false); w.sim.advanceBy(50);
  ok(!w.g[0].foot.latched, 'released: armed again');
  // pressing during a run is latched away, not queued
  hold(w.sim, 1, 600);
  w.sim.advanceBy(100);
  ok(w.g[0].phase === 'ready' && w.g[1].phase === 'ready', 'a start from the other gate works');
  w.g[0].setPedal(true); w.sim.advanceBy(900); w.g[0].setPedal(false);
  ok(w.sim.runs === 2, 'a pedal pressed during a run starts nothing (2 runs only)', w.sim.runs);
}

// --- the cable between the gates is cut
{
  const w = world({ seed: 7 });
  w.sim.setBusPlugged(false);
  w.sim.advanceBy(CFG.PEER_TIMEOUT_MS + 1500);
  ok(w.g[0].leds[2] === 'yellow' && w.g[1].leds[2] === 'yellow', 'cable cut: LED 3 yellow on both', [w.g[0].leds, w.g[1].leds]);
  ok(w.log.some((r) => /other gate not heard/.test(r[1])), 'log: other gate not heard');
  hold(w.sim, 0, 600);
  until(w.sim, () => drops(w).length >= 1, 20000);
  w.sim.advanceBy(8000);
  ok(drops(w).length === 1 && drops(w)[0].i === 0, 'cable cut: only the gate whose pedal was held drops', drops(w));
  w.sim.setBusPlugged(true);
  w.sim.advanceBy(2500);
  ok(w.g[0].leds[2] === 'green' && w.g[1].leds[2] === 'green', 'cable back: green again');
  hold(w.sim, 1, 600);
  ok(until(w.sim, () => drops(w).length === 3, 20000), 'cable back: gates start together again');
}

// --- no sound files: the gate refuses to start and goes quiet on the bus
{
  const w = world({ settle: 100 });
  w.sim.setGatePower(0, false); w.g[0].setAudioFiles(false); w.sim.setGatePower(0, true);
  w.sim.advanceTo(w.sim.now + 9000);
  ok(w.g[0].audioOk === false, 'audio fault is detected at boot');
  const faults = new Set(); for (let k = 0; k < 20; k++) { w.sim.advanceBy(50); faults.add(w.g[0].leds[2]); }
  ok(faults.has('red') && faults.has('off'), 'audio fault: LED 3 blinks red', [...faults]);
  ok(w.log.some((r) => /starts are DISABLED/.test(r[1])), 'log says starts are disabled');
  ok(w.g[1].leds[2] === 'yellow', 'the other gate shows it as missing (it stays silent)', w.g[1].leds);
  hold(w.sim, 0, 700); w.sim.advanceBy(500);
  ok(w.g[0].phase === 'idle', 'the gate with the audio fault does not start');
  hold(w.sim, 1, 600); w.sim.advanceBy(9000);
  ok(w.g[0].phase === 'idle' && w.log.some((r) => /start ignored: audio unavailable/.test(r[1])), 'it also ignores a start from the other gate');
  ok(w.g[0].magnet, 'and keeps its gate held');
}

// --- the light indicator link
{
  const w = world({ seed: 9 });
  w.sim.setLightPower(0, false);
  w.sim.advanceBy(CFG.LIGHT_TIMEOUT_MS + 1500);
  ok(w.g[0].leds[1] === 'red', 'light switched off: LED 2 red', w.g[0].leds);
  ok(w.g[1].leds[1] === 'green', 'the other light is still fine');
  w.sim.setLightPower(0, true); w.sim.advanceBy(4000);
  ok(w.g[0].leds[1] === 'green', 'light back on: LED 2 green again', w.g[0].leds);
}
// --- the batteries shown on the light's rings
{ // after power-up the lights show both batteries for a moment, then go dark
  const w = world({ settle: 0 });
  w.sim.advanceTo(2500);
  const g = w.l[0].gauge;
  ok(g[3].tint === 'green' && g[3].leds >= 8, 'at power-up ring 4 shows the controller battery (12.3 V green)', g[3]);
  ok(g[2].tint === 'green' && g[2].leds >= 8, 'at power-up ring 3 shows the light battery (12.2 V green)', g[2]);
  ok(g[0].leds === 0 && g[1].leds === 0, 'rings 1 and 2 stay dark');
  w.sim.advanceTo(9000);
  ok(w.l[0].gauge.every((r) => r.leds === 0), 'after the check the rings go dark again', w.l[0].gauge);
}
{ // ring 4 is the CONTROLLER's battery, ring 3 the light's own
  const w = world({ settle: 3000 });
  w.g[0].setBattery(11.0); w.l[0].setBattery(12.5);
  w.sim.advanceBy(15000);
  w.g[0].holdBothVolume(1300);
  w.sim.advanceBy(2500);
  const g = w.l[0].gauge;
  ok(g[3].tint === 'yellow' && g[3].leds === 5, 'controller 11.0 V: ring 4 yellow, 5 LEDs', g[3]);
  ok(g[2].tint === 'green' && g[2].leds === 12, 'light 12.5 V: ring 3 green, 12 LEDs', g[2]);
  ok(w.log.some((r) => /battery check requested/.test(r[1])), 'the controller logs the check request');
  ok(w.l[1].gauge.every((r) => r.leds === 0), 'the other light does not show anything');
  w.sim.advanceBy(CFG.CHECK_MS + 500);
  ok(w.l[0].gauge.every((r) => r.leds === 0), 'the check ends by itself', w.l[0].gauge);
}
{ // one volume button alone changes the volume and shows nothing; the volume stays put while both are held
  const w = world({ settle: 3000 });
  const v0 = w.g[0].volume;
  w.g[0].holdBothVolume(1300);
  w.sim.advanceBy(2500);
  ok(w.g[0].volume === v0, 'both volume buttons together do not change the volume', [v0, w.g[0].volume]);
  ok(w.l[0].gauge[3].leds > 0, 'but the light shows the batteries');
}
{ // trouble shows without asking: low flashes now and then, critical blinks
  const w = world({ settle: 12000 });
  w.l[0].setBattery(10.5); w.sim.advanceBy(20000);
  let lit = 0, seen = 0;
  for (let k = 0; k < 40; k++) { w.sim.advanceBy(100); seen++; if (w.l[0].gauge[2].leds > 0) lit++; }
  ok(w.l[0].gauge[2].tint === 'red' || lit > 0, 'a low light battery shows red on ring 3 now and then');
  ok(lit > 0 && lit < seen / 4, 'low: only a short flash every 2 s', [lit, seen]);
  w.l[0].setBattery(9.8); w.sim.advanceBy(20000);
  let on = 0, off = 0;
  for (let k = 0; k < 40; k++) { w.sim.advanceBy(100); if (w.l[0].gauge[2].leds > 0) on++; else off++; }
  ok(on > 5 && off > 5, 'critical: ring 3 blinks', [on, off]);
  w.l[0].setBattery(12.4); w.sim.advanceBy(20000);
  let any = 0;
  for (let k = 0; k < 40; k++) { w.sim.advanceBy(100); if (w.l[0].gauge[2].leds > 0) any++; }
  ok(any === 0, 'a good battery shows nothing outside a check', any);
}
{ // the controller's trouble shows on ring 4 of ITS light, and goes away when the controller is off
  const w = world({ settle: 12000 });
  w.g[0].setBattery(10.5); w.sim.advanceBy(25000);
  let lit = 0;
  for (let k = 0; k < 30; k++) { w.sim.advanceBy(100); if (w.l[0].gauge[3].leds > 0) lit++; }
  ok(lit > 0, 'a low controller battery flashes on ring 4 of its own light', lit);
  ok(w.l[1].gauge.every((r) => r.leds === 0), 'the other light stays dark');
  w.sim.setGatePower(0, false); w.sim.advanceBy(CFG.CONTROLLER_STALE_MS + 1500);
  lit = 0;
  for (let k = 0; k < 30; k++) { w.sim.advanceBy(100); if (w.l[0].gauge[3].leds > 0) lit++; }
  ok(lit === 0, 'controller off: its ring is dropped instead of showing an old reading', lit);
}
{ // no battery wire on the light: purple during a check, silent otherwise
  const w = world({ settle: 3000 });
  w.l[0].setBattery(0); w.sim.advanceBy(3000);
  w.g[0].holdBothVolume(1300); w.sim.advanceBy(2000);
  ok(w.l[0].gauge[2].tint === 'purple' && w.l[0].gauge[2].leds === 3, 'no light battery reading: 3 purple LEDs on ring 3', w.l[0].gauge[2]);
  w.sim.advanceBy(CFG.CHECK_MS + 500);
  ok(w.l[0].gauge.every((r) => r.leds === 0), 'and nothing when not asked');
}
{ // a start has priority over the batteries
  const w = world({ seed: 4, settle: 3000 });
  w.g[0].holdBothVolume(1300); w.sim.advanceBy(1500);
  hold(w.sim, 0, 600);
  until(w.sim, () => w.l[0].lit > 0, 20000);
  ok(w.l[0].lit > 0 && w.l[0].gauge.every((r) => r.leds === 0), 'during a start the gauge is dropped for the sequence', w.l[0].gauge);
}

{ // not paired: the gate still drops, the light stays dark
  const w = world({ seed: 11 });
  w.g[0].setPairing(null); w.sim.advanceBy(1500);
  ok(w.g[0].leds[1] === 'red', 'not paired: LED 2 red');
  hold(w.sim, 0, 600);
  ok(until(w.sim, () => drops(w).length === 2, 20000), 'not paired: the gates still drop');
  w.sim.advanceBy(1000);
  ok(w.l[0].goCount === 0 && w.l[1].goCount === 1, 'not paired: its light stays dark, the other light runs', [w.l[0].goCount, w.l[1].goCount]);
  ok(w.log.some((r) => /no light indicator paired, go not sent/.test(r[1])), 'log says go was not sent');
}
{ // paired with the other gate's light: the wrong light runs
  const w = world({ seed: 12 });
  w.g[0].setPairing(1); w.sim.advanceBy(1500);
  hold(w.sim, 0, 600);
  until(w.sim, () => drops(w).length === 2, 20000); w.sim.advanceBy(1000);
  ok(w.l[0].goCount === 0 && w.l[1].goCount === 2, 'a mix-up: light 2 runs for both gates, light 1 never', [w.l[0].goCount, w.l[1].goCount]);
}
{ // paired with an address nothing answers
  const w = world({ seed: 13 });
  w.g[0].setPairing('wrong'); w.sim.advanceBy(5000);
  ok(w.g[0].leds[1] === 'red', 'unknown address: LED 2 red');
  hold(w.sim, 0, 600);
  until(w.sim, () => drops(w).length === 2, 20000); w.sim.advanceBy(300);
  ok(w.log.some((r) => r[0] === 0 && /go FAILED/.test(r[1])), 'the gate logs that go FAILED');
}

// --- power: the gate drops when the controller loses power
{
  const w = world({ seed: 14 });
  w.sim.setGatePower(0, false);
  ok(!w.g[0].magnet && w.events.some((e) => e.type === 'dropped' && e.why === 'power' && e.i === 0), 'switching the controller off lets the gate go');
  ok(w.g[0].leds.join() === 'off,off,off', 'LEDs are dark');
  w.sim.setGatePower(0, true);
  ok(w.g[0].magnet, 'switching it on holds the magnet at once');
  w.sim.advanceBy(7000);
  ok(w.g[0].leds.join() === 'green,green,green', 'and it is ready again', w.g[0].leds);
}
{ // switched off in the middle of a run: it simply stops, the other gate carries on
  const w = world({ seed: 15 });
  hold(w.sim, 0, 600); w.sim.advanceBy(2000);
  w.sim.setGatePower(1, false);
  until(w.sim, () => drops(w).some((d) => d.i === 0), 20000);
  ok(drops(w).length === 1 && drops(w)[0].i === 0, 'one gate dies mid-run: the other still drops, the dead one never does');
}

// --- volume
{
  const w = world({ seed: 16 });
  for (let k = 0; k < 6; k++) w.g[0].tapVolume(+1);
  ok(w.g[0].volume === 10, 'volume stops at 10', w.g[0].volume);
  for (let k = 0; k < 14; k++) w.g[0].tapVolume(-1);
  ok(w.g[0].volume === 0, 'volume stops at 0');
  w.g[0].tapVolume(+1); w.g[0].tapVolume(+1); w.g[0].tapVolume(+1);
  ok(near(w.g[0].gain(), 0.09, 1e-9), 'volume 3 gives a gain of 3²/10²');
  w.sim.setGatePower(0, false); w.sim.setGatePower(0, true);
  ok(w.g[0].volume === 3, 'the volume is kept through a power cycle');
  w.sim.advanceBy(4000);
  hold(w.sim, 0, 600);
  w.sim.advanceBy(800);
  ok(w.audio.some((a) => a[1] === 0 && a[2] === 'ready' && a[3] === 3), 'the clip is played at that volume', w.audio);
}

// --- both pedals at the same moment
function tieStats(runs, offset, loss, seed0) {
  let both = 0, within10 = 0, over100 = 0, worst = 0, onlyOne = 0;
  for (let r = 0; r < runs; r++) {
    const w = world({ seed: seed0 + r, settle: 5200 });
    w.sim.setBusLoss(loss || 0);
    w.g[0].setPedal(true); if (offset === 0) w.g[1].setPedal(true); else w.sim.at(w.sim.now + 1 + offset, () => w.g[1].setPedal(true));   // the first look at the pedal is in the next millisecond
    w.sim.advanceBy(CFG.FOOT_HOLD_MS + offset + 5);
    w.g[0].setPedal(false); w.g[1].setPedal(false);
    until(w.sim, () => drops(w).length === 2 || (w.g[0].phase === 'idle' && w.g[1].phase === 'idle' && w.sim.now > 6000 + w.g[0].bootAt + 900), 25000);
    const d = drops(w);
    if (d.length === 2) { both++; const sk = Math.abs(d[0].at - d[1].at); worst = Math.max(worst, sk); if (sk <= 10) within10++; if (sk > 100) over100++; }
    else if (d.length === 1) onlyOne++;
  }
  return { both, within10, over100, worst, onlyOne };
}
{
  const N = 600;
  const a = tieStats(N, 0, 0, 100);
  ok(a.both + a.onlyOne === N, 'tie at the same millisecond: every run ended', a);
  // the C++ simulation of the same thing: about 19 % of exact ties leave the gates more than 100 ms apart
  ok(a.over100 / N > 0.12 && a.over100 / N < 0.27, 'tie in the same millisecond: about 1 in 5 starts leaves the gates >100 ms apart (C++ sim: 19 %)', a.over100 / N);
  ok(a.within10 / N > 0.68 && a.within10 / N < 0.9, 'tie in the same millisecond: about 79 % of starts agree within 10 ms (C++ sim: 79 %)', a.within10 / N);
  const b = tieStats(300, 1, 0, 900);
  ok(b.over100 === 0 && b.worst <= 100, 'pedals 1 ms apart: never more than 100 ms (C++ sim: 82 ms)', b);
  const c = tieStats(400, 0, 30, 5000);
  ok(c.both === 400 || c.onlyOne > 0, 'a tie with 30 % lost messages still ends', c);
}
{ // one pedal, noisy cable: C++ sim gives 8.9 % over 100 ms at 30 % loss
  let over = 0, N = 600;
  for (let r = 0; r < N; r++) {
    const w = world({ seed: 20000 + r, settle: 5200 });
    w.sim.setBusLoss(30);
    hold(w.sim, 0, 520);
    until(w.sim, () => drops(w).length === 2 || w.sim.now > w.g[0].bootAt + 40000, 40000);
    const d = drops(w); if (d.length === 2 && Math.abs(d[0].at - d[1].at) > 100) over++;
  }
  ok(over / N > 0.04 && over / N < 0.16, 'one pedal, 30 % lost messages: about 9 % of starts leave the gates >100 ms apart (C++ sim: 8.9 %)', over / N);
}

console.log(fail ? 'FAILED' : 'ALL OK', pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
