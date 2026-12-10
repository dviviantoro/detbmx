#pragma once
#include <Arduino.h>
#include <battery_level.h>

// This light's own battery, read through the ESP8266's analog input.

void batteryBegin();
void batteryUpdate(uint32_t now);     // samples a few times a second; call from loop()
BatteryLevel batteryLevel();
float batteryVolts();
