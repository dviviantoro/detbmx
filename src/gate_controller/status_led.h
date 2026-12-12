#pragma once
#include <Arduino.h>
#include <battery_level.h>
#include <indicator_leds.h>

// Three WS2818 LEDs. README.md has the color table.

enum class GateState : uint8_t {
    AudioFault,   // blinking red: starts disabled
    Master,       // white: the master (or a run from this gate's own pedal)
    Slave,        // blue: follows the master
    NoMaster,     // green: another controller is connected, nobody is master yet
    Alone,        // yellow: no other controller heard
    Waiting,      // purple: just powered up, nothing heard yet
};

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
