// Checks docs/assets/console-core.js, the logic behind the console panels of both sets.
// Run:  node --test tools/web_tests/*.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";

const Console = createRequire(import.meta.url)("../../docs/assets/console-core.js");
const source = (name) => fs.readFileSync(new URL(`../../src/${name}/main.cpp`, import.meta.url), "utf8");
const at = new Date(2026, 11, 13, 9, 5, 7, 42);

test("lines are stamped with the time of day, log files with date and time", () => {
  assert.equal(Console.stamp(at), "09:05:07.042");
  assert.equal(Console.fileName("checkpoint-1", at), "detbmx-checkpoint-1-2026-12-13-090507.txt");
});

test("it can tell which kind of board a line comes from", () => {
  for (const line of ["detbmx-display=7C:DF:A1:00:42:18", "START by detbmx-checkpoint CA:10  (heard 90 ms after the crossing)",
    "crossing ignored: 1200 ms after the finish, the same rider is still passing",
    "detbmx-checkpoint 1: ready (idle 1752 mm)", "no detbmx-checkpoint heard yet", "detbmx-display MAC: 14:63:93:93:93:F8",
    "detbmx-display auto sleep: after 15 min with no crossing and no button press, on battery power", "detbmx-display auto sleep: off",
    "detbmx-display auto sleep: nothing happened for 15 min. Switching off to save the battery. Switch the power off and on to start again."]) {
    assert.equal(Console.kindOf(line), "display", line);
  }
  for (const line of ["status battery=3900 mV (63%) idle=1752 mm failed=0/30", "TRIGGER seq=1 distance=500 baseline=1750 limit=1225",
    "READY: normal distance 1000 mm, triggers below 700 mm", "NOT READY: no board seen",
    "Hold the board still: ready after 5 s", "Settings: board 150-200 cm, trigger closer than 70 % of the normal distance",
    "VL53L0X not found - check wiring (retrying)", "detbmx-checkpoint auto sleep: off",
    "detbmx-checkpoint auto sleep: after 30 min with no crossing and no board moved, on battery power",
    "detbmx-checkpoint auto sleep: nothing happened for 30 min. Switching off to save the battery. Switch the power off and on to start again."]) {
    assert.equal(Console.kindOf(line), "checkpoint", line);
  }
  assert.equal(Console.kindOf("ESP-ROM:esp32c3-api1-20210207"), null);
});

test("only the every-second lines count as routine, and never one that reports a problem", () => {
  assert.equal(Console.isRoutine("status battery=3900 mV (63%) idle=1752 mm failed=0/30"), true);
  assert.equal(Console.isRoutine("detbmx-display=7C:DF:A1:00:42:18"), true);
  assert.equal(Console.isRoutine("status battery=3900 mV (63%) idle=0 mm failed=0/0  SENSOR UNAVAILABLE"), false);
  assert.equal(Console.isRoutine("TRIGGER seq=1 distance=500 baseline=1750 limit=1225"), false);
});

test("lines that need explaining get a hint", () => {
  assert.equal(Console.hintFor("display", "detbmx-checkpoint 2: NOT READY, offline"), "hOffline");
  assert.equal(Console.hintFor("display", "detbmx-checkpoint 1: NOT READY, board not in place: idle 2200 mm (wanted 300-1800 mm, still for 5 s)"), "hRange");
  assert.equal(Console.hintFor("checkpoint", "READY: normal distance 1000 mm, triggers below 700 mm"), "hReady");
  assert.equal(Console.hintFor("checkpoint", "NOT READY: the board moved, from 1750 to 1000 mm"), "hNotReady");
  assert.equal(Console.hintFor("checkpoint", "NOT READY: no board seen"), "hNotReady");
  assert.equal(Console.hintFor("checkpoint", "detbmx-display does not answer: is it switched on, and is this the right address? (type  p <address>  to change it)"), "hNoAnswer");
  assert.equal(Console.hintFor("checkpoint", "status battery=3900 mV (63%) idle=0 mm failed=0/0  SENSOR UNAVAILABLE"), "hNoSensor");
  assert.equal(Console.hintFor("checkpoint", "TRIGGER seq=1 distance=500 baseline=1750 limit=1225"), "hTrigger");
  assert.equal(Console.hintFor("checkpoint", "status battery=3900 mV (63%) idle=1752 mm failed=0/30"), null);
  assert.equal(Console.hintFor("display", "button: already pressed at start. If nobody is pressing it, check its two wires"), "hButton");
  assert.equal(Console.kindOf("button: released after 180 ms"), "display");
  assert.equal(Console.kindOf("detbmx-display battery 63% (11701 mV)"), "display");
  assert.equal(Console.hintFor("display", "TRIGGER seq=1"), null, "a hint belongs to one kind of board");
  assert.equal(Console.hintFor("display", "detbmx-display auto sleep: nothing happened for 15 min. Switching off to save the battery."), "hSleep");
  assert.equal(Console.hintFor("checkpoint", "detbmx-checkpoint auto sleep: nothing happened for 15 min. Switching off to save the battery."), "hSleep");
  assert.equal(Console.hintFor("display", "detbmx-display auto sleep: off"), null);
});

test("it can tell the two boards of a gate apart", () => {
  for (const line of ["[BOOT] detbmx-light, MAC A4:CF:12:9B:7E:01", "[BOOT] on its detbmx-gate's serial monitor type: pair <this MAC>",
    "[LIGHT] go", "[LIGHT] detbmx-gate: master", "[LIGHT] battery check", "[LIGHT] auto sleep is off",
    "[LIGHT] auto sleep: after 60 min without a word from its controller, on battery power",
    "[LIGHT] auto sleep: nothing heard from the controller for 60 min. The rings go dark and this light switches off. Switch the power off and on to start again."]) {
    assert.equal(Console.kindOf(line), "light", line);
  }
  for (const line of ["[BOOT] detbmx-gate 1234abcd, MAC 11:22:33:44:55:66, volume 1/10", "[PAIR] detbmx-light: A4:CF:12:9B:7E:01",
    "[ESP-NOW] detbmx-light connected", "[ESP-NOW] go delivered", "[LIGHT] battery check requested",
    "[LIGHT] battery check: no detbmx-light paired", "[RUN] GO: gate released", "[INPUT] pedal (GPIO1): low at rest, held by its pull-down (correct)",
    "[VOLUME] 3/10", "[ROLE] MASTER: only this pedal starts runs now", "[BUS] no other detbmx-gate heard", "[PEDAL] let go too early",
    "[SLEEP] auto sleep is off", "[SLEEP] after 15 min with nothing happening, on battery power, the magnet is released and this detbmx-gate switches off",
    "[SLEEP] nothing happened for 15 min: the magnet is released (the gate drops) and this detbmx-gate switches off. Switch the power off and on to start again."]) {
    assert.equal(Console.kindOf(line), "controller", line);
  }
});

test("gate lines that need explaining get a hint", () => {
  for (const [kind, line, key] of [
    ["controller", "[ESP-NOW] detbmx-light connected", "hgHears"],
    ["controller", "[ESP-NOW] detbmx-light not answering", "hgSilent"],
    ["controller", "[PAIR] no detbmx-light yet. Type: pair AA:BB:CC:DD:EE:FF", "hgNoAddress"],
    ["controller", "[ESP-NOW] no detbmx-light paired, go not sent", "hgNoAddress"],
    ["controller", "[ESP-NOW] go FAILED", "hgGoFailed"],
    ["controller", "[BOOT] audio unavailable, starts are DISABLED", "hgAudio"],
    ["controller", "[ESP-NOW] init failed", "hRadio"],
    ["light", "[LIGHT] go", "hgGo"],
    ["light", "[LIGHT] detbmx-gate: master", "hgHeard"],
    ["light", "[ESP-NOW] init failed, restarting", "hRadio"],
    ["controller", "[ESP-NOW] go delivered", null],
    ["controller", "[SLEEP] nothing happened for 15 min: the magnet is released (the gate drops) and this detbmx-gate switches off.", "hgSleep"],
    ["controller", "[SLEEP] auto sleep is off", null],
    ["light", "[LIGHT] auto sleep: nothing heard from the controller for 30 min. The rings go dark", "hSleep"],
    ["light", "[LIGHT] auto sleep is off", null],
  ]) {
    assert.equal(Console.hintFor(kind, line), key, line);
  }
  assert.equal(Console.isRoutine("[BOOT] detbmx-light, MAC A4:CF:12:9B:7E:01"), true);
  assert.equal(Console.isRoutine("[BATTERY] 11.80 V"), true);
  assert.equal(Console.isRoutine("[BATTERY] no reading"), false);
});

test("every hint looks for words the program of that board really prints", () => {
  const file = (name) => fs.readFileSync(new URL(`../../${name}`, import.meta.url), "utf8");
  const programs = {
    display: source("detbmx-display"), checkpoint: source("detbmx-checkpoint"), light: source("detbmx-light"),
    controller: source("detbmx-gate") + file("lib/device_status/peer_pairing.cpp") + file("lib/gate_protocol/gate_run.h"),
  };
  assert.ok(Console.HINTS.length >= 12);
  for (const hint of Console.HINTS) {
    const words = hint.printed || hint.text;            // some lines are put together by the program
    assert.ok(programs[hint.kind].includes(words), `${hint.kind}: "${words}" is not in the program`);
  }
});

test("the log keeps the newest lines and can be saved as text", () => {
  const log = new Console.Log(3);
  for (const n of [1, 2, 3, 4]) log.add(at, `line ${n}`);
  assert.equal(log.text(), "09:05:07.042  line 2\n09:05:07.042  line 3\n09:05:07.042  line 4\n");
  log.clear();
  assert.equal(log.text(), "");
});

test("lines of programs installed before the names changed are still recognised", () => {
  assert.equal(Console.kindOf("DETBMX timer=7C:DF:A1:00:42:18"), "display");
  assert.equal(Console.isRoutine("DETBMX timer=7C:DF:A1:00:42:18"), true);
  assert.equal(Console.kindOf("Display MAC: 14:63:93:93:93:F8"), "display");
  assert.equal(Console.kindOf("Checkpoint auto sleep: off"), "checkpoint");
  assert.equal(Console.kindOf("timer does not answer: is it switched on, and is this the right address?"), "checkpoint");
  assert.equal(Console.kindOf("[BOOT] light indicator, MAC A4:CF:12:9B:7E:01"), "light");
  assert.equal(Console.isRoutine("[BOOT] light indicator, MAC A4:CF:12:9B:7E:01"), true);
  assert.equal(Console.kindOf("[BOOT] gate controller 1234abcd, MAC 11:22:33:44:55:66, volume 1/10"), "controller");
  assert.equal(Console.kindOf("[ESP-NOW] light indicator connected"), "controller");
});

