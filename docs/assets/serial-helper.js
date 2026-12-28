// Talks to a board over its USB serial port, from the browser (Web Serial,
// Chrome or Edge).
//   readLightMac()  listens to the detbmx-light and returns its MAC address
// It works on a "transport" so it can be tested without hardware:
//   { write(text), nextLine(timeoutMs) -> string | null on timeout, close() }
// openSerial() makes a transport from a Web Serial port.

const MAC = "[0-9A-Fa-f]{2}(?:[:-][0-9A-Fa-f]{2}){5}";
// Only the light's own line: the detbmx-gate prints "[BOOT] detbmx-gate ..., MAC ..." too.
const BOOT_LINE = new RegExp(`\\[BOOT\\] (?:detbmx-light|light indicator)[^\\n]*MAC\\s+(${MAC})`);   // an older program says "light indicator"

/** "aa-bb-cc-dd-ee-ff" -> "AA:BB:CC:DD:EE:FF"; null if it is not a MAC address. */
export function normaliseMac(text) {
  const match = new RegExp(`^\\s*(${MAC})\\s*$`).exec(String(text));
  return match ? match[1].toUpperCase().replace(/-/g, ":") : null;
}

/** The MAC address in a line the detbmx-light printed at boot, or null. */
export function macFromBootLine(line) {
  const match = BOOT_LINE.exec(line);
  return match ? normaliseMac(match[1]) : null;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Waits for the detbmx-light to print its address line, which it repeats every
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
