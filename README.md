# Race Timer: 7-segment display + ESP-NOW checkpoints

A wireless race timer made of three devices:

- **1 display unit** (ESP32-C3) that drives a large 4-digit 7-segment display laid out `MM:SS`.
- **2 checkpoint units** (ESP32 + VL53L0X time-of-flight sensor) that detect someone passing through.

All three devices are battery powered and measure their own battery. Before a race the big display shows whether both checkpoints are connected and the battery level of every device.

The two checkpoints are **not labeled**. The first one triggered starts the timer, the other one stops it. You can swap them or run the course in the opposite direction without changing anything.

> **Build guide:** a step-by-step guide with materials, wiring diagrams, flashing instructions and an in-browser simulator lives in [`docs/`](docs/index.html) and is published with GitHub Pages at https://dviviantoro.github.io/bmx-trainer-v2/ (once Pages is enabled for the repository).

> **Status:** the display driver and digit mapping were tested on the real display (segment order and digit order confirmed). The race logic, ESP-NOW link, battery monitoring, status screens and checkpoint firmware build successfully but have **not yet been tested on hardware**.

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

1. At boot it reads the VL53L0X 30 times and stores the average as the **baseline** distance (keep the path clear during this).
2. It keeps measuring continuously (about 20 ms per reading).
3. If the reading differs from the baseline by more than `TRIGGER_DELTA_MM` (150 mm) for `CONFIRM_SAMPLES` (2) readings in a row, it counts as a crossing.
4. It broadcasts a trigger packet over ESP-NOW (sent 3 times, since broadcast has no acknowledgement) and will not trigger again until the path is clear and 500 ms have passed.
5. While idle, the baseline slowly follows drift, so small changes in the scene do not cause false triggers.
6. Once a second it broadcasts a **status packet** (heartbeat) with its battery voltage and percentage. The display uses this to know the checkpoint is connected.

Because it broadcasts, no MAC addresses are configured anywhere. Both checkpoints run **identical firmware**.

### Display unit

1. Receives packets and timestamps them with `millis()` as soon as they arrive.
2. Identifies each checkpoint by the sender's MAC address (learned automatically). The first checkpoint heard is called **checkpoint 1**, the second **checkpoint 2**. This is only a display label, it has nothing to do with start or finish.
3. Treats a checkpoint as **connected** while it has sent any packet in the last 3.5 s.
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
| Link | `1o2o` | Checkpoint 1 and 2. `o` = connected, `-` = no signal. `1o2-` means checkpoint 2 is not connected. | 2 s |
| Battery, this display | `b0:85` | `b` = battery, `0` = this display unit, then percent | 1.5 s |
| Battery, checkpoint 1 | `b1:72` | Only shown while checkpoint 1 is connected | 1.5 s |
| Battery, checkpoint 2 | `b2:FU` | Only shown while checkpoint 2 is connected. `FU` = 100 % (full) | 1.5 s |
| Ready | `00.00` (or `05:00` in countdown mode) | The start value. **Only shown when both checkpoints are connected.** | 3 s |

So if you never see the ready time, one of the checkpoints is not connected. A battery page blinks when its charge is below 15 %. The cycle stops as soon as the race starts. Status screens are not shown in test mode.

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

Defined in [include/protocol.h](include/protocol.h). All packets are broadcast on **Wi-Fi channel 1** (`ESPNOW_CHANNEL`), unencrypted.

| Field | Size | Meaning |
|---|---|---|
| `magic` | 1 byte | `0xC7`, rejects unrelated packets |
| `type` | 1 byte | `1` = trigger (crossing), `2` = status (heartbeat, every 1 s) |
| `seq` | 2 bytes | trigger only: increments per trigger; the 3 repeats share one value |
| `distanceMm` | 2 bytes | trigger only: reading that caused it |
| `baselineMm` | 2 bytes | normal distance (for debugging) |
| `batteryMv` | 2 bytes | battery voltage in millivolts |
| `batteryPct` | 1 byte | battery charge, 0 to 100 |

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

- Point the sensor across the path at a wall, post or reflector on the opposite side. The runner breaks the beam and the reading drops.
- The VL53L0X reads up to about 1.2 m.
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

## Build and flash

Requires [PlatformIO](https://platformio.org/).

```bash
# Display unit (ESP32-C3)
pio run -e display -t upload --upload-port <port>

# Checkpoint: flash the same firmware to both devices
pio run -e checkpoint -t upload --upload-port <port>

# Serial monitor
pio device monitor -b 115200 --port <port>
```

The port on macOS looks like `/dev/cu.usbmodemXXXX`. Do not use `/dev/cu.Bluetooth-Incoming-Port`.

**No USB-serial adapter (CP2102 / CH340)?** You only need one for a board with no USB connector. The ESP32-C3 display unit has native USB, and a normal ESP32 DevKit has a CP2102 or CH340 chip on the board. For a bare ESP32 module, wire an adapter (adapter TXD to RX0 / GPIO 3, RXD to TX0 / GPIO 1, GND to GND, GPIO 0 to GND while flashing). Alternatives and the full steps are in the build guide, step 07.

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
| `TRIGGER_DELTA_MM` | checkpoint | 150 | Distance change that counts as a crossing |
| `CONFIRM_SAMPLES` | checkpoint | 2 | Consecutive readings needed |
| `TIMING_BUDGET_US` | checkpoint | 20000 | Sensor measurement time (lower is faster but noisier) |
| `REARM_MS` | checkpoint | 500 | Minimum time between triggers |
| `LINK_TIMEOUT_MS` | display | 3500 | Checkpoint is "disconnected" after this long without a packet |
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
| `a` | Simulate a trigger from checkpoint A |
| `b` | Simulate a trigger from checkpoint B |
| `r` | Reset |
| `m` | Next mode |

Typing `a` then `b` should start and stop the stopwatch. Typing `a` twice should only start it. Simulated checkpoints do not send heartbeats, so they show as disconnected on the status screens after 3.5 s.

The checkpoint prints `TRIGGER seq=... distance=... baseline=...` on its serial port each time it fires, and the display prints `START` / `FINISH` with the last two bytes of the checkpoint's MAC.

---

## Troubleshooting

| Symptom | Likely cause |
|---|---|
| Display is dark | Display board not powered, grounds not shared, or DATA/CLK/LATCH on the wrong pins |
| Digits scrambled or segments wrong | Check `HW_BIT`, `MSB_FIRST` and `SEG_ACTIVE_HIGH` |
| Digits appear right-to-left | Toggle `REVERSE_DIGITS` |
| Checkpoint prints "VL53L0X not found" | I2C wiring or wrong SDA/SCL pins |
| Checkpoint triggers constantly | Baseline measured while something was moving; restart with the path clear, or raise `TRIGGER_DELTA_MM` |
| Checkpoint never triggers | Delta too large for the beam, or the beam is not actually shortened by the runner |
| Link screen shows `1-2-` or ready time never appears | The checkpoints are off, out of range, or on a different channel. Check each checkpoint's serial output for `status battery=...` lines |
| Battery shows 0 % or a wrong value | Divider not connected, wrong ADC pin, or wrong `BATTERY_DIVIDER_RATIO`. The checkpoint prints the voltage as `status battery=<mV>`; compare it with a multimeter |
| Display does not react to checkpoints | Different Wi-Fi channel, or a Wi-Fi mode other than station set on one device |
| First crossing starts, nothing stops it | Both triggers came from the same checkpoint; the other one is not reaching the display |

## Known limits

- **Timing accuracy:** each trigger is timestamped when it arrives at the display, so wireless delay adds a few milliseconds. With a 20 ms sensor measurement time and 2-sample confirmation, a crossing can be detected up to roughly 40 ms late. This is fine for human-scale timing, not for competition-grade results.
- **Same latency for both checkpoints:** the detection delay is similar at both ends and mostly cancels out in the elapsed time.
- **No encryption or authentication:** any ESP-NOW device on channel 1 with the right packet format can trigger the display.
- **Fast or narrow objects:** an object passing through the beam faster than the sensor's sample time may be missed.
