#pragma once
// Auto sleep: a board that has seen nothing happen for the time chosen on the website switches itself off, to save
// the battery. This file is the part without hardware (the flash record and the clock), so the programs and the host
// tests share it. deep_sleep.h does what needs the chip.
//
// The website writes the choice into a 4 KB flash area called "idle" while it installs a board (docs/assets/idle.js
// builds the same bytes). Every board of both sets has that area, at the same place (partitions_*.csv):
//
//   "DBMI", version 1, minutes (2 bytes, low byte first), check byte (0xA5 XOR every byte from the version up to there)
//
// 0 minutes = never sleep. No record at all (a program put on the board another way) = the program's own default,
// which is "never" in every program here: a board is only switched off by what was chosen when it was installed.

#include <stddef.h>
#include <stdint.h>

namespace idle {

constexpr const char *PARTITION_NAME    = "idle";
constexpr int          PARTITION_SUBTYPE = 0x41;       // custom data partition ("peer" is 0x40)
constexpr long         FLASH_OFFSET     = 0x311000;
constexpr size_t       RECORD_LENGTH    = 8;
constexpr uint16_t     MAX_MINUTES      = 1440;        // a day: more than that is not an idle time, it is a mistake
constexpr uint32_t     MS_PER_MINUTE    = 60000UL;

// Below this the battery pin shows no battery (USB power, or no divider fitted): a board that cannot tell battery from
// a cable never sleeps, because it would also drop the USB connection of somebody who is working on it.
constexpr unsigned BATTERY_MIN_MV = 5000;

inline bool onBattery(unsigned packMilliVolts) { return packMilliVolts >= BATTERY_MIN_MV; }

inline uint8_t recordCheck(const uint8_t *record, int end) {
    uint8_t x = 0xA5;
    for (int i = 4; i < end; i++) x ^= record[i];
    return x;
}

// What the website writes, for the tests. `out` is RECORD_LENGTH bytes.
inline void makeRecord(uint16_t minutes, uint8_t *out) {
    out[0] = 'D'; out[1] = 'B'; out[2] = 'M'; out[3] = 'I';
    out[4] = 1;
    out[5] = (uint8_t)(minutes & 0xFF);
    out[6] = (uint8_t)(minutes >> 8);
    out[7] = recordCheck(out, 7);
}

// False = no usable record: erased flash, something else, a damaged record, or more minutes than MAX_MINUTES.
// `bytes` must hold at least RECORD_LENGTH bytes.
inline bool readRecord(const uint8_t *bytes, uint16_t &minutes) {
    if (bytes[0] != 'D' || bytes[1] != 'B' || bytes[2] != 'M' || bytes[3] != 'I' || bytes[4] != 1) return false;
    if (bytes[7] != recordCheck(bytes, 7)) return false;
    const uint16_t value = (uint16_t)(bytes[5] | (bytes[6] << 8));
    if (value > MAX_MINUTES) return false;
    minutes = value;
    return true;
}

// How long it has been quiet. Every program has one, and tells it when something happens: a crossing, a press of a
// button, a start. What does NOT count is what goes on by itself all the time (the checkpoints' heartbeat every second,
// the controller's link check to its light): a board that counted those would never sleep.
// The clock is millis(), which wraps around after 49 days: only differences are used.
class Timer {
public:
    // `minutes` 0 = never
    void begin(uint32_t now, uint16_t minutes) {
        limitMs_ = (uint32_t)minutes * MS_PER_MINUTE;
        lastMs_ = now;
    }

    // Something happened at `now`. A time older than the last one (an event handled late) changes nothing.
    void activity(uint32_t now) {
        if ((int32_t)(now - lastMs_) > 0) lastMs_ = now;
    }

    bool     enabled() const { return limitMs_ != 0; }
    uint16_t minutes() const { return (uint16_t)(limitMs_ / MS_PER_MINUTE); }
    uint32_t quietMs(uint32_t now) const { return now - lastMs_; }

    // True when it has been quiet for the whole time. It stays true until something happens.
    bool due(uint32_t now) const { return limitMs_ != 0 && quietMs(now) >= limitMs_; }

private:
    uint32_t limitMs_ = 0;
    uint32_t lastMs_ = 0;
};

}  // namespace idle
