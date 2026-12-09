#pragma once
#include <Arduino.h>
#include "battery_level.h"

// Battery voltage on an ADC1 pin through a resistor divider.

struct BatteryConfig {
    uint8_t           pin;
    float             dividerRatio;   // (Rtop + Rbottom) / Rbottom
    float             calibration;    // multimeter volts / volts the firmware reports
    BatteryThresholds limits;
};

class BatteryMonitor {
public:
    void begin(const BatteryConfig &config);
    void update(uint32_t now);     // samples a few times a second; call from loop()
    BatteryLevel level() const { return level_; }
    float volts() const { return volts_; }

private:
    float readVolts() const;

    BatteryConfig cfg_{};
    float         volts_ = 0.0f;
    BatteryLevel  level_ = BatteryLevel::Unknown;
    uint32_t      lastSampleMs_ = 0;
};
