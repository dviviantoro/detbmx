#pragma once
#include "Arduino.h"
struct VL53L0X {
  enum vcselPeriodType { VcselPeriodPreRange, VcselPeriodFinalRange };
  uint8_t last_status = 0;
  void setTimeout(uint16_t) {}
  bool init() { return true; }
  void setSignalRateLimit(float) {}
  void setVcselPulsePeriod(vcselPeriodType, uint8_t) {}
  void setMeasurementTimingBudget(uint32_t) {}
  void startContinuous() {}
  uint16_t readRangeContinuousMillimeters();   // takes 33 ms, like the real one
  bool timeoutOccurred() { return false; }
};
