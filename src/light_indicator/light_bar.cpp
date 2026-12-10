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

gate::View shown;            // what the gauges last drew
bool       shownValid = false;

uint32_t tintColor(gate::Tint tint) {
    switch (tint) {
        case gate::Tint::Green:  return strip.Color(0, 255, 0);
        case gate::Tint::Yellow: return strip.Color(255, 176, 0);
        case gate::Tint::Red:    return strip.Color(255, 0, 0);
        case gate::Tint::Purple: return strip.Color(128, 0, 255);
        default:                 return 0;
    }
}

void lightRing(uint8_t index) {
    const Color &c = RING_COLORS[index];
    strip.fill(strip.Color(c.r, c.g, c.b), index * LEDS_PER_RING, LEDS_PER_RING);
    strip.show();
}

void allOff() {
    strip.clear();
    strip.show();
    lit = 0;
    shownValid = false;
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

bool lightBarBusy() { return lit != 0; }

void lightBarShow(const gate::View &view) {
    if (shownValid && memcmp(&view, &shown, sizeof(view)) == 0) return;
    strip.clear();
    for (uint8_t r = 0; r < RING_COUNT; r++) {
        const gate::RingView &ring = view.ring[r];
        for (uint8_t i = 0; i < ring.leds && i < LEDS_PER_RING; i++) strip.setPixelColor(r * LEDS_PER_RING + i, tintColor(ring.tint));
    }
    strip.show();
    shown = view;
    shownValid = true;
}
