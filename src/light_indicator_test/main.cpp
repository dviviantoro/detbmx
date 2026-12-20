// Bench test of the light indicator's four LED rings, on an ESP32-C3. Nothing else: no ESP-NOW.
//
// 4 rings of 12 WS2818, chained DOUT -> DIN, data on GPIO4 (through the level converter, if there is one).
// The chain STARTS AT THE TOP: the first ring of the chain is the top ring of the lamp and the last one is the
// bottom ring. The lamp must work FROM THE BOTTOM, so every pattern below counts the rings from the bottom: the
// last ring of the chain is "ring 1". Set CHAIN_STARTS_AT_TOP to false if your chain is wired the other way round.
//
// The battery (3S lithium-ion, 12.6 V full) is read on GPIO0 through a 100k + 18k divider, like the gate
// controller. Its voltage is printed every 5 s, and pattern 5 shows it on the rings.
//
//   1  rings    One ring at a time, bottom to top, then filling up from the bottom.
//   2  leds     One LED at a time round every ring, to see the order of the 12 LEDs.
//   3  colours  Every ring red, then green, then blue, to check the colour order.
//   4  start    The start light, from the top down: red, yellow, yellow, green, 120 ms apart, held for 3 s.
//   5  battery  A live gauge of the battery on ring 2 from the bottom, where the light indicator shows its own.
//
// All five run in turn, again and again. Type 1 to 5 in the serial monitor (115200) to repeat only that one,
// and a for all of them again.
//
//   pio run -e light_indicator_test -t upload
//   pio device monitor -e light_indicator_test

#include <Adafruit_NeoPixel.h>
#include <Arduino.h>
#include <battery_monitor.h>   // the gate controller's battery code, from lib/device_status
#include <light_view.h>        // gaugeLeds() and the gauge colours, from lib/gate_protocol

namespace {

constexpr uint8_t  PIN_LEDS = 4;
constexpr uint8_t  PIN_BATTERY = 0;    // ADC1, the middle of the battery divider
constexpr uint8_t  RING_COUNT = 4;
constexpr uint8_t  LEDS_PER_RING = 12;
constexpr uint16_t LED_COUNT = RING_COUNT * LEDS_PER_RING;
constexpr uint8_t  BRIGHTNESS = 100;   // 0-255, the light indicator's value

// true: the first ring of the chain is the top ring. false: it is the bottom ring.
constexpr bool CHAIN_STARTS_AT_TOP = true;

constexpr uint32_t STEP_MS = 120;      // between two rings of the start light, like LIGHT_STEP_MS
constexpr uint32_t HOLD_MS = 3000;     // how long the start light stays on

// If the red and green rings look swapped, change this to NEO_RGB.
constexpr neoPixelType LED_ORDER = NEO_GRB;

// ---------------------------------------------------------------- battery
// battery + --- 100k ---+--- 18k --- GND      100 nF across the 18k, the middle point to GPIO0 (1.92 V at 12.6 V).
// The same divider and levels as the gate controller (src/gate_controller/config.h).
constexpr float BAT_R_TOP_K       = 100.0f;
constexpr float BAT_R_BOTTOM_K    = 18.0f;
constexpr float BAT_DIVIDER_RATIO = (BAT_R_TOP_K + BAT_R_BOTTOM_K) / BAT_R_BOTTOM_K;
constexpr float BAT_CALIBRATION   = 1.000f;   // multimeter volts / volts shown in the log
constexpr float BAT_GOOD_V        = 11.4f;    // good at or above
constexpr float BAT_MEDIUM_V      = 10.8f;
constexpr float BAT_LOW_V         = 10.2f;    // critical below
constexpr float BAT_HYSTERESIS_V  = 0.15f;
constexpr float BAT_PRESENT_V     = 5.0f;     // below this there is no battery reading
constexpr int   BAT_EMPTY_MV      = 10200;    // the gauge: one LED at this voltage...
constexpr int   BAT_FULL_MV       = 12600;    // ...and all twelve at this one
constexpr uint32_t BATTERY_LOG_MS = 5000;
constexpr uint32_t NO_READING_LOG_MS = 2000;
constexpr uint32_t GAUGE_MS       = 8000;     // how long the battery pattern runs
constexpr uint8_t  GAUGE_RING     = 1;        // counted from the bottom: ring 2, the light indicator's own battery

Adafruit_NeoPixel strip(LED_COUNT, PIN_LEDS, LED_ORDER + NEO_KHZ800);
BatteryMonitor    battery;

constexpr uint32_t rgb(uint8_t r, uint8_t g, uint8_t b) { return ((uint32_t)r << 16) | ((uint32_t)g << 8) | b; }
constexpr uint32_t RED = rgb(255, 0, 0), YELLOW = rgb(255, 255, 0), GREEN = rgb(0, 255, 0);
constexpr uint32_t YELLOW_2 = rgb(255, 200, 0);   // the second ring has less green, as in src/light_indicator/config.h (START_COLOR_2)
constexpr uint32_t BLUE = rgb(0, 0, 255), WHITE = rgb(255, 255, 255);

// The start light, in the order it lights: from the top ring down, like a traffic light. The same colours as the light
// indicator.
constexpr uint32_t START_COLORS[RING_COUNT] = {RED, YELLOW_2, YELLOW, GREEN};

// Ring counted from the bottom (0 = bottom) -> its place in the chain (0 = the first ring, nearest the controller).
uint8_t chainRing(uint8_t fromBottom) { return CHAIN_STARTS_AT_TOP ? RING_COUNT - 1 - fromBottom : fromBottom; }

void fillRing(uint8_t fromBottom, uint32_t color) {
    strip.fill(color, (uint16_t)chainRing(fromBottom) * LEDS_PER_RING, LEDS_PER_RING);
}

void show() { strip.show(); }

void dark() {
    strip.clear();
    show();
}

// ---------------------------------------------------------------- battery log
BatteryLevel shownLevel = BatteryLevel::Unknown;
uint32_t     shownAt = 0;
bool         batteryShown = false;

const char *levelName(BatteryLevel level) {
    switch (level) {
        case BatteryLevel::Good:     return "good";
        case BatteryLevel::Medium:   return "medium";
        case BatteryLevel::Low:      return "low";
        case BatteryLevel::Critical: return "CRITICAL, charge it";
        default:                     return "no reading";
    }
}

// Prints the voltage every BATTERY_LOG_MS, and at once when the level changes.
void reportBattery(uint32_t now) {
    BatteryLevel level = battery.level();
    // Without a reading the log is faster, so a loose wire can be seen while it is wiggled.
    uint32_t every = level == BatteryLevel::Unknown ? NO_READING_LOG_MS : BATTERY_LOG_MS;
    if (batteryShown && level == shownLevel && now - shownAt < every) return;
    batteryShown = true;
    shownLevel = level;
    shownAt = now;
    if (level == BatteryLevel::Unknown) {
        uint32_t sum = 0;
        for (int i = 0; i < 16; i++) sum += analogReadMilliVolts(PIN_BATTERY);
        Serial.printf("[BATTERY] no reading: GPIO0 sees %u mV, a 12.6 V pack gives about 1900 mV "
                      "(needs 760 mV or more). USB only, a loose wire on GPIO0 or no common ground\n",
                      (unsigned)(sum / 16));
    } else {
        Serial.printf("[BATTERY] %.2f V, %s (GPIO%u sees about %.0f mV)\n", battery.volts(), levelName(level), PIN_BATTERY,
                      battery.volts() / (BAT_DIVIDER_RATIO * BAT_CALIBRATION) * 1000.0f);
    }
}

// Waits, but returns false at once when something was typed, so a pattern can be cut short.
// The battery is read and logged meanwhile.
bool wait(uint32_t ms) {
    uint32_t start = millis();
    while (millis() - start < ms) {
        uint32_t now = millis();
        battery.update(now);
        reportBattery(now);
        if (Serial.available() > 0) return false;
        delay(5);
    }
    return true;
}

// ---------------------------------------------------------------- patterns
bool patternRings() {
    Serial.println("[RINGS] one ring at a time, from the bottom");
    for (uint8_t r = 0; r < RING_COUNT; r++) {
        strip.clear();
        fillRing(r, WHITE);
        show();
        Serial.printf("[RINGS] ring %u from the bottom (ring %u of the chain)\n", r + 1, chainRing(r) + 1);
        if (!wait(900)) return false;
    }
    Serial.println("[RINGS] filling up from the bottom");
    strip.clear();
    for (uint8_t r = 0; r < RING_COUNT; r++) {
        fillRing(r, WHITE);
        show();
        if (!wait(400)) return false;
    }
    return wait(1000);
}

bool patternLeds() {
    Serial.println("[LEDS] one LED at a time on every ring: LED 1 is the first one of the ring in the chain");
    for (uint8_t led = 0; led < LEDS_PER_RING; led++) {
        strip.clear();
        for (uint8_t r = 0; r < RING_COUNT; r++) strip.setPixelColor((uint16_t)r * LEDS_PER_RING + led, WHITE);
        show();
        if (!wait(200)) return false;
    }
    return true;
}

bool patternColours() {
    static const struct { uint32_t color; const char *name; } COLOURS[] = {{RED, "red"}, {GREEN, "green"}, {BLUE, "blue"}};
    for (const auto &c : COLOURS) {
        strip.fill(c.color, 0, LED_COUNT);
        show();
        Serial.printf("[COLOURS] every ring %s\n", c.name);
        if (!wait(1200)) return false;
    }
    return true;
}

bool patternStart() {
    Serial.println("[START] red, yellow, yellow, green, from the top down");
    strip.clear();
    show();
    for (uint8_t r = 0; r < RING_COUNT; r++) {
        fillRing(RING_COUNT - 1 - r, START_COLORS[r]);          // the top ring is ring 4 from the bottom
        show();
        if (r < RING_COUNT - 1 && !wait(STEP_MS)) return false;
    }
    return wait(HOLD_MS);
}

uint32_t tintColor(gate::Tint tint) {
    switch (tint) {
        case gate::Tint::Green:  return rgb(0, 255, 0);
        case gate::Tint::Yellow: return rgb(255, 176, 0);
        case gate::Tint::Red:    return rgb(255, 0, 0);
        case gate::Tint::Purple: return rgb(128, 0, 255);
        default:                 return 0;
    }
}

// The battery as the light indicator shows its own: 1 to 12 LEDs of the ring, more for a fuller battery, green
// good, yellow medium, red low, blinking red nearly empty, and three purple LEDs when there is no reading.
bool patternBattery() {
    Serial.println("[BATTERY] live gauge on ring 2 from the bottom, like the light indicator's own battery");
    uint32_t start = millis();
    while (millis() - start < GAUGE_MS) {
        BatteryLevel level = battery.level();
        bool known = level != BatteryLevel::Unknown;
        uint8_t leds = known ? gate::gaugeLeds((int)(battery.volts() * 1000.0f + 0.5f), BAT_EMPTY_MV, BAT_FULL_MV)
                             : gate::UNKNOWN_LEDS;
        bool lit = level != BatteryLevel::Critical || (millis() / 250) % 2 == 0;
        strip.clear();
        if (lit) {
            for (uint8_t i = 0; i < leds; i++) {
                strip.setPixelColor((uint16_t)chainRing(GAUGE_RING) * LEDS_PER_RING + i, tintColor(gate::tintFor(level)));
            }
        }
        show();
        if (!wait(100)) return false;
    }
    return true;
}

constexpr uint8_t PATTERN_COUNT = 5;

bool runPattern(uint8_t number) {
    bool completed = false;
    switch (number) {
        case 1: completed = patternRings(); break;
        case 2: completed = patternLeds(); break;
        case 3: completed = patternColours(); break;
        case 4: completed = patternStart(); break;
        case 5: completed = patternBattery(); break;
    }
    dark();
    return completed && wait(800);
}

uint8_t mode = 0;   // 0 = every pattern in turn, 1 to 5 = only that one

}  // namespace

void setup() {
    Serial.begin(115200);
#if ARDUINO_USB_CDC_ON_BOOT
    Serial.setTxTimeoutMs(0);   // never let logging stall the animation when no PC is reading
#endif
    strip.begin();
    strip.setBrightness(BRIGHTNESS);
    dark();
    battery.begin({PIN_BATTERY, BAT_DIVIDER_RATIO, BAT_CALIBRATION,
                   {BAT_GOOD_V, BAT_MEDIUM_V, BAT_LOW_V, BAT_HYSTERESIS_V, BAT_PRESENT_V}});
    delay(1500);   // give the USB serial monitor time to connect
    Serial.printf("\n[TEST] light indicator test: %u rings of %u LEDs on GPIO%u. The chain starts at the %s.\n", RING_COUNT,
                  LEDS_PER_RING, PIN_LEDS, CHAIN_STARTS_AT_TOP ? "top" : "bottom");
    Serial.printf("[BATTERY] divider %.0fk + %.0fk on GPIO%u, ratio %.3f\n", BAT_R_TOP_K, BAT_R_BOTTOM_K, PIN_BATTERY,
                  BAT_DIVIDER_RATIO);
    reportBattery(millis());
    Serial.println("[TEST] Every pattern counts the rings from the bottom. Type 1 rings, 2 leds, 3 colours, 4 start, 5 battery, a all.");
}

void loop() {
    while (Serial.available() > 0) {
        char c = (char)Serial.read();
        if (c >= '1' && c <= '0' + PATTERN_COUNT) {
            mode = (uint8_t)(c - '0');
            Serial.printf("[TEST] repeating pattern %u\n", mode);
        } else if (c == 'a' || c == 'A') {
            mode = 0;
            Serial.println("[TEST] all patterns in turn");
        }
    }

    if (mode != 0) {
        runPattern(mode);
        return;
    }
    for (uint8_t p = 1; p <= PATTERN_COUNT; p++) {
        if (!runPattern(p)) break;   // cut short: go and read what was typed
    }
}
