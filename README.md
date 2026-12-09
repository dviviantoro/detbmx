# Race Timer: 7-segment display + ESP-NOW checkpoints

A wireless race timer made of three devices:

- **1 display unit** (ESP32-C3) that drives a large 4-digit 7-segment display laid out `MM:SS`.
- **2 checkpoint units** (ESP32 + VL53L0X time-of-flight sensor) that detect someone passing through.

All three devices are battery powered and measure their own battery. The big display is the one indicator of the whole system: before a race it shows whether each checkpoint is connected, whether its distance sensor works, whether its idle distance is in the proper 1.5 - 2 m window, and the battery level of every device. A checkpoint that is not ready makes its half of the display blink.

The two checkpoints are **not labeled**. The first one triggered starts the timer, the other one stops it. You can swap them or run the course in the opposite direction without changing anything.

> **Website (for people new to electronics):** [`docs/`](docs/index.html) is published with GitHub Pages at https://dviviantoro.github.io/detbmx/ (once Pages is enabled for the repository), in English and Bahasa Indonesia. It opens on a landing page with the two products: the **Timer Set** (this project) and the **Gate Controller** (coming later). The Timer Set page holds a **3D simulator** (a timer with its button and two checkpoints you can drag, switch and push, plus a rider to send through the beams), the parts list, wiring diagrams with tick boxes, a one-click **program installer** (Chrome or Edge) that flashes the timer first and then the two checkpoints, placement help, and how to read the display.

> **Status:** the display driver and digit mapping were tested on the real display (segment order and digit order confirmed). The race logic, ESP-NOW link, battery monitoring, status screens, readiness indicator and checkpoint firmware build successfully, and their logic is ported to the in-browser simulator and checked there (`node tools/sim-test.js`), but the firmware itself has **not yet been tested on hardware**.

---

## System overview

```mermaid
flowchart LR
    subgraph CP1["Checkpoint (ESP32 + VL53L0X)"]
        S1[VL53L0X] -->|I2C| E1[ESP32]
        BAT1[Battery + divider] -->|ADC| E1
    end
    subgraph CP2["Checkpoint (ESP32 + VL53L0X)"]
        S2[VL53L0X] -->|I2C| E2[ESP32]
        BAT2[Battery + divider] -->|ADC| E2
    end
    subgraph DSP["Display unit"]
        D[ESP32-C3] -->|DATA / CLK / LATCH| B[74HC595 display board]
        B --> L[4-digit 7-segment]
        BTN[Button] --> D
        BAT0[Battery + divider] -->|ADC| D
    end
    E1 -. "ESP-NOW: heartbeat + battery every 1 s, trigger on crossing" .-> D
    E2 -. "ESP-NOW: heartbeat + battery every 1 s, trigger on crossing" .-> D
```

### Typical course

```
   Checkpoint A                                   Checkpoint B
  (or B: either works)                           (or A)
        |                                             |
        |<------------------ course ----------------->|
        |                                             |
   runner crosses first                         runner crosses second
   => timer STARTS                              => timer STOPS, result frozen

   Display unit can be anywhere within ESP-NOW radio range (typically tens of metres).
```

---

## How it works

### Checkpoint

1. At boot it starts the VL53L0X in its **long-range profile** (`LONG_RANGE_MODE`, reaches about 2 m) and reads it 30 times; the average is the **baseline** distance (keep the path clear during this).
2. It keeps measuring continuously (about 33 ms per reading).
3. If the reading differs from the baseline by more than `TRIGGER_DELTA_MM` (250 mm) for `CONFIRM_SAMPLES` (3) readings in a row, it counts as a crossing.
4. It sends a trigger packet over ESP-NOW to the timer it is registered to (sent 3 times, to survive a lost packet) and will not trigger again until the path is clear and 500 ms have passed.
5. While idle, the baseline slowly follows drift, so small changes in the scene do not cause false triggers.
6. Once a second it sends a **status packet** (heartbeat) with its battery voltage and percentage, its current **idle distance** (smoothed) and a **sensor fault flag**. The display uses this to know the checkpoint is connected and ready.
7. If the sensor is missing or stops answering for 1.5 s, the checkpoint does **not** halt: it keeps sending heartbeats with the fault flag (so the display can say so) and tries to start the sensor again every 2 s.

Both checkpoints run **identical firmware** and are told which timer to talk to when they are flashed (see [Registering the timer](#registering-the-timer)). The timer needs no list of checkpoints: it learns their addresses by itself.

### Display unit

1. Receives packets and timestamps them with `millis()` as soon as they arrive.
2. Identifies each checkpoint by the sender's MAC address (learned automatically). The first checkpoint heard is called **checkpoint 1**, the second **checkpoint 2**. This is only a display label, it has nothing to do with start or finish.
3. Treats a checkpoint as **connected** while it has sent any packet in the last 3.5 s, and as **ready** when it is connected, its sensor works and its idle distance is inside `IDLE_MIN_MM` - `IDLE_MAX_MM` (see [Ready check](#ready-check)).
4. Measures its own battery every 2 s.
5. Applies the race rules:

| State | Event | Result |
|---|---|---|
| Ready | Trigger from any checkpoint | Timer starts. That checkpoint is remembered as "start". |
| Running | Trigger from the **other** checkpoint (more than 200 ms after the start) | Timer stops, time stays on screen. |
| Running | Trigger from the **same** checkpoint again | Ignored. |
| Any | Short button press | Reset to ready. |
| Any | Button held 1.5 s | Next mode (also resets). |

Repeated copies of the same trigger are discarded using the packet's sequence number.

### Status screens (before the race)

While the timer is ready (not started), the display cycles through status screens:

| Screen | Example | Meaning | Time |
|---|---|---|---|
| Link | `1o2o` | Checkpoint 1 and 2. `o` = ready, `-` = no signal, `E` = sensor not available, `r` = idle distance out of range. `1o2-` means checkpoint 2 is offline. | 2 s |
| Battery, this display | `b0:85` | `b` = battery, `0` = this display unit, then percent | 1.5 s |
| Battery, checkpoint 1 | `b1:72` | Only shown while checkpoint 1 is connected | 1.5 s |
| Battery, checkpoint 2 | `b2:FU` | Only shown while checkpoint 2 is connected. `FU` = 100 % (full) | 1.5 s |
| Ready | `00.00` (or `05:00` in countdown mode) | The start value. Steady = go. | 3 s |

A battery page blinks when its charge is below 15 %. The cycle stops as soon as the race starts. Status screens are not shown in test mode.

### Ready check

The display tells you whether the system is ready to race. A checkpoint is **ready** when all of these are true:

1. it is **connected** (a packet in the last 3.5 s),
2. its **distance sensor works** (not unplugged, not failed),
3. its **idle distance** (what the sensor sees while nobody crosses) is between **1.5 m and 2.0 m** (`IDLE_MIN_MM`, `IDLE_MAX_MM`).

While a checkpoint is **not** ready, its half of the display blinks on every status screen, before the race starts:

| What blinks | Meaning |
|---|---|
| nothing | both checkpoints ready, the start value `00.00` is steady |
| digits 1-2 | checkpoint 1 is not ready |
| digits 3-4 | checkpoint 2 is not ready |
| all four digits | neither is ready (for example right after power-up, before any checkpoint is heard) |

The **link screen** says why, with a letter in place of the `o`:

| Link screen | Meaning | What to do |
|---|---|---|
| `1o2o` | both ready | |
| `1-2o` | checkpoint 1 offline: switched off, out of radio range, or another channel | power it, check `ESPNOW_CHANNEL` |
| `1E2o` | checkpoint 1 is connected but its sensor is not available | check SDA / SCL / 3.3 V / GND of the VL53L0X (the checkpoint retries every 2 s, no restart needed) |
| `1r2o` | checkpoint 1's idle distance is outside 1.5 - 2 m: too near, too far, or nothing in range | aim at a target 1.5 - 2 m away; read `idle=... mm` on its serial port |

Notes:

- It is an **indicator, not a lock**: a trigger still starts the timer even if a checkpoint is not ready, so a rider is never lost. It only shows before the start; a running race or a result is never blanked.
- Digits 1-2 mean checkpoint **1** and digits 3-4 checkpoint **2**: the numbering is the order the display first heard them (see above), not the physical position.
- **Hysteresis:** once ready, a checkpoint needs to leave the window by `IDLE_HYST_MM` (50 mm) before it counts as not ready, so a reading that wobbles at 1.50 m does not flicker the display. Coming back needs the reading to be inside the window itself.
- The display's serial port logs every change, for example `checkpoint 1: NOT READY, idle distance 1200 mm is outside 1500-2000 mm`.
- Set `READY_INDICATOR` to `false` to switch the blinking off.

### Low-battery dots

A low battery is also shown on the **decimal points**, on every screen (status screens, running, and the frozen result):

| Dot | Digit | Blinks when |
|---|---|---|
| 1 | first digit | checkpoint 1 is low |
| 2 | second digit | checkpoint 2 is low |
| 3 | third digit | never used |
| 4 | last digit | this display unit is low |

- "Low" means below `LOW_BATTERY_PCT` (15 %). The dot stops again at `LOW_BATTERY_CLEAR_PCT` (18 %), so it does not flicker around the limit.
- "Checkpoint 1" and "2" are the numbers from the link screen: the order the display first heard them, not a start or finish role. To see which physical checkpoint is which, compare the display's serial line `new checkpoint 1: <MAC>` with the `MAC:` line each checkpoint prints at boot.
- A checkpoint that is not connected has no fresh reading, so it shows no dot. Its `-` on the link screen tells you it is gone.
- **Side effect:** dot 2 is also the lower half of the colon and the decimal point of `SS.hh`. While checkpoint 2 is low, that dot blinks with the time shown.
- A display unit with no battery divider connected reads an unreliable value, usually low, so its last dot may blink. Set `LOW_BATTERY_DOTS` to `false` while developing without a battery.

### Modes

After a long press the display shows `P1`, `P2` or `P3` for about a second.

| Mode | Name | Behaviour |
|---|---|---|
| `P1` | Stopwatch | Counts up from `00.00`. Shows `SS.hh` (seconds and hundredths) below 100 s, then `MM:SS`. |
| `P2` | Countdown | Counts down from `COUNTDOWN_SECONDS` (default 05:00) in `MM:SS`, then `SS.hh` below 100 s. Starts and stops with the checkpoints. Blinks `00.00` at zero. |
| `P3` | Test | All four digits show 0 to 9, changing every second. Used to check the display. Checkpoints are ignored. |

At power-up all segments, dots and the colon light for 1.5 s as a lamp test.

### Radio protocol

Defined in [include/protocol.h](include/protocol.h). All packets travel on **Wi-Fi channel 1** (`ESPNOW_CHANNEL`), unencrypted. A checkpoint sends them to the MAC address of the timer it is registered to (unicast, so the radio reports whether the timer acknowledged); a checkpoint that has never been registered broadcasts instead, which any display hears.

| Field | Size | Meaning |
|---|---|---|
| `magic` | 1 byte | `0xC7`, rejects unrelated packets |
| `type` | 1 byte | `1` = trigger (crossing), `2` = status (heartbeat, every 1 s) |
| `seq` | 2 bytes | trigger only: increments per trigger; the 3 repeats share one value |
| `distanceMm` | 2 bytes | trigger: the reading that caused it. Status: the current idle distance (smoothed); `0` = sensor unavailable, `8190` = nothing in range |
| `baselineMm` | 2 bytes | normal distance (for debugging) |
| `batteryMv` | 2 bytes | battery voltage in millivolts |
| `batteryPct` | 1 byte | battery charge, 0 to 100 |
| `flags` | 1 byte | bit 0 (`FLAG_SENSOR_FAULT`) = the distance sensor does not answer |

The packet is 1 byte larger than before the ready check was added, so **flash the display and both checkpoints together**; a device on old firmware ignores packets of the other size.

---

## Wiring

### Display unit (ESP32-C3, `lolin_c3_mini`)

```
   ESP32-C3                       Display driver board (74HC595 + ULN2803)
 +-----------+                   +-------------------------------------+
 |   GPIO 4  |------ DATA ----->| DATA / SDI / R                      |
 |   GPIO 5  |------ CLK  ----->| CLK / SCK                           |
 |   GPIO 6  |------ LATCH ---->| LAT / strobe                        |
 |   GND     |------ GND  ----->| GND   <-- must be common            |
 +-----------+                   |                                     |
                                 | V+  <---- external supply           |
   Button                        +-------------------------------------+
 +-----------+
 |   GPIO 3  |---[ button ]--- GND      (internal pull-up, no resistor needed)
 +-----------+
```

- **Battery monitor:** connect the battery through a voltage divider to GPIO 0 (see [Battery monitoring](#battery-monitoring)).
- The display needs its **own power supply**. A display this large cannot be powered from the ESP32. Check the voltage printed on the driver board.
- The **grounds must be connected** between the ESP32 and the display board.
- Signal pin labels vary between boards, so match by function (data, clock, latch), not by name.
- GPIO 3 is used for the button. You can change `BUTTON_PIN` in [src/display/main.cpp](src/display/main.cpp).

### Checkpoint (ESP32 + VL53L0X)

```
   ESP32 (esp32dev)                VL53L0X breakout
 +-----------------+             +------------------+
 |  3V3            |------------>| VIN              |
 |  GND            |------------>| GND              |
 |  GPIO 21 (SDA)  |<----------->| SDA              |
 |  GPIO 22 (SCL)  |------------>| SCL              |
 +-----------------+             +------------------+
        |
      USB 5 V (or battery pack)
```

- Point the sensor across the path at a wall, post or reflector on the opposite side, **1.5 to 2 m away**: the display only calls a checkpoint ready inside that window. The runner breaks the beam and the reading drops.
- The VL53L0X reads up to about 1.2 m in its standard mode. The checkpoint firmware switches it to the long-range profile, which can reach about 2 m **only with a light, flat target facing the sensor and not in direct sunlight**. If a checkpoint shows `r` although the target really is at 1.5 - 2 m, read `idle=... mm` on its serial port; a VL53L1X (up to about 4 m) is the usual upgrade, but it needs a different library and firmware.
- **Battery monitor:** connect the battery through a voltage divider to GPIO 34 (see [Battery monitoring](#battery-monitoring)).
- If your checkpoint board is not a plain ESP32, change `board` for `env:checkpoint` in [platformio.ini](platformio.ini) and adjust `SDA_PIN` / `SCL_PIN` in [src/checkpoint/main.cpp](src/checkpoint/main.cpp).

### Battery monitoring

All three devices use the same circuit, a divider from the battery to one ADC pin:

```
  Battery +  ----[ R1 100k ]----+----[ R2 100k ]---- GND
                                |
                           ADC pin  (display: GPIO 0, checkpoint: GPIO 34)
```

- The ESP32 pins only accept about 3.3 V, so the divider halves the cell voltage (4.2 V becomes 2.1 V). The firmware multiplies it back using `BATTERY_DIVIDER_RATIO` = (R1 + R2) / R2. Change it if you use different resistors.
- This assumes a **single Li-ion / LiPo cell** (4.2 V full, 3.3 V empty). Percent comes from a typical discharge curve in [include/battery.h](include/battery.h), so treat it as approximate. For other chemistries or cell counts, change the table and divider.
- Use an **ADC1** pin on the ESP32 checkpoint (GPIO 32 to 39). ADC2 pins stop working while Wi-Fi/ESP-NOW is on.
- The divider draws about 20 µA with 100k + 100k. Use larger resistors if standby current matters.
- The display shows 0 % when powered from USB only with no battery connected, or when the pin floats. That is expected until the battery is wired.

### Display segment mapping (measured, for reference)

The driver board's bits are not in the usual a to g order. A bit test on the real display showed hardware bits 0 to 7 light segments **C, D, E, G, F, DP, A, B**. The code translates the standard font to this order (`HW_BIT` table).

Digit 3 is mounted **upside down** on the display, which puts its dot at the top-left. Together with digit 2's lower dot it forms the colon. The code rotates the segment pattern 180° for that digit (`ROTATED_DIGITS_MASK`).

---

## Registering the timer

The checkpoints must know the radio address (MAC) of the timer, and that address is only known once the timer has been flashed. So the order is fixed: **timer first, then the two checkpoints.**

1. Flash the timer. Every 2 s it prints `DETBMX timer=7C:DF:A1:00:42:18` on its serial port (115200).
2. The installer page reads that line over Web Serial (or you type the address from the label/serial monitor). 
3. The page adds a 4 KB *address image* to the checkpoint install, so each checkpoint is flashed with the program **and** the timer's address in one go. Both checkpoints get the same address; do not label them.

How it is stored: the checkpoint has its own partition table ([partitions_checkpoint.csv](partitions_checkpoint.csv)) with a 4 KB custom data partition `peer` at `0x150000`. The record is defined in [include/protocol.h](include/protocol.h) (`PeerConfig`: magic `DBMX`, version, 6 address bytes, a check byte). The page builds the same record in [docs/assets/peer.js](docs/assets/peer.js); `node tools/peer-test.js` compiles the real header and checks that both agree.

Other ways to register, in the order the checkpoint looks for them:

| Way | How |
|---|---|
| The page (normal) | step 3 of the installer |
| Serial command | open the checkpoint's serial monitor and type `p 7C:DF:A1:00:42:18`; it stores the address and restarts. Just `p` clears it |
| Compiled in | `build_flags = -DTIMER_MAC=\"7C:DF:A1:00:42:18\"` in [platformio.ini](platformio.ini) (used only if the partition holds no address) |
| Nothing | the checkpoint broadcasts, so any display hears it |

If a registered checkpoint prints `timer does not answer`, the timer is off, out of range, or the address is wrong (re-register it).

---

## Build and flash

**Easiest:** open the website, go to *Timer set*, then *Load program*, plug the **timer** in and press its Install button (Chrome or Edge, no software needed). The page reads the timer's address, then offers the checkpoint install, which you run once for each of the two checkpoints. It writes the ready-made images from [`docs/firmware/`](docs/firmware/).

**Developers:** after changing any firmware, run `tools/build-firmware.sh`. It builds both environments and refreshes `docs/firmware/` (one merged image and one manifest per board), which you then commit. Otherwise the installer on the page keeps flashing the old program. The protocol and the checkpoint partition table changed with the registration feature, so **flash all three devices** after updating.

To build and flash by hand, install [PlatformIO](https://platformio.org/):

```bash
# Display unit (ESP32-C3)
pio run -e display -t upload --upload-port <port>

# Checkpoint: flash the same firmware to both devices, then register the timer
pio run -e checkpoint -t upload --upload-port <port>
#   then in the serial monitor:  p <timer address>     (see "Registering the timer")

# Serial monitor
pio device monitor -b 115200 --port <port>
```

The port on macOS looks like `/dev/cu.usbmodemXXXX`. Do not use `/dev/cu.Bluetooth-Incoming-Port`.

**No USB-serial adapter (CP2102 / CH340)?** You only need one for a board with no USB connector. The ESP32-C3 display unit has native USB, and a normal ESP32 DevKit has a CP2102 or CH340 chip on the board. For a bare ESP32 module, wire an adapter (adapter TXD to RX0 / GPIO 3, RXD to TX0 / GPIO 1, GND to GND, GPIO 0 to GND while flashing). The guide page lists this under *For the technical helper* in step 2.

---

## Configuration

| Setting | File | Default | Meaning |
|---|---|---|---|
| `COUNTDOWN_SECONDS` | display | 300 | Start value of countdown mode (max 5999) |
| `MIN_RACE_MS` | display | 200 | Ignore a finish trigger this soon after the start |
| `LONG_PRESS_MS` | display | 1500 | Hold time for mode change |
| `BUTTON_PIN` | display | 3 | Button input (to GND) |
| `SEG_ACTIVE_HIGH`, `MSB_FIRST` | display | true, true | Shift register polarity and bit order |
| `REVERSE_DIGITS` | display | true | Digit order (digit 1 = leftmost) |
| `ROTATED_DIGITS_MASK` | display | `0x04` | Which digits are mounted upside down |
| `TRIGGER_DELTA_MM` | checkpoint | 250 | Distance change that counts as a crossing |
| `CONFIRM_SAMPLES` | checkpoint | 3 | Consecutive readings needed |
| `LONG_RANGE_MODE` | checkpoint | true | VL53L0X long-range profile (about 2 m, noisier, sensitive to light) |
| `TIMING_BUDGET_US` | checkpoint | 33000 | Sensor measurement time (lower is faster but shorter range and noisier) |
| `SENSOR_FAULT_MS` | checkpoint | 1500 | No valid reading for this long = sensor unavailable |
| `SENSOR_RETRY_MS` | checkpoint | 2000 | How often a missing sensor is tried again |
| `REARM_MS` | checkpoint | 500 | Minimum time between triggers |
| `LINK_TIMEOUT_MS` | display | 3500 | Checkpoint is "disconnected" after this long without a packet |
| `IDLE_MIN_MM`, `IDLE_MAX_MM` | display | 1500, 2000 | Idle distance window in which a checkpoint is ready |
| `IDLE_HYST_MM` | display | 50 | Once ready, leave the window by this much to become not ready |
| `READY_INDICATOR` | display | true | `false` switches the blinking "not ready" halves off |
| `READY_BLINK_MS` | display | 500 | Time the digits stay on, and then off, while not ready |
| `LOW_BATTERY_PCT` | display | 15 | Battery page and the device's dot blink below this |
| `LOW_BATTERY_CLEAR_PCT` | display | 18 | The dot stops blinking again at or above this |
| `LOW_BATTERY_DOTS` | display | true | `false` switches the dot indicators off |
| `DOT_BLINK_MS` | display | 400 | Time the dot stays on, and then off |
| `BATTERY_ADC_PIN` | display | 0 | ADC pin for the divider |
| `BATTERY_ADC_PIN` | checkpoint | 34 | ADC pin for the divider (ADC1 only) |
| `BATTERY_DIVIDER_RATIO` | both | 2.0 | (R1 + R2) / R2 |
| `STATUS_INTERVAL_MS` | [protocol.h](include/protocol.h) | 1000 | How often a checkpoint sends its heartbeat |
| `ESPNOW_CHANNEL` | [protocol.h](include/protocol.h) | 1 | Must be the same on all devices |

---

## Testing without checkpoints

Open the display's serial monitor (115200) and type:

| Key | Action |
|---|---|
| `a` | Simulate a trigger from checkpoint A (preceded by a ready heartbeat) |
| `b` | Simulate a trigger from checkpoint B (preceded by a ready heartbeat) |
| `A` | Simulate one heartbeat of a ready checkpoint A (idle 1.75 m, sensor ok) |
| `B` | Simulate one heartbeat of a ready checkpoint B |
| `r` | Reset |
| `m` | Next mode |

The website simulator and the logic behind it are checked from the command line:

```bash
node tools/sim-test.js     # the in-browser port of the display firmware: 141 checks
node tools/peer-test.js    # the address image, the partition table and the install manifest against the real protocol.h
```

Typing `a` then `b` should start and stop the stopwatch. Typing `a` twice should only start it. Simulated checkpoints send one heartbeat per key press, so they show as offline (and their half blinks) 3.5 s after the last key.

The checkpoint prints `TRIGGER seq=... distance=... baseline=...` on its serial port each time it fires, and the display prints `START` / `FINISH` with the last two bytes of the checkpoint's MAC.

---

## Troubleshooting

| Symptom | Likely cause |
|---|---|
| Display is dark | Display board not powered, grounds not shared, or DATA/CLK/LATCH on the wrong pins |
| Digits scrambled or segments wrong | Check `HW_BIT`, `MSB_FIRST` and `SEG_ACTIVE_HIGH` |
| Digits appear right-to-left | Toggle `REVERSE_DIGITS` |
| Checkpoint prints "VL53L0X not found - check wiring (retrying)", display shows `E` | I2C wiring, wrong SDA/SCL pins, or no 3.3 V on the sensor. The checkpoint keeps retrying, no restart needed |
| Display blinks and the link screen shows `r` | The idle distance is outside 1.5 - 2 m. Read `idle=... mm` on the checkpoint's serial port, and re-aim or move the target. Under bright light the long-range profile may not reach 2 m |
| Whole display blinks | No checkpoint has been heard yet (power them) or neither is ready; see the link screen |
| Checkpoint triggers constantly | Baseline measured while something was moving; restart with the path clear, or raise `TRIGGER_DELTA_MM` |
| Checkpoint never triggers | Delta too large for the beam, or the beam is not actually shortened by the runner |
| Link screen shows `1-2-` | The checkpoints are off, out of radio range, or on a different channel. Check each checkpoint's serial output for `status battery=...` lines |
| Battery shows 0 % or a wrong value | Divider not connected, wrong ADC pin, or wrong `BATTERY_DIVIDER_RATIO`. The checkpoint prints the voltage as `status battery=<mV>`; compare it with a multimeter |
| Display does not react to checkpoints | Different Wi-Fi channel, a Wi-Fi mode other than station set on one device, or the checkpoint is registered to a different timer (type `p` on the checkpoint, then register again) |
| Checkpoint prints `timer does not answer` | The timer is off or out of range, or the address stored in the checkpoint is not this timer's. Read `DETBMX timer=...` on the timer and register that address |
| First crossing starts, nothing stops it | Both triggers came from the same checkpoint; the other one is not reaching the display |

## Known limits

- **Timing accuracy:** each trigger is timestamped when it arrives at the display, so wireless delay adds a few milliseconds. With a 33 ms sensor measurement time and 3-sample confirmation, a crossing is detected roughly 70 - 100 ms late (an estimate, not measured on hardware). This is fine for human-scale timing, not for competition-grade results.
- **Same latency for both checkpoints:** the detection delay is similar at both ends and mostly cancels out in the elapsed time.
- **No encryption or authentication:** any ESP-NOW device on channel 1 with the right packet format can trigger the display.
- **Fast or narrow objects:** an object passing through the beam faster than the sensor's sample time may be missed.
- **1.5 - 2 m is the edge of the VL53L0X:** the long-range profile reaches it only with a good target and little sunlight, and it is noisier there (hence the larger `TRIGGER_DELTA_MM` and 3-sample confirmation). If it is not reliable outdoors, a VL53L1X sensor is the usual upgrade.
