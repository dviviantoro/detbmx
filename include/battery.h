#pragma once
#include <Arduino.h>

// Battery monitoring for the 3-cell lithium-ion pack (12.6 V full) every device runs from, through a resistor
// divider on an ADC pin.
//
//   Battery + ----[ R1 100k ]----+----[ R2 18k ]---- GND        ADC pin is connected to the middle,
//                                |                              with 100 nF across R2.
//                           ADC pin                             Ratio = (R1 + R2) / R2 = 6.5556
//
// The pin sees 1.92 V when the pack is full (12.6 V). Never use 100k + 100k with this pack: that puts 6.3 V on the pin.
// On the ESP32-C3 use an ADC1 pin (GPIO 0-4): the display has it on GPIO1, the checkpoint on GPIO0.

constexpr uint8_t BATTERY_CELLS = 3;

// Pack voltage (mV) -> percent: the typical discharge curve of one Li-ion cell, linear between points, applied to the
// average cell (pack voltage / BATTERY_CELLS).
inline uint8_t batteryPercentFromMv(uint16_t packMv) {
  const uint16_t mv = packMv / BATTERY_CELLS;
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
