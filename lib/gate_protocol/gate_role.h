#pragma once
// Master or slave: which of the gate controllers on one RS-485 bus is in charge, and how the
// master runs a start on all of them.
// Plain C++ with no Arduino dependency, so the firmware and the host tests share it.
//
//   "bmx,<id>,R,<role>,<claim>,"   sent by every controller about once a second, and at once after a claim.
//                                  <role> is 0 none, 1 master, 2 slave. <claim> counts how often a
//                                  master has been chosen: a master sends the number of its own claim,
//                                  the others the newest number they know.
//   "bmx,<id>,C,<run>,<step>,"     the master's run number <run>. <step> 1: say "ready". 2: play the "go"
//                                  tones now (its light starts with them) and release the magnet dropAtMs later.
//
// Holding a pedal makes that controller the master and all others its slaves. Only the master's pedal
// starts runs then. A slave that stops hearing its master (its cable unplugged, or the master off)
// has no role again. Each claim is numbered one higher than any heard so far, so the newest one wins
// everywhere. Two claims with the same number (both pedals at once): the lower id wins.

#include "gate_protocol.h"

namespace gate {

constexpr uint32_t ROLE_PEER_TIMEOUT_MS = 3500;   // no other controller, or no master, after this much silence

enum class BusRole : uint8_t { None = 0, Master = 1, Slave = 2 };
enum class RunStep : uint8_t { Ready = 1, Go = 2 };

struct RoleMessage {
    uint32_t from = 0;
    BusRole  role = BusRole::None;
    uint32_t claim = 0;
};

struct RunMessage {
    uint32_t from = 0;
    uint16_t run = 0;
    RunStep  step = RunStep::Ready;
};

inline int formatRole(char *out, size_t cap, uint32_t id, BusRole role, uint32_t claim) {
    return snprintf(out, cap, "bmx,%08lx,R,%u,%lu,", (unsigned long)id, (unsigned)role, (unsigned long)claim);
}

inline int formatRun(char *out, size_t cap, uint32_t id, uint16_t run, RunStep step) {
    return snprintf(out, cap, "bmx,%08lx,C,%u,%u,", (unsigned long)id, (unsigned)run, (unsigned)step);
}

namespace detail {
// "bmx,<id>,<kind>," leaving `p` behind it.
inline bool takeHeader(const char *&p, char kind, uint32_t &from) {
    if (strncmp(p, "bmx,", 4) != 0) return false;
    p += 4;
    if (!takeId(p, from) || p[0] != ',' || p[1] != kind || p[2] != ',') return false;
    p += 3;
    return true;
}
}  // namespace detail

// Both parse one line without its line ending. Echoes of our own messages are valid.
inline bool parseRole(const char *line, RoleMessage &out) {
    const char *p = line;
    RoleMessage m;
    unsigned long role = 0, claim = 0;
    if (!detail::takeHeader(p, 'R', m.from) || !detail::takeNumber(p, 2, role) ||
        !detail::takeNumber(p, 0xFFFFFFFFul, claim) || *p != '\0') return false;
    m.role = (BusRole)role;
    m.claim = (uint32_t)claim;
    out = m;
    return true;
}

inline bool parseRun(const char *line, RunMessage &out) {
    const char *p = line;
    RunMessage m;
    unsigned long run = 0, step = 0;
    if (!detail::takeHeader(p, 'C', m.from) || !detail::takeNumber(p, 65535, run) ||
        !detail::takeNumber(p, 2, step) || step == 0 || *p != '\0') return false;
    m.run = (uint16_t)run;
    m.step = (RunStep)step;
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

    // A role message from the bus. True when it makes this controller the slave of a new master.
    bool onMessage(const RoleMessage &m, uint32_t now) {
        if (m.from == self_) return false;                 // our own echo
        hear(now);
        if (m.claim > newest_) newest_ = m.claim;
        if (m.role != BusRole::Master) return false;
        if (m.from == master_) masterAt_ = now;
        bool newer = m.claim > claim_ || (m.claim == claim_ && m.from < master_);
        if (!newer) return false;
        claim_ = m.claim;
        master_ = m.from;
        masterAt_ = now;
        role_ = BusRole::Slave;
        return true;
    }

    // A run step from the bus. True when it is this slave's master that speaks.
    bool onRun(const RunMessage &m, uint32_t now) {
        if (m.from == self_) return false;
        hear(now);
        if (role_ != BusRole::Slave || m.from != master_) return false;
        masterAt_ = now;
        return true;
    }

    // The pedal was held. False, and nothing changes, for a slave or with no other controller on the bus.
    bool claim(uint32_t now) {
        if (role_ == BusRole::Slave || !connected(now)) return false;
        claim_ = ++newest_;
        master_ = self_;
        role_ = BusRole::Master;
        return true;
    }

    // Call often. True when a slave has just lost its master: it has no role again.
    bool update(uint32_t now) {
        if (role_ != BusRole::Slave || now - masterAt_ < ROLE_PEER_TIMEOUT_MS) return false;
        role_ = BusRole::None;
        master_ = NO_MASTER;
        claim_ = 0;               // so that the same master is followed again when it is back
        return true;
    }

    // The role message this controller sends.
    int format(char *out, size_t cap) const {
        return formatRole(out, cap, self_, role_, role_ == BusRole::Master ? claim_ : newest_);
    }

private:
    static constexpr uint32_t NO_MASTER = 0xFFFFFFFF;

    void hear(uint32_t now) {
        heard_ = true;
        heardAt_ = now;
    }

    uint32_t self_;
    BusRole  role_ = BusRole::None;
    uint32_t master_ = NO_MASTER;
    uint32_t claim_ = 0;      // the claim this controller follows, its own when it is the master
    uint32_t newest_ = 0;     // the highest claim number heard or made
    bool     heard_ = false;
    uint32_t heardAt_ = 0;    // any other controller
    uint32_t masterAt_ = 0;   // the master
};

}  // namespace gate
