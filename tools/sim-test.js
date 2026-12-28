// Tests for the browser simulator (docs/assets/sim-core.js), which is a hand port of the display firmware.
// Run:  node tools/sim-test.js      (exit code 1 if anything fails)
// If you change src/detbmx-display/main.cpp, change sim-core.js to match and run this again.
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
  run(sim, 8000);                       // a checkpoint is ready after its board has been still for 5 s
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
  eq(frames.ready, [0, FONT[0] | 0x80, FONT[0], FONT[0]].map((b) => b.toString(16).padStart(2, '0')).join(' '), "ready page shows 0.00, no zero in front");
  // link page
  const link = []; s.page = '';
  for (let i = 0; i < 700; i++) { s.advanceTo(s.now + 16); if (s.page === 'link') { link.push(frameText(s)); break; } }
  eq(link[0], [FONT[1], SEG.O, FONT[2], SEG.O].map((b) => b.toString(16).padStart(2, '0')).join(' '), 'link page shows 1o2o');
  // battery page of A (12600 mV = 100 %, shown as 99: two places)
  let full = null;
  for (let i = 0; i < 800; i++) { s.advanceTo(s.now + 16); if (s.page === 'bat1') { full = s.frame.slice(); break; } }
  eq(full, [SEG.B, FONT[1] | 0x80, FONT[9] | 0x80, FONT[9]], 'checkpoint 1 at 4.20 V shows b1:99');
}

// ---- 5. only one checkpoint -> the other battery page shows "--" ----
{
  const s = mk();
  s.setCpPower(0, true);
  const seen = new Set(); let off = null;
  run(s, 8000);
  for (let i = 0; i < 12000 / 16; i++) { s.advanceTo(s.now + 16); seen.add(s.page); if (s.page === 'bat2' && s.frame[3]) off = s.frame.slice(); }
  ok(seen.has('ready'), 'the start-time page is always part of the cycle');
  ok(seen.has('bat1') && seen.has('bat2'), 'all three battery pages are shown');
  eq(off, [SEG.B, FONT[2] | 0x80, SEG.MINUS | 0x80, SEG.MINUS], 'a checkpoint that is not connected shows b2:--');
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
  eq([f[0], f[1] & 0x7F, f[2], f[3]], [secs < 10 ? 0 : FONT[Math.floor(secs / 10)], FONT[secs % 10], FONT[Math.floor(hh / 10)], FONT[hh % 10]], 'frozen frame equals SS.hh of the elapsed time');
  const before = s.frame.slice(); run(s, 3000);
  eq(s.frame, before, 'result stays on the display');
  // swapped roles: reset, B starts, A finishes
  s.shortPress(); run(s, 400);
  eq(s.state, C.ST_READY, 'short press resets');
  s.cross(1); run(s, 1000); s.cross(0); run(s, 100);
  eq(s.state, C.ST_STOPPED, 'roles can be swapped: B starts, A finishes');
}

// ---- 6b. the next rider needs no reset ----
{
  const s = mk(); bootWithCheckpoints(s);
  s.cross(0); run(s, 2500); s.cross(1); run(s, 100);
  eq(s.state, C.ST_STOPPED, 'a race is finished');
  const startA = s.startMs, stopA = s.stopMs;
  run(s, 900); s.cross(1); run(s, 300);       // the same rider's rear wheel, about 1 s after the front one
  eq([s.state, s.startMs, s.stopMs], [C.ST_STOPPED, startA, stopA], 'a second break of the beam right after the finish changes nothing');
  ok(s.logs.some((m) => m.startsWith('crossing ignored: ')), 'and the log says why');
  run(s, 3500); s.cross(0); run(s, 300);      // the next rider, about 5 s after the finish
  eq(s.state, C.ST_RUNNING, 'the next rider starts a new race without a reset');
  ok(s.startMs - startA > 6000, 'the timer counts from the new crossing, not from the old one');
  ok(s.logs.filter((m) => m.startsWith('START')).length === 2 && !s.logs.slice(-6).some((m) => m === 'reset -> ready'),
    'the log shows a second START and no reset');
  run(s, 2000); s.cross(1); run(s, 100);
  eq(s.state, C.ST_STOPPED, 'and it finishes like the first one');
  const t2 = s.stopMs - s.startMs;
  ok(t2 >= 2300 && t2 <= 2450, 'with its own time, about 2.3 s (' + t2 + ' ms)');   // 300 ms in the beam + 2 s
  // the finishing checkpoint can start the next race too
  run(s, 4000); s.cross(1); run(s, 300);
  eq([s.state, s.startSlot], [C.ST_RUNNING, 1], 'either checkpoint starts the next race');
}

// ---- 7. same checkpoint twice does not finish ----
{
  const s = mk(); bootWithCheckpoints(s);
  s.cross(0); run(s, 1000); s.cross(0); run(s, 1000);
  eq(s.state, C.ST_RUNNING, 'the starting checkpoint firing again is ignored');
}

{ // no zero in front of the time
  const s = mk(); bootWithCheckpoints(s);
  s.cross(0); run(s, 5300);
  eq([s.frame[0], s.frame[1]], [0, FONT[5] | 0x80], 'after 5 s it shows 5.xx, not 05.xx');
  run(s, 7000);
  eq([s.frame[0], s.frame[1]], [FONT[1], FONT[2] | 0x80], 'from 10 s both places are used');
  run(s, 88500, 100);
  eq([s.frame[0], s.frame[1]], [0, FONT[1] | 0x80], 'after 100 s it shows 1:40, not 01:40');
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
  eq([f[0], f[1], f[2], f[3]], [0, FONT[5] | 0x80, FONT[0] | 0x80, FONT[0]], 'countdown starts at 5:00 with colon, no zero in front');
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
    const t = mk(); t.lossPct = 60; t.setCpPower(0, true); run(t, 8000, 100);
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
  run(s, 8000);
  eq(s.sources[0].label, 'B', 'after a reboot the first one heard (B) becomes checkpoint 1');
}


// ---- 13b. battery pages: 0-99, no leading zero, "--" without a battery ----
{
  const s = mk(); bootWithCheckpoints(s);
  const page = (name) => { for (let i = 0; i < 1500; i++) { s.advanceTo(s.now + 16); if (s.page === name && s.frame[0]) return s.frame.slice(); } return null; };
  s.ownMv = 10800; run(s, 3000);
  eq(page('bat0'), [SEG.B, FONT[0] | 0x80, 0x80, FONT[5]], 'display at 5 % shows b0: 5');
  s.ownMv = 0; run(s, 3000);
  eq(page('bat0'), [SEG.B, FONT[0] | 0x80, SEG.MINUS | 0x80, SEG.MINUS], 'no battery on the display shows b0:--');
  eq(C.CFG.LOW_BATTERY_DOTS, false, 'low-battery dots are switched off');
  s.cps[0].mv = 10800; s.cps[1].mv = 10800; s.ownMv = 10800; run(s, 4000);
  let dot = false;
  for (let i = 0; i < 12000 / 16; i++) { s.advanceTo(s.now + 16); if (s.page === 'link' && ((s.frame[0] | s.frame[1] | s.frame[3]) & 0x80)) dot = true; }
  ok(!dot, 'all three batteries low: no dot blinks');
}

// ---- 14. low-battery dots (an option, off by default) ----
C.CFG.LOW_BATTERY_DOTS = true;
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
  ok(Math.floor(s.elapsedMs() / 1000) >= 0 && s.frame[1] !== 0 && s.frame[3] !== 0, 'time digits are still shown');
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


// ================= readiness: a board standing still 30 - 180 cm away, sensor available, online =================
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
const settle = (sim) => run(sim, 9000);                       // long enough to end and to regain "ready"

{ // ready only after 5 s of standing still
  const s = mk();
  s.setCpPower(0, true); run(s, 4000);
  eq(s.sensorState(0), 'range', 'after 4 s a checkpoint is not ready yet');
  eq(s.cross(0), false, 'and reports no crossing');
  run(s, 3000);
  eq(s.sensorState(0), 'ready', 'after 5 s of standing still it is ready');
  eq(s.cross(0), true, 'and reports crossings');
  ok(s.logs.some((m) => /^READY: normal distance 1750 mm, triggers below 1650 mm \(automatic/.test(m)), 'its log says so: automatic, 10 cm below the board');
  eq(C.triggerLimit(1750), 1650, 'the limit of a board at 175 cm is 165 cm');
  eq(C.triggerLimit(150), 75, 'and never farther below the board than half of its distance (15 cm board: 7.5 cm)');
}

{ // both ready: nothing blinks, link page 1o2o
  const s = mk(); bootWithCheckpoints(s);
  eq([s.sensorState(0), s.sensorState(1)], ['ready', 'ready'], 'both checkpoints at 1.75 m are ready');
  const smp = sample(s, 12000);
  ok(smp.every((x) => !(blank(x.f, 0, 1) || blank(x.f, 2, 3))), 'ready system: no half of the display ever blinks');
  const link = smp.find((x) => x.page === 'link');
  eq(hx(link.f), hx([FONT[1], SEG.O, FONT[2], SEG.O]), 'ready system: link page 1o2o');
}

{ // checkpoint 1's board too far -> digits 1-2 blink, digits 3-4 steady
  const s = mk(); bootWithCheckpoints(s);
  s.setIdleMm(0, 2400); settle(s);
  eq([s.sensorState(0), s.sensorState(1)], ['range', 'ready'], 'board at 2.4 m: checkpoint 1 not ready, 2 ready');
  const smp = sample(s, 10000);
  ok(smp.every((x) => !blank(x.f, 2, 3)), 'checkpoint 1 not ready: digits 3-4 never blink');
  const offs = smp.filter((x) => phaseOff(x.now)), ons = smp.filter((x) => !phaseOff(x.now));
  ok(offs.every((x) => blank(x.f, 0, 1)), 'checkpoint 1 not ready: digits 1-2 dark in every blink-off phase');
  ok(ons.every((x) => !blank(x.f, 0, 1)), 'checkpoint 1 not ready: digits 1-2 lit in every blink-on phase');
  const frac = offs.length / smp.length;
  ok(frac > 0.45 && frac < 0.55, 'blink duty cycle is about 50 % (' + frac.toFixed(2) + ')');
  const link = ons.find((x) => x.page === 'link');
  eq(hx(link.f), hx([FONT[1], SEG.R, FONT[2], SEG.O]), "link page says 1r2o (r = board not in place)");
  ok(s.logs.some((m) => /checkpoint 1: NOT READY, board not in place: idle 2400 mm \(wanted 300-1800 mm, still for 5 s\)/.test(m)), 'serial log of the display says why');
  // it also happens on the ready page: 0.00 with the first two places blinking
  const rp = smp.filter((x) => x.page === 'ready');
  ok(rp.some((x) => hx(x.f) === hx([0, FONT[0] | 0x80, FONT[0], FONT[0]])) && rp.some((x) => blank(x.f, 0, 1)), 'start-time page blinks its first two digits');
  s.setIdleMm(0, 1500); settle(s);
  eq(s.sensorState(0), 'ready', 'board back at 1.5 m and still: ready again');
  ok(sample(s, 4000).every((x) => !blank(x.f, 0, 1)), 'blinking stops once ready');
  s.setIdleMm(1, 8190); settle(s);
  eq(s.sensorState(1), 'range', 'no board at all (8190) is not ready either');
}

{ // the range, with its 5 cm of slack at both ends
  for (const [mm, state] of [[230, 'range'], [260, 'ready'], [1840, 'ready'], [1870, 'range']]) {
    const s = mk(); s.setIdleMm(0, mm); bootWithCheckpoints(s);
    eq(s.sensorState(0), state, 'board at ' + mm + ' mm');
  }
}

{ // a board that moves a little is fine; one that is moved ends "ready" until it is still again
  const s = mk(); bootWithCheckpoints(s);
  const st = () => s.sensorState(0);
  s.setIdleMm(0, 1800); run(s, 4000); eq(st(), 'ready', 'moved by 5 cm: still ready');
  s.setIdleMm(0, 1000); run(s, 3500); eq(st(), 'range', 'moved by 80 cm: not ready within a few seconds');
  run(s, 6000); eq(st(), 'ready', 'ready again once it has been still at the new place');
  let moving = mk(); moving.setCpPower(0, true);
  let everReady = false;
  for (let k = 0; k < 16; k++) { moving.setIdleMm(0, k % 2 ? 1000 : 1200); run(moving, 1000); everReady = everReady || moving.sensorState(0) === 'ready'; }
  ok(!everReady, 'a board that keeps moving is never ready');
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
  run(s, 8000);
  eq(s.sensorState(0), 'ready', 'sensor plugged in again: ready after the retry and 5 s of standing still');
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

{ // the display goes by what the checkpoint says about itself
  const s = mk(); bootWithCheckpoints(s);
  s.setCpPower(0, false); run(s, 5000);
  eq(s.sensorState(0), 'offline', 'checkpoint 1 gone');
  s._handleEvent({ mac: s.cps[0].mac, label: 'A', type: 2, seq: 0, t: s.now, mv: 12600, pct: 100, dist: 1750, flags: 0 });
  eq(s.sensorState(0), 'range', 'back, but it does not say ready: not ready');
  s.setCpPower(0, true); run(s, 3000);
  eq(s.sensorState(0), 'range', 'just switched on: not ready');
  run(s, 4000);
  eq(s.sensorState(0), 'ready', 'ready after 5 s');
}

{ // a running race does not blink, and a checkpoint that loses its board cannot finish it
  const s = mk(); bootWithCheckpoints(s);
  eq(s.cross(0), true, 'start');
  run(s, 500);
  eq(s.state, C.ST_RUNNING, 'the race runs');
  s.setIdleMm(1, 2400); run(s, 4000);
  ok(sample(s, 2000).every((x) => x.f.slice(1).every((b) => b !== 0)), 'a checkpoint losing its board during the race does not blank the time');
  eq(s.cross(1), false, 'and it cannot finish the race');
  s.setIdleMm(1, 1750); run(s, 9000);
  s.cross(1); run(s, 500);
  eq(s.state, C.ST_STOPPED, 'board back: it stops the timer');
  ok(sample(s, 3000).every((x) => x.f.every((b) => b !== 0)), 'stopped result does not blink');
  s.setIdleMm(0, 2400); run(s, 4000);
  s.shortPress(); run(s, 400);
  ok(sample(s, 3000).some((x) => blank(x.f, 0, 1)), 'after reset the not-ready half blinks again');
}

{ // banner and test mode are untouched
  const s = mk(); bootWithCheckpoints(s);
  s.setIdleMm(0, 2400); s.setIdleMm(1, 2400); run(s, 4000);
  s.longPress(); run(s, 1700);
  const b = sample(s, 900).filter((x) => x.page === 'banner');
  ok(b.length > 0 && b.every((x) => x.f[2] === SEG.P && x.f[3] === FONT[2]), 'mode banner P2 is not blanked by the indicator');
  s.longPress(); run(s, 3000);
  ok(sample(s, 3000).every((x) => x.f.every((v) => v === x.f[0] && v !== 0)), 'test mode: all digits steady');
}

{ // low-battery dot and the not-ready blink coexist
  const s = mk(); s.cps[0].mv = 10800; bootWithCheckpoints(s);
  s.setIdleMm(0, 2400); run(s, 4000);
  eq([s.lowCp[0], s.sensorState(0)], [true, 'range'], 'checkpoint 1 low battery and not ready');
  const smp = sample(s, 6000);
  ok(smp.some((x) => x.f[0] === 0x80), 'the dot of digit 1 is visible while its digits are dark');
  ok(smp.some((x) => x.f[0] !== 0 && !(x.f[0] & 0x80)), 'digit 1 is lit while its dot is off');
}

{ // the indicator can be switched off
  const s = mk(); bootWithCheckpoints(s);
  IDLE.READY_INDICATOR = false;
  s.setIdleMm(0, 2400); s.setSensor(1, false); run(s, 4000);
  ok(sample(s, 6000).every((x) => !blank(x.f, 0, 1) && !blank(x.f, 2, 3)), 'READY_INDICATOR false: nothing blinks');
  IDLE.READY_INDICATOR = true;
}

{ // the 3D model: a board carried somewhere else by dragging is not a rider
  const s = mk(); bootWithCheckpoints(s);
  s.carried(0, 1800);
  eq(s.sensorState(0), 'ready', 'put back almost where it was: still ready');
  s.carried(0, 900); run(s, 1100);
  eq(s.sensorState(0), 'range', 'carried 85 cm closer: not ready');
  eq(s.cross(0), false, 'and it cannot start the timer');
  s.setIdleMm(0, 900); run(s, 7000);
  eq([s.sensorState(0), s.cross(0)], ['ready', true], 'still for 5 s at the new place: ready, and a rider counts');
}

console.log(fails ? '\n' + fails + ' FAILED' : '\nall passed');
process.exit(fails ? 1 : 0);
