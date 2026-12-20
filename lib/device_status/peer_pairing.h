#pragma once
#include <Arduino.h>
#include <Preferences.h>

// Remembers the MAC address of the one device this unit sends to (a gate
// controller's light indicator). The address comes with the install (the website
// writes it next to the program, see installed_peer.h), or is typed in the serial
// monitor. Either way it is kept through power cycles:
//
//   pair AA:BB:CC:DD:EE:FF    save the address
//   unpair                    forget it
//   peer                      show it

class PeerPairing {
public:
    // `peerName` is only used in messages, for example "light indicator".
    void begin(const char *peerName);

    bool paired() const { return paired_; }
    const uint8_t *mac() const { return mac_; }

    // Reads typed commands without blocking. Returns true when the address changed.
    bool pollConsole();

    // The same as the commands, for the update page (lib/board_update): save `mac` (paired = true) or forget the address
    // (paired = false, `mac` is not read). False = the flash did not take it.
    bool set(const uint8_t mac[6], bool paired);

private:
    void show() const;
    void takeInstalled();
    void handleLine(char *line);
    bool store(const uint8_t mac[6], bool paired);

    Preferences prefs_;
    const char *name_ = "peer";
    uint8_t  mac_[6] = {};
    bool     paired_ = false;
    bool     changed_ = false;
    char     line_[64] = {};
    uint8_t  length_ = 0;
};
