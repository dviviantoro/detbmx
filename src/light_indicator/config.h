#pragma once

// Every light indicator runs this same firmware. It lights up when its gate
// controller sends "go"; which controller that is, is set on the controller by
// pairing, not here.

// ---------------------------------------------------------------------------
// LEDs: 4 x WS2818 12-bit rings, chained DOUT -> DIN, lit in chain order
// (red, yellow, yellow, green). Data goes through a logic level converter.
// ---------------------------------------------------------------------------
#define NEO_PIN              2
#define RING_COUNT           4
#define LEDS_PER_RING        12
#define LED_BRIGHTNESS       100    // 0-255
// If the red and green rings look swapped, change this to NEO_RGB.
#define LED_ORDER            NEO_GRB

// ---------------------------------------------------------------------------
// Timing, ms
// ---------------------------------------------------------------------------
#define LIGHT_STEP_MS        100    // between one ring and the next
#define LIGHT_HOLD_MS        5000   // all rings stay on after green
#define SELF_TEST_STEP_MS    300    // boot test, per ring

// ---------------------------------------------------------------------------
// Battery sense. The ESP-01's only analog input is the chip's TOUT pad, which the 8-pin module does not bring out:
// solder a thin wire to it (README.md has a picture) and feed it from a divider across the battery.
// Divider: battery + -- 150k --+-- 10k -- GND, with 100 nF across the 10k.
// The rings show this battery together with the gate controller's: see README.md, "Battery check on the light".
// ---------------------------------------------------------------------------
#define BAT_SENSE            1       // 0 = no divider built: the light then shows "no reading" for itself
#define BAT_ADC_FULL_MV      1000    // the ESP8266 ADC reads 0 to 1.0 V as 0 to 1023
#define BAT_DIVIDER_RATIO    16.0f   // (150k + 10k) / 10k
#define BAT_CALIBRATION      1.000f  // multimeter volts / volts shown in the serial log

// Thresholds for a 3S lithium-ion pack (12.6 V full). Change them for other types. Same as the controller's.
#define BAT_GOOD_V           11.4f   // green at or above
#define BAT_MEDIUM_V         10.8f   // yellow at or above
#define BAT_LOW_V            10.2f   // red at or above, blinking red below
#define BAT_HYSTERESIS_V     0.15f   // extra volts needed to move back up a level
#define BAT_PRESENT_V        5.0f    // below this there is no battery reading

// The gauge rings fill from BAT_EMPTY_V (one LED) to BAT_FULL_V (all twelve).
#define BAT_EMPTY_MV         10200
#define BAT_FULL_MV          12600
