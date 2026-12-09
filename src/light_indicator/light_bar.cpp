#include "light_bar.h"
#include "config.h"
#include <Adafruit_NeoPixel.h>

namespace {

constexpr uint16_t LED_COUNT = RING_COUNT * LEDS_PER_RING;

Adafruit_NeoPixel strip(LED_COUNT, NEO_PIN, LED_ORDER + NEO_KHZ800);

struct Color { uint8_t r, g, b; };

constexpr Color RING_COLORS[RING_COUNT] = {
    {255, 0, 0},      // red
    {255, 255, 0},    // yellow
    {255, 255, 0},    // yellow
    {0, 255, 0},      // green
};

uint8_t  lit = 0;            // rings currently on, 0 = idle
uint32_t lastChangeMs = 0;

void lightRing(uint8_t index) {
    const Color &c = RING_COLORS[index];
    strip.fill(strip.Color(c.r, c.g, c.b), index * LEDS_PER_RING, LEDS_PER_RING);
    strip.show();
}

void allOff() {
    strip.clear();
    strip.show();
    lit = 0;
}

}  // namespace

void lightBarBegin() {
    strip.begin();
    strip.setBrightness(LED_BRIGHTNESS);
    allOff();
}

void lightBarSelfTest() {
    for (uint8_t i = 0; i < RING_COUNT; i++) {
        lightRing(i);
        delay(SELF_TEST_STEP_MS);
    }
    allOff();
}

void lightBarStart(uint32_t now) {
    allOff();
    lightRing(0);
    lit = 1;
    lastChangeMs = now;
}

void lightBarUpdate(uint32_t now) {
    if (lit == 0) return;

    if (lit < RING_COUNT) {
        if (now - lastChangeMs >= LIGHT_STEP_MS) {
            lightRing(lit);
            lit++;
            lastChangeMs = now;
        }
    } else if (now - lastChangeMs >= LIGHT_HOLD_MS) {
        allOff();
    }
}
