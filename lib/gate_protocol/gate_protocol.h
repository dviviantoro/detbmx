#pragma once
// Messages of the gate controller and the light indicator.
// Plain C++ with no Arduino dependency, so the firmware and the host tests share it.
//
// ESP-NOW, controller -> its paired light indicator:
//   "bmx_light,1,"                    go: run the ring sequence
//   "bmx_light,0,<dV>,<level>,"       link check, about once a second. It carries the controller's battery: <dV> is the
//                                     voltage in tenths of a volt (0 = no reading), <level> is 0 unknown, 1 critical,
//                                     2 low, 3 medium, 4 good. The shorter "bmx_light,0," is a plain link check.
//   "bmx_light,2,"                    show the batteries on the rings now (both volume buttons held on the controller)
//
// RS-485, between the two gate controllers. <id> is the sender, 8 hex digits:
//   "bmx,<id>,P,"                     presence, about once a second
//   "bmx,<id>,S,<delay ms>,<nonce>,"  start a run with this random delay
//   "bmx,<id>,A,<nonce>,"             the other gate follows that start
// (gate_role.h adds the master/slave message of the bench test.)

#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

namespace gate {

constexpr uint8_t  ESPNOW_CHANNEL = 1;        // both ends must be on the same WiFi channel
constexpr uint32_t RS485_BAUD     = 115200;
constexpr size_t   MAX_MESSAGE    = 48;       // including the terminating NUL

constexpr uint32_t RANDOM_DELAY_MIN_MS = 2000;
constexpr uint32_t RANDOM_DELAY_MAX_MS = 6000;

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

// What the light indicator makes of a packet from its controller. `data` need not be NUL-terminated.
enum class LightKind : uint8_t { Invalid, Go, Ping, Check };

struct LightMessage {
    LightKind kind = LightKind::Invalid;
    uint16_t  deciVolts = 0;     // Ping only: the controller's battery in 0.1 V, 0 = no reading
    uint8_t   level = 0;         // Ping only: 0 unknown .. 4 good, the controller's own verdict
};

inline int formatLightStatus(char *out, size_t cap, unsigned deciVolts, unsigned level) {
    return snprintf(out, cap, "bmx_light,0,%u,%u,", deciVolts > 999 ? 999u : deciVolts, level > 4 ? 0u : level);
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
            if (*p != '\0') {                // the battery fields, when there are any
                unsigned long v = 0, l = 0;
                if (!detail::takeNumber(p, 999, v) || !detail::takeNumber(p, 4, l) || *p != '\0') return false;
                m.deciVolts = (uint16_t)v;
                m.level = (uint8_t)l;
            }
            break;
        }
        default: return false;
    }
    out = m;
    return true;
}

// --- controller <-> controller -------------------------------------------------

enum class BusKind : uint8_t { Invalid, Presence, Start, Ack };

struct BusMessage {
    BusKind  kind = BusKind::Invalid;
    uint32_t from = 0;
    uint32_t delayMs = 0;     // Start only
    uint16_t nonce = 0;       // Start and Ack
};

inline int formatPresence(char *out, size_t cap, uint32_t id) {
    return snprintf(out, cap, "bmx,%08lx,P,", (unsigned long)id);
}

inline int formatStart(char *out, size_t cap, uint32_t id, uint32_t delayMs, uint16_t nonce) {
    return snprintf(out, cap, "bmx,%08lx,S,%lu,%u,", (unsigned long)id, (unsigned long)delayMs, (unsigned)nonce);
}

inline int formatAck(char *out, size_t cap, uint32_t id, uint16_t nonce) {
    return snprintf(out, cap, "bmx,%08lx,A,%u,", (unsigned long)id, (unsigned)nonce);
}


// Parses one RS-485 line (without the line ending). Echoes of our own messages
// are valid; the caller compares `from` with its own id.
inline bool parseBus(const char *line, BusMessage &out) {
    if (strncmp(line, "bmx,", 4) != 0) return false;
    const char *p = line + 4;

    uint32_t id = 0;
    if (!detail::takeId(p, id)) return false;
    if (p[0] != ',' || p[1] == '\0' || p[2] != ',') return false;
    char kind = p[1];
    p += 3;

    BusMessage m;
    m.from = id;
    unsigned long v = 0;
    switch (kind) {
        case 'P':
            if (*p != '\0') return false;
            m.kind = BusKind::Presence;
            break;
        case 'S':
            if (!detail::takeNumber(p, RANDOM_DELAY_MAX_MS, v) || v < RANDOM_DELAY_MIN_MS) return false;
            m.delayMs = (uint32_t)v;
            if (!detail::takeNumber(p, 65535, v) || *p != '\0') return false;
            m.nonce = (uint16_t)v;
            m.kind = BusKind::Start;
            break;
        case 'A':
            if (!detail::takeNumber(p, 65535, v) || *p != '\0') return false;
            m.nonce = (uint16_t)v;
            m.kind = BusKind::Ack;
            break;
        default:
            return false;
    }
    out = m;
    return true;
}

}  // namespace gate
