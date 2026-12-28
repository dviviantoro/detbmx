// Checks the website's gate controller simulator (docs/assets/gate-core.js):
//   1. it gives the same answers as the REAL firmware headers (lib/gate_protocol) for a script of calls
//      (tools/gate-scenarios.txt, compared with tools/gate-scenarios.expected.txt and, when a C++ compiler is
//       there, with a fresh run of tools/gate-check.cpp)
//   2. a whole world of two gates, two lights, a cable and two pedals behaves as the README says
//
//   node tools/gate-test.js
'use strict';
const fs = require('fs');
const path = require('path');
const cp = require('child_process');
const G = require('../docs/assets/gate-core.js');
const { CFG, Proto, RunController } = G;

let pass = 0, fail = 0;
const ok = (c, name, extra) => { if (c) pass++; else { fail++; console.log('FAIL:', name, extra === undefined ? '' : JSON.stringify(extra)); } };
const near = (a, b, tol) => Math.abs(a - b) <= tol;

// ------------------------------------------------------------------ 1. the script, against the C++ headers
function runScript(text) {
  const out = [], boards = {}, views = {};
  function board(name) {
    const b = { playing: false, random: 4000 };
    b.run = new RunController({
      send: (line) => out.push(`${name} send ${line}`),
      play: (sound) => out.push(`${name} play ${sound}`),
      soundPlaying: () => b.playing,
      magnet: (hold) => out.push(`${name} magnet ${hold ? 'hold' : 'release'}`),
      lightGo: () => out.push(`${name} light`),
      randomMs: (lo, hi) => Math.min(hi, Math.max(lo, b.random)),
      log: (t) => out.push(`${name} log ${t}`)
    });
    return b;
  }
  for (let line of text.split('\n')) {
    line = line.replace(/\r$/, '');
    if (line === '' || line[0] === '#') { out.push(line); continue; }
    const w = line.split(/\s+/), op = w[0];
    const hex = (s) => parseInt(s, 16) >>> 0;
    if (op === 'new') { boards[w[1]] = board(w[1]); boards[w[1]].run.begin(hex(w[2]), w[3] !== '0', +w[4]); }
    else if (op === 'pedal') boards[w[1]].run.pedal(w[2] !== '0', +w[3]);
    else if (op === 'line') boards[w[1]].run.line(w[3], +w[2]);
    else if (op === 'byte') boards[w[1]].run.heardByte(+w[2]);
    else if (op === 'update') boards[w[1]].run.update(+w[2]);
    else if (op === 'tick') { for (let t = +w[2]; t <= +w[3]; t += +w[4]) boards[w[1]].run.update(t >>> 0); }
    else if (op === 'sound') boards[w[1]].playing = w[2] !== '0';
    else if (op === 'random') boards[w[1]].random = +w[2];
    else if (op === 'state') {
      const c = boards[w[1]].run;
      out.push(`state ${w[1]} ${c.phase} role=${c.roles.role} connected=${+c.roles.connected(+w[2])} following=${+c.following}`);
    } else if (op === 'fmt') {
      out.push('fmt ' + (w[1] === 'role' ? Proto.formatRole(hex(w[2]), +w[3], +w[4]) : Proto.formatRun(hex(w[2]), +w[3], +w[4])));
    } else if (op === 'parse') {
      const text = line.length > 6 ? line.slice(6) : '';
      const role = Proto.parseRole(text), run = Proto.parseRun(text);
      if (role) out.push(`parse role from=${G.hex8(role.from)} role=${role.role} claim=${role.claim}`);
      else if (run) out.push(`parse run from=${G.hex8(run.from)} run=${run.run} step=${run.step}`);
      else out.push('parse invalid');
    } else if (op === 'lightgo') out.push('lightgo ' + +Proto.isLightGo(line.length > 8 ? line.slice(8) : ''));
    else if (op === 'lightstatus') out.push('lightstatus ' + Proto.formatLightStatus(+w[1], +w[2], +(w[3] || 0)));
    else if (op === 'lightcheck') out.push('lightcheck ' + Proto.LIGHT_CHECK);
    else if (op === 'lightparse') {
      const m = Proto.parseLight(line.length > 11 ? line.slice(11) : '');
      out.push(m ? `lightparse ${m.kind} dv=${m.deciVolts} level=${m.level}` + (m.state ? ` state=${m.state}` : '') : 'lightparse invalid');
    } else if (op === 'gauge') out.push('gauge ' + G.gaugeLeds(+w[1], +w[2], +w[3]));
    else if (op === 'view') {
      const sub = w[1], name = w[2];
      if (sub === 'new') views[name] = new G.LightView();
      else if (sub === 'begin') views[name].begin(+w[3], +w[4], +w[5]);
      else if (sub === 'own') views[name].setOwn(+w[3], +w[4]);
      else if (sub === 'ctrl') views[name].setController(+w[3], +w[4], +w[5], +(w[6] || 0));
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
// hold pedal i until it is the master, then let the two announcements finish
const master = (w, i) => { hold(w.sim, i, CFG.MASTER_HOLD_MS + 100); w.sim.advanceBy(4000); };
const idle = (w) => w.g.every((g) => !g.on || g.phase === 'idle');
const doing = (w) => w.g.map((g) => g.gateState(g.ms()));
const links = (w) => w.g.map((g) => g._lightLink());

// --- boot
{
  const w = world({ settle: 0 });
  w.sim.advanceTo(100);
  ok(w.g[0].magnet === true, 'the gate is held from the start of setup()');
  ok(w.log.some((r) => /\[BOOT\] gate controller 1a2b3c4d/.test(r[1])), 'no light test at start: the program runs within 0.1 s');
  w.sim.advanceTo(8000);
  ok(doing(w).join() === 'noMaster,noMaster' && links(w).every((l) => l === G.LINK_CONNECTED) && w.g.every((g) => g.level === G.BAT_GOOD),
     'both gates: battery good, light answering, no master yet', [doing(w), links(w), w.g.map((g) => g.level)]);
  ok(w.l.every((l) => l.rings.every((r) => !r)), 'rings are dark when idle');
  ok(w.log.some((r) => /light indicator connected/.test(r[1])), 'log says the light answers');
}
{ // waiting until the other gate is heard; without one, alone after 5 s
  const w = world({ gate1: false, light1: false, settle: 2000 });
  ok(doing(w)[0] === 'waiting', 'alone: waiting at first', doing(w)[0]);
  w.sim.advanceTo(7000);
  ok(doing(w)[0] === 'alone', 'alone after the grace time', doing(w)[0]);
}
{ // battery levels, with hysteresis
  const w = world({ settle: 3000 });
  const level = (v, settleMs) => { w.g[0].setBattery(v); w.sim.advanceBy(settleMs || 20000); return w.g[0].level; };
  ok(level(12.3) === G.BAT_GOOD, 'battery 12.3 V good');
  ok(level(11.0) === G.BAT_MEDIUM, 'battery 11.0 V medium');
  ok(level(10.5) === G.BAT_LOW, 'battery 10.5 V low');
  ok(level(9.5) === G.BAT_CRITICAL, 'battery 9.5 V critical');
  ok(level(0) === G.BAT_UNKNOWN, 'no battery reading: unknown');
  ok(level(11.0) === G.BAT_MEDIUM, 'back on 11.0 V medium');
  ok(level(11.45) === G.BAT_MEDIUM, 'hysteresis: 11.45 V is not enough to be good again');
  ok(level(11.6) === G.BAT_GOOD, 'hysteresis: 11.6 V is good');
}

// --- no master yet: only holding for 3 s does anything, so no gate can start by itself
{
  const w = world({ seed: 3 });
  w.sim.advanceBy(300);
  w.g[0].setPedal(true);
  w.sim.advanceBy(1500);
  ok(w.g[0].phase === 'idle' && w.g[0].pedalHeldMs() > 1000 && w.g[0].pedalGoalMs() === 3000, 'still held: nothing yet, the progress to 3 s shows');
  w.g[0].setPedal(false);
  w.sim.advanceBy(20000);
  ok(w.g[0].phase === 'idle' && w.g[1].phase === 'idle' && drops(w).length === 0, 'let go before 3 s: neither gate starts', [w.g[0].phase, w.g[1].phase]);
  ok(w.log.some((r) => /choose a master first/.test(r[1])), 'and the controller says why');
}

// --- three seconds: that controller is the master, the other the slave
{
  const w = world({ seed: 3 });
  const t0 = w.sim.now;
  w.g[0].setPedal(true);
  w.sim.advanceBy(CFG.MASTER_HOLD_MS + 100);
  w.g[0].setPedal(false);
  w.sim.advanceBy(4000);
  ok(w.g[0].role === G.ROLE_MASTER && w.g[1].role === G.ROLE_SLAVE, 'gate 1 is master, gate 2 slave', [w.g[0].role, w.g[1].role]);
  ok(doing(w).join() === 'master,slave', 'one is the master, the other the slave', doing(w));
  const said = w.audio.map((a) => [a[1], a[2]].join(':'));
  ok(said.join() === '0:master,1:slave', 'the master says so, then the slave', said);
  const gap = w.audio[1][0] - w.audio[0][0];
  ok(near(gap, CFG.MASTER_CLIP_MS + CFG.SLAVE_AFTER_MS, 20), 'the slave speaks 1 s after the master has finished', gap);
  ok(drops(w).length === 0 && w.g[0].magnet && w.g[1].magnet, 'no gate moved');

  // the slave's pedal does nothing
  hold(w.sim, 1, 600); w.sim.advanceBy(300); hold(w.sim, 1, 4000); w.sim.advanceBy(500);
  ok(idle(w) && w.g[1].role === G.ROLE_SLAVE && w.sim.runs === 0, 'the slave pedal does nothing, short or long');
  ok(w.log.some((r) => r[0] === 1 && /ignored: this is a slave/.test(r[1])), 'the slave says why');

  // the master's pedal starts both
  const t1 = w.sim.now;
  w.g[0].setPedal(true);
  w.sim.advanceBy(CFG.FOOT_HOLD_MS + CFG.BUTTON_DEBOUNCE_MS + 40);
  ok(w.g[0].phase === 'ready' && w.g[1].phase === 'ready', 'both gates play "ready" after half a second');
  w.g[0].setPedal(false);
  ok(w.g[0].magnet && w.g[1].magnet, 'the gates are still held');
  w.sim.advanceBy(5000);
  ok(w.g[0].audioPlaying(), 'the voice is still talking after 5 s');
  ok(until(w.sim, () => w.audio.filter((a) => a[2] === 'go').length === 2, 20000), 'both gates play the go sound');
  const goClips = w.audio.filter((a) => a[2] === 'go');
  const goAt = goClips[0][0];                                 // the go sound, and with it the light
  const delay = w.g[0].randomDelay;
  ok(delay >= 1200 && delay <= 2700, 'a random delay of 1.2 to 2.7 s', delay);
  const expected = CFG.FOOT_HOLD_MS + CFG.BUTTON_DEBOUNCE_MS + CFG.READY_CLIP_MS + CFG.AUDIO_FLUSH_MS + delay;
  ok(near(goAt - t1, expected, 30), 'the go sound: after the voice and the delay', [goAt - t1, expected]);
  ok(CFG.GATE_DROP_AT_MS === 3 * CFG.LIGHT_STEP_MS, 'the release is set to the moment of the green (3 light steps after the red)', CFG.GATE_DROP_AT_MS);
  w.sim.advanceTo(goAt + 20);
  ok(w.l[0].rings.join() === 'true,false,false,false' && w.l[1].rings.join() === 'true,false,false,false', 'both lights start with the go sound, before the magnets let go: red on the top ring', [w.l[0].rings, w.l[1].rings]);
  ok(w.g[0].magnet && w.g[1].magnet && drops(w).length === 0, 'the magnets are still held while the red is on');
  w.sim.advanceTo(goAt + CFG.LIGHT_STEP_MS + 30); ok(w.l[0].rings.join() === 'true,true,false,false', 'light 1: then yellow, one ring down', w.l[0].rings);
  w.sim.advanceTo(goAt + 2 * CFG.LIGHT_STEP_MS + 30); ok(w.l[0].rings.join() === 'true,true,true,false', 'light 1: yellow again');
  ok(w.g[0].magnet && w.g[1].magnet && drops(w).length === 0, 'the magnets are still held at the second yellow');
  ok(until(w.sim, () => drops(w).length === 2, 2000), 'both gates drop');
  const d = drops(w);
  ok(near(d[0].at - goAt, CFG.GATE_DROP_AT_MS, 5), 'the magnet releases GATE_DROP_AT_MS after the go sound starts', d[0].at - goAt);
  ok(w.l[0].rings.join() === 'true,true,true,false' || w.l[0].rings.join() === 'true,true,true,true', 'at the release the light is at its second yellow or its green', w.l[0].rings);
  ok(until(w.sim, () => w.l[0].rings[3] && w.l[1].rings[3], 30), 'the green comes on a moment after the radio delay');
  const greenAt = w.sim.now;
  ok(Math.abs(greenAt - d[0].at) <= 3 * CFG.RADIO_MS + 4, 'the green and the magnet release are the same moment (within a few ms)', [greenAt, d[0].at]);
  ok(Math.abs(d[0].at - d[1].at) <= 10 && w.sim.dropSkew() <= 10, 'both gates drop within 10 ms', [d[0].at, d[1].at]);
  w.sim.advanceTo(goAt + 3 * CFG.LIGHT_STEP_MS + 30); ok(w.l[0].rings.join() === 'true,true,true,true', 'light 1: green at the bottom');
  w.sim.advanceTo(goAt + 5200); ok(w.l[0].rings.every(Boolean), 'the rings stay on for 5 s after green');
  w.sim.advanceTo(goAt + 5400); ok(w.l[0].rings.every((r) => !r), 'the rings go out 5 s after green', w.l[0].rings);
  ok(w.l[0].goCount === 1 && w.l[1].goCount === 1, 'each light ran once');
  ok(w.log.some((r) => r[0] === 1 && /\[ESP-NOW\] go delivered/.test(r[1])), 'the slave logs that go was delivered to its light');
  const held = w.events.filter((e) => e.type === 'held' && e.why === 'run');
  ok(held.length === 2 && near(held[0].at - d[0].at, CFG.GATE_DROP_MS, 10), 'the magnets hold again 4 s after the release', held.map((e) => e.at - d[0].at));
  ok(w.g[0].magnet && w.g[1].magnet && idle(w), 'idle again, still master and slave');
  ok(doing(w).join() === 'master,slave', 'master and slave as before', doing(w));
}

// --- the pedal must be released before the next run; pressing during a run does nothing
{
  const w = world({ seed: 5 });
  master(w, 0);
  w.g[0].setPedal(true);
  ok(until(w.sim, () => drops(w).length === 2, 20000), 'run 1 happens (pedal still held)');
  ok(until(w.sim, () => idle(w), 6000), 'run 1 is over');
  w.sim.advanceBy(2000);
  ok(idle(w) && w.sim.runs === 1, 'a pedal that stayed down does not start another run');
  w.g[0].setPedal(false); w.sim.advanceBy(100);
  hold(w.sim, 0, 700);
  ok(w.g[0].phase === 'ready' && w.sim.runs === 2, 'let go and held again: run 2');
  w.sim.advanceBy(1000); hold(w.sim, 0, 900);
  ok(w.sim.runs === 2, 'a pedal pressed during a run starts nothing', w.sim.runs);
}

// --- the cable: unplugging a slave is how it leaves
{
  const w = world({ seed: 7 });
  master(w, 0);
  w.sim.setBusPlugged(false);
  w.sim.advanceBy(CFG.ROLE_PEER_TIMEOUT_MS + 1500);
  ok(w.g[1].role === G.ROLE_NONE && w.g[0].role === G.ROLE_MASTER, 'the slave is on its own, the master stays master', [w.g[0].role, w.g[1].role]);
  ok(doing(w).join() === 'alone,alone', 'both say: no other controller', doing(w));
  ok(w.log.some((r) => /the master is not heard any more/.test(r[1])), 'log: master not heard');
  hold(w.sim, 1, 700);
  ok(until(w.sim, () => drops(w).length === 1, 20000) && drops(w)[0].i === 1, 'the former slave runs on its own');
  w.sim.advanceBy(6000);
  w.sim.setBusPlugged(true);
  w.sim.advanceBy(2500);
  ok(w.g[1].role === G.ROLE_SLAVE && doing(w).join() === 'master,slave', 'cable back: slave again', doing(w));
  hold(w.sim, 0, 700);
  ok(until(w.sim, () => drops(w).length === 3, 20000), 'and the gates start together again');
}
{ // unplugged halfway through a run: the slave stays held
  const w = world({ seed: 8 });
  master(w, 0);
  hold(w.sim, 0, 700); w.sim.advanceBy(2000);
  w.sim.setBusPlugged(false);
  w.sim.advanceBy(20000);
  ok(drops(w).length === 1 && drops(w)[0].i === 0 && w.g[1].magnet, 'only the master drops', drops(w));
  ok(w.l[1].goCount === 0, 'and the other light stays dark');
}
{ // the master is switched off: the slave is on its own after a moment
  const w = world({ seed: 8 });
  master(w, 0);
  w.sim.setGatePower(0, false);
  w.sim.advanceBy(CFG.ROLE_PEER_TIMEOUT_MS + 1500);
  ok(w.g[1].role === G.ROLE_NONE && doing(w)[1] === 'alone', 'master off: the slave is free', doing(w)[1]);
}

// --- no sound files: the gate refuses to start and stays quiet on the cable
{
  const w = world({ settle: 100 });
  w.sim.setGatePower(0, false); w.g[0].setAudioFiles(false); w.sim.setGatePower(0, true);
  w.sim.advanceTo(w.sim.now + 9000);
  ok(w.g[0].audioOk === false, 'audio fault is detected at boot');
  const faults = new Set(); for (let k = 0; k < 20; k++) { w.sim.advanceBy(50); faults.add(w.l[0].gauge[CFG.READY_RING].tint); }
  ok(doing(w)[0] === 'audioFault' && faults.has('red') && faults.has('off'), 'audio fault: the ready ring of its light blinks red', [...faults]);
  ok(w.log.some((r) => /starts are DISABLED/.test(r[1])), 'log says starts are disabled');
  ok(doing(w)[1] === 'alone', 'the other gate does not hear it', doing(w)[1]);
  hold(w.sim, 0, 3500); w.sim.advanceBy(500);
  ok(w.g[0].phase === 'idle' && w.g[0].role === G.ROLE_NONE, 'the gate with the audio fault neither starts nor becomes master');
  hold(w.sim, 1, 700); w.sim.advanceBy(20000);
  ok(drops(w).length === 1 && drops(w)[0].i === 1 && w.g[0].magnet, 'the other gate runs alone, this one stays held', drops(w));
}

// --- the light indicator link
{
  const w = world({ seed: 9 });
  w.sim.setLightPower(0, false);
  w.sim.advanceBy(CFG.LIGHT_TIMEOUT_MS + 1500);
  ok(links(w)[0] === G.LINK_LOST, 'light switched off: not answering', links(w));
  ok(links(w)[1] === G.LINK_CONNECTED, 'the other light is still fine');
  w.sim.setLightPower(0, true); w.sim.advanceBy(4000);
  ok(links(w)[0] === G.LINK_CONNECTED, 'light back on: it answers again', links(w));
}
// --- the power-up test of the rings runs the same way as the start light: from the top ring down
{
  const w = world({ settle: 0, gate0: false, gate1: false, light1: false });
  const rings = () => w.l[0].rings.map((v) => (v ? 1 : 0)).join('');
  const at = (ms) => { w.sim.advanceTo(ms); return rings(); };
  ok(at(300) === '0000', 'power-up test: nothing before the light has started');
  const t = CFG.LIGHT_BOOT_MS, step = CFG.RING_TEST_STEP_MS;
  ok(at(t + 10) === '1000' && at(t + step + 10) === '1100' && at(t + 2 * step + 10) === '1110' && at(t + 3 * step + 10) === '1111', 'power-up test: the rings come on one by one from the top, red first, and stay on');
  ok(at(t + 4 * step + 200) === '0000', 'power-up test: then all off');
}

// --- the batteries shown on the light's rings
{ // the battery rings are gauges all the time, at power-up and afterwards
  const w = world({ settle: 0 });
  w.sim.advanceTo(2500);
  const g = w.l[0].gauge;
  ok(g[3].tint === 'green' && g[3].leds >= 8, 'at power-up ring 4 shows the controller battery (12.3 V green)', g[3]);
  ok(g[2].tint === 'green' && g[2].leds >= 8, 'at power-up ring 3 shows the light battery (12.2 V green)', g[2]);
  ok(g[0].tint === 'green' && g[1].leds === 0, 'two gates, no master yet: a role, but not ready to start', g);
  w.sim.advanceTo(9000);
  ok(w.l[0].gauge.map((r) => r.tint + r.leds).join(' ') === 'green3 off0 green10 green11', 'idle with no master: role and both gauges, not ready', w.l[0].gauge);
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
  ok(w.l[1].gauge[2].leds === 9 && w.l[1].gauge[3].leds === 9, 'the other set shows its own gauges (11.9 V)', w.l[1].gauge);
  w.sim.advanceBy(CFG.CHECK_MS + 500);
  ok(w.l[0].gauge[2].leds === 12 && w.l[0].gauge[3].leds === 5, 'the gauges stay after the check', w.l[0].gauge);
}
{ // one volume button alone changes the volume and shows nothing; the volume stays put while both are held
  const w = world({ settle: 3000 });
  const v0 = w.g[0].volume;
  w.g[0].holdBothVolume(1300);
  w.sim.advanceBy(2500);
  ok(w.g[0].volume === v0, 'both volume buttons together do not change the volume', [v0, w.g[0].volume]);
  ok(w.l[0].gauge[3].leds > 3, 'but the light shows the batteries');
}
{ // the light's own battery is always there: a gauge, red when low, blinking when nearly empty
  const w = world({ settle: 12000 });
  w.l[0].setBattery(10.5); w.sim.advanceBy(20000);
  const own = () => w.l[0].gauge[2];
  const sample = () => { const seen = new Set(); for (let k = 0; k < 40; k++) { w.sim.advanceBy(100); seen.add(own().tint + own().leds); } return [...seen].sort().join(' '); };
  ok(sample() === 'red2', 'low: steady red, 2 LEDs at 10.5 V', sample());
  w.l[0].setBattery(9.8); w.sim.advanceBy(20000);
  ok(sample() === 'off0 red1', 'nearly empty: one blinking red LED', sample());
  w.l[0].setBattery(12.4); w.sim.advanceBy(20000);
  ok(sample() === 'green11', 'good: steady green, 11 LEDs at 12.4 V', sample());
}
{ // the controller's battery is on ring 4 of ITS light, and is dropped when the controller is off
  const w = world({ settle: 12000 });
  w.g[0].setBattery(10.5); w.sim.advanceBy(25000);
  ok(w.l[0].gauge[3].tint === 'red' && w.l[0].gauge[3].leds === 2, 'a low controller battery shows red on ring 4 of its own light', w.l[0].gauge[3]);
  ok(w.l[1].gauge[3].tint === 'green', 'the other light is still green');
  w.sim.setGatePower(0, false); w.sim.advanceBy(CFG.CONTROLLER_STALE_MS + 1500);
  ok(w.l[0].gauge[3].leds === 0, 'controller off: its ring is dropped instead of showing an old reading', w.l[0].gauge);
}
{ // no battery wire on the light: three purple LEDs
  const w = world({ settle: 3000 });
  w.l[0].setBattery(0); w.sim.advanceBy(9000);
  ok(w.l[0].gauge[2].tint === 'purple' && w.l[0].gauge[2].leds === 3, 'no light battery reading: 3 purple LEDs on ring 3', w.l[0].gauge[2]);
}
{ // a start has priority over the batteries
  const w = world({ seed: 4, settle: 9000, gate1: false, light1: false });
  w.g[0].holdBothVolume(1300); w.sim.advanceBy(1500);
  hold(w.sim, 0, 600);
  until(w.sim, () => w.l[0].lit > 0, 20000);
  ok(w.l[0].lit > 0 && w.l[0].gauge.every((r) => r.leds === 0), 'during a start the gauge is dropped for the sequence', w.l[0].gauge);
}

{ // the start light runs down the lamp like a traffic light: red on top (the first ring of the chain) first, green at the bottom last
  const w = world({ seed: 4, settle: 9000, gate1: false, light1: false });
  hold(w.sim, 0, 600);
  until(w.sim, () => w.l[0].lit > 0, 20000);
  const on = () => w.l[0].rings.map((v) => (v ? 1 : 0)).join('');    // chain order: top ring first
  const seen = [on()];
  for (let k = 0; k < 3; k++) { w.sim.advanceBy(CFG.LIGHT_STEP_MS); seen.push(on()); }
  ok(seen.join(' ') === '1000 1100 1110 1111', 'the start light fills from the top ring down', seen);
  ok(G.RING_COLORS.join(' ') === 'red yellow yellow green', 'from the top: red, yellow, yellow, green', G.RING_COLORS);
}

{ // not paired: the gate still drops, the light stays dark
  const w = world({ seed: 11 });
  w.g[0].setPairing(null); w.sim.advanceBy(1500);
  ok(links(w)[0] === G.LINK_LOST, 'not paired: no light answers', links(w));
  master(w, 0); hold(w.sim, 0, 700);
  ok(until(w.sim, () => drops(w).length === 2, 20000), 'not paired: the gates still drop');
  w.sim.advanceBy(1000);
  ok(w.l[0].goCount === 0 && w.l[1].goCount === 1, 'not paired: its light stays dark, the other light runs', [w.l[0].goCount, w.l[1].goCount]);
  ok(w.log.some((r) => /no light indicator paired, go not sent/.test(r[1])), 'log says go was not sent');
}
{ // paired with the other gate's light: the wrong light runs
  const w = world({ seed: 12 });
  w.g[0].setPairing(1); w.sim.advanceBy(1500);
  master(w, 0); hold(w.sim, 0, 700);
  until(w.sim, () => drops(w).length === 2, 20000); w.sim.advanceBy(1000);
  ok(w.l[0].goCount === 0 && w.l[1].goCount === 2, 'a mix-up: light 2 runs for both gates, light 1 never', [w.l[0].goCount, w.l[1].goCount]);
}
{ // paired with an address nothing answers
  const w = world({ seed: 13, gate1: false, light1: false });
  w.g[0].setPairing('wrong'); w.sim.advanceBy(5000);
  ok(links(w)[0] === G.LINK_LOST, 'unknown address: no light answers', links(w));
  hold(w.sim, 0, 700);
  until(w.sim, () => drops(w).length === 1, 20000); w.sim.advanceBy(300);
  ok(w.log.some((r) => r[0] === 0 && /go FAILED/.test(r[1])), 'the gate logs that go FAILED');
}

// --- power: the gate drops when the controller loses power
{
  const w = world({ seed: 14 });
  w.sim.setGatePower(0, false);
  ok(!w.g[0].magnet && w.events.some((e) => e.type === 'dropped' && e.why === 'power' && e.i === 0), 'switching the controller off lets the gate go');
  w.sim.setGatePower(0, true);
  ok(w.g[0].magnet, 'switching it on holds the magnet at once');
  w.sim.advanceBy(7000);
  ok(doing(w)[0] === 'noMaster' && links(w)[0] === G.LINK_CONNECTED && w.g[0].level === G.BAT_GOOD, 'and it is ready again', doing(w));
}
{ // switched off in the middle of a run: it simply stops, the other gate carries on
  const w = world({ seed: 15 });
  master(w, 0);
  hold(w.sim, 0, 700); w.sim.advanceBy(2000);
  w.sim.setGatePower(1, false);
  until(w.sim, () => drops(w).some((d) => d.i === 0), 20000);
  ok(drops(w).length === 1 && drops(w)[0].i === 0, 'the slave dies mid-run: the master still drops, the dead one never does');
}

// --- volume
{
  const w = world({ seed: 16, gate1: false, light1: false });
  ok(w.g[0].volume === 1, 'a new controller starts at the quietest audible step', w.g[0].volume);
  for (let k = 0; k < 14; k++) w.g[0].tapVolume(+1);
  ok(w.g[0].volume === 10, 'volume stops at 10', w.g[0].volume);
  for (let k = 0; k < 14; k++) w.g[0].tapVolume(-1);
  ok(w.g[0].volume === 1, 'volume stops at 1: it cannot be muted', w.g[0].volume);
  w.g[0].tapVolume(+1); w.g[0].tapVolume(+1);
  ok(near(w.g[0].gain(), 0.09, 1e-9), 'volume 3 gives a gain of 3²/10²');
  w.sim.setGatePower(0, false); w.sim.setGatePower(0, true);
  ok(w.g[0].volume === 3, 'the volume is kept through a power cycle');
  w.sim.advanceBy(4000);
  hold(w.sim, 0, 700);
  w.sim.advanceBy(800);
  ok(w.audio.some((a) => a[1] === 0 && a[2] === 'ready' && a[3] === 3), 'the clip is played at that volume', w.audio);
}

// --- both pedals at the same moment: exactly one master
{
  let one = 0;
  const N = 100;
  for (let r = 0; r < N; r++) {
    const w = world({ seed: 300 + r, settle: 5200 });
    w.g[0].setPedal(true); w.g[1].setPedal(true);
    w.sim.advanceBy(CFG.MASTER_HOLD_MS + 200);
    w.g[0].setPedal(false); w.g[1].setPedal(false);
    w.sim.advanceBy(2500);
    if ([w.g[0].role, w.g[1].role].sort().join() === [G.ROLE_MASTER, G.ROLE_SLAVE].join()) one++;
  }
  ok(one === N, 'both held 3 s together: one master and one slave, every time', one);
}
// --- a noisy cable: the repeats keep the gates together, and a gate is never late: it stays held instead
for (const loss of [5, 30]) {
  let together = 0, slaveHeld = 0;
  const N = 200;
  for (let r = 0; r < N; r++) {
    const w = world({ seed: 20000 + r, settle: 5200 });
    master(w, 0);
    w.sim.setBusLoss(loss);
    hold(w.sim, 0, 700);
    w.sim.advanceBy(20000);
    const d = drops(w);
    if (d.length === 2 && Math.abs(d[0].at - d[1].at) <= 40) together++;
    else if (d.length === 1 && d[0].i === 0 && w.g[1].magnet) slaveHeld++;
  }
  ok(together + slaveHeld === N, `${loss} % lost messages: together, or the slave stays held, never late`, [together, slaveHeld]);
  if (loss === 5) ok(together === N, '5 % lost messages: every start happens together', together);
}

// --- the mark on each light's top ring: what its controller is doing
{
  const mark = (w, i) => w.l[i].gauge[CFG.STATUS_RING];
  const is = (w, i, tint) => mark(w, i).tint === tint && mark(w, i).leds === CFG.STATUS_LEDS;
  const w = world({ settle: 8000 });
  ok(is(w, 0, 'green') && is(w, 1, 'green'), 'two gates, no master yet: both lights mark green', [mark(w, 0), mark(w, 1)]);
  hold(w.sim, 0, CFG.MASTER_HOLD_MS + 100); w.sim.advanceBy(200);
  ok(is(w, 0, 'white') && is(w, 1, 'blue'), 'as soon as one is master: white on it, blue on the slave', [mark(w, 0), mark(w, 1)]);
  w.sim.advanceBy(4000);
  hold(w.sim, 0, 700); w.sim.advanceBy(1500);
  ok(w.l.every((l) => l.gauge.every((r) => r.leds === 0)), 'during a start every ring of both lights is dark', w.l.map((l) => l.gauge));
  ok(until(w.sim, () => drops(w).length === 2, 20000), 'and both gates drop');
  w.sim.advanceBy(1000);
  ok(w.l.every((l) => l.gauge.every((r) => r.leds === 0)), 'the start light has the rings to itself');
  w.sim.advanceBy(CFG.LIGHT_HOLD_MS + 500);
  ok(is(w, 0, 'white') && is(w, 1, 'blue'), 'after the start the marks are back', [mark(w, 0), mark(w, 1)]);
  w.sim.setGatePower(0, false); w.sim.advanceBy(8000);
  const seen = new Set(); for (let k = 0; k < 20; k++) { w.sim.advanceBy(100); seen.add(mark(w, 0).tint); }
  ok(seen.size === 1 && seen.has('off'), 'controller off: no role', [...seen]);
  const ready = new Set(); for (let k = 0; k < 20; k++) { w.sim.advanceBy(100); ready.add(w.l[0].gauge[CFG.READY_RING].tint); }
  ok(ready.has('purple') && ready.has('off') && ready.size === 2, 'controller off: its light blinks purple on ring 2', [...ready]);
  ok(w.l[1].gauge[CFG.READY_RING].tint === 'cyan', 'the other one is ready', w.l[1].gauge);
  ok(is(w, 1, 'yellow'), 'and the slave, on its own again, marks yellow', mark(w, 1));
}
{ // every volume press is heard, also at the ends, but never over a start
  const w = world({ seed: 16, gate1: false, light1: false });
  const beeps = () => w.audio.filter((a) => a[2] === 'beep').map((a) => a[3]);
  w.g[0].tapVolume(+1); w.sim.advanceBy(300); w.g[0].tapVolume(-1); w.sim.advanceBy(300); w.g[0].tapVolume(-1);
  ok(beeps().join() === '2,1,1', 'a volume press beeps at the new level, at the bottom too', beeps());
  hold(w.sim, 0, 600);                                    // alone: the start begins when the pedal has been held
  w.sim.advanceBy(100); w.g[0].tapVolume(+1);
  ok(beeps().length === 3 && w.g[0].volume === 2, 'during a start the level changes without a beep', beeps());
}
{ // alone: purple while just switched on, then yellow
  const w = world({ gate1: false, light1: false, settle: 3000 });
  ok(w.l[0].gauge[CFG.READY_RING].tint === 'purple' && w.l[0].gauge[CFG.STATUS_RING].leds === 0, 'just switched on: purple, no role', w.l[0].gauge);
  w.sim.advanceTo(9000);
  ok(w.l[0].gauge[CFG.STATUS_RING].tint === 'yellow' && w.l[0].gauge[CFG.READY_RING].tint === 'cyan', 'alone: yellow, and ready', w.l[0].gauge);
}
{ // a sound fault: blinking red
  const w = world({ settle: 100 });
  w.g[0].setAudioFiles(false);                              // takes effect at the next power-up
  w.sim.setGatePower(0, false); w.sim.setGatePower(0, true); w.sim.advanceBy(8000);
  const seen = new Set(); for (let k = 0; k < 20; k++) { w.sim.advanceBy(100); seen.add(w.l[0].gauge[CFG.READY_RING].tint); }
  ok(seen.has('red') && seen.has('off') && seen.size === 2, 'no sound: blinking red, never ready', [...seen]);
}

// ------------------------------------------------------------------ the "go" sound, as the triggers need it
// The light triggers as the sound starts, so the first beep has to start there too; the magnet comes GATE_DROP_AT_MS later.
{
  const wavFile = fs.readFileSync(path.join(__dirname, '../data/go.wav'));
  const at = wavFile.indexOf('data', 12), n = wavFile.readUInt32LE(at + 4) / 2;     // 16 kHz, mono, 16 bit
  const s = Array.from({ length: n }, (_, i) => wavFile.readInt16LE(at + 8 + 2 * i));
  const peak = s.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  const beeps = [];              // ms where each beep starts: loud after quiet, in 5 ms windows
  let quiet = true;
  for (let i = 0; i < n; i += 80) {
    const w = s.slice(i, i + 80), level = Math.sqrt(w.reduce((a, v) => a + v * v, 0) / w.length) / peak;
    if (quiet && level > 0.3) { beeps.push(i / 16); quiet = false; } else if (level < 0.15) quiet = true;
  }
  ok(beeps.length === 4, 'the go sound has four beeps', beeps);
  ok(beeps[0] <= 20, 'the first beep starts with the sound, where the light triggers', beeps[0]);
  ok(near(beeps[3] - beeps[0], 3 * CFG.LIGHT_STEP_MS, 5) && CFG.GATE_DROP_AT_MS >= beeps[2] - beeps[0] && CFG.GATE_DROP_AT_MS <= beeps[3] - beeps[0] + 5,
     'the magnet lets go with the long tone (green)', [beeps, CFG.GATE_DROP_AT_MS]);
  ok(beeps.every((t, k) => near(t - beeps[0], k * CFG.LIGHT_STEP_MS, 5)), 'each light ring comes on with its beep', beeps);
  ok(near(n / 16, CFG.GO_CLIP_MS, 1), 'the simulator knows the length of the go sound', n / 16);
}

console.log(fail ? 'FAILED' : 'ALL OK', pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
