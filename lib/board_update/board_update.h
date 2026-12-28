#pragma once
// Local update of a board over the air, from a laptop or a phone on the same hotspot as the board.
//
// How it works (README, "Update a board without a cable"):
//   * The website wrote this board's name and the hotspot's name and password into its "net" area while the first
//     program was put on it by USB (lib/board_update/board_net.h).
//   * Every time the board is switched on it looks for that hotspot for about two seconds. If the hotspot is there, the
//     board joins it, stays paused and serves its own web page at http://<name>.local (and at its IP address, which the
//     hotspot lists next to the name). If it is not there, the board starts its normal work as always.
//   * The page shows what the board is (kind, address, program, battery, hotspot) and takes one thing: the update file
//     that the website's Update page made, a program with the settings that go with it (board_bundle.h). The page changes
//     nothing by itself: every setting arrives in that file, and the board checks all of it before it writes anything.
//   * When the page is closed with "Finish" (or after 10 minutes without a request, or when the pedal / the button is
//     pressed) the board restarts into its normal work and does not look for the hotspot once more.
//   * A new program is written to the program slot that is not running. The board switches to it only when the whole
//     program arrived and was checked (kind of board, chip, size, the website's SHA-256). The new program must run for a
//     few seconds before it is kept; if it crashes first, the bootloader goes back to the old one.
//
// A board without a "net" record never looks for a hotspot and never pauses for it.

#include <Arduino.h>
#include <stdint.h>

namespace boardupdate {

// What update mode is doing: shown on the board itself (digits, rings, a beep), because a board in a case may have no
// other way to say it.
enum Phase : uint8_t {
    Searching,    // looking for the hotspot
    Joined,       // on the hotspot, the page is open for business
    Receiving,    // a program is arriving (percent is how far)
    Done,         // the program is in place, the board restarts
    Failed        // the program was refused or did not arrive
};

// What this board adds: the settings an update file may carry (a function pointer that is nullptr means this board has no
// such setting, and a file that carries it is refused) and the board itself.
struct Hooks {
    // The partner this board sends to (a gate controller: its light indicator; a checkpoint: its display).
    const char *partnerLabel;                                   // "detbmx-light", "detbmx-display"
    const char *partnerKind;                                    // its kind: "light", "display"
    bool (*partnerGet)(uint8_t mac[6]);                         // false = none saved
    bool (*partnerSet)(const uint8_t mac[6], bool on);          // on = false: forget it. False = not saved
    // The gate controller's random wait before "go".
    bool (*waitGet)(uint32_t &minMs, uint32_t &maxMs);
    bool (*waitSet)(uint32_t minMs, uint32_t maxMs);            // checked here against gate_wait.h's limits
    // The checkpoint's trigger settings: board range in cm and the trigger share in percent.
    bool (*rangeGet)(unsigned &minCm, unsigned &maxCm, unsigned &pct);
    bool (*rangeSet)(unsigned minCm, unsigned maxCm, unsigned pct);   // false = refused (out of range)
    // The board itself.
    int  (*batteryMv)();                // pack voltage in mV, 0 or less = no reading (USB power)
    bool (*batteryLow)();               // true = too low to risk writing a program
    bool (*leaveRequested)();           // true = somebody pressed the pedal or the button: leave update mode now
    void (*show)(Phase phase, int percent);   // called when the phase changes and every second or so while receiving
    void (*tick)();                     // called many times a second while update mode runs
};

// Call it early in setup(), after the pins are in their safe state (the gate controller's magnet held) and before the
// radio is started. Returns at once when there is nothing to do; otherwise it runs update mode and restarts the board.
void begin(const Hooks &hooks);

// Call it in loop(). A program that was just installed over the air is kept once it has run for a few seconds.
void confirm();

// For the serial log: "DETBMX-FW:gate:2026.12.19-168ec18".
const char *marker();

// Writing a settings record into one of the 4 KB areas (what the hooks of the programs need): the area is erased, then
// the record is written at its start. False = no such area, or the flash refused.
bool writeArea(const char *partitionName, int subtype, const uint8_t *data, size_t length);

}  // namespace boardupdate
