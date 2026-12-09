#pragma once
#include <Arduino.h>

// The four-ring start light. Call lightBarUpdate() from loop(); nothing here
// blocks except lightBarSelfTest().

void lightBarBegin();

// Lights each ring in turn, then clears. Blocking, for boot only.
void lightBarSelfTest();

// Starts the red -> yellow -> yellow -> green sequence. Restarts it if running.
void lightBarStart(uint32_t now);

void lightBarUpdate(uint32_t now);
