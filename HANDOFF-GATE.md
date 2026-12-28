# Handoff: detbmx-gate set

State on 2026-12-13, after the end-to-end test of two detbmx-gate and two detbmx-light (branch `test/gate-set-e2e`). The timer set was not part of this work.

[README.md](README.md#gate-controller) stays the reference for wiring, settings and safety. This file says what changed, how the set behaves now, and what is still open.

## In short

- One detbmx-gate is chosen as **master**. Only its pedal starts, and it starts both gates.
- The **detbmx-light is the status panel** of its set: role, ready, and both batteries.
- The two production programs were run on a desk, **without gates on the magnets**.
- Before race day: fix the lights' battery reading, and try a real gate, the radio range and the browser installer (see [Open issues](#open-issues)).

## What changed

| Topic | Before | Now |
|---|---|---|
| Short press, another detbmx-gate connected, no master | Started that gate alone | Does nothing |
| Light between starts | Battery check, then dark unless a battery was low | Status panel, always on |
| Battery rings | | Gauges: 1 LED = 10.2 V, 12 LEDs = 12.6 V |
| Start light | Filled in chain order, top to bottom | Fills in chain order, top to bottom: red, yellow, yellow, green, like a traffic light (for a while it filled bottom to top, with green on top) |
| Magnet and start light | On the long tone (0.86 s) | With the first beep (2026-12-14) |
| Volume | Default 7 | Default and minimum 1, no mute, every press beeps |
| detbmx-gate radio power | 8.5 dBm | 5 dBm |
| detbmx-gate status LEDs | The only status display | Removed from the program (2026-12-14): the light shows the same |

Also:

- The link check from detbmx-gate to light now carries the detbmx-gate's state.
- The website's "read address" button accepts only the light's boot line, not the detbmx-gate's.
- The detbmx-gate logs every pedal and volume pin change (`[INPUT]`), for fault finding.
- The simulator, website texts, README, bench test and installer images follow the above.

**Upgrade both halves together.** A light with an older program ignores the newer detbmx-gate's link check and loses its battery reading.

## How it works

```mermaid
flowchart LR
    P1[Pedal] --> C1[detbmx-gate 1]
    P2[Pedal] --> C2[detbmx-gate 2]
    C1 <-->|"RS-485 cable: roles and run steps"| C2
    C1 -. "ESP-NOW: state, battery, go" .-> L1[Light 1]
    C2 -. "ESP-NOW: state, battery, go" .-> L2[Light 2]
    C1 --> M1[Magnet 1]
    C2 --> M2[Magnet 2]
```

### Choosing the master

1. Switch both sets on. Nobody has a role; the choice is not saved.
2. Hold one pedal for 3 s. That detbmx-gate says "I am master".
3. One second after it finishes, the other says "I am slave".

To choose another master, switch the master off and on, then hold the other pedal.

### A start

```mermaid
sequenceDiagram
    participant R as Rider or starter
    participant M as Master
    participant S as Slave
    participant L as Each light
    R->>M: hold pedal 0.5 s
    M->>S: run step 1 (ready)
    Note over M,S: both play the "ready" voice (about 5.5 s)
    Note over M: random wait of 2 to 6 s
    M->>S: run step 2 (go)
    Note over M,S: both play the tones
    Note over M,S: each releases its own magnet at once
    M-->>L: go, to its own light
    S-->>L: go, to its own light
    Note over L: red, yellow, yellow, green, 0.12 s apart (one per beep), on for 5 s
    Note over M,S: after 4 s the magnets hold again
```

A slave drops only after it has played "ready" for that run. If it misses "go" for 15 s, it gives up and its gate stays held.

### What a pedal does

| Situation | Pedal |
|---|---|
| detbmx-gate alone on the cable | Held 0.5 s: starts this gate |
| Another detbmx-gate connected, no master | Held 3 s: become master. Shorter: nothing |
| Master | Held 0.5 s: starts every gate |
| Slave | Nothing |

### The detbmx-light

| Ring (top first) | Shows |
|---|---|
| 1 | Role (3 LEDs): white master, blue slave, yellow alone, green no master yet |
| 2 | Ready (3 LEDs): cyan ready, dark no master, purple just switched on, blinking red sound fault, blinking purple detbmx-gate not heard |
| 3 | The light's own battery (gauge) |
| 4 | The detbmx-gate's battery (gauge), dark while the detbmx-gate is not heard |

Gauge colour: green from 11.4 V, yellow from 10.8 V, red from 10.2 V, blinking red below. Three purple LEDs mean no reading. All rings are dark from "ready" until the start light goes out.

### Messages

| Path | Message | Meaning |
|---|---|---|
| RS-485, 115200 baud | `bmx,<id>,R,<role>,<claim>,` | Heartbeat about once a second. Role 0 none, 1 master, 2 slave; the highest claim wins |
| RS-485 | `bmx,<id>,C,<run>,<step>,` | Master's run. Step 1 ready, 2 go. Sent three times |
| ESP-NOW ch. 1 | `bmx_light,1,` | Run the start light |
| ESP-NOW | `bmx_light,0,<decivolts>,<level>,<state>,` | Link check, about once a second |
| ESP-NOW | `bmx_light,2,` | Battery check (both volume buttons held 1 s) |

## Where the code is

| File | What it holds |
|---|---|
| [lib/gate_protocol/gate_run.h](lib/gate_protocol/gate_run.h) | Pedal rules and the whole run; no hardware in it |
| [lib/gate_protocol/gate_role.h](lib/gate_protocol/gate_role.h) | Master and slave on the cable |
| [lib/gate_protocol/gate_protocol.h](lib/gate_protocol/gate_protocol.h) | Message formats, states, random wait range |
| [lib/gate_protocol/light_view.h](lib/gate_protocol/light_view.h) | What the four rings show between starts |
| `src/gate_controller/` | Pins, audio, radio; timings in `config.h` |
| `src/light_indicator/` | Rings, battery, radio; settings in `config.h` |
| [docs/assets/gate-core.js](docs/assets/gate-core.js) | The simulator's copy of the rules |

**When you change a rule**, change the C++ header and `gate-core.js`, then run `node tools/gate-test.js`, which compares the two.

## Build, install and test

```bash
node tools/gate-test.js                       # simulator against the C++ headers
./tools/run-gate-host-tests.sh                # messages, roles, batteries
node tools/radio-test.js                      # radio power is lowered
node --test tools/web_tests/serial_helper.test.mjs   # fails to load on Node 18: use a newer one

pio run -e light_indicator -t upload          # each light
pio run -e gate_controller -t uploadfs        # voice clips, once per detbmx-gate
pio run -e gate_controller -t upload          # each detbmx-gate
./tools/build-gate-firmware.sh                # installer images, then commit docs/firmware/
```

- **Pairing:** plug in the light and read its address from the `[BOOT] detbmx-light, MAC …` line. On its detbmx-gate's serial monitor type `pair <address>`. `peer` shows it, `unpair` forgets it. Pairing survives new installs.
- **Logs:** `pio device monitor -b 115200 --port <port>`. Tags: `[PEDAL]`, `[ROLE]`, `[BUS]`, `[RUN]`, `[ESP-NOW]`, `[BATTERY]`, `[INPUT]`.
- **WSL:** serial ports are not visible inside WSL; build there and flash from Windows.
- **Power:** do not connect USB-C while the board's 5 V pin is fed from the step-down.
- **Publishing:** the website and its installer images are served from `docs/` on `master`.

## Hardware used in the test

- Two sets of ESP32-C3 detbmx-gate and light, both pairs paired, both on the current production behaviour.
- RS-485 modules between the detbmx-gate; 3S battery packs; magnets with no gate on them.
- The three status LEDs were physically removed from the detbmx-gate board.

Seen working: pairing, choosing the master, starts on both gates together, the ignored slave pedal, the cable pulled and put back, and the light panel.

## Open issues

| Issue | Effect | Next step |
|---|---|---|
| Both lights read their own battery as about 5.5 V | Ring 3 shows one blinking red LED | Check that the top of the 100 kΩ resistor goes to battery + and not to 5 V |
| RS-485 cable breaks | After about 3.5 s the slave's pedal works on its own again, against "only the master starts" | Decide: keep, or lock the slave until it is switched off |
| detbmx-gate packs read 10.4 to 10.7 V | 2 to 3 red LEDs | Charge them |
| One detbmx-gate's pedal stopped registering once; it worked in later tests | Possible board or wiring fault | Watch it; the `[INPUT]` lines show the pin level |
| Holding both volume buttons, not exactly together | Volume moves one step before the battery check | Minor |

**Never tried:** a real gate on the magnets, radio range, the browser installer on real hardware, and the latest change to `gate_controller_test` (builds, not run on a board). The bench test also releases with the first beep.

**Optional clean-up:** remove the `[INPUT]` logging once the wiring is trusted.

## Safety

A gate held by a magnet **falls whenever the magnet loses power**: switch-off, flat battery, reset or install. Connect the magnets last, and keep riders off the gate while working on it.
