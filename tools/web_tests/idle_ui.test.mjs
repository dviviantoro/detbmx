// Checks what the website's install buttons are given for auto sleep, with the REAL page scripts (idle-ui.js, pair.js,
// gate-install.js) running against a small pretend page: choose a time in a dropdown, and read back the files each
// installer would flash. There is no browser here, so the page is a handful of fake elements; everything that decides
// what gets flashed (the dropdown, the saved choice, the manifests, the image bytes) is the real code.
// Run:  node --test tools/web_tests/*.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { resolveObjectURL } from "node:buffer";
import { fileURLToPath } from "node:url";

const docs = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "docs");
const BASE = "http://page.test/";
const read = (name) => fs.readFileSync(path.join(docs, "assets", name), "utf8");

// A fake page element: remembers what the scripts set on it and which handlers they asked for.
function element(id, value = "") {
  const attrs = {}, handlers = {};
  return {
    id, value, textContent: "", className: "", disabled: false, manifest: null,
    setAttribute(k, v) { attrs[k] = v; }, getAttribute(k) { return k in attrs ? attrs[k] : null; },
    removeAttribute(k) { delete attrs[k]; },
    addEventListener(type, fn) { (handlers[type] = handlers[type] || []).push(fn); },
    fire(type) { (handlers[type] || []).forEach((fn) => fn({})); },
  };
}

// The page with its scripts loaded, in the order index.html loads them. `stored` is what this browser already remembers.
function page(stored = {}) {
  const els = {};
  for (const id of ["idle-timer", "idle-gate", "display-install", "light-install", "cp-install", "ctrl-install"]) els[id] = element(id);
  els["idle-timer"].value = "15"; els["idle-gate"].value = "15";
  for (const id of ["addr-show", "addr-input", "addr-msg", "addr-read", "cp-btn", "cp-after", "set-msg", "set-default",
    "gaddr-show", "gaddr-input", "gaddr-msg", "gaddr-read", "ctrl-btn", "ctrl-after"]) els[id] = element(id);
  els["set-min"] = element("set-min", "30"); els["set-max"] = element("set-max", "180"); els["set-pct"] = element("set-pct", "70");
  const storage = { ...stored };
  const sandbox = {
    document: { getElementById: (id) => els[id] || null, baseURI: BASE, activeElement: null },
    localStorage: {
      getItem: (k) => (k in storage ? storage[k] : null), setItem: (k, v) => { storage[k] = String(v); }, removeItem: (k) => { delete storage[k]; },
    },
    navigator: {}, console: { warn() {}, log() {} }, URL, Blob, JSON, Math, Promise, Uint8Array, Number, Object, Array, String, Error, RegExp,
    setTimeout, clearTimeout,
    // the page's own address is served from docs/
    fetch: async (url) => {
      const file = path.join(docs, new URL(url).pathname);
      return fs.existsSync(file) ? { ok: true, status: 200, json: async () => JSON.parse(fs.readFileSync(file, "utf8")) } : { ok: false, status: 404 };
    },
  };
  sandbox.window = sandbox; sandbox.self = sandbox;
  sandbox.window.DetBMX = { t: (k) => k, onLang: (fn) => fn(), Steps: { mark() {}, on() {} } };
  vm.createContext(sandbox);
  for (const name of ["peer.js", "idle.js", "idle-ui.js", "pair.js", "gate-install.js"]) vm.runInContext(read(name), sandbox, { filename: name });
  return { els, storage, App: sandbox.window.DetBMX };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 60));

// What an installer would flash: [{ offset, bytes }] with the program files named by their address, and the version line.
async function flashed(button) {
  const url = button.getAttribute("manifest");
  assert.match(url, /^blob:/, "the installer was given a manifest made on the page");
  const manifest = JSON.parse(await resolveObjectURL(url).text());
  const parts = [];
  for (const p of manifest.builds[0].parts) {
    const blob = p.path.startsWith("blob:") ? resolveObjectURL(p.path) : null;
    parts.push({ offset: p.offset, path: p.path, bytes: blob ? Buffer.from(await blob.arrayBuffer()) : null });
  }
  return { version: manifest.version, parts };
}

// The minutes in the idle file of a manifest: the part at 0x151000, which must be a record the firmware reads.
function minutesOf(installed) {
  const idle = installed.parts.filter((p) => p.offset === 0x151000);
  assert.equal(idle.length, 1, "exactly one idle file");
  const b = idle[0].bytes;
  assert.equal(b.length, 4096);
  assert.equal(b.subarray(0, 4).toString(), "DBMI");
  assert.equal(b[7], 0xA5 ^ b[4] ^ b[5] ^ b[6], "check byte");
  return b[5] | (b[6] << 8);
}

test("the display and the light get an installer with the 15 minute default", async () => {
  const { els } = page();
  await settle();
  const display = await flashed(els["display-install"]);
  assert.equal(minutesOf(display), 15);
  assert.equal(display.parts[0].offset, 0);
  assert.equal(display.parts[0].path, BASE + "firmware/display.bin", "the program file keeps its own address");
  assert.match(display.version, /sleep 15 min$/);
  const light = await flashed(els["light-install"]);
  assert.equal(minutesOf(light), 15);
  assert.equal(light.parts[0].path, BASE + "firmware/light-indicator/firmware.bin");
});

test("choosing another time changes the files of that set, and is remembered", async () => {
  const { els, storage } = page();
  await settle();
  els["idle-timer"].value = "60";
  els["idle-timer"].fire("change");
  await settle();
  assert.equal(minutesOf(await flashed(els["display-install"])), 60);
  assert.match((await flashed(els["display-install"])).version, /sleep 1 h$/);
  assert.equal(storage["detbmx-idle-timer"], "60");
  assert.equal(minutesOf(await flashed(els["light-install"])), 15, "the other set is not touched");
  els["idle-gate"].value = "30";
  els["idle-gate"].fire("change");
  await settle();
  assert.equal(minutesOf(await flashed(els["light-install"])), 30);
  assert.equal(minutesOf(await flashed(els["display-install"])), 60, "and neither is this one");
  assert.equal(storage["detbmx-idle-gate"], "30");
});

test("a choice from the last visit is back in the dropdown and in the installers", async () => {
  const { els } = page({ "detbmx-idle-timer": "30", "detbmx-idle-gate": "60" });
  await settle();
  assert.equal(els["idle-timer"].value, "30");
  assert.equal(els["idle-gate"].value, "60");
  assert.equal(minutesOf(await flashed(els["display-install"])), 30);
  assert.equal(minutesOf(await flashed(els["light-install"])), 60);
});

test("a remembered value the page does not offer is ignored", async () => {
  const { els } = page({ "detbmx-idle-timer": "45", "detbmx-idle-gate": "oops" });
  await settle();
  assert.equal(els["idle-timer"].value, "15");
  assert.equal(minutesOf(await flashed(els["display-install"])), 15);
  assert.equal(minutesOf(await flashed(els["light-install"])), 15);
});

test("the checkpoint installer carries the timer's address, its settings and the sleep time, and follows the dropdown", async () => {
  const { els } = page({ "detbmx-idle-timer": "30" });
  els["addr-input"].value = "7C:DF:A1:00:42:18";
  els["addr-input"].fire("input");
  await settle();
  const cp = await flashed(els["cp-install"]);
  assert.deepEqual(cp.parts.map((p) => p.offset), [0, 0x150000, 0x151000], "program, address and settings, sleep time");
  assert.equal(cp.parts[1].bytes.subarray(0, 4).toString(), "DBMX");
  assert.equal(minutesOf(cp), 30);
  assert.match(cp.version, /timer 7C:DF:A1:00:42:18.*sleep 30 min$/);
  els["idle-timer"].value = "60";
  els["idle-timer"].fire("change");
  await settle();
  assert.equal(minutesOf(await flashed(els["cp-install"])), 60, "another time gives a new checkpoint installer");
});

test("the gate controller installer carries the light's address and the sleep time, and follows the dropdown", async () => {
  const { els } = page({ "detbmx-idle-gate": "60" });
  els["gaddr-input"].value = "A4:CF:12:9B:7E:01";
  els["gaddr-input"].fire("input");
  await settle();
  const ctrl = await flashed(els["ctrl-install"]);
  const offsets = ctrl.parts.map((p) => p.offset);
  assert.ok(offsets.includes(0x150000) && offsets.includes(0x151000), "address and sleep time files");
  assert.equal(ctrl.parts.find((p) => p.offset === 0x150000).bytes.subarray(0, 4).toString(), "DBMG");
  assert.equal(minutesOf(ctrl), 60);
  assert.ok(offsets.includes(0x290000), "the voice clips are still there");
  els["idle-gate"].value = "15";
  els["idle-gate"].fire("change");
  await settle();
  assert.equal(minutesOf(await flashed(els["ctrl-install"])), 15);
  assert.equal(minutesOf(await flashed(els["display-install"])), 15, "the timer set's dropdown is a different one");
});

test("the two sets keep their own choice: the gate's dropdown does not change the checkpoint", async () => {
  const { els } = page({ "detbmx-idle-timer": "30", "detbmx-idle-gate": "60" });
  els["addr-input"].value = "7C:DF:A1:00:42:18";
  els["addr-input"].fire("input");
  els["gaddr-input"].value = "A4:CF:12:9B:7E:01";
  els["gaddr-input"].fire("input");
  await settle();
  assert.equal(minutesOf(await flashed(els["cp-install"])), 30);
  assert.equal(minutesOf(await flashed(els["ctrl-install"])), 60);
});
