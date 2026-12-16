#pragma once
#include "Arduino.h"
struct VL53L0X {
  enum vcselPeriodType { VcselPeriodPreRange, VcselPeriodFinalRange };
  enum regAddr { RESULT_INTERRUPT_STATUS = 0x13, RESULT_RANGE_STATUS = 0x14 };
  uint8_t last_status = 0;
  void setTimeout(uint16_t) {}
  bool init();                                  // fails while the sensor is silent
  void setSignalRateLimit(float) {}
  void setVcselPulsePeriod(vcselPeriodType, uint8_t) {}
  void setMeasurementTimingBudget(uint32_t) {}
  void startContinuous() {}
  void stopContinuous();                        // a test can see that the sensor was told to stop
  uint16_t readRangeContinuousMillimeters();   // waits for the next reading, one every 33 ms, like the real one
  uint8_t readReg(uint8_t reg);                // "a reading is ready" (bits 0..2), and the range status (bits 3..6, 11 = good)
  bool timeoutOccurred();
};
