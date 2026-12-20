#pragma once
// The random wait between the "ready" voice and "go", as the website sets it. The website writes the shortest and the
// longest wait into a 4 KB flash area called "wait" while it installs a gate controller (docs/assets/gate-wait.js
// builds the same bytes; partitions_gate.csv puts the area there). No hardware in here, so the host tests share it.
//
//   "DBMW", version 1, shortest (2 bytes, ms, low byte first), longest (2 bytes), check byte
//   (0xA5 XOR every byte from the version up to there)
//
// No record (a program put on the board another way, or a damaged one) = the defaults of config.h.

#include <stddef.h>
#include <stdint.h>

namespace gate {
namespace wait {

constexpr const char *PARTITION_NAME    = "wait";
constexpr int          PARTITION_SUBTYPE = 0x42;       // custom data partition ("peer" is 0x40, "idle" 0x41)
constexpr long         FLASH_OFFSET     = 0x312000;
constexpr size_t       RECORD_LENGTH    = 10;

// What the page offers and the firmware accepts. The longest wait has to leave room for the "ready" voice (about 5.5 s)
// inside the 15 s a slave waits for "go", so it cannot go much above 8 s.
constexpr uint16_t MIN_ALLOWED_MS = 500;
constexpr uint16_t MAX_ALLOWED_MS = 8000;

inline uint8_t recordCheck(const uint8_t *record, int end) {
    uint8_t x = 0xA5;
    for (int i = 4; i < end; i++) x ^= record[i];
    return x;
}

// What the website writes, for the tests. `out` is RECORD_LENGTH bytes.
inline void makeRecord(uint16_t minMs, uint16_t maxMs, uint8_t *out) {
    out[0] = 'D'; out[1] = 'B'; out[2] = 'M'; out[3] = 'W';
    out[4] = 1;
    out[5] = (uint8_t)(minMs & 0xFF);
    out[6] = (uint8_t)(minMs >> 8);
    out[7] = (uint8_t)(maxMs & 0xFF);
    out[8] = (uint8_t)(maxMs >> 8);
    out[9] = recordCheck(out, 9);
}

// False = no usable record: erased flash, something else, a damaged record, a time outside the allowed range, or a
// shortest wait above the longest. `bytes` must hold at least RECORD_LENGTH bytes.
inline bool readRecord(const uint8_t *bytes, uint32_t &minMs, uint32_t &maxMs) {
    if (bytes[0] != 'D' || bytes[1] != 'B' || bytes[2] != 'M' || bytes[3] != 'W' || bytes[4] != 1) return false;
    if (bytes[9] != recordCheck(bytes, 9)) return false;
    const uint16_t lo = (uint16_t)(bytes[5] | (bytes[6] << 8));
    const uint16_t hi = (uint16_t)(bytes[7] | (bytes[8] << 8));
    if (lo < MIN_ALLOWED_MS || hi > MAX_ALLOWED_MS || lo > hi) return false;
    minMs = lo;
    maxMs = hi;
    return true;
}

}  // namespace wait
}  // namespace gate
