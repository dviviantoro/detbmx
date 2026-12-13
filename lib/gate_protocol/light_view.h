#pragma once
// What the light indicator's four rings show when they are not running the start sequence: it is the status panel of
// its gate set, always on: two small marks on top, two battery gauges below.
// Plain C++ with no Arduino dependency, so the firmware, the host tests and the website's simulator agree.
//
//   ring 1 (top)     role: white master, blue slave, yellow no other controller, green another controller but no
//                    master yet
//   ring 2           ready to start: cyan yes, dark while no master is chosen, blinking red sound fault, purple the
//                    controller has just been switched on, blinking purple the controller is not heard
//   ring 3           this light's own battery
//   ring 4 (bottom)  the gate controller's battery, dark while the controller is not heard
//
// A battery ring is a gauge: 1 to 12 of its LEDs for how full the battery is, in green good, yellow medium, red low,
// blinking red nearly empty. With no reading it shows three purple LEDs.
// A check (at power-up, and when both volume buttons are held) also shows ring 4 while the controller is not heard.
//
// While a start is under way every ring is dark, so riders see nothing but the start light. The caller does not draw
// this view while the start light itself runs.

#include <stdint.h>
#include <battery_level.h>
#include "gate_protocol.h"

namespace gate {

constexpr uint8_t  RING_COUNT = 4;
constexpr uint8_t  RING_LEDS = 12;
constexpr uint8_t  CONTROLLER_RING = 3;           // 0 = top
constexpr uint8_t  OWN_RING = 2;
constexpr uint8_t  STATUS_RING = 0;               // the role
constexpr uint8_t  READY_RING = 1;
constexpr uint8_t  STATUS_LEDS = 3;               // LEDs of the two marks on top
constexpr uint32_t STATUS_BLINK_MS = 250;         // trouble blinks at 2 Hz
constexpr uint32_t CHECK_MS = 5000;               // how long a battery check stays up
constexpr uint32_t CONTROLLER_STALE_MS = 3500;    // the controller's battery is not known after this much silence
constexpr uint32_t CRITICAL_BLINK_MS = 250;       // a nearly empty battery blinks at 2 Hz
constexpr uint8_t  UNKNOWN_LEDS = 3;              // "no reading" is this many purple LEDs

enum class Tint : uint8_t { Off, Green, Yellow, Red, Purple, White, Blue, Cyan };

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

    // A link check arrived from the controller with its battery (deciVolts 0 or level 0 = no reading) and its state.
    void setController(uint32_t now, unsigned deciVolts, unsigned level, GateState state = GateState::Unknown) {
        heardAt_ = now;
        heard_ = true;
        ctrlMv_ = (int)deciVolts * 100;
        ctrlLevel_ = (deciVolts == 0 || level > 4) ? BatteryLevel::Unknown : (BatteryLevel)level;
        ctrlState_ = state;
    }

    bool checking(uint32_t now) const { return checking_ && (int32_t)(now - checkUntil_) < 0; }

    View frame(uint32_t now) const {
        View v;
        bool check = checking(now);
        bool known = heard_ && (uint32_t)(now - heardAt_) < CONTROLLER_STALE_MS;
        if (known && ctrlState_ == GateState::Running) return v;       // a start is under way
        v.ring[STATUS_RING] = role(known);
        v.ring[READY_RING] = ready(now, known);
        v.ring[OWN_RING] = battery(now, ownLevel_, ownMv_);
        if (known || check) v.ring[CONTROLLER_RING] = battery(now, known ? ctrlLevel_ : BatteryLevel::Unknown, ctrlMv_);
        return v;
    }

private:
    static RingView mark(Tint tint) {
        RingView r;
        if (tint != Tint::Off) { r.tint = tint; r.leds = STATUS_LEDS; }
        return r;
    }

    RingView role(bool heard) const {
        Tint tint = Tint::Off;
        if (heard) {
            switch (ctrlState_) {
                case GateState::Alone:    tint = Tint::Yellow; break;
                case GateState::NoMaster: tint = Tint::Green; break;
                case GateState::Master:   tint = Tint::White; break;
                case GateState::Slave:    tint = Tint::Blue; break;
                default: break;
            }
        }
        return mark(tint);
    }

    RingView ready(uint32_t now, bool heard) const {
        bool blinkOn = ((now / STATUS_BLINK_MS) % 2) == 0;
        if (!heard) return mark(blinkOn ? Tint::Purple : Tint::Off);
        switch (ctrlState_) {
            case GateState::Waiting:    return mark(Tint::Purple);
            case GateState::Alone:
            case GateState::Master:
            case GateState::Slave:      return mark(Tint::Cyan);
            case GateState::AudioFault: return mark(blinkOn ? Tint::Red : Tint::Off);
            default:                    return mark(Tint::Off);       // no master yet, or a controller that does not say
        }
    }

    RingView battery(uint32_t now, BatteryLevel level, int mv) const {
        if (level == BatteryLevel::Unknown) return mark(Tint::Purple);
        if (level == BatteryLevel::Critical && ((now / CRITICAL_BLINK_MS) % 2) != 0) return RingView();
        RingView r = mark(tintFor(level));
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
    GateState ctrlState_ = GateState::Unknown;
};

}  // namespace gate
