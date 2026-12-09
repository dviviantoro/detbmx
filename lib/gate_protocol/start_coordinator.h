#pragma once
// Decides who runs the start, without any hardware.
//
// The two gate controllers are identical. Whichever pedal is held long enough
// first makes its controller the master of that run; the other follows. The
// master sends a START and repeats it until the other gate acknowledges. If both
// controllers start at once, the one with the lower id stays master and the other
// follows it, restarting its run with the master's delay.

#include <stdint.h>

namespace gate {

class StartCoordinator {
public:
    static constexpr uint32_t RESEND_MS    = 80;      // between repeats of a START
    static constexpr uint8_t  MAX_SENDS    = 8;       // a START is sent at most this often
    static constexpr uint32_t DUPLICATE_MS = 30000;   // how long a followed START is remembered

    enum class Role : uint8_t { None, Master, Slave };

    struct Decision {
        bool     beginRun = false;   // start (or restart) the run with `delayMs`
        uint32_t delayMs = 0;
        bool     sendAck = false;
        uint16_t ackNonce = 0;
    };

    explicit StartCoordinator(uint32_t selfId = 0) : self_(selfId) {}

    Role     role() const { return role_; }
    bool     acked() const { return acked_; }
    uint16_t nonce() const { return nonce_; }
    uint32_t delayMs() const { return delayMs_; }
    uint8_t  sends() const { return sends_; }

    // The pedal was held long enough. False if a run is already under way.
    bool beginAsMaster(uint16_t nonce, uint32_t delayMs, uint32_t nowMs) {
        if (role_ != Role::None) return false;
        role_ = Role::Master;
        nonce_ = nonce;
        delayMs_ = delayMs;
        acked_ = false;
        sends_ = 0;
        lastSendMs_ = nowMs - RESEND_MS;       // the first send is due at once
        return true;
    }

    // The other controller sent a START. `canYield` is false once our own run has
    // reached "go". Messages from ourselves (echoes) are ignored.
    Decision onStart(uint32_t from, uint16_t nonce, uint32_t delayMs, bool canYield, uint32_t nowMs) {
        Decision d;
        if (from == self_) return d;

        bool repeat = remembered_ && from == lastFrom_ && nonce == lastNonce_ && nowMs - lastMs_ < DUPLICATE_MS;
        if (repeat) {                          // our acknowledgement may have been lost
            d.sendAck = true;
            d.ackNonce = nonce;
            return d;
        }

        bool accept = role_ == Role::None || (role_ == Role::Master && canYield && from < self_);
        if (!accept) return d;

        role_ = Role::Slave;
        remembered_ = true;
        lastFrom_ = from;
        lastNonce_ = nonce;
        lastMs_ = nowMs;
        d.beginRun = true;
        d.delayMs = delayMs;
        d.sendAck = true;
        d.ackNonce = nonce;
        return d;
    }

    void onAck(uint32_t from, uint16_t nonce) {
        if (role_ == Role::Master && from != self_ && nonce == nonce_) acked_ = true;
    }

    // Master only: true when the START should be sent (again) now.
    bool shouldResend(uint32_t nowMs) {
        if (role_ != Role::Master || acked_ || sends_ >= MAX_SENDS) return false;
        if (nowMs - lastSendMs_ < RESEND_MS) return false;
        lastSendMs_ = nowMs;
        sends_++;
        return true;
    }

    // The run is over.
    void finish() { role_ = Role::None; }

private:
    uint32_t self_;
    Role     role_ = Role::None;
    uint16_t nonce_ = 0;
    uint32_t delayMs_ = 0;
    bool     acked_ = false;
    uint8_t  sends_ = 0;
    uint32_t lastSendMs_ = 0;

    bool     remembered_ = false;
    uint32_t lastFrom_ = 0;
    uint16_t lastNonce_ = 0;
    uint32_t lastMs_ = 0;
};

}  // namespace gate
