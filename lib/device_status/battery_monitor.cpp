#include "battery_monitor.h"

namespace {
constexpr uint32_t SAMPLE_MS = 250;
constexpr float    SMOOTHING = 0.1f;   // weight of each new sample, ~2.5 s time constant
}

float BatteryMonitor::readVolts() const {
    uint32_t sum = 0;
    for (int i = 0; i < 8; i++) sum += analogReadMilliVolts(cfg_.pin);
    return (sum / 8) / 1000.0f * cfg_.dividerRatio * cfg_.calibration;
}

void BatteryMonitor::begin(const BatteryConfig &config) {
    cfg_ = config;
    analogReadMilliVolts(cfg_.pin);   // the first read makes the pin an analog input; only then can its attenuation be set
    analogSetPinAttenuation(cfg_.pin, ADC_11db);
    volts_ = readVolts();
    level_ = nextBatteryLevel(BatteryLevel::Unknown, volts_, cfg_.limits);
}

void BatteryMonitor::update(uint32_t now) {
    if (now - lastSampleMs_ < SAMPLE_MS) return;
    lastSampleMs_ = now;
    volts_ += SMOOTHING * (readVolts() - volts_);
    level_ = nextBatteryLevel(level_, volts_, cfg_.limits);
}
