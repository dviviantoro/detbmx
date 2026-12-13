#pragma once
#include <Arduino.h>
#include <battery_level.h>
#include <gate_protocol.h>
#include <indicator_leds.h>

// Three WS2818 LEDs. README.md has the color table.

// Colors of LED 3: AudioFault blinking red, Master white, Slave blue, NoMaster green, Alone yellow, Waiting purple.
using gate::GateState;

struct Status {
    BatteryLevel battery;     // LED 1
    LinkState    light;       // LED 2
    GateState    gate;        // LED 3
};

void statusLedBegin();

// Shows red, green, then blue on all three. Blocking, for boot only.
void statusLedSelfTest();

// Call from loop(). The LEDs are only rewritten when a color changes.
void statusLedUpdate(const Status &status, uint32_t now);
