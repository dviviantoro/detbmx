// Checks docs/assets/console-core.js, the logic behind the timer set's console panels.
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
  for (const line of ["DETBMX timer=7C:DF:A1:00:42:18", "START by checkpoint CA:10  (heard 90 ms after the crossing)",
    "checkpoint 1: ready (idle 1752 mm)", "no checkpoint heard yet", "Display MAC: 14:63:93:93:93:F8"]) {
    assert.equal(Console.kindOf(line), "display", line);
  }
  for (const line of ["status battery=3900 mV (63%) idle=1752 mm failed=0/30", "TRIGGER seq=1 distance=500 baseline=1750 limit=1225",
    "READY: normal distance 1000 mm, triggers below 700 mm", "NOT READY: no board seen",
    "Hold the board still: ready after 5 s", "Settings: board 150-200 cm, trigger closer than 70 % of the normal distance",
    "VL53L0X not found - check wiring (retrying)"]) {
    assert.equal(Console.kindOf(line), "checkpoint", line);
  }
  assert.equal(Console.kindOf("ESP-ROM:esp32c3-api1-20210207"), null);
});

test("only the every-second lines count as routine, and never one that reports a problem", () => {
  assert.equal(Console.isRoutine("status battery=3900 mV (63%) idle=1752 mm failed=0/30"), true);
  assert.equal(Console.isRoutine("DETBMX timer=7C:DF:A1:00:42:18"), true);
  assert.equal(Console.isRoutine("status battery=3900 mV (63%) idle=0 mm failed=0/0  SENSOR UNAVAILABLE"), false);
  assert.equal(Console.isRoutine("TRIGGER seq=1 distance=500 baseline=1750 limit=1225"), false);
});

test("lines that need explaining get a hint", () => {
  assert.equal(Console.hintFor("display", "checkpoint 2: NOT READY, offline"), "hOffline");
  assert.equal(Console.hintFor("display", "checkpoint 1: NOT READY, board not in place: idle 2200 mm (wanted 300-1800 mm, still for 5 s)"), "hRange");
  assert.equal(Console.hintFor("checkpoint", "READY: normal distance 1000 mm, triggers below 700 mm"), "hReady");
  assert.equal(Console.hintFor("checkpoint", "NOT READY: the board moved, from 1750 to 1000 mm"), "hNotReady");
  assert.equal(Console.hintFor("checkpoint", "NOT READY: no board seen"), "hNotReady");
  assert.equal(Console.hintFor("checkpoint", "timer does not answer: is it switched on, and is this the right address? (type  p <address>  to change it)"), "hNoAnswer");
  assert.equal(Console.hintFor("checkpoint", "status battery=3900 mV (63%) idle=0 mm failed=0/0  SENSOR UNAVAILABLE"), "hNoSensor");
  assert.equal(Console.hintFor("checkpoint", "TRIGGER seq=1 distance=500 baseline=1750 limit=1225"), "hTrigger");
  assert.equal(Console.hintFor("checkpoint", "status battery=3900 mV (63%) idle=1752 mm failed=0/30"), null);
  assert.equal(Console.hintFor("display", "button: already pressed at start. If nobody is pressing it, check its two wires"), "hButton");
  assert.equal(Console.kindOf("button: released after 180 ms"), "display");
  assert.equal(Console.kindOf("display battery 63% (11701 mV)"), "display");
  assert.equal(Console.hintFor("display", "TRIGGER seq=1"), null, "a hint belongs to one kind of board");
});

test("every hint looks for words the program of that board really prints", () => {
  const programs = { display: source("display"), checkpoint: source("checkpoint") };
  assert.ok(Console.HINTS.length >= 12);
  for (const hint of Console.HINTS) {
    assert.ok(programs[hint.kind].includes(hint.text), `${hint.kind}: "${hint.text}" is not in the program`);
  }
});

test("the log keeps the newest lines and can be saved as text", () => {
  const log = new Console.Log(3);
  for (const n of [1, 2, 3, 4]) log.add(at, `line ${n}`);
  assert.equal(log.text(), "09:05:07.042  line 2\n09:05:07.042  line 3\n09:05:07.042  line 4\n");
  log.clear();
  assert.equal(log.text(), "");
});
