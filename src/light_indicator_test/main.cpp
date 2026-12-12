// Bench test of the light indicator's four LED rings (ESP-01). Nothing else: no ESP-NOW, no battery reading.
//
// 4 rings of 12 WS2818, chained DOUT -> DIN, data on GPIO2 through the level converter, like the light indicator.
// The chain STARTS AT THE TOP: the first ring of the chain is the top ring of the lamp and the last one is the
// bottom ring. The lamp must work FROM THE BOTTOM, so every pattern below counts the rings from the bottom: the
// last ring of the chain is "ring 1". Set CHAIN_STARTS_AT_TOP to false if your chain is wired the other way round.
//
//   1  rings    One ring at a time, bottom to top, then filling up from the bottom.
//   2  leds     One LED at a time round every ring, to see the order of the 12 LEDs.
//   3  colours  Every ring red, then green, then blue, to check the colour order.
//   4  start    The start light, from the bottom: red, yellow, yellow, green, 100 ms apart, held for 3 s.
//
// All four run in turn, again and again. Type 1, 2, 3 or 4 in the serial monitor (115200) to repeat only that
// one, and a for all of them again.
//
//   pio run -e light_indicator_test -t upload       (GPIO0 to GND while it uploads, as for the light indicator)
//   pio device monitor -e light_indicator_test

#include <Adafruit_NeoPixel.h>
#include <Arduino.h>

namespace {

constexpr uint8_t  PIN_LEDS = 2;
constexpr uint8_t  RING_COUNT = 4;
constexpr uint8_t  LEDS_PER_RING = 12;
constexpr uint16_t LED_COUNT = RING_COUNT * LEDS_PER_RING;
constexpr uint8_t  BRIGHTNESS = 100;   // 0-255, the light indicator's value

// true: the first ring of the chain is the top ring. false: it is the bottom ring.
constexpr bool CHAIN_STARTS_AT_TOP = true;

constexpr uint32_t STEP_MS = 100;      // between two rings of the start light, like LIGHT_STEP_MS
constexpr uint32_t HOLD_MS = 3000;     // how long the start light stays on

// If the red and green rings look swapped, change this to NEO_RGB.
constexpr neoPixelType LED_ORDER = NEO_GRB;

Adafruit_NeoPixel strip(LED_COUNT, PIN_LEDS, LED_ORDER + NEO_KHZ800);

constexpr uint32_t rgb(uint8_t r, uint8_t g, uint8_t b) { return ((uint32_t)r << 16) | ((uint32_t)g << 8) | b; }
constexpr uint32_t RED = rgb(255, 0, 0), YELLOW = rgb(255, 255, 0), GREEN = rgb(0, 255, 0);
constexpr uint32_t BLUE = rgb(0, 0, 255), WHITE = rgb(255, 255, 255);

// The start light, in the order it lights: from the bottom ring up. The same colours as the light indicator.
constexpr uint32_t START_COLORS[RING_COUNT] = {RED, YELLOW, YELLOW, GREEN};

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

// Waits, but returns false at once when something was typed, so a pattern can be cut short.
bool wait(uint32_t ms) {
    uint32_t start = millis();
    while (millis() - start < ms) {
        if (Serial.available() > 0) return false;
        delay(5);
    }
    return true;
}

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
    Serial.println("[START] red, yellow, yellow, green, from the bottom");
    strip.clear();
    show();
    for (uint8_t r = 0; r < RING_COUNT; r++) {
        fillRing(r, START_COLORS[r]);
        show();
        if (r < RING_COUNT - 1 && !wait(STEP_MS)) return false;
    }
    return wait(HOLD_MS);
}

constexpr uint8_t PATTERN_COUNT = 4;

bool runPattern(uint8_t number) {
    bool completed = false;
    switch (number) {
        case 1: completed = patternRings(); break;
        case 2: completed = patternLeds(); break;
        case 3: completed = patternColours(); break;
        case 4: completed = patternStart(); break;
    }
    dark();
    return completed && wait(800);
}

uint8_t mode = 0;   // 0 = every pattern in turn, 1 to 4 = only that one

}  // namespace

void setup() {
    Serial.begin(115200);
    strip.begin();
    strip.setBrightness(BRIGHTNESS);
    dark();
    delay(500);
    Serial.printf("\n[TEST] light indicator test: %u rings of %u LEDs on GPIO%u. The chain starts at the %s.\n", RING_COUNT,
                  LEDS_PER_RING, PIN_LEDS, CHAIN_STARTS_AT_TOP ? "top" : "bottom");
    Serial.println("[TEST] Every pattern counts the rings from the bottom. Type 1 rings, 2 leds, 3 colours, 4 start, a all.");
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
