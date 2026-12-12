// Tests for the browser simulator (docs/assets/sim-core.js), which is a hand port of the display firmware.
// Run:  node tools/sim-test.js      (exit code 1 if anything fails)
// If you change src/display/main.cpp, change sim-core.js to match and run this again.
const path = require('path').join(__dirname, '..', 'docs', 'assets', 'sim-core.js');
const C = require(path);
const { Sim, FONT, SEG, HW_BIT } = C;

let fails = 0;
function ok(cond, msg) { if (!cond) { fails++; console.log('FAIL: ' + msg); } else console.log('ok:   ' + msg); }
function eq(a, b, msg) { ok(JSON.stringify(a) === JSON.stringify(b), msg + '  (got ' + JSON.stringify(a) + ', want ' + JSON.stringify(b) + ')'); }

// run the sim forward in ~16 ms virtual steps, like the page does
function run(sim, ms, step = 16) {
  const end = sim.now + ms;
  while (sim.now < end) sim.advanceTo(Math.min(end, sim.now + step));
}
function mk() {
  const logs = [];
  const sim = new Sim({ onLog: (l) => logs.push(l.msg) });
  sim.logs = logs;
  return sim;
}
function bootWithCheckpoints(sim) {
  sim.setCpPower(0, true);
  sim.at(sim.now + 400, () => sim.setCpPower(1, true));
  run(sim, 6000);
}
function frameText(sim) { return sim.frame.map((b) => b.toString(16).padStart(2, '0')).join(' '); }

// ---- 1. segment mapping ----
// Bit test result on the real display: hardware bits 0..7 light C, D, E, G, F, DP, A, B
const names = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'dp'];
const litByBit = {};
names.forEach((n, i) => { litByBit[HW_BIT[i]] = n; });
eq([0, 1, 2, 3, 4, 5, 6, 7].map((b) => litByBit[b]), ['c', 'd', 'e', 'g', 'f', 'dp', 'a', 'b'], 'hardware bit -> segment matches the measured bit test');
eq(C.toHardware(0, FONT[0]), 0xD7, "digit 1 '0' -> 0xD7");
eq(C.toHardware(0, FONT[1]), 0x81, "digit 1 '1' (b,c) -> 0x81");
// digit 3 is rotated: logical 'a' on digit 3 must light the physical D segment (hw bit 1)
eq(C.toHardware(2, 0x01), 1 << HW_BIT[3], 'digit 3 logical a -> physical d');
eq(C.toHardware(2, 0x80), 1 << HW_BIT[7], 'digit 3 dp stays dp');
eq(C.toHardware(2, 0x40), 1 << HW_BIT[6], 'digit 3 g stays g');
// every glyph decodes back on every digit
let rt = true;
for (let d = 0; d < 4; d++) for (let v = 0; v < 256; v++) {
  const hw = C.toHardware(d, v);
  let back = 0; for (let s = 0; s < 8; s++) if (hw & (1 << HW_BIT[s])) back |= 1 << s;
  if (d === 2) back = C.rotate180(back);
  if (back !== v) rt = false;
}
ok(rt, 'toHardware round-trips for all 256 patterns on all 4 digits');

// ---- 2. battery curve ----
eq([12600, 12300, 12000, 11700, 11400, 11250, 11100, 10800, 9900, 9000, 12900].map(C.batteryPercentFromMv),
   [100, 90, 80, 63, 40, 25, 12, 5, 0, 0, 100], 'battery curve at the table points');
eq(C.batteryPercentFromMv(11160), 17, 'battery curve interpolates (11160 mV pack = 3720 mV per cell -> 17 %)');

// ---- 3. boot + lamp test ----
{
  const s = mk();
  run(s, 500);
  eq(s.frame, [255, 255, 255, 255], 'lamp test: all segments on during boot');
  run(s, 1200);
  ok(s.frame.some((b) => b !== 255), 'lamp test ends after 1.5 s');
}

// ---- 4. link + battery + ready pages ----
{
  const s = mk();
  const seen = new Set(); const frames = {};
  s.setCpPower(0, true);
  s.at(400, () => s.setCpPower(1, true));
  for (let i = 0; i < 12000 / 16; i++) { s.advanceTo(s.now + 16); if (s.page) { seen.add(s.page); frames[s.page] = frames[s.page] || frameText(s); } }
  ok(seen.has('link') && seen.has('bat0') && seen.has('bat1') && seen.has('bat2') && seen.has('ready'), 'all five status pages appear when both checkpoints are up: ' + [...seen].join(','));
  eq(s.connected(0) && s.connected(1), true, 'both checkpoints connected');
  eq(s.sources[0].label + s.sources[1].label, 'AB', 'checkpoint numbering follows the order first heard (A then B)');
  eq(frames.ready, [FONT[0], FONT[0] | 0x80, FONT[0], FONT[0]].map((b) => b.toString(16).padStart(2, '0')).join(' '), "ready page shows 00.00");
  // link page
  const link = []; s.page = '';
  for (let i = 0; i < 700; i++) { s.advanceTo(s.now + 16); if (s.page === 'link') { link.push(frameText(s)); break; } }
  eq(link[0], [FONT[1], SEG.O, FONT[2], SEG.O].map((b) => b.toString(16).padStart(2, '0')).join(' '), 'link page shows 1o2o');
  // battery page of A (12600 mV = 100 % -> "b0:FU" style, FU)
  let fu = null;
  for (let i = 0; i < 800; i++) { s.advanceTo(s.now + 16); if (s.page === 'bat1') { fu = s.frame.slice(); break; } }
  eq(fu, [SEG.B, FONT[1] | 0x80, SEG.F | 0x80, SEG.U], 'checkpoint 1 at 4.20 V shows b1:FU');
}

// ---- 5. only one checkpoint -> battery page only for the connected one ----
{
  const s = mk();
  s.setCpPower(0, true);
  const seen = new Set();
  for (let i = 0; i < 12000 / 16; i++) { s.advanceTo(s.now + 16); seen.add(s.page); }
  ok(seen.has('ready'), 'the start-time page is always part of the cycle');
  ok(seen.has('bat1') && !seen.has('bat2'), 'battery page only for the connected checkpoint');
}

// ---- 6. a race: start on A, finish on B ----
{
  const s = mk(); bootWithCheckpoints(s);
  ok(s.cross(0), 'A crossed');
  run(s, 2500);
  eq(s.state, C.ST_RUNNING, 'running after first trigger');
  ok(s.logs.filter((m) => m.startsWith('START')).length === 1, 'three repeated packets give exactly one START');
  s.cross(1);
  run(s, 100);
  eq(s.state, C.ST_STOPPED, 'stopped by the other checkpoint');
  const t = s.stopMs - s.startMs;
  ok(t >= 2500 && t <= 2640, 'elapsed time ~2.5 s (' + t + ' ms)');
  const f = s.frame;
  eq(f[1] & 0x80, 0x80, 'under 100 s shows SS.hh with the dot on digit 2');
  const secs = Math.floor(t / 1000), hh = Math.floor((t % 1000) / 10);
  eq([f[0], f[1] & 0x7F, f[2], f[3]], [FONT[Math.floor(secs / 10)], FONT[secs % 10], FONT[Math.floor(hh / 10)], FONT[hh % 10]], 'frozen frame equals SS.hh of the elapsed time');
  const before = s.frame.slice(); run(s, 3000);
  eq(s.frame, before, 'result stays on the display');
  // swapped roles: reset, B starts, A finishes
  s.shortPress(); run(s, 400);
  eq(s.state, C.ST_READY, 'short press resets');
  s.cross(1); run(s, 1000); s.cross(0); run(s, 100);
  eq(s.state, C.ST_STOPPED, 'roles can be swapped: B starts, A finishes');
}

// ---- 7. same checkpoint twice does not finish ----
{
  const s = mk(); bootWithCheckpoints(s);
  s.cross(0); run(s, 1000); s.cross(0); run(s, 1000);
  eq(s.state, C.ST_RUNNING, 'the starting checkpoint firing again is ignored');
}

// ---- 8. finish too soon after start is ignored ----
{
  const s = mk(); bootWithCheckpoints(s);
  s.cross(0); run(s, 100); s.cross(1); run(s, 50);
  eq(s.state, C.ST_RUNNING, 'finish within 200 ms of start is ignored');
}

// ---- 9. long press = next mode ----
{
  const s = mk(); bootWithCheckpoints(s);
  const resets = () => s.logs.filter((m) => m === 'reset -> ready').length;
  const r0 = resets();
  s.longPress(); run(s, 1800);
  eq(s.mode, C.MODE_COUNTDOWN, 'long press -> countdown');
  eq(resets() - r0, 1, 'a long press resets exactly once (release does not also fire the short-press reset)');
  let banner = null;
  run(s, 3000);                       // let the P2 banner finish
  s.longPress();
  for (let i = 0; i < 2000 / 16; i++) { s.advanceTo(s.now + 16); if (s.mode === C.MODE_TEST && s.page === 'banner') { banner = s.frame.slice(); break; } }
  eq(s.mode, C.MODE_TEST, 'second long press -> test mode');
  eq(banner, [0, 0, SEG.P, FONT[3]], 'banner shows P3');
  run(s, 3000);
  const t0 = s.frame.slice(); run(s, 1000);
  ok(JSON.stringify(t0) !== JSON.stringify(s.frame) && s.frame.every((b) => b === s.frame[0]), 'test mode: all four digits show the same changing number');
  s.longPress(); run(s, 1800);
  eq(s.mode, C.MODE_STOPWATCH, 'third long press wraps to stopwatch');
  // a short press right after must not be mistaken for a long press
  const m = s.mode; run(s, 3000); s.shortPress(); run(s, 400);
  eq(s.mode, m, 'a short press does not change the mode');
}

// ---- 10. countdown ----
{
  const s = mk(); bootWithCheckpoints(s);
  s.longPress(); run(s, 3000);
  eq(s.mode, C.MODE_COUNTDOWN, 'countdown mode');
  s.cross(0); run(s, 500);
  const f = s.frame;
  eq([f[0], f[1], f[2], f[3]], [FONT[0], FONT[5] | 0x80, FONT[0] | 0x80, FONT[0]], 'countdown starts at 05:00 with colon');
  run(s, 299500 - 500 + 600, 100);
  ok(s.timeUp && s.state === C.ST_STOPPED, 'countdown ends with time-up');
  const blink = new Set(); for (let i = 0; i < 100; i++) { run(s, 50); blink.add(frameText(s)); }
  ok(blink.has('00 00 00 00') && blink.size === 2, 'time up blinks 00.00 on/off');
}

// ---- 11. disconnect + low battery ----
{
  const s = mk(); bootWithCheckpoints(s);
  s.setCpPower(1, false); run(s, 2000);
  ok(s.connected(1), 'still connected 2 s after the last heartbeat');
  run(s, 2500);
  ok(!s.connected(1), 'disconnected after 3.5 s without packets');
  s.setCpPower(1, true); run(s, 2500);
  ok(s.connected(1), 'reconnects after power-up');
  s.cps[0].mv = 10800; // 5 %
  let blinkSeen = new Set();
  run(s, 3000);
  for (let i = 0; i < 11000 / 16; i++) { s.advanceTo(s.now + 16); if (s.page === 'bat1') blinkSeen.add(frameText(s)); }
  ok(blinkSeen.has('00 00 00 00') && blinkSeen.size === 2, 'a battery page blinks below 15 %');
}

// ---- 12. packet loss ----
{
  const s = mk(); s.lossPct = 100; bootWithCheckpoints(s);
  ok(!s.connected(0) && !s.connected(1), '100 % loss: nothing connects');
  s.lossPct = 60; let starts = 0, tries = 400;
  for (let i = 0; i < tries; i++) {
    const t = mk(); t.lossPct = 60; t.setCpPower(0, true); t.advanceTo(2600);
    t.cross(0); t.advanceTo(t.now + 50);
    if (t.state === C.ST_RUNNING) starts++;
  }
  const exp = 1 - Math.pow(0.6, 3);
  ok(Math.abs(starts / tries - exp) < 0.08, 'with 60 % loss, a triple-sent trigger gets through ~' + (exp * 100).toFixed(0) + ' % of the time (got ' + (starts / tries * 100).toFixed(0) + ' %)');
}

// ---- 13. reboot may renumber checkpoints ----
{
  const s = mk(); bootWithCheckpoints(s);
  eq(s.sources[0].label, 'A', 'before reboot checkpoint 1 is A');
  s.reboot(); s.cps[0].gen++; s.cps[1].gen++; // restart heartbeat chains staggered B first
  s.cps[0].on = false; s.cps[1].on = false;
  s.setCpPower(1, true); s.at(s.now + 300, () => s.setCpPower(0, true));
  run(s, 6000);
  eq(s.sources[0].label, 'B', 'after a reboot the first one heard (B) becomes checkpoint 1');
}


// ---- 14. low-battery dots ----
const DP = 0x80;
function dotsOver(sim, digit, ms, step = 16) {   // set of dp states seen on `digit`
  const seen = new Set();
  const end = sim.now + ms;
  while (sim.now < end) { sim.advanceTo(sim.now + step); seen.add((sim.frame[digit] & DP) ? 1 : 0); }
  return seen;
}
function blinks(seen) { return seen.has(0) && seen.has(1); }
{
  // healthy system: no dot forced anywhere on the link page / battery pages
  const s = mk(); bootWithCheckpoints(s);
  s.cps[0].mv = 12600; s.cps[1].mv = 12600; s.ownMv = 12600; run(s, 4000);
  const dot0 = dotsOver(s, 0, 9600), dot3 = dotsOver(s, 3, 9600);
  ok(!dot0.has(1) || !blinks(dot0), 'healthy: first dot does not blink');
  ok(!blinks(dot3), 'healthy: last dot does not blink');
}
{
  // checkpoint 1 low -> first dot blinks, others do not
  const s = mk(); bootWithCheckpoints(s);
  s.cps[0].mv = 10800; run(s, 3000);                         // 5 %, heartbeat delivers it
  ok(s.lowCp[0] && !s.lowCp[1] && !s.lowOwn, 'only checkpoint 1 is flagged low');
  // watch the link page (no dots of its own) so only the indicator can set a dp
  let link = new Set(), d1 = new Set(), d3 = new Set(), d2 = new Set();
  for (let i = 0; i < 12000 / 16; i++) {
    s.advanceTo(s.now + 16);
    if (s.page === 'link') { link.add((s.frame[0] & DP) ? 1 : 0); d1.add((s.frame[1] & DP) ? 1 : 0); d2.add((s.frame[2] & DP) ? 1 : 0); d3.add((s.frame[3] & DP) ? 1 : 0); }
  }
  ok(blinks(link), 'checkpoint 1 low: first dot blinks on the link page');
  ok(!d1.has(1) && !d2.has(1) && !d3.has(1), 'checkpoint 1 low: dots 2, 3 and 4 stay off');
}
{
  // checkpoint 2 low -> second dot; display low -> last dot
  const s = mk(); bootWithCheckpoints(s);
  s.cps[1].mv = 10800; run(s, 3000);
  let link = new Set(), other = new Set();
  for (let i = 0; i < 12000 / 16; i++) { s.advanceTo(s.now + 16); if (s.page === 'link') { link.add((s.frame[1] & DP) ? 1 : 0); other.add((s.frame[0] & DP) | (s.frame[3] & DP)); } }
  ok(blinks(link), 'checkpoint 2 low: second dot blinks');
  eq([...other], [0], 'checkpoint 2 low: first and last dots stay off');

  const t = mk(); bootWithCheckpoints(t);
  t.ownMv = 10800; run(t, 4000);
  let l2 = new Set(), o2 = new Set();
  for (let i = 0; i < 12000 / 16; i++) { t.advanceTo(t.now + 16); if (t.page === 'link') { l2.add((t.frame[3] & DP) ? 1 : 0); o2.add((t.frame[0] & DP) | (t.frame[1] & DP) | (t.frame[2] & DP)); } }
  ok(blinks(l2), 'display low: last dot blinks');
  eq([...o2], [0], 'display low: dots 1, 2 and 3 stay off');
}
{
  // dot 3 is never used, even with all three low
  const s = mk(); bootWithCheckpoints(s);
  s.cps[0].mv = 10800; s.cps[1].mv = 10800; s.ownMv = 10800; run(s, 4000);
  let d3 = new Set(), all = new Set();
  for (let i = 0; i < 12000 / 16; i++) { s.advanceTo(s.now + 16); if (s.page === 'link') { d3.add((s.frame[2] & DP) ? 1 : 0); all.add(blinks(new Set())) } }
  eq([...d3], [0], 'all three low: dot 3 is never lit by the indicator');
  const a = dotsOver(s, 0, 2000), b = dotsOver(s, 1, 2000), c = dotsOver(s, 3, 2000);
  ok(blinks(a) && blinks(b) && blinks(c), 'all three low: dots 1, 2 and 4 all blink');
}
{
  // visible while running and while stopped, not only on the status pages
  const s = mk(); bootWithCheckpoints(s);
  s.ownMv = 10800; run(s, 4000);
  s.cross(0); run(s, 800);
  eq(s.state, C.ST_RUNNING, 'race running');
  ok(blinks(dotsOver(s, 3, 2000)), 'display low: last dot blinks while the timer runs');
  s.cross(1); run(s, 200);
  eq(s.state, C.ST_STOPPED, 'race stopped');
  ok(blinks(dotsOver(s, 3, 2000)), 'display low: last dot still blinks on the frozen result');
}
{
  // checkpoint 2's dot is also the decimal point / colon: it blinks there too (documented side effect)
  const s = mk(); bootWithCheckpoints(s);
  s.cps[1].mv = 10800; run(s, 3000);
  s.cross(0); run(s, 800);
  ok(blinks(dotsOver(s, 1, 2000)), 'checkpoint 2 low: the decimal point / colon dot blinks while running');
  ok(Math.floor(s.elapsedMs() / 1000) >= 0 && s.frame[0] !== 0, 'time digits are still shown');
}
{
  // hysteresis: a flag set below 15 % only clears at 18 % or more
  const s = mk(); bootWithCheckpoints(s);
  s.cps[0].mv = 12000; run(s, 3000);
  eq(s.lowCp[0], false, 'hysteresis: starts not low (80 %)');
  s.cps[0].mv = 11160; run(s, 3000);                          // 17 %: inside the band, was not low
  eq([s.lowCp[0], C.batteryPercentFromMv(11160)], [false, 17], 'hysteresis: 17 % does not raise the flag');
  s.cps[0].mv = 10800; run(s, 3000);
  eq(s.lowCp[0], true, 'hysteresis: 5 % raises the flag');
  s.cps[0].mv = 11160; run(s, 3000);                          // 17 %: inside the band, was low
  eq(s.lowCp[0], true, 'hysteresis: 17 % keeps an existing flag');
  s.cps[0].mv = 11190; run(s, 3000);                          // 19 %
  eq([s.lowCp[0], C.batteryPercentFromMv(11190)], [false, 19], 'hysteresis: 19 % clears the flag');
}
{
  // a checkpoint that stops talking shows no stale dot
  const s = mk(); bootWithCheckpoints(s);
  s.cps[0].mv = 10800; run(s, 3000);
  eq(s.lowCp[0], true, 'checkpoint 1 flagged low');
  s.setCpPower(0, false); run(s, 4500);
  eq(s.lowCp[0], false, 'checkpoint 1 off for 4.5 s: flag cleared (no fresh reading)');
  s.setCpPower(0, true); run(s, 3000);
  eq(s.lowCp[0], true, 'checkpoint 1 back with a low battery: flagged again');
}
{
  // lamp test is untouched, and the same slot follows the order heard (dot 1 = whoever is checkpoint 1)
  const s = mk(); s.ownMv = 10800;
  run(s, 800);
  eq(s.frame, [255, 255, 255, 255], 'lamp test: all on, indicator does not alter it');
  const r = mk(); r.cps[1].mv = 10800;
  r.setCpPower(1, true); r.at(r.now + 300, () => r.setCpPower(0, true));    // B heard first
  run(r, 6000);
  eq([r.sources[0].label, r.lowCp[0], r.lowCp[1]], ['B', true, false], 'dot 1 follows checkpoint 1 = the first one heard, even if that is B');
}


// ================= readiness indicator: idle distance 1.5 - 2 m, sensor available, online =================
const hx = (a) => a.map((b) => b.toString(16).padStart(2, '0')).join(' ');
const IDLE = C.CFG;
// sample the display for `ms`, return [{now, page, f}]
function sample(sim, ms) {
  const out = []; const end = sim.now + ms;
  while (sim.now < end) { sim.advanceTo(sim.now + 16); out.push({ now: sim.now, page: sim.page, f: sim.frame.slice() }); }
  return out;
}
const blank = (f, a, b) => f[a] === 0 && f[b] === 0;          // both digits of a half are dark (dots too)
const phaseOff = (now) => Math.floor(now / IDLE.READY_BLINK_MS) % 2 === 1;

{ // both ready: nothing blinks, link page 1o2o
  const s = mk(); bootWithCheckpoints(s);
  eq([s.sensorState(0), s.sensorState(1)], ['ready', 'ready'], 'both checkpoints at 1.75 m are ready');
  const smp = sample(s, 12000);
  ok(smp.every((x) => !(blank(x.f, 0, 1) || blank(x.f, 2, 3))), 'ready system: no half of the display ever blinks');
  const link = smp.find((x) => x.page === 'link');
  eq(hx(link.f), hx([FONT[1], SEG.O, FONT[2], SEG.O]), 'ready system: link page 1o2o');
}

{ // checkpoint 1 idle distance too short -> digits 1-2 blink, digits 3-4 steady
  const s = mk(); bootWithCheckpoints(s);
  s.setIdleMm(0, 1200); run(s, 1500);
  eq([s.sensorState(0), s.sensorState(1)], ['range', 'ready'], 'idle 1.2 m: checkpoint 1 not ready, 2 ready');
  const smp = sample(s, 10000);
  ok(smp.every((x) => !blank(x.f, 2, 3)), 'checkpoint 1 not ready: digits 3-4 never blink');
  const offs = smp.filter((x) => phaseOff(x.now)), ons = smp.filter((x) => !phaseOff(x.now));
  ok(offs.every((x) => blank(x.f, 0, 1)), 'checkpoint 1 not ready: digits 1-2 dark in every blink-off phase');
  ok(ons.every((x) => !blank(x.f, 0, 1)), 'checkpoint 1 not ready: digits 1-2 lit in every blink-on phase');
  const frac = offs.length / smp.length;
  ok(frac > 0.45 && frac < 0.55, 'blink duty cycle is about 50 % (' + frac.toFixed(2) + ')');
  const link = ons.find((x) => x.page === 'link');
  eq(hx(link.f), hx([FONT[1], SEG.R, FONT[2], SEG.O]), "link page says 1r2o (r = out of range)");
  ok(s.logs.some((m) => /checkpoint 1: NOT READY, idle distance 1200 mm is outside 1500-2000 mm/.test(m)), 'serial log says why: idle 1200 mm outside 1500-2000');
  // it also happens on the ready page: 00.00 with the first two digits blinking
  const rp = smp.filter((x) => x.page === 'ready');
  ok(rp.some((x) => hx(x.f) === hx([FONT[0], FONT[0] | 0x80, FONT[0], FONT[0]])) && rp.some((x) => blank(x.f, 0, 1)), 'start-time page blinks its first two digits');
  // back in range -> steady
  s.setIdleMm(0, 1800); run(s, 1500);
  eq(s.sensorState(0), 'ready', 'back to 1.8 m: ready again');
  ok(sample(s, 4000).every((x) => !blank(x.f, 0, 1)), 'blinking stops once ready');
}

{ // checkpoint 2 too far -> digits 3-4 blink
  const s = mk(); bootWithCheckpoints(s);
  s.setIdleMm(1, 2400); run(s, 1500);
  eq(s.sensorState(1), 'range', 'idle 2.4 m: checkpoint 2 not ready');
  const smp = sample(s, 10000);
  ok(smp.every((x) => !blank(x.f, 0, 1)), 'checkpoint 2 not ready: digits 1-2 never blink');
  ok(smp.filter((x) => phaseOff(x.now)).every((x) => blank(x.f, 2, 3)), 'checkpoint 2 not ready: digits 3-4 dark in every blink-off phase');
  const link = smp.find((x) => x.page === 'link' && !phaseOff(x.now));
  eq(hx(link.f), hx([FONT[1], SEG.O, FONT[2], SEG.R]), 'link page says 1o2r');
  s.setIdleMm(1, 8190); run(s, 1500);
  eq(s.sensorState(1), 'range', 'nothing in range (8190) is not ready either');
}

{ // window edges and hysteresis
  const s = mk(); bootWithCheckpoints(s);
  const st = () => s.sensorState(0);
  const set = (mm) => { s.setIdleMm(0, mm); run(s, 1300); };
  set(1500); eq(st(), 'ready', 'exactly 1500 mm is ready');
  set(2000); eq(st(), 'ready', 'exactly 2000 mm is ready');
  set(1750); set(1460); eq(st(), 'ready', 'hysteresis: ready at 1750, a dip to 1460 mm (40 below) stays ready');
  set(1449); eq(st(), 'range', 'hysteresis: 1449 mm (51 below) is not ready');
  set(1480); eq(st(), 'range', 'once not ready, 1480 mm is not enough (needs >= 1500)');
  set(1500); eq(st(), 'ready', 'once not ready, 1500 mm is ready again');
  set(2040); eq(st(), 'ready', 'hysteresis at the top: 2040 mm stays ready');
  set(2051); eq(st(), 'range', 'hysteresis at the top: 2051 mm is not ready');
  set(2020); eq(st(), 'range', 'once not ready, 2020 mm is not enough (needs <= 2000)');
  set(2000); eq(st(), 'ready', 'once not ready, 2000 mm is ready again');
  // a reading that wobbles around the lower edge does not flicker the display
  set(1750); let flips = 0, prev = st();
  for (let k = 0; k < 20; k++) { set(k % 2 ? 1490 : 1510); if (st() !== prev) { flips++; prev = st(); } }
  eq(flips, 0, 'wobbling 1490 / 1510 mm around the edge never flips the state (' + flips + ' flips)');
}

{ // sensor unplugged
  const s = mk(); bootWithCheckpoints(s);
  s.setSensor(0, false);
  run(s, 800);
  eq(s.sensorState(0), 'ready', 'checkpoint needs 1.5 s to notice a missing sensor (not yet)');
  run(s, 2200);
  eq(s.sensorState(0), 'fault', 'sensor unplugged: checkpoint 1 reports a fault');
  const smp = sample(s, 10000);
  ok(smp.filter((x) => phaseOff(x.now)).every((x) => blank(x.f, 0, 1)), 'sensor unplugged: digits 1-2 blink');
  ok(smp.every((x) => !blank(x.f, 2, 3)), 'sensor unplugged: digits 3-4 (checkpoint 2) stay steady');
  const link = smp.find((x) => x.page === 'link' && !phaseOff(x.now));
  eq(hx(link.f), hx([FONT[1], SEG.E, FONT[2], SEG.O]), 'link page says 1E2o (E = sensor not available)');
  ok(s.logs.some((m) => /checkpoint 1: NOT READY, distance sensor not available/.test(m)), 'serial log says the sensor is not available');
  eq(s.cross(0), false, 'a checkpoint without sensor cannot trigger');
  eq(s.connected(0), true, 'the checkpoint is still connected (link ok), only its sensor is missing');
  s.setSensor(0, true); run(s, 1000);
  eq(s.sensorState(0), 'fault', 'a re-plugged sensor is found at the next retry, not instantly');
  run(s, 3500);
  eq(s.sensorState(0), 'ready', 'sensor plugged in again: ready after the retry');
  ok(sample(s, 4000).every((x) => !blank(x.f, 0, 1)), 'blinking stops after the sensor is back');
}

{ // booting a checkpoint with no sensor attached
  const s = mk(); s.setSensor(1, false);
  bootWithCheckpoints(s);
  eq([s.sensorState(0), s.sensorState(1)], ['ready', 'fault'], 'checkpoint 2 booted without sensor: reports fault from the start');
  ok(sample(s, 4000).filter((x) => phaseOff(x.now)).every((x) => blank(x.f, 2, 3)), 'checkpoint 2 without sensor: digits 3-4 blink');
}

{ // offline / never connected
  const s = mk(); bootWithCheckpoints(s);
  s.setCpPower(1, false); run(s, 4500);
  eq(s.sensorState(1), 'offline', 'checkpoint 2 switched off: offline');
  const smp = sample(s, 8000);
  ok(smp.filter((x) => phaseOff(x.now)).every((x) => blank(x.f, 2, 3)) && smp.every((x) => !blank(x.f, 0, 1)), 'checkpoint 2 offline: digits 3-4 blink');
  eq(hx(smp.find((x) => x.page === 'link' && !phaseOff(x.now)).f), hx([FONT[1], SEG.O, FONT[2], SEG.MINUS]), 'link page says 1o2-');
  ok(s.logs.some((m) => /checkpoint 2: NOT READY, offline/.test(m)), 'serial log says offline');
  const n = mk(); run(n, 6000);
  const ns = sample(n, 6000);
  ok(ns.filter((x) => phaseOff(x.now)).every((x) => blank(x.f, 0, 1) && blank(x.f, 2, 3)), 'no checkpoint ever heard: the whole display blinks');
}

{ // a checkpoint that returns is not ready until its heartbeat proves the distance
  const s = mk(); bootWithCheckpoints(s);
  s.setCpPower(0, false); run(s, 5000);
  eq(s.sensorState(0), 'offline', 'checkpoint 1 gone');
  // an old trigger packet arrives first (no idle distance in it)
  s._handleEvent({ mac: s.cps[0].mac, label: 'A', type: 1, seq: 99, t: s.now, mv: 12600, pct: 100, dist: 900, flags: 0 });
  eq(s.sensorState(0), 'range', 'reconnect through a trigger packet: not ready until a heartbeat reports the idle distance');
}

{ // an indicator, not a lock: a trigger still starts the timer, and a running race does not blink
  const s = mk(); bootWithCheckpoints(s);
  s.setIdleMm(0, 1000); run(s, 1500);
  ok(s.sensorState(0) !== 'ready', 'checkpoint 1 not ready before the start');
  eq(s.cross(0), true, 'checkpoint 1 can still trigger while not ready');
  run(s, 500);
  eq(s.state, C.ST_RUNNING, 'the race starts even though checkpoint 1 was not ready');
  const smp = sample(s, 3000);
  ok(smp.every((x) => x.f.every((b) => b !== 0)), 'running stopwatch: no digit blinks away');
  s.setIdleMm(1, 800); s.setSensor(1, false); run(s, 4000);
  ok(sample(s, 2000).every((x) => x.f.every((b) => b !== 0)), 'a checkpoint failing during the race does not blank the time');
  eq(s.cross(1), false, 'checkpoint 2 lost its sensor, it cannot finish the race');
  s.setSensor(1, true); run(s, 4500);
  s.cross(1); run(s, 500);
  eq(s.state, C.ST_STOPPED, 'checkpoint 2 recovered and stops the timer');
  ok(sample(s, 3000).every((x) => x.f.every((b) => b !== 0)), 'stopped result does not blink');
  s.shortPress(); run(s, 400);
  ok(sample(s, 3000).some((x) => blank(x.f, 0, 1)), 'after reset the not-ready half blinks again');
}

{ // banner and test mode are untouched
  const s = mk(); bootWithCheckpoints(s);
  s.setIdleMm(0, 1000); s.setIdleMm(1, 1000); run(s, 1500);
  s.longPress(); run(s, 1700);
  const b = sample(s, 900).filter((x) => x.page === 'banner');
  ok(b.length > 0 && b.every((x) => x.f[2] === SEG.P && x.f[3] === FONT[2]), 'mode banner P2 is not blanked by the indicator');
  s.longPress(); run(s, 3000);
  ok(sample(s, 3000).every((x) => x.f.every((v) => v === x.f[0] && v !== 0)), 'test mode: all digits steady');
}

{ // low-battery dot and the not-ready blink coexist
  const s = mk(); s.cps[0].mv = 10800; bootWithCheckpoints(s);
  s.setIdleMm(0, 1000); run(s, 3000);
  eq([s.lowCp[0], s.sensorState(0)], [true, 'range'], 'checkpoint 1 low battery and not ready');
  const smp = sample(s, 6000);
  ok(smp.some((x) => x.f[0] === 0x80), 'the dot of digit 1 is visible while its digits are dark');
  ok(smp.some((x) => x.f[0] !== 0 && !(x.f[0] & 0x80)), 'digit 1 is lit while its dot is off');
}

{ // the indicator can be switched off
  const s = mk(); bootWithCheckpoints(s);
  IDLE.READY_INDICATOR = false;
  s.setIdleMm(0, 1000); s.setSensor(1, false); run(s, 4000);
  ok(sample(s, 6000).every((x) => !blank(x.f, 0, 1) && !blank(x.f, 2, 3)), 'READY_INDICATOR false: nothing blinks');
  IDLE.READY_INDICATOR = true;
}

console.log(fails ? '\n' + fails + ' FAILED' : '\nall passed');
process.exit(fails ? 1 : 0);
