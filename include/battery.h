#pragma once
#include <Arduino.h>

// Battery monitoring for a 1-cell Li-ion / LiPo through a resistor divider on an ADC pin.
//
//   Battery + ----[ R1 ]----+----[ R2 ]---- GND        ADC pin is connected to the middle.
//                           |
//                      ADC pin                         Ratio = (R1 + R2) / R2  (100k + 100k -> 2.0)
//
// The divider keeps the ADC voltage below about 2.1 V when the cell is full (4.2 V).
// On an ESP32 use an ADC1 pin (GPIO 32-39) because ADC2 does not work while Wi-Fi/ESP-NOW is on.

// Voltage (mV) -> percent, typical 1S Li-ion discharge curve, linear between points.
inline uint8_t batteryPercentFromMv(uint16_t mv) {
  static const uint16_t V[] = {3300, 3600, 3700, 3750, 3800, 3850, 3900, 4000, 4100, 4200};
  static const uint8_t  P[] = {   0,    5,   12,   25,   40,   55,   63,   80,   90,  100};
  const int n = sizeof(V) / sizeof(V[0]);
  if (mv <= V[0]) return 0;
  if (mv >= V[n - 1]) return 100;
  for (int i = 1; i < n; i++) {
    if (mv <= V[i]) {
      return P[i - 1] + (uint32_t)(mv - V[i - 1]) * (P[i] - P[i - 1]) / (V[i] - V[i - 1]);
    }
  }
  return 100;
}

// Average of 16 calibrated readings, scaled back up by the divider ratio. Returns battery mV.
inline uint16_t readBatteryMv(uint8_t pin, float dividerRatio) {
  uint32_t sum = 0;
  for (int i = 0; i < 16; i++) sum += analogReadMilliVolts(pin);
  return (uint16_t)((sum / 16.0f) * dividerRatio);
}
