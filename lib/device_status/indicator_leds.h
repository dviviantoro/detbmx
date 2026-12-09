#pragma once
#include <Arduino.h>
#include "battery_level.h"

// A short chain of WS2818 LEDs (up to 8) for status indication, plus the colors
// shared by every device.

enum class LinkState : uint8_t { Unknown, Connected, Lost };

namespace led {

constexpr uint32_t OFF    = 0x000000;
constexpr uint32_t RED    = 0xFF0000;
constexpr uint32_t GREEN  = 0x00FF00;
constexpr uint32_t BLUE   = 0x0000FF;
constexpr uint32_t YELLOW = 0xFFB000;
constexpr uint32_t PURPLE = 0x8000FF;
constexpr uint32_t WHITE  = 0xFFFFFF;

constexpr uint32_t BLINK_MS = 250;
inline bool blinkOn(uint32_t now) { return (now / BLINK_MS) % 2 == 0; }

inline uint32_t batteryColor(BatteryLevel level, bool blinkIsOn) {
    switch (level) {
        case BatteryLevel::Good:     return GREEN;
        case BatteryLevel::Medium:   return YELLOW;
        case BatteryLevel::Low:      return RED;
        case BatteryLevel::Critical: return blinkIsOn ? RED : OFF;
        default:                     return PURPLE;     // no reading
    }
}

inline uint32_t linkColor(LinkState link) {
    switch (link) {
        case LinkState::Connected: return GREEN;
        case LinkState::Lost:      return RED;
        default:                   return PURPLE;
    }
}

}  // namespace led

class Adafruit_NeoPixel;

class IndicatorLeds {
public:
    static constexpr uint8_t MAX_LEDS = 8;

    // `order` is NEO_GRB, NEO_RGB, ... from Adafruit_NeoPixel.h, already combined
    // with NEO_KHZ800.
    void begin(uint8_t pin, uint8_t count, uint16_t order, uint8_t brightness);

    // Red, green, then blue on every LED, so a wrong color order is obvious.
    // Blocking, for boot only.
    void selfTest(uint32_t stepMs = 300);

    void set(uint8_t index, uint32_t color) { if (index < count_) wanted_[index] = color; }

    // Writes to the LEDs only if a color has changed.
    void update();

private:
    void showAll(uint32_t color);

    Adafruit_NeoPixel *strip_ = nullptr;
    uint8_t  count_ = 0;
    uint32_t wanted_[MAX_LEDS] = {};
    uint32_t shown_[MAX_LEDS] = {};
};
