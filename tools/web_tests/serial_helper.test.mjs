// Checks docs/assets/serial-helper.js without hardware: a fake Web Serial port plays
// the part of the boards, using the same messages the firmware prints.
// Run:  node --test tools/web_tests/*.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { ReadableStream, WritableStream } from "node:stream/web";
import { normaliseMac, macFromBootLine, readLightMac, openSerial }
  from "../../docs/assets/serial-helper.js";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const bytes = (text) => new TextEncoder().encode(text);

/** A transport with a scripted board behind it; no streams involved. */
function scriptedTransport(onWrite) {
  const lines = [];
  const writes = [];
  let waiting = null;
  const board = {
    say(...text) { lines.push(...text); if (waiting) { waiting(); waiting = null; } },
    writes,
  };
  const transport = {
    async write(text) { writes.push(text); onWrite?.(text.trim(), board); },
    async nextLine(timeoutMs) {
      if (lines.length === 0 && timeoutMs > 0) {
        await Promise.race([new Promise((r) => (waiting = r)), sleep(timeoutMs)]);
        waiting = null;
      }
      return lines.length ? lines.shift() : null;
    },
    async close() {},
  };
  return { transport, board };
}

const LIGHT = "A4:CF:12:9B:7E:01";

test("normaliseMac accepts what the firmware accepts and nothing else", () => {
  assert.equal(normaliseMac("a4:cf:12:9b:7e:01"), LIGHT);
  assert.equal(normaliseMac("  A4-CF-12-9B-7E-01 \n"), LIGHT);
  for (const bad of ["", "A4:CF:12:9B:7E", "A4:CF:12:9B:7E:01:02", "A4CF129B7E01",
                     "G4:CF:12:9B:7E:01", "A4:CF:12:9B:7E:0", "hello", "A4:CF:12:9B:7E:01 junk"]) {
    assert.equal(normaliseMac(bad), null, JSON.stringify(bad));
  }
});

test("macFromBootLine reads the light's boot line and ignores other lines", () => {
  assert.equal(macFromBootLine(`[BOOT] light indicator, MAC ${LIGHT}`), LIGHT);
  assert.equal(macFromBootLine("[BOOT] light indicator, MAC a4:cf:12:9b:7e:01"), LIGHT);
  assert.equal(macFromBootLine("[BOOT] on its gate controller's serial monitor type: pair <this MAC>"), null);
  assert.equal(macFromBootLine("[ESP-NOW] init failed, restarting"), null);
  assert.equal(macFromBootLine("ets Jan  8 2013,rst cause:2, boot mode:(3,6)"), null);
  assert.equal(macFromBootLine(`MAC ${LIGHT}`), null); // not from a [BOOT] line
  // the controller's own boot line, as the firmware prints it: its address is not the light's
  assert.equal(macFromBootLine("[BOOT] gate controller 99ed5165, MAC 9C:96:D5:B1:B7:F8, volume 7/10"), null);
});

test("readLightMac finds the address after start-up noise", async () => {
  const { transport, board } = scriptedTransport();
  setTimeout(() => board.say("���l�", "ets Jan  8 2013,rst cause:2",
    `[BOOT] light indicator, MAC ${LIGHT}`, "[BOOT] on its gate controller's serial monitor type: pair <this MAC>"), 20);
  assert.equal(await readLightMac(transport, { timeoutMs: 1000 }), LIGHT);
});

test("readLightMac gives up with null when the board prints nothing", async () => {
  const { transport } = scriptedTransport();
  const started = Date.now();
  assert.equal(await readLightMac(transport, { timeoutMs: 200 }), null);
  assert.ok(Date.now() - started < 600, "waited far longer than asked");
});

/** The gate controller as firmware prints it (lib/device_status/peer_pairing.cpp). */
// ---- openSerial against a fake Web Serial port ----------------------------

function fakePort() {
  const sent = [];
  let controller;
  const make = () => new ReadableStream({ start(c) { controller = c; } });
  const port = {
    readable: make(),
    writable: new WritableStream({ write(chunk) { sent.push(new TextDecoder().decode(chunk)); } }),
    closed: false,
    async close() { this.closed = true; },
  };
  return {
    port, sent,
    emit(...parts) { for (const p of parts) controller.enqueue(typeof p === "string" ? bytes(p) : p); },
    // A non-fatal error: the stream fails, then the port offers a fresh one.
    glitch() { const old = controller; port.readable = make(); old.error(new Error("FramingError")); },
    unplug() { controller.error(new Error("NetworkError")); port.readable = null; },
  };
}

test("openSerial joins chunks into lines, handles CRLF and binary noise", async () => {
  const fake = fakePort();
  const serial = openSerial(fake.port);
  fake.emit("[BOOT] light indi", "cator, MAC A4:CF:12:9B:7E:01\r\n[BO", "OT] second\n");
  fake.emit(new Uint8Array([0xff, 0xfe, 0x80, 0x0a]), "after noise\n");
  const got = [];
  for (let i = 0; i < 4; i++) got.push(await serial.nextLine(500));
  assert.equal(got[0], "[BOOT] light indicator, MAC A4:CF:12:9B:7E:01");
  assert.equal(got[1], "[BOOT] second");
  assert.match(got[2], /^�+$/);
  assert.equal(got[3], "after noise");
  assert.equal(await serial.nextLine(30), null);
  await serial.close();
  assert.ok(fake.port.closed);
});

test("openSerial survives a recoverable read error", async () => {
  const fake = fakePort();
  const serial = openSerial(fake.port);
  fake.emit("one\n");
  assert.equal(await serial.nextLine(500), "one");
  fake.glitch();
  await sleep(20);
  fake.emit("two\n");
  assert.equal(await serial.nextLine(500), "two");
  await serial.close();
});

test("openSerial reads the light's MAC end to end", async () => {
  const fake = fakePort();
  const serial = openSerial(fake.port);
  setTimeout(() => fake.emit(new Uint8Array([0xe0, 0x1b, 0xfc]), "\n[BOOT] light indicator, MAC ", `${LIGHT}\n`), 20);
  assert.equal(await readLightMac(serial, { timeoutMs: 1000 }), LIGHT);
  await serial.close();
});

test("openSerial throws instead of spinning when the cable is pulled", async () => {
  const fake = fakePort();
  const serial = openSerial(fake.port);
  fake.emit("last words\n");
  fake.unplug();
  assert.equal(await serial.nextLine(500), "last words");
  await assert.rejects(serial.nextLine(500), /closed/);
  // A polling loop on a dead port must fail quickly, not hang the page.
  await assert.rejects(readLightMac(serial, { timeoutMs: 5000 }), /closed/);
  await serial.close();
});

test("the address line of a detbmx-light is read, and so is the wording of an older program", () => {
  assert.equal(macFromBootLine(`[BOOT] detbmx-light, MAC ${LIGHT}`), LIGHT);
  assert.equal(macFromBootLine("[BOOT] on its detbmx-gate's serial monitor type: pair <this MAC>"), null);
  assert.equal(macFromBootLine("[BOOT] detbmx-gate 99ed5165, MAC 9C:96:D5:B1:B7:F8, volume 7/10"), null);
  assert.equal(macFromBootLine(`[BOOT] light indicator, MAC ${LIGHT}`), LIGHT);
});

