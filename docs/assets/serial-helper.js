// Talks to the two boards over the USB serial port, from the browser (Web Serial,
// Chrome or Edge). It does two small jobs for the guide:
//   readLightMac()  listens to the light indicator and returns its MAC address
//   pairGate()      tells the gate controller which light indicator to use
// The two functions work on a "transport" so they can be tested without hardware:
//   { write(text), nextLine(timeoutMs) -> string | null on timeout, close() }
// openSerial() makes a transport from a Web Serial port.

const MAC = "[0-9A-Fa-f]{2}(?:[:-][0-9A-Fa-f]{2}){5}";
// Only the light's own line: the gate controller prints "[BOOT] gate controller ..., MAC ..." too.
const BOOT_LINE = new RegExp(`\\[BOOT\\] light indicator[^\\n]*MAC\\s+(${MAC})`);
const PAIR_LINE = new RegExp(`\\[PAIR\\][^:\\n]*:\\s*(${MAC})`);
const LINK_LINE = /\[ESP-NOW\] light indicator (connected|not answering)/;

/** "aa-bb-cc-dd-ee-ff" -> "AA:BB:CC:DD:EE:FF"; null if it is not a MAC address. */
export function normaliseMac(text) {
  const match = new RegExp(`^\\s*(${MAC})\\s*$`).exec(String(text));
  return match ? match[1].toUpperCase().replace(/-/g, ":") : null;
}

/** The MAC address in a line the light indicator printed at boot, or null. */
export function macFromBootLine(line) {
  const match = BOOT_LINE.exec(line);
  return match ? normaliseMac(match[1]) : null;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Waits for the light indicator to print its address line, which it repeats every
 * two seconds.
 * Resolves to the MAC address, or null when nothing arrived in time.
 */
export async function readLightMac(transport, { timeoutMs = 30000 } = {}) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    const line = await transport.nextLine(Math.min(500, end - Date.now()));
    const mac = line === null ? null : macFromBootLine(line);
    if (mac) return mac;
  }
  return null;
}

/**
 * Sends "pair <mac>" to the gate controller and waits for it to repeat the
 * address back. It tries a few times because opening the port can restart the
 * board, and a restarting board ignores what it is sent.
 * Then it waits a little for the gate controller to hear the light indicator.
 *
 * Resolves to { status, mac } where status is one of
 *   "connected"  saved, and the light indicator answered
 *   "saved"      saved, but the light indicator has not answered (yet)
 *   "rejected"   the gate controller refused the address
 *   "no-answer"  the gate controller did not answer at all
 */
export async function pairGate(transport, macText, options = {}) {
  const { attempts = 5, answerMs = 2500, linkMs = 8000, onProgress = () => {} } = options;
  const mac = normaliseMac(macText);
  if (!mac) return { status: "rejected", mac: null };

  let saved = false;
  for (let attempt = 1; attempt <= attempts && !saved; attempt++) {
    onProgress("sending", attempt);
    await transport.write(`pair ${mac}\n`);
    const end = Date.now() + answerMs;
    while (Date.now() < end && !saved) {
      const line = await transport.nextLine(end - Date.now());
      if (line === null) break;
      if (/\[PAIR\] not a MAC address/.test(line)) return { status: "rejected", mac };
      const echoed = PAIR_LINE.exec(line);
      // A line with another address is old news from before the restart.
      if (echoed && normaliseMac(echoed[1]) === mac) saved = true;
    }
  }
  if (!saved) return { status: "no-answer", mac };

  onProgress("waiting-for-light");
  const end = Date.now() + linkMs;
  while (Date.now() < end) {
    const line = await transport.nextLine(end - Date.now());
    if (line === null) break;
    const link = LINK_LINE.exec(line);
    if (link && link[1] === "connected") return { status: "connected", mac };
  }
  return { status: "saved", mac };
}

/**
 * Turns an opened Web Serial port into a transport. Pass the port after
 * port.open({ baudRate: 115200 }). Bytes that are not text (boot noise while a
 * board restarts) become replacement characters and are skipped.
 * nextLine() throws once the port is gone, for example when the cable is pulled.
 */
export function openSerial(port) {
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  const writer = port.writable.getWriter();
  const lines = [];
  let reader = null;
  let waiting = null; // resolves the pending nextLine()
  let partial = "";
  let closed = false;

  const wake = () => {
    if (waiting) {
      const resolve = waiting;
      waiting = null;
      resolve();
    }
  };

  const take = (text) => {
    partial += text;
    let cut;
    while ((cut = partial.search(/\r?\n/)) >= 0) {
      lines.push(partial.slice(0, cut));
      partial = partial.slice(partial.indexOf("\n", cut) + 1);
    }
    if (partial.length > 4096) partial = partial.slice(-1024); // noise without a newline
  };

  // A read error is not always the end: a framing error from line noise leaves
  // port.readable in place, so take a new reader and carry on. Only a null
  // port.readable (cable pulled, port closed) ends the loop.
  const pump = (async () => {
    while (!closed && port.readable) {
      reader = port.readable.getReader();
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          take(decoder.decode(value, { stream: true }));
          wake();
        }
      } catch (error) {
        // handled by the outer loop
      } finally {
        reader.releaseLock();
        reader = null;
      }
    }
    closed = true;
    wake();
  })();

  return {
    async write(text) {
      await writer.write(encoder.encode(text));
    },
    async nextLine(timeoutMs) {
      if (lines.length === 0 && !closed && timeoutMs > 0) {
        await Promise.race([new Promise((resolve) => (waiting = resolve)), sleep(timeoutMs)]);
        waiting = null;
      }
      if (lines.length > 0) return lines.shift();
      if (closed) throw new Error("The USB connection was closed.");
      return null;
    },
    async close() {
      closed = true;
      wake();
      try { if (reader) await reader.cancel(); } catch (error) { /* already gone */ }
      await pump;
      try { await writer.close(); } catch (error) { /* already gone */ }
      try { writer.releaseLock(); } catch (error) { /* already gone */ }
      try { await port.close(); } catch (error) { /* already closed */ }
    },
  };
}
