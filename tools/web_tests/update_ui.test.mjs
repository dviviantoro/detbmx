// Checks the Update pages of the website (docs/assets/update-ui.js, the real script, with the real net.js, idle.js, gate-wait.js,
// peer.js and bundle.js) against a small pretend page: each card shows the program published on the website, takes the technical
// settings and the basic ones (hidden at first; the button that opens them shows a warning pop-up and opens them only on a yes),
// and makes the update file (the program with a header that carries the settings) from the real program in
// docs/firmware/ota. What the board does with the file is checked in tools/net-test.js (the board's own C++ reads it) and
// tools/board-page-test.js. Run:  node --test tools/web_tests/*.mjs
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
const KINDS = ["display", "checkpoint", "light", "gate"];
const HAS = { gate: { wait: true, partner: true }, light: {}, display: {}, checkpoint: { range: true, partner: true } };
const CODE = { gate: 1, light: 2, display: 3, checkpoint: 4 };

function element(id, value = "", checked = false) {
  const attrs = {}, handlers = {};
  return {
    id, value, checked, hidden: false, disabled: false, textContent: "", className: "", focus() { this.focused = true; },
    setAttribute(k, v) { attrs[k] = String(v); }, getAttribute(k) { return k in attrs ? attrs[k] : null; }, removeAttribute(k) { delete attrs[k]; },
    addEventListener(type, fn) { (handlers[type] = handlers[type] || []).push(fn); },
    fire(type) { (handlers[type] || []).forEach((fn) => fn({})); },
  };
}

// serve: false = nothing on the website; manifests: replaces what is served; corrupt: the program differs from its checksum;
// subtle: false = a browser without crypto.subtle; yes: what the person answers to the pop-up that warns before the basic settings open
function page({ stored = {}, serve = true, manifests = {}, corrupt = false, subtle = true, missingProgram = false, yes = true } = {}) {
  const els = {}, langHandlers = [], clicks = [], asked = [];
  for (const k of KINDS) {
    const has = HAS[k];
    const names = ["num", "open", "msg", "info", "plain", "dl", "made", "setmsg", "tech", "sleep", "basic", "basicbox", "newnum", "ssid", "pass", "backup"];
    if (has.wait) names.push("wmin", "wmax");
    if (has.range) names.push("cmin", "cmax", "cpct", "cauto");
    if (has.partner) names.push("peer", "unpair");
    for (const f of names) els[`ota-${f}-${k}`] = element(`ota-${f}-${k}`);
    els[`ota-tech-${k}`].checked = true;
    if (has.range) els[`ota-cauto-${k}`].checked = true;
    els[`ota-backup-${k}`].checked = true;
    els[`ota-sleep-${k}`].value = "15";
    els[`ota-basicbox-${k}`].hidden = true;
  }
  const storage = { ...stored };
  const sandbox = {
    document: {
      getElementById: (id) => els[id] || null, baseURI: BASE,
      createElement: () => ({ click() { clicks.push({ href: this.href, download: this.download }); } }),
      body: { appendChild() {}, removeChild() {} },
    },
    localStorage: { getItem: (k) => (k in storage ? storage[k] : null), setItem: (k, v) => { storage[k] = String(v); } },
    console, URL, JSON, Math, Promise, Number, Object, Array, String, Error, RegExp, Blob, Uint8Array, ArrayBuffer, TextEncoder, parseInt, isFinite, setTimeout, clearTimeout,
    crypto: subtle ? globalThis.crypto : undefined,
    confirm: (text) => { asked.push(text); return yes; },
    fetch: async (url) => {
      const file = path.join(docs, new URL(url).pathname.replace(/^\/detbmx\//, ""));
      if (/\.json$/.test(url)) {
        const kind = /ota\/(\w+)\.json$/.exec(url)[1];
        if (kind in manifests) return { ok: true, status: 200, json: async () => manifests[kind] };
        if (!serve || !fs.existsSync(file)) return { ok: false, status: 404 };
        return { ok: true, status: 200, json: async () => JSON.parse(fs.readFileSync(file, "utf8")) };
      }
      if (!serve || missingProgram || !fs.existsSync(file)) return { ok: false, status: 404 };
      const bytes = Buffer.from(fs.readFileSync(file));
      if (corrupt) bytes[bytes.length - 1] ^= 1;
      return { ok: true, status: 200, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length) };
    },
  };
  sandbox.window = sandbox;
  sandbox.window.DetBMX = {
    t: (k, v) => (v ? k + JSON.stringify(v) : k),
    onLang: (fn) => { langHandlers.push(fn); fn(); },
  };
  vm.createContext(sandbox);
  for (const name of ["net.js", "idle.js", "gate-wait.js", "peer.js", "bundle.js", "update-ui.js"]) vm.runInContext(read(name), sandbox, { filename: name });
  return { els, storage, langHandlers, clicks, asked };
}
const settle = () => new Promise((r) => setTimeout(r, 60));
const manifest = (kind) => JSON.parse(fs.readFileSync(path.join(docs, "firmware", "ota", kind + ".json"), "utf8"));
const program = (kind) => fs.readFileSync(path.join(docs, "firmware", "ota", kind + ".bin"));
const type = (e, v) => { e.value = v; e.fire("input"); };
const tick = (e, on) => { e.checked = on; e.fire("change"); };
const openBasic = (p, kind) => p.els[`ota-basic-${kind}`].fire("click");

// The update file the page handed over, taken apart by hand from the description in board_bundle.h.
async function downloaded(p, kind) {
  p.els[`ota-dl-${kind}`].fire("click");
  await new Promise((r) => setTimeout(r, 300));
  const click = p.clicks[p.clicks.length - 1];
  if (!click) return null;
  const blob = resolveObjectURL(click.href);
  const file = Buffer.from(await blob.arrayBuffer());
  const s = file.readUInt16LE(6), items = {};
  for (let at = 44; at < 44 + s;) { items[file[at]] = file.subarray(at + 2, at + 2 + file[at + 1]); at += 2 + file[at + 1]; }
  return { name: click.download, file, magic: file.toString("latin1", 0, 4), version: file[4], code: file[5], s, size: file.readUInt32LE(8), sha: file.subarray(12, 44).toString("hex"), items, program: file.subarray(46 + s) };
}

test("every card shows the program published on the website and names the plain file", async () => {
  const { els } = page();
  await settle();
  for (const kind of KINDS) {
    const m = manifest(kind);
    assert.equal(els[`ota-info-${kind}`].textContent, "ota_info" + JSON.stringify({ version: m.version, build: m.build, mb: (m.size / 1048576).toFixed(2) }));
    assert.equal(els[`ota-plain-${kind}`].getAttribute("download"), `detbmx-${kind}-${m.version}.bin`);
    assert.equal(els[`ota-dl-${kind}`].disabled, false, kind + ": the download is ready");
  }
});

test("the link to a board's page follows the number typed, for each kind of board", async () => {
  const { els } = page();
  await settle();
  for (const kind of KINDS) {
    assert.equal(els[`ota-num-${kind}`].value, "001", "the first number is suggested");
    assert.equal(els[`ota-open-${kind}`].getAttribute("href"), `http://detbmx-${kind}-001.local/`);
    assert.match(els[`ota-msg-${kind}`].textContent, new RegExp(`ota_address.*detbmx-${kind}-001`));
  }
  els["ota-num-gate"].value = "A7";
  els["ota-num-gate"].fire("input");
  assert.equal(els["ota-open-gate"].getAttribute("href"), "http://detbmx-gate-a7.local/");
  assert.equal(els["ota-open-light"].getAttribute("href"), "http://detbmx-light-001.local/", "the other boards are not touched");
});

test("a number that is not allowed gives no link and says why", async () => {
  const { els } = page();
  await settle();
  for (const bad of ["", "no way", "123456789", "-a"]) {
    type(els["ota-num-display"], bad);
    assert.equal(els["ota-open-display"].getAttribute("href"), null, JSON.stringify(bad) + ": no address");
    assert.equal(els["ota-open-display"].getAttribute("aria-disabled"), "true");
    assert.match(els["ota-msg-display"].textContent, /net_nameBad/);
    assert.match(els["ota-msg-display"].className, /bad/);
  }
  type(els["ota-num-display"], "12");
  assert.equal(els["ota-open-display"].getAttribute("href"), "http://detbmx-display-12.local/");
  assert.equal(els["ota-open-display"].getAttribute("aria-disabled"), null);
});

test("the numbers are remembered and come back", async () => {
  const first = page();
  await settle();
  type(first.els["ota-num-checkpoint"], "002");
  type(first.els["ota-num-gate"], "no way");            // not remembered: it is wrong
  const again = page({ stored: first.storage });
  await settle();
  assert.equal(again.els["ota-num-checkpoint"].value, "002");
  assert.equal(again.els["ota-open-checkpoint"].getAttribute("href"), "http://detbmx-checkpoint-002.local/");
  assert.equal(again.els["ota-num-gate"].value, "001");
  const damaged = page({ stored: { "detbmx-ota-number": "{oops" } });
  assert.equal(damaged.els["ota-num-gate"].value, "001", "a damaged memory is ignored");
});

test("opened where the program cannot be read (a file, or no website), the download stays off and the page still opens", async () => {
  const { els } = page({ serve: false });
  await settle();
  for (const kind of KINDS) {
    assert.equal(els[`ota-info-${kind}`].textContent, "ota_infoNone");
    assert.equal(els[`ota-dl-${kind}`].disabled, true, kind + ": nothing to download");
    assert.equal(els[`ota-open-${kind}`].getAttribute("href"), `http://detbmx-${kind}-001.local/`);
  }
});

test("a manifest of another kind, or without a build, a size, a checksum or the right file name, is not taken", async () => {
  const gate = manifest("gate");
  const { els } = page({ manifests: {
    light: gate,                                                   // a gate controller's manifest where a light's belongs
    display: Object.assign({}, manifest("display"), { build: 0 }),
    checkpoint: Object.assign({}, manifest("checkpoint"), { size: 0 }),
    gate: Object.assign({}, gate, { sha256: "xyz" }),
  } });
  await settle();
  for (const kind of KINDS) {
    assert.equal(els[`ota-info-${kind}`].textContent, "ota_infoNone", kind);
    assert.equal(els[`ota-dl-${kind}`].disabled, true, kind);
  }
  const other = page({ manifests: { gate: Object.assign({}, gate, { file: "../../index.html" }), light: { kind: "light", version: 7 } } });
  await settle();
  assert.equal(other.els["ota-info-gate"].textContent, "ota_infoNone", "a file name that points somewhere else is not taken");
  assert.equal(other.els["ota-info-light"].textContent, "ota_infoNone", "a version that is not text is not taken");
});

test("the technical settings start as the USB pages have them, and each kind shows what it has", async () => {
  const fresh = page();
  await settle();
  for (const kind of KINDS) assert.equal(fresh.els[`ota-sleep-${kind}`].value, "15");
  assert.equal(fresh.els["ota-wmin-gate"].value, "1.2");
  assert.equal(fresh.els["ota-wmax-gate"].value, "2.7");
  assert.deepEqual([fresh.els["ota-cmin-checkpoint"].value, fresh.els["ota-cmax-checkpoint"].value, fresh.els["ota-cpct-checkpoint"].value], ["30", "180", "70"]);
  assert.equal(fresh.els["ota-cauto-checkpoint"].checked, true, "the trigger is automatic at first");
  assert.equal(fresh.els["ota-cpct-checkpoint"].disabled, true, "and there is no percentage to type");
  const usb = page({ stored: { "detbmx-idle-gate": "60", "detbmx-idle-timer": "30", "detbmx-settings-2": JSON.stringify({ minCm: 40, maxCm: 150, pct: 60 }) } });
  await settle();
  assert.deepEqual(["display", "checkpoint", "light", "gate"].map((k) => usb.els[`ota-sleep-${k}`].value), ["30", "30", "60", "60"], "the sleep time of each set");
  assert.deepEqual([usb.els["ota-cmin-checkpoint"].value, usb.els["ota-cmax-checkpoint"].value, usb.els["ota-cpct-checkpoint"].value], ["40", "150", "60"], "and the range of the checkpoint");
  assert.equal(usb.els["ota-cauto-checkpoint"].checked, false, "a percentage chosen there stays a percentage");
  assert.equal(usb.els["ota-cpct-checkpoint"].disabled, false);
  const usbAuto = page({ stored: { "detbmx-settings-2": JSON.stringify({ minCm: 40, maxCm: 150, pct: 0 }) } });
  await settle();
  assert.deepEqual([usbAuto.els["ota-cmin-checkpoint"].value, usbAuto.els["ota-cpct-checkpoint"].value, usbAuto.els["ota-cauto-checkpoint"].checked], ["40", "70", true], "automatic chosen there is automatic here");
  const damaged = page({ stored: { "detbmx-idle-gate": "7", "detbmx-settings-2": "{no", "detbmx-ota-tech": "[[" } });
  await settle();
  assert.equal(damaged.els["ota-sleep-gate"].value, "15", "damaged memory: the first values");
});

test("an update file carries the program as published and the technical settings, and nothing of the basic ones", async () => {
  const p = page();
  await settle();
  for (const kind of KINDS) {
    const f = await downloaded(p, kind), m = manifest(kind);
    assert.ok(f, kind + ": a file was handed over");
    assert.equal(f.magic, "DBMU");
    assert.equal(f.version, 1);
    assert.equal(f.code, CODE[kind]);
    assert.equal(f.size, m.size);
    assert.equal(f.sha, m.sha256);
    assert.ok(f.program.equals(program(kind)), kind + ": the program in the file is the published one, byte for byte");
    assert.equal(f.file.length, 46 + f.s + m.size);
    assert.equal(f.name, `detbmx-${kind}-${m.version}-update.bin`);
    assert.deepEqual(Object.keys(f.items).map(Number).sort((a, b) => a - b), HAS[kind].wait ? [1, 2] : HAS[kind].range ? [1, 3] : [1], kind + ": sleep time, and the wait or the range of that kind, and nothing else");
    assert.deepEqual([...f.items[1]], [15, 0], kind + ": 15 minutes");
    if (HAS[kind].wait) assert.deepEqual([...f.items[2]], [0xB0, 0x04, 0x8C, 0x0A], "the wait: 1200 and 2700 ms");
    if (HAS[kind].range) assert.deepEqual([...f.items[3]], [30, 180, 0], "the range, with the automatic trigger (0)");
    assert.match(p.els[`ota-made-${kind}`].textContent, /ota_made/);
    assert.match(p.els[`ota-made-${kind}`].textContent, /ota_w_sleep/);
    if (HAS[kind].range) assert.match(p.els[`ota-made-${kind}`].textContent, /ota_w_rangeAuto/, "and says it is automatic");
    assert.doesNotMatch(p.els[`ota-made-${kind}`].textContent, /ota_w_name|ota_w_ssid|ota_w_peer/);
  }
});

test("the settings typed are the settings in the file, and are remembered", async () => {
  const p = page();
  await settle();
  type(p.els["ota-sleep-gate"], "60");
  type(p.els["ota-wmin-gate"], "1,5");
  type(p.els["ota-wmax-gate"], "3");
  type(p.els["ota-sleep-checkpoint"], "30");
  type(p.els["ota-cmin-checkpoint"], "40"); type(p.els["ota-cmax-checkpoint"], "150"); type(p.els["ota-cpct-checkpoint"], "60");
  const auto = await downloaded(p, "checkpoint");
  assert.deepEqual([...auto.items[3]], [40, 150, 0], "automatic is ticked: the percentage typed is not sent");
  tick(p.els["ota-cauto-checkpoint"], false);
  assert.equal(p.els["ota-cpct-checkpoint"].disabled, false, "untick it and the percentage can be typed");
  const g = await downloaded(p, "gate"), c = await downloaded(p, "checkpoint");
  assert.deepEqual([...g.items[1]], [60, 0]);
  assert.deepEqual([...g.items[2]], [0xDC, 0x05, 0xB8, 0x0B], "1.5 and 3 s as 1500 and 3000 ms");
  assert.deepEqual([...c.items[1]], [30, 0]);
  assert.deepEqual([...c.items[3]], [40, 150, 60]);
  const again = page({ stored: p.storage });
  await settle();
  assert.equal(again.els["ota-sleep-gate"].value, "60");
  assert.equal(again.els["ota-wmin-gate"].value, "1,5");
  assert.equal(again.els["ota-cmin-checkpoint"].value, "40");
  assert.deepEqual([again.els["ota-cauto-checkpoint"].checked, again.els["ota-cpct-checkpoint"].value], [false, "60"], "the percentage, and that it is not automatic, are remembered");
  assert.match(p.els["ota-made-checkpoint"].textContent, /ota_w_range\b/, "the page says the percentage went into the file");
  tick(p.els["ota-cauto-checkpoint"], true);
  const back = page({ stored: p.storage });
  await settle();
  assert.deepEqual([back.els["ota-cauto-checkpoint"].checked, back.els["ota-cpct-checkpoint"].value], [true, "60"], "automatic is remembered too, and the percentage waits behind it");
  const old = page({ stored: { "detbmx-ota-tech": JSON.stringify({ checkpoint: { on: true, sleep: 30, cmin: "30", cmax: "180", cpct: "70" } }) } });
  await settle();
  assert.equal(old.els["ota-cauto-checkpoint"].checked, false, "settings saved before there was an automatic keep the percentage that was chosen");
});

test("untick the technical settings and the file is the program alone", async () => {
  const p = page();
  await settle();
  tick(p.els["ota-tech-gate"], false);
  assert.equal(p.els["ota-sleep-gate"].disabled, true);
  assert.equal(p.els["ota-wmin-gate"].disabled, true);
  const f = await downloaded(p, "gate");
  assert.equal(f.s, 0, "no settings in it");
  assert.ok(f.program.equals(program("gate")));
  assert.match(p.els["ota-made-gate"].textContent, /ota_madeNone/);
  const wrongButOff = page();
  await settle();
  type(wrongButOff.els["ota-wmin-gate"], "9"); tick(wrongButOff.els["ota-tech-gate"], false);
  assert.equal(wrongButOff.els["ota-setmsg-gate"].textContent, "", "values that are not sent do not matter");
  assert.equal(wrongButOff.els["ota-dl-gate"].disabled, false);
});

test("the basic settings are hidden at first, and nothing of them is in the file", async () => {
  const p = page();
  await settle();
  for (const kind of KINDS) {
    assert.equal(p.els[`ota-basicbox-${kind}`].hidden, true, kind + ": the form is hidden");
    assert.equal(p.els[`ota-basic-${kind}`].hidden, false, kind + ": and there is a button to open it");
  }
  const f = await downloaded(p, "gate");
  assert.ok(!(0x10 in f.items) && !(0x11 in f.items), "no name, hotspot or partner in the file");
  assert.deepEqual(p.asked, [], "and nothing is asked");
  assert.equal(p.els["ota-setmsg-gate"].textContent, "", "no notice either");
});

test("the button warns in a pop-up first, and the form opens only on a yes", async () => {
  const no = page({ yes: false });
  await settle();
  openBasic(no, "gate");
  assert.equal(no.asked.length, 1, "the pop-up was shown");
  assert.match(no.asked[0], /ota_openConfirm/);
  assert.equal(no.els["ota-basicbox-gate"].hidden, true, "no: it stays hidden");
  assert.equal(no.els["ota-basic-gate"].hidden, false, "and the button is still there");
  const yes = page();
  await settle();
  openBasic(yes, "gate");
  assert.equal(yes.asked.length, 1);
  assert.equal(yes.els["ota-basicbox-gate"].hidden, false, "yes: the form is shown");
  assert.equal(yes.els["ota-basic-gate"].hidden, true, "and the button gives way to it");
  assert.equal(yes.els["ota-newnum-gate"].focused, true, "the first field is ready to type in");
  assert.equal(yes.els["ota-basicbox-light"].hidden, true, "the other cards stay hidden");
  assert.equal(yes.els["ota-backup-gate"].disabled, true, "a backup means nothing without a new hotspot");
  const f = await downloaded(yes, "gate");
  assert.ok(!(0x10 in f.items) && !(0x11 in f.items), "open but left empty: still nothing basic in the file");
  assert.equal(yes.asked.length, 1, "making the file asks nothing more");
  // the form is not remembered: the next visit starts hidden again
  const again = page({ stored: yes.storage });
  await settle();
  assert.equal(again.els["ota-basicbox-gate"].hidden, true);
});

test("a value left in the form while it is hidden never reaches the file", async () => {
  const p = page();
  await settle();
  p.els["ota-ssid-gate"].value = "Sneaky"; p.els["ota-peer-gate"].value = "a4:cf:12:9b:7e:02"; p.els["ota-newnum-gate"].value = "9";
  type(p.els["ota-sleep-gate"], "30");                       // any change makes the page look at the card again
  const f = await downloaded(p, "gate");
  assert.ok(f && !(0x10 in f.items) && !(0x11 in f.items), "hidden: not in the file");
  assert.equal(p.els["ota-setmsg-gate"].textContent, "");
});

test("filled in, the basic settings go into the file, and the page says what the file will change", async () => {
  const p = page();
  await settle();
  openBasic(p, "gate");
  type(p.els["ota-newnum-gate"], "A7"); type(p.els["ota-ssid-gate"], "New Spot"); type(p.els["ota-pass-gate"], "password123"); type(p.els["ota-peer-gate"], "a4:cf:12:9b:7e:02");
  assert.equal(p.els["ota-backup-gate"].disabled, false, "with a new hotspot the backup can be chosen");
  assert.match(p.els["ota-setmsg-gate"].textContent, /ota_willChange.*ota_w_name.*detbmx-gate-a7.*ota_w_ssid.*New Spot.*ota_w_backup.*ota_w_peer.*A4:CF:12:9B:7E:02/, "it says what the file will change, as it is typed");
  assert.match(p.els["ota-setmsg-gate"].className, /warn/);
  assert.doesNotMatch(p.els["ota-setmsg-gate"].textContent, /password123/, "never the password");
  const g = await downloaded(p, "gate");
  assert.equal(p.asked.length, 1, "only the pop-up that opened the form");
  const net = g.items[0x10];
  assert.ok(net, "the name and the hotspot are in the file");
  const text = (at) => net.subarray(at + 1, at + 1 + net[at]).toString();
  assert.equal(text(0), "a7", "the number, as the board wants it");
  assert.equal(text(1 + 2), "New Spot");
  assert.equal(text(1 + 2 + 1 + 8), "password123");
  assert.equal(net[net.length - 1], 1, "the old hotspot is kept as a backup unless that is unticked");
  assert.deepEqual([...g.items[0x11]], [0xA4, 0xCF, 0x12, 0x9B, 0x7E, 0x02]);
  assert.match(p.els["ota-made-gate"].textContent, /ota_w_name.*detbmx-gate-a7/);
  assert.match(p.els["ota-made-gate"].textContent, /ota_w_ssid.*New Spot/);
  assert.match(p.els["ota-made-gate"].textContent, /ota_w_backup/);
  assert.match(p.els["ota-made-gate"].textContent, /ota_w_peer.*A4:CF:12:9B:7E:02/);
  tick(p.els["ota-backup-gate"], false);
  const h = await downloaded(p, "gate");
  assert.equal(h.items[0x10][h.items[0x10].length - 1], 0, "unticked: no backup");
  // neither the hotspot nor the password is kept by the page
  assert.doesNotMatch(JSON.stringify(p.storage), /New Spot|password123|A4:CF/i, "none of it is remembered");
});

test("only what is filled in goes into the file: an empty field keeps what the board has", async () => {
  const p = page();
  await settle();
  openBasic(p, "light");
  type(p.els["ota-newnum-light"], "9");
  let f = await downloaded(p, "light");
  let net = f.items[0x10];
  assert.deepEqual([net[0], net.subarray(1, 2).toString(), net[2], net[3], net[4]], [1, "9", 0, 0, 0], "a new number only: no hotspot, no password, no backup");
  type(p.els["ota-newnum-light"], "");
  type(p.els["ota-ssid-light"], "Open Spot");
  f = await downloaded(p, "light");
  net = f.items[0x10];
  assert.equal(net[0], 0, "a hotspot only: no new number");
  assert.equal(net.subarray(2, 2 + net[1]).toString(), "Open Spot");
  assert.equal(net[2 + net[1]], 0, "with no password: an open hotspot");
  const q = page();
  await settle();
  openBasic(q, "checkpoint");
  type(q.els["ota-peer-checkpoint"], "7c-df-a1-00-42-18");
  const g = await downloaded(q, "checkpoint");
  assert.ok(!(0x10 in g.items) && [...g.items[0x11]].join() === [0x7C, 0xDF, 0xA1, 0, 0x42, 0x18].join(), "a partner only: no name or hotspot item");
});

test("forget the partner", async () => {
  const p = page();
  await settle();
  openBasic(p, "gate");
  tick(p.els["ota-unpair-gate"], true);
  assert.equal(p.els["ota-peer-gate"].disabled, true, "the address field is off while forgetting");
  const f = await downloaded(p, "gate");
  assert.deepEqual([...f.items[0x11]], [0, 0, 0, 0, 0, 0]);
  assert.match(p.els["ota-made-gate"].textContent, /ota_w_unpair/);
  assert.match(p.els["ota-setmsg-gate"].textContent, /ota_willChange.*ota_w_unpair/, "forgetting the partner is one of the things the page says the file will change");
});

test("what is wrong is said, and nothing is handed over", async () => {
  const cases = [
    ["gate", "ota-wmin-gate", "0.2", "ota_badWait"], ["gate", "ota-wmax-gate", "9", "ota_badWait"], ["gate", "ota-wmin-gate", "x", "ota_badWait"],
    ["checkpoint", "ota-cmin-checkpoint", "5", "ota_badRange"], ["checkpoint", "ota-cmax-checkpoint", "300", "ota_badRange"], ["checkpoint", "ota-cpct-checkpoint", "99", "ota_badRange"],
  ];
  for (const [kind, id, value, key] of cases) {
    const p = page();
    await settle();
    if (id === "ota-cpct-checkpoint") tick(p.els["ota-cauto-checkpoint"], false);     // a percentage is only looked at when automatic is not ticked
    type(p.els[id], value);
    assert.equal(p.els[`ota-setmsg-${kind}`].textContent, key, id + " = " + value);
    assert.match(p.els[`ota-setmsg-${kind}`].className, /bad/);
    assert.equal(p.els[`ota-dl-${kind}`].disabled, true);
    assert.equal(await downloaded(p, kind), null, "no file");
  }
  const basic = [
    [{ newnum: "A B" }, "net_nameBad"], [{ ssid: "x".repeat(33) }, "net_badSsid"], [{ ssid: "Spot", pass: "short" }, "net_badPass"],
    [{ pass: "password123" }, "ota_passNoSsid"], [{ peer: "nope" }, "ota_badPeer"], [{ peer: "01:02:03:04:05:06" }, "ota_badPeer"],
  ];
  for (const [fields, key] of basic) {
    const p = page();
    await settle();
    openBasic(p, "gate");
    for (const [f, v] of Object.entries(fields)) type(p.els[`ota-${f}-gate`], v);
    assert.equal(p.els["ota-setmsg-gate"].textContent, key, JSON.stringify(fields));
    assert.equal(p.els["ota-dl-gate"].disabled, true);
    assert.equal(await downloaded(p, "gate"), null);
    assert.equal(p.asked.length, 1, "nothing was asked but the pop-up that opened the form");
    for (const f of Object.keys(fields)) type(p.els[`ota-${f}-gate`], "");
    assert.equal(p.els["ota-setmsg-gate"].textContent, "", "emptied again: nothing is wrong");
    assert.equal(p.els["ota-dl-gate"].disabled, false);
  }
  // a light and a display have no partner and no wait or range: those fields do not exist for them
  const q = page();
  await settle();
  assert.equal(q.els["ota-peer-light"], undefined);
  assert.equal(q.els["ota-wmin-display"], undefined);
});

test("a page opened before a new upload still hands over the program that is published now", async () => {
  // The page read the numbers of an older build when it opened; the website has a new build since. Pressing the button
  // must read the numbers again, not fail with "not the size it says".
  const real = manifest("checkpoint");
  const stale = { ...real, build: real.build - 3, version: "2026.01.01-0000000", size: real.size - 816, sha256: "0".repeat(64) };
  const manifests = { checkpoint: stale };
  const p = page({ manifests });
  await settle();
  assert.match(p.els["ota-info-checkpoint"].textContent, new RegExp('"build":' + stale.build), "the card shows the old build it read when it opened");
  delete manifests.checkpoint;                    // from now on the website answers with what is really published
  const d = await downloaded(p, "checkpoint");
  assert.ok(d, "the file is handed over");
  assert.equal(d.size, real.size, "it holds the program that is published now");
  assert.equal(d.sha, real.sha256);
  assert.match(p.els["ota-info-checkpoint"].textContent, new RegExp('"build":' + real.build), "and the card now shows the new build");
  assert.doesNotMatch(p.els["ota-made-checkpoint"].textContent, /ota_dlFail/);
  // a website whose description really does not fit its program (an upload in the middle): refused, nothing is handed over
  const lost = page({ manifests: { checkpoint: stale } });
  await settle();
  assert.equal(await downloaded(lost, "checkpoint"), null, "an older description does not fit the program on the website: nothing is handed over");
  assert.match(lost.els["ota-made-checkpoint"].textContent, /ota_dlFail.*ota_badSize/);
});

test("a program that does not match its checksum, or cannot be downloaded, is not handed over", async () => {
  const bad = page({ corrupt: true });
  await settle();
  assert.equal(await downloaded(bad, "gate"), null, "a copy that is not the published one is caught here, not at the track");
  assert.match(bad.els["ota-made-gate"].textContent, /ota_dlFail.*ota_badSum/);
  assert.match(bad.els["ota-made-gate"].className, /bad/);
  const gone = page({ missingProgram: true });
  await settle();
  assert.equal(await downloaded(gone, "gate"), null);
  assert.match(gone.els["ota-made-gate"].textContent, /ota_dlFail.*HTTP 404/);
  const noSubtle = page({ subtle: false });
  await settle();
  assert.ok(await downloaded(noSubtle, "gate"), "without crypto.subtle the file is still made (the board checks the checksum)");
});

test("a change after the download clears the message, and a language change keeps it", async () => {
  const p = page();
  await settle();
  await downloaded(p, "gate");
  assert.match(p.els["ota-made-gate"].textContent, /ota_made/);
  p.langHandlers.forEach((fn) => fn());
  assert.match(p.els["ota-made-gate"].textContent, /ota_made/, "the language changes the words, not the file");
  type(p.els["ota-sleep-gate"], "30");
  assert.equal(p.els["ota-made-gate"].textContent, "", "another setting: the file in the downloads is not this one any more");
});
