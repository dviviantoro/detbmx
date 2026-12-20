#include "light_bar.h"
#include "config.h"
#include <Adafruit_NeoPixel.h>

namespace {

constexpr uint16_t LED_COUNT = RING_COUNT * LEDS_PER_RING;

Adafruit_NeoPixel strip(LED_COUNT, NEO_PIN, LED_ORDER + NEO_KHZ800);

struct Color { uint8_t r, g, b; };

// By place in the chain, which starts at the top of the lamp. Like a traffic light: red on top, then yellow, yellow,
// and green at the bottom. The start light lights the rings in that order, from the top down.
constexpr Color RING_COLORS[RING_COUNT] = {
    {START_COLOR_1},      // red, the top ring
    {START_COLOR_2},      // yellow
    {START_COLOR_3},      // yellow
    {START_COLOR_4},      // green, the bottom ring
};

uint8_t  lit = 0;            // rings currently on, 0 = idle
uint32_t lastChangeMs = 0;

gate::View shown;            // what the gauges last drew
bool       shownValid = false;
bool       shownFull = false;

uint32_t tintColor(gate::Tint tint) {
    switch (tint) {
        case gate::Tint::Green:  return strip.Color(0, 255, 0);
        case gate::Tint::Yellow: return strip.Color(255, 176, 0);
        case gate::Tint::Red:    return strip.Color(255, 0, 0);
        case gate::Tint::Purple: return strip.Color(128, 0, 255);
        case gate::Tint::White:  return strip.Color(255, 255, 255);
        case gate::Tint::Blue:   return strip.Color(0, 0, 255);
        case gate::Tint::Cyan:   return strip.Color(0, 255, 255);
        default:                 return 0;
    }
}

// Lights the ring that is `fromTop` places below the top one (the first of the chain), in its own colour.
void lightRing(uint8_t fromTop) {
    const Color &c = RING_COLORS[fromTop];
    strip.fill(strip.Color(c.r, c.g, c.b), fromTop * LEDS_PER_RING, LEDS_PER_RING);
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
    strip.setBrightness(LED_BRIGHTNESS);   // the status panel may have left it dim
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

void lightBarOff() { allOff(); }

void lightBarShow(const gate::View &view, bool full) {
    if (shownValid && full == shownFull && memcmp(&view, &shown, sizeof(view)) == 0) return;
    strip.setBrightness(full ? LED_BRIGHTNESS : PANEL_BRIGHTNESS);   // applies to the colours set after it
    strip.clear();
    for (uint8_t r = 0; r < RING_COUNT; r++) {
        const gate::RingView &ring = view.ring[r];
        for (uint8_t i = 0; i < ring.leds && i < LEDS_PER_RING; i++) strip.setPixelColor(r * LEDS_PER_RING + i, tintColor(ring.tint));
    }
    strip.show();
    shown = view;
    shownFull = full;
    shownValid = true;
}

void lightBarUpdateMode(uint8_t phase, int percent) {
    strip.setBrightness(UPDATE_BRIGHTNESS);
    strip.clear();
    uint32_t color = strip.Color(0, 0, 255);
    uint8_t rings = 1;
    switch (phase) {
        case 1: color = strip.Color(0, 255, 255); break;
        case 2: rings = (uint8_t)(1 + (percent * (RING_COUNT - 1)) / 100); break;
        case 3: color = strip.Color(0, 255, 0); rings = RING_COUNT; break;
        case 4: color = strip.Color(255, 0, 0); rings = RING_COUNT; break;
        default: break;
    }
    if (rings > RING_COUNT) rings = RING_COUNT;
    for (uint8_t r = 0; r < rings; r++) {                       // from the bottom ring up
        const uint8_t index = RING_COUNT - 1 - r;
        strip.fill(color, index * LEDS_PER_RING, LEDS_PER_RING);
    }
    strip.show();
    shownValid = false;                                          // the status rings draw again after this
    lit = 0;
}
