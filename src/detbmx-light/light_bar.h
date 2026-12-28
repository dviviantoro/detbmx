#pragma once
#include <Arduino.h>
#include <light_view.h>

// The four-ring start light. Call lightBarUpdate() from loop(); nothing here
// blocks except lightBarSelfTest().

void lightBarBegin();

// Lights each ring in turn, from the top down like the start light, then clears. Blocking, for boot only.
void lightBarSelfTest();

// Starts the red -> yellow -> yellow -> green sequence, from the top ring down. Restarts it if running.
void lightBarStart(uint32_t now);

void lightBarUpdate(uint32_t now);

// True while the start sequence owns the rings (it runs, then holds LIGHT_HOLD_MS after green).
bool lightBarBusy();

// Every ring dark, at once. Whatever was running is dropped.
void lightBarOff();

// Draws the battery gauges and the controller's mark, at PANEL_BRIGHTNESS, or as bright as the start light when `full`
// (a battery check). Only touches the LEDs when the picture or the brightness changes.
void lightBarShow(const gate::View &view, bool full);

// Update mode (lib/board_update): what the rings say while the board is paused for updating. `phase` is a
// boardupdate::Phase as a number (0 searching, 1 on the hotspot, 2 receiving, 3 done, 4 failed); `percent` how much of
// a program has arrived. Searching: the bottom ring, blue. On the hotspot: the bottom ring, cyan. Receiving: the rings
// fill from the bottom, blue. Done: all green. Failed: all red.
void lightBarUpdateMode(uint8_t phase, int percent);
