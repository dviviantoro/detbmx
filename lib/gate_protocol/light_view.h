#pragma once
// What the light indicator's four rings show when they are not running the start sequence: the batteries.
// Plain C++ with no Arduino dependency, so the firmware, the host tests and the website's simulator agree.
//
// The two bottom rings are battery gauges. Ring 4 (the bottom one) is the gate controller's battery, ring 3 is this
// light's own battery. A gauge lights 1 to 12 of the ring's LEDs, more for a fuller battery, in the colour the
// controller's first status LED uses: green good, yellow medium, red low, blinking red nearly empty, and three purple
// LEDs when there is no reading. Rings 1 and 2 stay dark.
//
//   - "Check": all of the above, for CHECK_MS. It runs at power-up, and when the controller asks for it
//     (both volume buttons held), so a helper can look at the batteries without waiting for a start.
//   - otherwise only a battery in trouble shows: a low one flashes briefly every two seconds, a nearly empty one blinks.
//   - the start sequence always wins: the caller does not draw this view while the sequence runs.

#include <stdint.h>
#include <battery_level.h>

namespace gate {

constexpr uint8_t  RING_COUNT = 4;
constexpr uint8_t  RING_LEDS = 12;
constexpr uint8_t  CONTROLLER_RING = 3;           // 0 = top
constexpr uint8_t  OWN_RING = 2;
constexpr uint32_t CHECK_MS = 5000;               // how long a battery check stays up
constexpr uint32_t CONTROLLER_STALE_MS = 3500;    // the controller's battery is not known after this much silence
constexpr uint32_t LOW_FLASH_PERIOD_MS = 2000;    // a low battery flashes once per period...
constexpr uint32_t LOW_FLASH_ON_MS = 250;         // ...for this long
constexpr uint32_t CRITICAL_BLINK_MS = 250;       // a nearly empty battery blinks at 2 Hz
constexpr uint8_t  UNKNOWN_LEDS = 3;              // "no reading" is this many purple LEDs

enum class Tint : uint8_t { Off, Green, Yellow, Red, Purple };

struct RingView {
    Tint    tint = Tint::Off;
    uint8_t leds = 0;                              // lit LEDs, counted from the first one of the ring
};

struct View {
    RingView ring[RING_COUNT];
};

// How many LEDs of a ring a battery fills, 1 to 12, from its voltage in millivolts. Whole numbers only, so the
// firmware and the website cannot disagree about a rounding.
inline uint8_t gaugeLeds(int milliVolts, int emptyMv, int fullMv) {
    if (fullMv <= emptyMv) return 1;
    int span = fullMv - emptyMv;
    int above = milliVolts - emptyMv;
    if (above < 0) above = 0;
    if (above > span) above = span;
    return (uint8_t)(1 + (above * (RING_LEDS - 1) + span / 2) / span);
}

inline Tint tintFor(BatteryLevel level) {
    switch (level) {
        case BatteryLevel::Good:     return Tint::Green;
        case BatteryLevel::Medium:   return Tint::Yellow;
        case BatteryLevel::Low:
        case BatteryLevel::Critical: return Tint::Red;
        default:                     return Tint::Purple;
    }
}

class LightView {
public:
    // `emptyMv` and `fullMv` are the voltages of an empty and a full gauge.
    void begin(uint32_t now, int emptyMv, int fullMv) {
        emptyMv_ = emptyMv;
        fullMv_ = fullMv;
        requestCheck(now);
    }

    void requestCheck(uint32_t now) { checkUntil_ = now + CHECK_MS; checking_ = true; }

    // This light's own battery.
    void setOwn(BatteryLevel level, int milliVolts) { ownLevel_ = level; ownMv_ = milliVolts; }

    // A link check arrived from the controller with its battery in it (deciVolts 0 or level 0 = no reading).
    void setController(uint32_t now, unsigned deciVolts, unsigned level) {
        heardAt_ = now;
        heard_ = true;
        ctrlMv_ = (int)deciVolts * 100;
        ctrlLevel_ = (deciVolts == 0 || level > 4) ? BatteryLevel::Unknown : (BatteryLevel)level;
    }

    bool checking(uint32_t now) const { return checking_ && (int32_t)(now - checkUntil_) < 0; }

    View frame(uint32_t now) const {
        View v;
        bool check = checking(now);
        bool known = heard_ && (uint32_t)(now - heardAt_) < CONTROLLER_STALE_MS;
        v.ring[CONTROLLER_RING] = gauge(now, check, known ? ctrlLevel_ : BatteryLevel::Unknown, ctrlMv_);
        v.ring[OWN_RING] = gauge(now, check, ownLevel_, ownMv_);
        return v;
    }

private:
    RingView gauge(uint32_t now, bool check, BatteryLevel level, int mv) const {
        RingView r;
        bool known = level != BatteryLevel::Unknown;
        if (!known) {
            if (check) { r.tint = Tint::Purple; r.leds = UNKNOWN_LEDS; }
            return r;
        }
        bool show = check;
        if (level == BatteryLevel::Critical) show = ((now / CRITICAL_BLINK_MS) % 2) == 0;
        else if (!check && level == BatteryLevel::Low) show = (now % LOW_FLASH_PERIOD_MS) < LOW_FLASH_ON_MS;
        if (!show) return r;
        r.tint = tintFor(level);
        r.leds = gaugeLeds(mv, emptyMv_, fullMv_);
        return r;
    }

    int emptyMv_ = 10200, fullMv_ = 12600;
    uint32_t checkUntil_ = 0;
    bool checking_ = false;
    BatteryLevel ownLevel_ = BatteryLevel::Unknown;
    int ownMv_ = 0;
    bool heard_ = false;
    uint32_t heardAt_ = 0;
    BatteryLevel ctrlLevel_ = BatteryLevel::Unknown;
    int ctrlMv_ = 0;
};

}  // namespace gate
