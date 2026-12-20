#pragma once

// Every light indicator runs this same firmware. It lights up when its gate
// controller sends "go"; which controller that is, is set on the controller by
// pairing, not here.

// ---------------------------------------------------------------------------
// LEDs: 4 x WS2818 12-bit rings, chained DOUT -> DIN from the top of the lamp
// down. They light from the top down: red, yellow, yellow, green. Data goes
// through a logic level converter.
// ---------------------------------------------------------------------------
#define NEO_PIN              4
#define RING_COUNT           4
#define LEDS_PER_RING        12
#define LED_BRIGHTNESS       100    // 0-255: the start light, the power-up test and the battery check
#define PANEL_BRIGHTNESS     30     // 0-255: the status rings between starts, which are lit all day. Raise it if they are
                                    // hard to read in the sun
#define UPDATE_BRIGHTNESS    40     // 0-255: the rings while the board looks for the hotspot, joins it and takes an update. Dim on
                                    // purpose: the radio is sending at the same time, and a weak supply sags under both
// If the red and green rings look swapped, change this to NEO_RGB.
#define LED_ORDER            NEO_GRB

// The start light, top ring first: red, green, blue (0-255) of each ring. The same colour does not look the same on every
// ring: the green LED is the brightest, and the rings further down the chain get a little less voltage and so a little
// less green. A plain yellow (255, 255, 0) then looks greener on the second ring than on the third, so the second has less
// green. If the two yellows still differ, change the green of the second: lower is more orange, higher is more lemon.
#define START_COLOR_1        255,   0, 0     // red, the top ring
#define START_COLOR_2        255, 200, 0     // yellow
#define START_COLOR_3        255, 255, 0     // yellow
#define START_COLOR_4          0, 255, 0     // green, the bottom ring

// ---------------------------------------------------------------------------
// Auto sleep: minutes without a word from its gate controller (not even the link check it sends every second), after
// which the light switches its rings off and goes to sleep to save the battery. The website writes the choice
// (15 / 30 / 60) into the "idle" flash area while it installs the program, and that wins over this. This is only for a
// program put on the board another way. 0 = never.
// ---------------------------------------------------------------------------
#define IDLE_SLEEP_MIN_DEFAULT 0

// ---------------------------------------------------------------------------
// Timing, ms
// ---------------------------------------------------------------------------
#define LIGHT_STEP_MS        120    // between one ring and the next: the beeps of go.wav are 120 ms apart
#define LIGHT_HOLD_MS        5000   // all rings stay on after green
#define SELF_TEST_STEP_MS    300    // boot test, per ring

// ---------------------------------------------------------------------------
// Serial: the light repeats its address this often, for the website's "read the address" button.
// ---------------------------------------------------------------------------
#define ADDRESS_LINE_MS      2000

// ---------------------------------------------------------------------------
// Battery sense: the 3S pack through the same divider as the gate controller's, on an ADC1 pin.
// Divider: battery + -- 100k --+-- 18k -- GND, with 100 nF across the 18k. 12.6 V gives 1.92 V.
// The rings show this battery together with the gate controller's: see README.md, "Battery check on the light".
// ---------------------------------------------------------------------------
#define BAT_SENSE            1       // 0 = no divider built: the light then shows "no reading" for itself
#define BAT_PIN              0
#define BAT_DIVIDER_RATIO    6.5556f // (100k + 18k) / 18k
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
