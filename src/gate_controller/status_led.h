#pragma once
#include <Arduino.h>
#include <battery_level.h>
#include <indicator_leds.h>

// Three WS2818 LEDs. README.md has the color table.

enum class GateState : uint8_t {
    AudioFault,       // starts disabled
    RunningAsMaster,  // this gate's pedal started the run
    RunningAsSlave,   // following the other gate's start
    Ready,            // idle, other gate answering
    ReadyAlone,       // idle, other gate not heard
    Waiting,          // just powered up, nothing heard yet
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
