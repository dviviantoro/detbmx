#pragma once
#include <Arduino.h>

// Every gate controller runs this same firmware. There is no gate number and no
// fixed master: whichever pedal is held first starts the run (see README.md). The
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
#define RX_485          20   // (LS) RS-485 module RO
#define TX_485          10   // (LS) RS-485 module DI
// #define DE_485       21   // (LS) only if the RS-485 module does not switch direction by itself

#define STATUS_LED_PIN  8    // (LS) data in of the 3-LED WS2818 status indicator (boot pin, held high by the converter)
#define BAT_ADC_PIN     0    // battery voltage through a divider (must be an ADC1 pin)

#define I2S_BCLK        5    // I2S DAC bit clock (BCK)
#define I2S_LRC         7    // I2S DAC word select (LCK)
#define I2S_DIN         6    // I2S DAC data (DIN)

// MOSFET is low-side and active HIGH: HIGH energizes the magnet (gate held),
// LOW releases it (gate drops). Flip these two if your driver is inverted.
#define GATE_HOLD_LEVEL HIGH
#define GATE_DROP_LEVEL LOW

// ---------------------------------------------------------------------------
// Timing, ms. The random delay range is in lib/gate_protocol because both
// controllers must agree on it.
// ---------------------------------------------------------------------------
#define GATE_DROP_MS        4000   // how long the magnet stays released after "go"
#define FOOT_HOLD_MS        500    // pedal must stay down this long to start a run
#define BUTTON_DEBOUNCE_MS  30
#define BATTERY_CHECK_HOLD_MS 1000 // both volume buttons held this long: the light shows the batteries

// Between the two controllers (RS-485)
#define PRESENCE_MS         1000   // each controller says "I am here" this often
#define PEER_TIMEOUT_MS     3500   // other gate shown as missing after this silence
#define PEER_GRACE_MS       5000   // after boot, "not heard yet" shows purple, not yellow
#define BUS_BUSY_MS         3      // wait this long after any received byte before sending
#define MAX_DEFER_MS        50     // ...but never wait longer than this
#define START_JITTER_MS     4      // random pause before the first START, so two at once rarely collide

// To the light indicator (ESP-NOW)
#define LIGHT_PING_MS       1000   // how often the light indicator link is checked
#define LIGHT_TIMEOUT_MS    3500   // light shown as missing after this long unanswered
#define PING_GUARD_MS       200    // no ping this close before "go"

// ---------------------------------------------------------------------------
// Audio
// ---------------------------------------------------------------------------
#define VOLUME_MAX      10
#define VOLUME_DEFAULT  7

// ---------------------------------------------------------------------------
// Status indicator: 3 x WS2818
// ---------------------------------------------------------------------------
#define STATUS_LED_COUNT       3
#define STATUS_LED_BRIGHTNESS  40        // 0-255
// If red and green look swapped during the boot test, change this to NEO_RGB.
#define STATUS_LED_ORDER       NEO_GRB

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
