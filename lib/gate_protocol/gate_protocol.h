#pragma once
// Messages of the gate controller and the light indicator.
// Plain C++ with no Arduino dependency, so the firmware and the host tests share it.
//
// ESP-NOW, controller -> its paired light indicator:
//   "bmx_light,1,"                    go: run the ring sequence
//   "bmx_light,0,<dV>,<level>,<state>,"
//                                     link check, about once a second and at once when <state> changes. It carries the
//                                     controller's battery: <dV> is the voltage in tenths of a volt (0 = no reading),
//                                     <level> is 0 unknown, 1 critical, 2 low, 3 medium, 4 good. <state> is what the
//                                     controller is doing (GateState below), which the light shows on its two top rings. The
//                                     shorter "bmx_light,0,<dV>,<level>," and "bmx_light,0," say nothing about it.
//   "bmx_light,2,"                    show the batteries on the rings now (both volume buttons held on the controller)
//
// RS-485, between the gate controllers (gate_role.h): who is master, and the steps of the master's run.
// gate_run.h is what a controller does with them.

#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

namespace gate {

constexpr uint8_t  ESPNOW_CHANNEL = 1;        // both ends must be on the same WiFi channel
constexpr uint32_t RS485_BAUD     = 115200;
constexpr size_t   MAX_MESSAGE    = 48;       // including the terminating NUL

// The random wait between "ready" and "go": the defaults of RunTiming. src/gate_controller/config.h sets them for the
// real controller (GATE_WAIT_MIN_MS / GATE_WAIT_MAX_MS).
constexpr uint32_t RANDOM_DELAY_MIN_MS = 1200;
constexpr uint32_t RANDOM_DELAY_MAX_MS = 2700;

namespace detail {
// Reads digits followed by a comma. Rejects signs, overflow and missing commas.
inline bool takeNumber(const char *&p, unsigned long maxValue, unsigned long &value) {
    if (*p < '0' || *p > '9') return false;
    char *end = nullptr;
    value = strtoul(p, &end, 10);
    if (*end != ',' || value > maxValue) return false;
    p = end + 1;
    return true;
}
// Reads a controller id: exactly 8 hex digits.
inline bool takeId(const char *&p, uint32_t &id) {
    uint32_t value = 0;
    for (int i = 0; i < 8; i++, p++) {
        char c = *p;
        uint32_t digit;
        if (c >= '0' && c <= '9') digit = c - '0';
        else if (c >= 'a' && c <= 'f') digit = c - 'a' + 10;
        else if (c >= 'A' && c <= 'F') digit = c - 'A' + 10;
        else return false;
        value = (value << 4) | digit;
    }
    id = value;
    return true;
}
}  // namespace detail

// --- controller -> light -------------------------------------------------------

inline int formatLightGo(char *out, size_t cap)   { return snprintf(out, cap, "bmx_light,1,"); }
inline int formatLightPing(char *out, size_t cap) { return snprintf(out, cap, "bmx_light,0,"); }

// True if `data` is a "go" packet. `data` need not be NUL-terminated.
inline bool isLightGo(const uint8_t *data, size_t len) {
    char expected[MAX_MESSAGE];
    int n = formatLightGo(expected, sizeof(expected));
    return len >= (size_t)n && memcmp(data, expected, n) == 0;
}

// What a gate controller is doing. Every link check tells its light, which shows it on its two top rings. The numbers
// are sent over the radio.
enum class GateState : uint8_t {
    Unknown = 0,      // not said
    Waiting = 1,      // just powered up, nothing heard yet
    Alone = 2,        // no other controller heard
    NoMaster = 3,     // another controller is connected, nobody is master yet
    Master = 4,       // the master, or a run from this gate's own pedal
    Slave = 5,        // follows the master
    AudioFault = 6,   // starts are disabled
    Running = 7,      // a start is under way: the light keeps every ring dark
};

// What the light indicator makes of a packet from its controller. `data` need not be NUL-terminated.
enum class LightKind : uint8_t { Invalid, Go, Ping, Check };

struct LightMessage {
    LightKind kind = LightKind::Invalid;
    uint16_t  deciVolts = 0;     // Ping only: the controller's battery in 0.1 V, 0 = no reading
    uint8_t   level = 0;         // Ping only: 0 unknown .. 4 good, the controller's own verdict
    GateState state = GateState::Unknown;     // Ping only
};

inline int formatLightStatus(char *out, size_t cap, unsigned deciVolts, unsigned level, GateState state = GateState::Unknown) {
    if (deciVolts > 999) deciVolts = 999;
    if (level > 4) level = 0;
    if (state == GateState::Unknown) return snprintf(out, cap, "bmx_light,0,%u,%u,", deciVolts, level);
    return snprintf(out, cap, "bmx_light,0,%u,%u,%u,", deciVolts, level, (unsigned)state);
}
inline int formatLightCheck(char *out, size_t cap) { return snprintf(out, cap, "bmx_light,2,"); }

inline bool parseLight(const uint8_t *data, size_t len, LightMessage &out) {
    char text[MAX_MESSAGE] = {};
    if (len == 0 || len >= sizeof(text)) return false;
    memcpy(text, data, len);
    text[len] = '\0';                       // a packet may carry its own NUL: stop at the first one
    if (strncmp(text, "bmx_light,", 10) != 0 || text[10] == '\0' || text[11] != ',') return false;
    const char *p = text + 12;
    LightMessage m;
    switch (text[10]) {
        case '1': m.kind = LightKind::Go; break;
        case '2': m.kind = LightKind::Check; break;
        case '0': {
            m.kind = LightKind::Ping;
            if (*p != '\0') {                // the battery fields, when there are any, then the state
                unsigned long v = 0, l = 0, s = 0;
                if (!detail::takeNumber(p, 999, v) || !detail::takeNumber(p, 4, l)) return false;
                if (*p != '\0' && !detail::takeNumber(p, (unsigned long)GateState::Running, s)) return false;
                if (*p != '\0') return false;
                m.deciVolts = (uint16_t)v;
                m.level = (uint8_t)l;
                m.state = (GateState)s;
            }
            break;
        }
        default: return false;
    }
    out = m;
    return true;
}

}  // namespace gate
