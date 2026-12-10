#include "battery.h"
#include "config.h"

namespace {
constexpr uint32_t SAMPLE_MS = 250;
constexpr float    SMOOTHING = 0.1f;      // weight of each new sample, about 2.5 s time constant

const BatteryThresholds LIMITS = {BAT_GOOD_V, BAT_MEDIUM_V, BAT_LOW_V, BAT_HYSTERESIS_V, BAT_PRESENT_V};

float        volts = 0.0f;
BatteryLevel level = BatteryLevel::Unknown;
uint32_t     lastSampleMs = 0;

// A reading of 0 or 1023 is a floating or saturated pin, not a battery: say "no reading" for it.
bool read(float &out) {
#if BAT_SENSE
    long sum = 0;
    for (int i = 0; i < 8; i++) sum += analogRead(A0);
    int raw = (int)(sum / 8);
    if (raw <= 1 || raw >= 1022) return false;
    out = raw / 1023.0f * (BAT_ADC_FULL_MV / 1000.0f) * BAT_DIVIDER_RATIO * BAT_CALIBRATION;
    return true;
#else
    (void)out;
    return false;
#endif
}
}  // namespace

void batteryBegin() {
    float v = 0.0f;
    volts = read(v) ? v : 0.0f;
    level = nextBatteryLevel(BatteryLevel::Unknown, volts, LIMITS);
}

void batteryUpdate(uint32_t now) {
    if (now - lastSampleMs < SAMPLE_MS) return;
    lastSampleMs = now;
    float v = 0.0f;
    if (!read(v)) { volts = 0.0f; level = BatteryLevel::Unknown; return; }
    volts = volts < BAT_PRESENT_V ? v : volts + SMOOTHING * (v - volts);
    level = nextBatteryLevel(level, volts, LIMITS);
}

BatteryLevel batteryLevel() { return level; }
float batteryVolts() { return volts; }
