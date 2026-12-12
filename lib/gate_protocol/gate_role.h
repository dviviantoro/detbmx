#pragma once
// Master or slave: which of the gate controllers on one RS-485 bus is in charge.
// Plain C++ with no Arduino dependency, so the firmware and the host tests share it.
//
//   "bmx,<id>,R,<role>,<claim>,"   sent by every controller about once a second, and at once after a claim.
//                                  <role> is 0 none, 1 master, 2 slave. <claim> counts how often a
//                                  master has been chosen: a master sends the number of its own claim,
//                                  the others the newest number they know.
//
// Holding a pedal makes that controller the master and all others its slaves. Each claim is numbered
// one higher than any heard so far, so the newest one wins everywhere. Two claims with the same
// number (both pedals at once): the lower id wins.

#include "gate_protocol.h"

namespace gate {

constexpr uint32_t ROLE_PEER_TIMEOUT_MS = 3500;   // no other controller after this much silence

enum class BusRole : uint8_t { None = 0, Master = 1, Slave = 2 };

struct RoleMessage {
    uint32_t from = 0;
    BusRole  role = BusRole::None;
    uint32_t claim = 0;
};

inline int formatRole(char *out, size_t cap, uint32_t id, BusRole role, uint32_t claim) {
    return snprintf(out, cap, "bmx,%08lx,R,%u,%lu,", (unsigned long)id, (unsigned)role, (unsigned long)claim);
}

// Parses one line without its line ending. Echoes of our own messages are valid.
inline bool parseRole(const char *line, RoleMessage &out) {
    if (strncmp(line, "bmx,", 4) != 0) return false;
    const char *p = line + 4;

    RoleMessage m;
    if (!detail::takeId(p, m.from) || strncmp(p, ",R,", 3) != 0) return false;
    p += 3;

    unsigned long role = 0, claim = 0;
    if (!detail::takeNumber(p, 2, role) || !detail::takeNumber(p, 0xFFFFFFFFul, claim) || *p != '\0') return false;
    m.role = (BusRole)role;
    m.claim = (uint32_t)claim;
    out = m;
    return true;
}

// What one controller knows about the roles.
class RoleTracker {
public:
    explicit RoleTracker(uint32_t selfId = 0) : self_(selfId) {}

    BusRole  role() const { return role_; }
    uint32_t masterId() const { return master_; }          // meaningful unless role() is None
    bool connected(uint32_t now) const { return heard_ && now - heardAt_ < ROLE_PEER_TIMEOUT_MS; }

    // A message from the bus. True when it makes this controller the slave of a new claim.
    bool onMessage(const RoleMessage &m, uint32_t now) {
        if (m.from == self_) return false;                 // our own echo
        heard_ = true;
        heardAt_ = now;
        if (m.claim > newest_) newest_ = m.claim;
        if (m.role != BusRole::Master) return false;
        bool newer = m.claim > claim_ || (m.claim == claim_ && m.from < master_);
        if (!newer) return false;
        claim_ = m.claim;
        master_ = m.from;
        role_ = BusRole::Slave;
        return true;
    }

    // The pedal was held. False, and nothing changes, when no other controller is on the bus.
    bool claim(uint32_t now) {
        if (!connected(now)) return false;
        claim_ = ++newest_;
        master_ = self_;
        role_ = BusRole::Master;
        return true;
    }

    // The message this controller sends.
    int format(char *out, size_t cap) const {
        return formatRole(out, cap, self_, role_, role_ == BusRole::Master ? claim_ : newest_);
    }

private:
    uint32_t self_;
    BusRole  role_ = BusRole::None;
    uint32_t master_ = 0xFFFFFFFF;
    uint32_t claim_ = 0;      // the claim this controller follows, its own when it is the master
    uint32_t newest_ = 0;     // the highest claim number heard or made
    bool     heard_ = false;
    uint32_t heardAt_ = 0;
};

}  // namespace gate
