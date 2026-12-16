#pragma once
// What auto sleep needs from the chip (idle_sleep.h is the part that does not): reading the website's choice from flash,
// and going into deep sleep with nothing to wake it.
//
// Deep sleep of the ESP32-C3 is as low as the chip goes (about 5 uA for the chip itself). The program stops, the RAM is
// lost and the radio is off. Nothing here sets a wake-up source, so only the power switch (or the RESET button of the
// module) starts the board again, and it starts from the beginning, like any power-up. ESP-NOW and the RS-485 cable
// cannot wake the chip anyway. The USB connection goes while it sleeps.

#include <Arduino.h>
#include <driver/gpio.h>
#include <esp_partition.h>
#include <esp_sleep.h>
#include "idle_sleep.h"

// An output pin that must stay at `level` all through the sleep (the magnet's switch, the display's clock line ...).
// A pin that is left alone floats while the chip sleeps, and whatever it drives may do anything.
struct HeldPin {
  uint8_t pin;
  uint8_t level;
};

// The minutes the website wrote while it installed this board, or `fallback` when there is no record.
inline uint16_t idleMinutesInstalled(uint16_t fallback) {
  const esp_partition_t *part = esp_partition_find_first(
      ESP_PARTITION_TYPE_DATA, (esp_partition_subtype_t)idle::PARTITION_SUBTYPE, idle::PARTITION_NAME);
  uint8_t bytes[idle::RECORD_LENGTH];
  uint16_t minutes = 0;
  if (!part || esp_partition_read(part, 0, bytes, sizeof(bytes)) != ESP_OK || !idle::readRecord(bytes, minutes)) return fallback;
  return minutes;
}

// Call it in setup(), after each of these pins has been given the level it should have now: it lets go of the pins that
// the last deep sleep held. Without it a board that was reset (not powered off) would sit with those pins frozen.
// It does nothing on an ordinary power-up.
inline void idleReleasePins(const uint8_t *pins, size_t count) {
  for (size_t i = 0; i < count; i++) gpio_hold_dis((gpio_num_t)pins[i]);
  gpio_deep_sleep_hold_dis();
}

// Deep sleep with no wake-up source. Each of `pins` is driven to its level and frozen there for the whole sleep.
[[noreturn]] inline void idleDeepSleep(const HeldPin *pins, size_t count) {
  for (size_t i = 0; i < count; i++) {
    pinMode(pins[i].pin, OUTPUT);
    digitalWrite(pins[i].pin, pins[i].level);
    gpio_hold_en((gpio_num_t)pins[i].pin);
  }
  gpio_deep_sleep_hold_en();
  esp_sleep_disable_wakeup_source(ESP_SLEEP_WAKEUP_ALL);
  esp_deep_sleep_start();
}
