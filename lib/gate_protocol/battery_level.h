#pragma once
// Battery level from a voltage, without hardware. Used by BatteryMonitor.

#include <stdint.h>

enum class BatteryLevel : uint8_t { Unknown, Critical, Low, Medium, Good };

struct BatteryThresholds {
    float goodV;          // Good at or above
    float mediumV;        // Medium at or above
    float lowV;           // Low at or above, Critical below
    float hysteresisV;    // extra volts needed to climb back up a level
    float presentV;       // below this there is no battery reading
};

inline BatteryLevel classifyBattery(float volts, const BatteryThresholds &t) {
    if (volts < t.presentV) return BatteryLevel::Unknown;
    if (volts >= t.goodV)   return BatteryLevel::Good;
    if (volts >= t.mediumV) return BatteryLevel::Medium;
    if (volts >= t.lowV)    return BatteryLevel::Low;
    return BatteryLevel::Critical;
}

// Drops at once, but needs a margin to climb, so the color does not flicker.
inline BatteryLevel nextBatteryLevel(BatteryLevel current, float volts, const BatteryThresholds &t) {
    BatteryLevel plain = classifyBattery(volts, t);
    if (current == BatteryLevel::Unknown || plain < current) return plain;
    BatteryLevel withMargin = classifyBattery(volts - t.hysteresisV, t);
    return withMargin > current ? withMargin : current;
}
