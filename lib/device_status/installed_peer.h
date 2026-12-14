#pragma once
// The address the website writes into a gate controller together with its program, in the "peer" area of the flash
// (partitions_gate.csv; docs/assets/peer.js builds the same bytes: buildLightImage). No hardware in here.
//
//   "DBMG", version 1, 6 address bytes, check byte (0xA5 XOR every byte from the version up to there)

#include <stddef.h>
#include <stdint.h>
#include <string.h>
#include "mac_address.h"

#define INSTALLED_PEER_PARTITION "peer"
constexpr int    INSTALLED_PEER_SUBTYPE = 0x40;       // custom data partition
constexpr long   INSTALLED_PEER_OFFSET  = 0x150000;
constexpr size_t INSTALLED_PEER_LENGTH  = 12;

// False = no address there: erased flash, something else, or a damaged record.
inline bool readInstalledPeer(const uint8_t *bytes, uint8_t mac[6]) {
    if (memcmp(bytes, "DBMG", 4) != 0 || bytes[4] != 1) return false;
    uint8_t check = 0xA5;
    for (int i = 4; i < 11; i++) check ^= bytes[i];
    if (bytes[11] != check) return false;
    if ((bytes[5] & 0x01) || macIsZero(bytes + 5)) return false;   // broadcast or group, or empty: not a device
    memcpy(mac, bytes + 5, 6);
    return true;
}
