// Checks what the website's install buttons are given for "update without a cable": the board's name and the hotspot, with
// the REAL page scripts (net.js, net-ui.js, idle-ui.js, pair.js, gate-install.js) against a small pretend page. Type a
// hotspot, read back the files each installer would flash. tools/net-test.js proves the bytes against the firmware's reader.
// Run:  node --test tools/web_tests/*.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { resolveObjectURL } from "node:buffer";
import { fileURLToPath } from "node:url";

const docs = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "docs");
const BASE = "https://example.github.io/detbmx/";
const read = (name) => fs.readFileSync(path.join(docs, "assets", name), "utf8");
const NET = 0x313000;

function element(id, value = "") {
  const attrs = {}, handlers = {}, classes = new Set();
  return {
    id, value, textContent: "", className: "", disabled: false, manifest: null,
    classList: { toggle(c, on) { if (on) classes.add(c); else classes.delete(c); }, contains: (c) => classes.has(c) },
    setAttribute(k, v) { attrs[k] = v; }, getAttribute(k) { return k in attrs ? attrs[k] : null; }, removeAttribute(k) { delete attrs[k]; },
    addEventListener(type, fn) { (handlers[type] = handlers[type] || []).push(fn); },
    fire(type) { (handlers[type] || []).forEach((fn) => fn({})); },
  };
}

function page(stored = {}, session = {}, href = BASE + "index.html?x=1#y") {
  const els = {};
  for (const id of ["idle-timer", "idle-gate", "display-install", "light-install", "cp-install", "ctrl-install", "display-btn", "light-btn",
    "addr-show", "addr-input", "addr-msg", "addr-read", "cp-btn", "cp-after", "set-msg", "set-default",
    "gaddr-show", "gaddr-input", "gaddr-msg", "gaddr-read", "ctrl-btn", "ctrl-after", "wait-msg", "wait-default"]) els[id] = element(id);
  els["idle-timer"].value = "15"; els["idle-gate"].value = "15";
  els["wait-min"] = element("wait-min", "1.2"); els["wait-max"] = element("wait-max", "2.7");
  els["set-min"] = element("set-min", "30"); els["set-max"] = element("set-max", "180"); els["set-pct"] = element("set-pct", "70");
  els["set-auto"] = element("set-auto"); els["set-auto"].checked = true;      // the page starts with Automatic ticked
  for (const set of ["timer", "gate"]) for (const f of ["ssid", "pass", "msg", "eye"]) els[`net-${set}-${f}`] = element(`net-${set}-${f}`);
  for (const kind of ["display", "checkpoint", "light", "gate"]) for (const f of ["", "-msg", "-box"]) els[`net-name-${kind}${f}`] = element(`net-name-${kind}${f}`);
  const storage = { ...stored }, tab = { ...session }, hooks = {};
  const store = (s) => ({ getItem: (k) => (k in s ? s[k] : null), setItem: (k, v) => { s[k] = String(v); }, removeItem: (k) => { delete s[k]; } });
  const sandbox = {
    document: { getElementById: (id) => els[id] || null, baseURI: BASE, activeElement: null },
    localStorage: store(storage), sessionStorage: store(tab), location: { href },
    navigator: {}, console: { warn() {}, log() {} }, URL, Blob, JSON, Math, Promise, Uint8Array, Number, Object, Array, String, Error, RegExp, TextEncoder,
    setTimeout, clearTimeout,
    fetch: async (url) => {
      const file = path.join(docs, new URL(url).pathname.replace(/^\/detbmx\//, ""));
      return fs.existsSync(file) ? { ok: true, status: 200, json: async () => JSON.parse(fs.readFileSync(file, "utf8")) } : { ok: false, status: 404 };
    },
  };
  sandbox.window = sandbox; sandbox.self = sandbox;
  sandbox.window.DetBMX = {
    t: (k, v) => (v ? k + JSON.stringify(v) : k), onLang: (fn) => fn(),
    Steps: { mark() {}, on(name, h) { (hooks[name] = hooks[name] || []).push(h); } },
  };
  vm.createContext(sandbox);
  for (const name of ["peer.js", "idle.js", "net.js", "gate-wait.js", "net-ui.js", "idle-ui.js", "gate-wait-ui.js", "pair.js", "gate-install.js"]) vm.runInContext(read(name), sandbox, { filename: name });
  const loaded = (set, letter) => (hooks[set] || []).forEach((h) => h.loaded && h.loaded(letter));
  const reset = (set) => (hooks[set] || []).forEach((h) => h.reset && h.reset());
  return { els, storage, tab, App: sandbox.window.DetBMX, loaded, reset };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 60));

async function flashed(button) {
  const url = button.getAttribute("manifest");
  assert.match(url, /^blob:/);
  const manifest = JSON.parse(await resolveObjectURL(url).text());
  const parts = [];
  for (const p of manifest.builds[0].parts) {
    const blob = p.path.startsWith("blob:") ? resolveObjectURL(p.path) : null;
    parts.push({ offset: p.offset, bytes: blob ? Buffer.from(await blob.arrayBuffer()) : null });
  }
  return { version: manifest.version, parts };
}

// The texts of the net file of a manifest: name, hotspot, password, old hotspot, its password, website.
function netOf(installed) {
  const part = installed.parts.filter((p) => p.offset === NET);
  if (part.length === 0) return null;
  assert.equal(part.length, 1, "exactly one net file");
  const b = part[0].bytes;
  assert.equal(b.length, 4096);
  assert.equal(b.subarray(0, 4).toString(), "DBMN");
  assert.equal(b[4], 1);
  const out = [];
  let at = 5;
  for (let i = 0; i < 6; i++) { const len = b[at++]; out.push(b.subarray(at, at + len).toString()); at += len; }
  return out;
}

function type(els, id, value) { els[id].value = value; els[id].fire("input"); }
const hotspot = (els, set, ssid = "DetBMX-Hotspot", pass = "race2026") => { type(els, `net-${set}-ssid`, ssid); type(els, `net-${set}-pass`, pass); };
const addresses = (els) => {
  type(els, "addr-input", "7C:DF:A1:00:42:18");
  type(els, "gaddr-input", "A4:CF:12:9B:7E:01");
};

test("the eye shows and hides the hotspot password, on both pages at once", async () => {
  const { els } = page();
  await settle();
  for (const set of ["timer", "gate"]) {
    assert.equal(els[`net-${set}-pass`].type, "password", set + ": the password is dots at first");
    assert.equal(els[`net-${set}-eye`].getAttribute("aria-pressed"), "false");
    assert.equal(els[`net-${set}-eye`].getAttribute("aria-label"), "net_showPass", "the label says what pressing it does");
  }
  els["net-timer-eye"].fire("click");
  for (const set of ["timer", "gate"]) {
    assert.equal(els[`net-${set}-pass`].type, "text", set + ": shown");
    assert.equal(els[`net-${set}-eye`].getAttribute("aria-pressed"), "true");
    assert.equal(els[`net-${set}-eye`].getAttribute("aria-label"), "net_hidePass");
    assert.equal(els[`net-${set}-eye`].getAttribute("title"), "net_hidePass");
  }
  assert.equal(els["net-gate-pass"].value, "detbmx123", "and it is the real password that shows");
  type(els, "net-gate-pass", "other pass 1");              // typing does not change the state
  assert.equal(els["net-timer-pass"].type, "text");
  els["net-gate-eye"].fire("click");
  assert.equal(els["net-timer-pass"].type, "password", "pressing again hides it, from either page");
  assert.equal(els["net-gate-eye"].getAttribute("aria-label"), "net_showPass");
  assert.equal(page().els["net-timer-pass"].type, "password", "a page that is opened again starts hidden");
});

test("the first visit: the fields start with the hotspot detbmx / detbmx123, and every board gets it", async () => {
  const { els } = page();
  addresses(els);
  await settle();
  for (const set of ["timer", "gate"]) {
    assert.equal(els[`net-${set}-ssid`].value, "detbmx");
    assert.equal(els[`net-${set}-pass`].value, "detbmx123");
  }
  const display = await flashed(els["display-install"]);
  assert.deepEqual(netOf(display), ["detbmx-display-001", "detbmx", "detbmx123", "", "", ""]);
  assert.ok(!display.version.includes("detbmx123"), "the password never shows in the installer window");
  assert.deepEqual(netOf(await flashed(els["ctrl-install"])), ["detbmx-gate-001", "detbmx", "detbmx123", "", "", ""]);
  assert.equal(els["net-name-gate"].disabled, false, "so the boards have names to fill in");
});

test("empty the hotspot name and the boards are loaded as before, without update mode", async () => {
  const first = page();
  addresses(first.els);
  hotspot(first.els, "timer", "", "");
  await settle();
  for (const id of ["display-install", "light-install", "cp-install", "ctrl-install"]) assert.equal(netOf(await flashed(first.els[id])), null, id + " has no net file");
  assert.equal(first.els["display-btn"].disabled, false);
  assert.equal(first.els["cp-btn"].disabled, false);
  assert.equal(first.els["ctrl-btn"].disabled, false);
  assert.equal(first.els["net-name-gate"].disabled, true, "the name fields wait for a hotspot");
  const again = page(first.storage, first.tab);          // it stays emptied: the defaults do not come back by themselves
  addresses(again.els);
  await settle();
  assert.equal(again.els["net-timer-ssid"].value, "");
  assert.equal(netOf(await flashed(again.els["display-install"])), null);
});

test("the default hotspot on another day has its password back; a hotspot of the person's own does not", async () => {
  const defaults = page({ "detbmx-net": JSON.stringify({ ssid: "detbmx" }) }, {});
  assert.equal(defaults.els["net-timer-pass"].value, "detbmx123");
  const own = page({ "detbmx-net": JSON.stringify({ ssid: "Budi's phone" }) }, {});
  assert.equal(own.els["net-timer-pass"].value, "", "the default password is not tried against another name");
  const changed = page({ "detbmx-net": JSON.stringify({ ssid: "detbmx" }) }, { "detbmx-net-pass": "my own pass" });
  assert.equal(changed.els["net-timer-pass"].value, "my own pass", "a password typed in this tab wins");
  const emptied = page({ "detbmx-net": JSON.stringify({ ssid: "detbmx" }) }, { "detbmx-net-pass": "" });
  assert.equal(emptied.els["net-timer-pass"].value, "", "an open hotspot chosen in this tab stays open");
});

test("a hotspot typed on the timer page gives the display and the checkpoint their names", async () => {
  const { els } = page();
  addresses(els);
  hotspot(els, "timer");
  await settle();
  const display = await flashed(els["display-install"]);
  assert.deepEqual(netOf(display), ["detbmx-display-001", "DetBMX-Hotspot", "race2026", "", "", ""], "no website: an update is a file");
  assert.match(display.version, /detbmx-display-001 · hotspot DetBMX-Hotspot$/);
  assert.ok(!display.version.includes("race2026"), "the password never shows in the installer window");
  const cp = await flashed(els["cp-install"]);
  assert.deepEqual(netOf(cp), ["detbmx-checkpoint-001", "DetBMX-Hotspot", "race2026", "", "", ""]);
  assert.deepEqual(cp.parts.map((p) => p.offset), [0, 0x310000, 0x311000, NET], "program, address and settings, sleep time, net");
  assert.match(els["net-name-checkpoint-msg"].textContent, /net_nameOk.*detbmx-checkpoint-001/);
});

test("the same hotspot is on the gate page, and gives the light and the controller their names", async () => {
  const { els } = page();
  addresses(els);
  hotspot(els, "gate", "Budi's phone", "abcdefgh1");
  await settle();
  assert.equal(els["net-timer-ssid"].value, "Budi's phone", "typing it on one page fills the other");
  assert.deepEqual(netOf(await flashed(els["light-install"])).slice(0, 3), ["detbmx-light-001", "Budi's phone", "abcdefgh1"]);
  const ctrl = await flashed(els["ctrl-install"]);
  assert.deepEqual(netOf(ctrl).slice(0, 3), ["detbmx-gate-001", "Budi's phone", "abcdefgh1"]);
  const offsets = ctrl.parts.map((p) => p.offset);
  for (const o of [0x310000, 0x311000, 0x312000, NET, 0x320000]) assert.ok(offsets.includes(o), "gate controller part at 0x" + o.toString(16));
});

test("a number is typed for the board's name, and is checked", async () => {
  const { els } = page();
  addresses(els);
  hotspot(els, "timer");
  type(els, "net-name-display", "A7");
  await settle();
  assert.equal(netOf(await flashed(els["display-install"]))[0], "detbmx-display-a7");
  type(els, "net-name-display", "no way");
  await settle();
  assert.equal(els["display-btn"].disabled, true, "a number that is not allowed locks the display's button");
  assert.match(els["net-name-display-msg"].textContent, /net_nameBad/);
  type(els, "net-name-display", "002");
  await settle();
  assert.equal(els["display-btn"].disabled, false);
  assert.equal(netOf(await flashed(els["display-install"]))[0], "detbmx-display-002");
});

test("a wrong hotspot locks every installer and says why", async () => {
  const { els } = page();
  addresses(els);
  hotspot(els, "gate", "Phone", "short");
  await settle();
  assert.equal(els["light-btn"].disabled, true);
  assert.equal(els["ctrl-btn"].disabled, true);
  assert.match(els["net-gate-msg"].textContent, /net_badPass/);
  assert.match(els["ctrl-after"].textContent, /net_badPass/);
  type(els, "net-gate-pass", "longenough");
  await settle();
  assert.equal(els["light-btn"].disabled, false);
  assert.equal(els["ctrl-btn"].disabled, false);
  assert.equal(els["net-gate-msg"].textContent, "");
  assert.equal(netOf(await flashed(els["ctrl-install"]))[5], "", "the board is never told a website");
  type(els, "net-gate-ssid", "x".repeat(33));
  assert.match(els["net-gate-msg"].textContent, /net_badSsid/);
});

test("an open hotspot (no password) is allowed", async () => {
  const { els } = page();
  addresses(els);
  hotspot(els, "timer", "Open Net", "");
  await settle();
  assert.deepEqual(netOf(await flashed(els["display-install"])).slice(0, 3), ["detbmx-display-001", "Open Net", ""]);
});

test("after a board is loaded the next number is suggested, and a used number is warned about", async () => {
  const { els, loaded, reset } = page();
  addresses(els);
  hotspot(els, "gate");
  await settle();
  loaded("gate", "C");                                    // the first gate controller is done
  await settle();
  assert.equal(els["net-name-gate"].value, "002");
  assert.equal(netOf(await flashed(els["ctrl-install"]))[0], "detbmx-gate-002");
  assert.equal(els["net-name-light"].value, "001", "the lights have their own numbers");
  loaded("gate", "A");
  assert.equal(els["net-name-light"].value, "002");
  type(els, "gaddr-input", "A4:CF:12:9B:7E:05");           // a light was loaded: its address is asked again (gate-install.js)
  type(els, "net-name-gate", "001");
  await settle();
  assert.match(els["net-name-gate-msg"].textContent, /net_nameUsed/, "001 was loaded in this browser already");
  assert.equal(els["ctrl-btn"].disabled, false, "a warning, not a lock: a board may be loaded again");
  reset("gate");
  assert.equal(els["net-name-gate"].value, "001", "Start over begins at 001 again");
  assert.equal(els["net-name-light"].value, "001");
});

test("the hotspot name is remembered; the password lives only as long as the tab", async () => {
  const first = page();
  hotspot(first.els, "timer");
  await settle();
  const saved = JSON.parse(first.storage["detbmx-net"]);
  assert.equal(saved.ssid, "DetBMX-Hotspot");
  assert.ok(!JSON.stringify(first.storage).includes("race2026"), "the password is not in localStorage");
  assert.equal(first.tab["detbmx-net-pass"], "race2026", "it is in the tab's session storage");

  const again = page(first.storage, first.tab);            // same tab, reloaded
  addresses(again.els);
  await settle();
  assert.equal(again.els["net-timer-ssid"].value, "DetBMX-Hotspot");
  assert.equal(again.els["net-timer-pass"].value, "race2026");
  assert.equal(netOf(await flashed(again.els["display-install"]))[1], "DetBMX-Hotspot");

  const later = page(first.storage, {});                   // another day: the password has to be typed again
  later.els["addr-input"].value = "7C:DF:A1:00:42:18"; later.els["addr-input"].fire("input");
  await settle();
  assert.equal(later.els["net-timer-pass"].value, "");
  assert.equal(later.els["net-name-display-msg"].className.includes("bad"), false);
  assert.equal(later.els["display-btn"].disabled, false, "an open hotspot with that name is what is typed: allowed");
});

test("whatever address the page is opened from, the boards are told no website", async () => {
  for (const href of [BASE + "index.html", "http://localhost:8080/index.html", "file:///home/me/detbmx/docs/index.html"]) {
    const { els } = page({}, {}, href);
    addresses(els);
    hotspot(els, "timer");
    await settle();
    assert.equal(netOf(await flashed(els["display-install"]))[5], "", href);
    assert.equal(els["display-btn"].disabled, false, href + ": and it can be loaded");
  }
});
