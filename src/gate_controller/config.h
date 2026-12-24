#pragma once
#include <Arduino.h>

// Every gate controller runs this same firmware. There is no gate number to set: holding
// a pedal 3 s makes that controller the master of all the others (see README.md). The
// light indicator it sends to is paired from the serial monitor, not set here.

// ---------------------------------------------------------------------------
// Pins (ESP32-C3 Super Mini). Wiring notes are in README.md.
// ---------------------------------------------------------------------------
// The pedal and both volume buttons connect their pin to 3V3 when pressed and have a pull-down:
// LOW at rest, HIGH = pressed. The same pins and levels as src/gate_controller_test.
#define FOOT_PIN        1    // foot switch
#define SWITCH_PIN      4    // MOSFET gate driving the magnetic switch
#define VOL_UP_PIN      3    // button
#define VOL_DOWN_PIN    2    // button (boot pin: Espressif recommends a pull-up, see README.md)

// Signals marked (LS) pass through the 4-channel logic level converter.
// The RS-485 module has to switch direction by itself (only TX and RX).
#define RX_485          20   // (LS) RS-485 module RO
#define TX_485          21   // (LS) RS-485 module DI

#define BAT_ADC_PIN     0    // battery voltage through a divider (must be an ADC1 pin)

#define I2S_BCLK        5    // I2S DAC bit clock (BCK)
#define I2S_LRC         7    // I2S DAC word select (LCK)
#define I2S_DIN         6    // I2S DAC data (DIN)

// MOSFET is low-side and active HIGH: HIGH energizes the magnet (gate held),
// LOW releases it (gate drops). Flip these two if your driver is inverted.
#define GATE_HOLD_LEVEL HIGH
#define GATE_DROP_LEVEL LOW

// ---------------------------------------------------------------------------
// Timing, ms. The random delay range is in lib/gate_protocol, and so are the
// timings of the messages between controllers (gate_run.h).
// ---------------------------------------------------------------------------
// Auto sleep: minutes without a pedal or button press and without a start, after which the controller lets the gate go
// and switches off to save the battery. The website writes the choice (15 / 30 / 60) into the "idle" flash area while it
// installs the program, and that wins over this. This is only for a program put on the board another way. 0 = never.
#define IDLE_SLEEP_MIN_DEFAULT 0

#define FOOT_HOLD_MS        500    // pedal must stay down this long to start a run
#define MASTER_HOLD_MS      3000   // held this long with another controller connected: be the master
#define SLAVE_AFTER_MS      1000   // a slave says so this long after the master has finished
// The "go" clip is three short beeps 120 ms apart, then a long tone at 360 ms. The light starts with the first beep, at 0:
// red, then yellow, yellow, green with each next beep. The magnet is released GATE_DROP_AT_MS after the clip starts: 360 is
// the moment green and the long tone start, anything from 240 (second yellow) up to 360 is between the second yellow and
// the green, and 0 is with the red. 320 is 40 ms before the green on purpose: a magnet needs a few ms to let go, so the
// gate is meant to be seen falling about with the green. Not measured on a real gate: film it in slow motion and compare,
// then raise this if the gate falls before the green, lower it if after.
#define GATE_DROP_AT_MS     320
#define GATE_DROP_MS        4000   // how long the magnet stays released
// Random wait between the "ready" voice and "go": shortest and longest, ms, both included; the master picks one value
// in between. These are the defaults: the website writes its own choice (0.5 to 8 s, see lib/gate_protocol/gate_wait.h)
// into the "wait" flash area while it installs the program, and that wins over this.
#define GATE_WAIT_MIN_MS    1200
#define GATE_WAIT_MAX_MS    2700
#define FOLLOW_TIMEOUT_MS   15000  // a slave gives up a run when the master's "go" never comes
#define BUTTON_DEBOUNCE_MS  30
#define BATTERY_CHECK_HOLD_MS 1000 // both volume buttons held this long: the light shows the batteries
#define PEER_GRACE_MS       5000   // after boot, wait this long before telling the light there is no other controller

// To the light indicator (ESP-NOW)
#define LIGHT_PING_MS       1000   // how often the light indicator link is checked
#define LIGHT_TIMEOUT_MS    3500   // light logged as not answering after this long

// ---------------------------------------------------------------------------
// Audio
// ---------------------------------------------------------------------------
#define VOLUME_MIN      1     // never mute: a gate must not drop without "ready" being heard
#define VOLUME_MAX      10
#define VOLUME_DEFAULT  VOLUME_MIN     // the quietest step until it is turned up

// ---------------------------------------------------------------------------
// Battery monitor
// Divider: switched 12 V -- 100k --+-- 18k -- GND, with 100 nF across the 18k.
// ---------------------------------------------------------------------------
#define BAT_DIVIDER_RATIO   6.5556f  // (100k + 18k) / 18k
#define BAT_CALIBRATION     1.000f   // multimeter volts / volts shown in the serial log

// Thresholds for a 3S lithium-ion pack (12.6 V full). Change them for other types.
#define BAT_GOOD_V          11.4f    // green at or above
#define BAT_MEDIUM_V        10.8f    // yellow at or above
#define BAT_LOW_V           10.2f    // red at or above, blinking red below
#define BAT_HYSTERESIS_V    0.15f    // extra volts needed to move back up a level
#define BAT_PRESENT_V       5.0f     // below this there is no battery reading
