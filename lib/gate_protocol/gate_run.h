#pragma once
// Everything a gate controller decides: what the pedal means, who is master, and a start from "ready"
// to the gate being held again. It touches no hardware: the firmware (src/gate_controller) does what it
// is told through RunIo, the host tests do the same on a computer, and the website's simulator
// (docs/assets/gate-core.js) is checked line by line against this file.
//
//   - No master yet, alone on the cable: the pedal held 0.5 s starts a run.
//   - No master yet, another controller connected: only a pedal held 3 s does anything: that controller
//     is the master and the others are its slaves. No gate starts before that.
//   - Then only the master's pedal does anything, and its run happens on every controller.
//
//   Ready (voice) -> Wait (random) -> Go (tones, and the light starts with the first beep) -> Dropped (magnet off, at
//   dropAtMs: between the second yellow and the green) -> Idle
//
// A slave waits in Ready for the master's "go". It never drops without having said "ready".

#include <stdio.h>
#include "gate_protocol.h"
#include "gate_role.h"

namespace gate {

constexpr uint32_t ROLE_SEND_MS     = 1000;   // "I am here" and my role, this often (plus up to 200 ms)
constexpr int      CLAIM_REPEATS    = 2;      // a new master says it twice more, in case of a collision
constexpr uint32_t CLAIM_REPEAT_MS  = 50;
constexpr uint32_t BUS_QUIET_MS     = 3;      // wait this long after a received byte before sending
constexpr uint32_t BUS_MAX_DEFER_MS = 50;     // ...but not longer than this
constexpr int      RUN_REPEATS      = 2;      // the master sends each step of a run twice more
constexpr uint32_t RUN_REPEAT_MS    = 10;

struct RunTiming {
    uint32_t footHoldMs      = 500;
    uint32_t masterHoldMs    = 3000;
    uint32_t slaveAfterMs    = 1000;    // a slave speaks this long after the master has finished
    uint32_t masterClipMs    = 1330;    // length of the "I am master" clip
    uint32_t dropAtMs        = 320;     // release the magnet this long after the "go" clip starts. The light starts with the
                                        // clip (red with the first beep) and its green comes 360 ms later, with the long tone:
                                        // 240..360 = between the second yellow and the green, 0 = with the red. 320 leaves 40 ms
                                        // for the magnet's own lag, so the gate falls about with the green
    uint32_t dropMs          = 4000;    // how long the magnet stays off
    uint32_t waitMinMs       = RANDOM_DELAY_MIN_MS;   // the random wait after the "ready" voice: shortest...
    uint32_t waitMaxMs       = RANDOM_DELAY_MAX_MS;   // ...and longest, both included
    uint32_t followTimeoutMs = 15000;   // a slave gives up a run when no "go" comes
};

enum class Sound : uint8_t { None, Ready, Go, Master, Slave };   // None = be quiet
enum class RunPhase : uint8_t { Idle, Ready, Wait, Go, Dropped };

// What the controller does to the world.
class RunIo {
public:
    virtual void send(const char *line) = 0;                    // on the RS-485 cable
    virtual void play(Sound sound) = 0;                         // cuts off what is playing
    virtual bool soundPlaying() = 0;
    virtual void magnet(bool hold) = 0;
    virtual void lightGo() = 0;                                 // start this gate's light indicator
    virtual uint32_t randomMs(uint32_t lo, uint32_t hi) = 0;    // lo..hi, both included
    virtual void log(const char *text) = 0;

protected:
    ~RunIo() = default;
};

class RunController {
public:
    explicit RunController(RunIo &io) : io_(io) {}

    // `soundOk` false: the gate never starts and says nothing on the cable.
    void begin(uint32_t selfId, bool soundOk, const RunTiming &timing, uint32_t now) {
        self_ = selfId;
        soundOk_ = soundOk;
        t_ = timing;
        roles_ = RoleTracker(selfId);
        roleSendAt_ = now;
        lastRx_ = now - BUS_QUIET_MS;
    }

    RunPhase phase() const { return phase_; }
    BusRole  role() const { return roles_.role(); }
    bool     connected(uint32_t now) const { return roles_.connected(now); }
    bool     following() const { return following_; }      // the run under way is the master's
    bool     soundOk() const { return soundOk_; }

    // The debounced pedal, on every loop. A pedal that is down at the start must be let go first.
    void pedal(bool down, uint32_t now) {
        bool was = down_;
        down_ = down;
        if (!down) seenUp_ = true;
        if (down && !was && seenUp_) {
            downAt_ = now;
            used_ = phase_ != RunPhase::Idle;                // pressed during a run: ignored until let go
            if (!soundOk_) {
                used_ = true;
                io_.log("[PEDAL] ignored: no sound, starts are disabled");
            }
        }
        if (roles_.role() == BusRole::Slave) {
            if (down && !used_) {
                used_ = true;
                io_.log("[PEDAL] ignored: this is a slave. Unplug the RS-485 cable to use it on its own");
            }
            return;
        }
        bool choosing = roles_.role() == BusRole::None && roles_.connected(now);
        if (was && !down && !used_) {                        // let go
            used_ = true;
            // Before there is a master no gate starts: one rider's gate must never drop by itself.
            io_.log(choosing ? "[PEDAL] ignored: choose a master first, hold 3 s" : "[PEDAL] let go too early");
        }
        if (down && !used_ && now - downAt_ >= (choosing ? t_.masterHoldMs : t_.footHoldMs)) {
            used_ = true;
            if (choosing) becomeMaster(now);
            else start(now);
        }
    }

    // A byte arrived on the cable: hold our own heartbeat back a moment.
    void heardByte(uint32_t now) { lastRx_ = now; }

    // One line from the cable, without its line ending.
    void line(const char *text, uint32_t now) {
        RunMessage run;
        if (parseRun(text, run)) {
            if (roles_.onRun(run, now)) follow(run, now);
            return;
        }
        RoleMessage m;
        if (!parseRole(text, m) || !roles_.onMessage(m, now)) return;
        char note[64];
        snprintf(note, sizeof(note), "[ROLE] SLAVE: controller %08lx is the master", (unsigned long)m.from);
        io_.log(note);
        if (following_) abandon("another controller is the master");
        slaveDue_ = true;                                     // the master started speaking just now
        slaveAt_ = now + t_.masterClipMs + t_.slaveAfterMs;
    }

    void update(uint32_t now) {
        if (roles_.update(now)) {
            io_.log("[ROLE] the master is not heard any more: this controller is on its own again");
            slaveDue_ = false;
            if (following_) abandon("the master is gone");
        }
        serviceBus(now);
        logConnection(now);
        if (slaveDue_ && (int32_t)(now - slaveAt_) >= 0 && phase_ == RunPhase::Idle) {
            slaveDue_ = false;
            if (soundOk_) io_.play(Sound::Slave);
        }
        updateRun(now);
    }

private:
    void start(uint32_t now) {
        if (phase_ != RunPhase::Idle) return;
        following_ = false;
        run_++;
        tellSlaves(RunStep::Ready, now);
        io_.log("[RUN] ready voice");
        beginReady(now);
    }

    void becomeMaster(uint32_t now) {
        if (phase_ != RunPhase::Idle) {
            io_.log("[ROLE] not during a run");
            return;
        }
        if (!roles_.claim(now)) return;
        io_.log("[ROLE] MASTER: only this pedal starts runs now");
        slaveDue_ = false;
        io_.play(Sound::Master);
        roleSendAt_ = now;                                    // tell them at once
        claimRepeats_ = CLAIM_REPEATS;
    }

    void beginReady(uint32_t now) {
        if (down_) used_ = true;                              // a pedal that is down now is used up
        phase_ = RunPhase::Ready;
        since_ = now;
        io_.play(Sound::Ready);
    }

    void go(uint32_t now) {
        io_.log("[RUN] go tones");
        phase_ = RunPhase::Go;
        since_ = now;
        io_.play(Sound::Go);
        io_.lightGo();                                        // red with the first beep, then one ring with each beep
    }

    // A slave: a step of the master's run.
    void follow(const RunMessage &m, uint32_t now) {
        if (m.step == RunStep::Ready) {
            if (following_ && phase_ != RunPhase::Idle && m.run == run_) return;       // a repeat
            if (phase_ == RunPhase::Go || phase_ == RunPhase::Dropped) return;         // its own run is dropping
            if (!soundOk_) {
                io_.log("[RUN] no sound here, so the gate stays held: riders would get no warning");
                return;
            }
            slaveDue_ = false;
            following_ = true;
            run_ = m.run;
            io_.log("[RUN] the master's ready voice");
            beginReady(now);
        } else if (following_ && phase_ == RunPhase::Ready && m.run == run_) {
            go(now);                                          // only after its "ready": never unannounced
        }
    }

    // Gives up a run before the go tones: the gate stays held. Once they play (and the light runs) the gate drops, as the
    // riders have been told. A released gate holds again on its own.
    void abandon(const char *why) {
        if (phase_ == RunPhase::Idle || phase_ == RunPhase::Go || phase_ == RunPhase::Dropped) return;
        phase_ = RunPhase::Idle;
        following_ = false;
        io_.play(Sound::None);
        char note[96];
        snprintf(note, sizeof(note), "[RUN] stopped, %s: the gate stays held", why);
        io_.log(note);
    }

    void updateRun(uint32_t now) {
        switch (phase_) {
            case RunPhase::Idle:
                break;
            case RunPhase::Ready: {
                if (following_) {                             // waiting for the master's "go"
                    if (now - since_ > t_.followTimeoutMs) abandon("no go from the master");
                    break;
                }
                if (io_.soundPlaying()) break;
                waitMs_ = io_.randomMs(t_.waitMinMs, t_.waitMaxMs);
                phase_ = RunPhase::Wait;
                since_ = now;
                char note[48];
                snprintf(note, sizeof(note), "[RUN] random wait %lu ms", (unsigned long)waitMs_);
                io_.log(note);
                break;
            }
            case RunPhase::Wait:
                if (now - since_ < waitMs_) break;
                tellSlaves(RunStep::Go, now);
                go(now);
                break;
            case RunPhase::Go:
                if (now - since_ < t_.dropAtMs) break;
                io_.magnet(false);                            // its light has been running since the first beep
                phase_ = RunPhase::Dropped;
                since_ = now;
                io_.log("[RUN] GO: gate released");
                break;
            case RunPhase::Dropped:
                if (now - since_ < t_.dropMs) break;
                io_.magnet(true);
                phase_ = RunPhase::Idle;
                following_ = false;
                io_.log("[RUN] finished, gate held again");
                break;
        }
    }

    // The master tells the slaves a step of its run: at once, and again in case a message collides.
    void tellSlaves(RunStep step, uint32_t now) {
        if (roles_.role() != BusRole::Master) return;
        formatRun(runMsg_, sizeof(runMsg_), self_, run_, step);
        io_.send(runMsg_);
        runRepeats_ = RUN_REPEATS;
        runSendAt_ = now + RUN_REPEAT_MS;
    }

    void serviceBus(uint32_t now) {
        if (runRepeats_ > 0 && (int32_t)(now - runSendAt_) >= 0) {
            io_.send(runMsg_);
            runRepeats_--;
            runSendAt_ = now + RUN_REPEAT_MS;
        }
        if (!soundOk_ || (int32_t)(now - roleSendAt_) < 0) return;
        if (now - lastRx_ < BUS_QUIET_MS && now - roleSendAt_ < BUS_MAX_DEFER_MS) return;   // somebody is talking
        char msg[MAX_MESSAGE];
        roles_.format(msg, sizeof(msg));
        io_.send(msg);
        if (claimRepeats_ > 0) {
            claimRepeats_--;
            roleSendAt_ = now + CLAIM_REPEAT_MS;
        } else {
            roleSendAt_ = now + ROLE_SEND_MS + io_.randomMs(0, 199);   // random, so two boards drift apart
        }
    }

    void logConnection(uint32_t now) {
        bool connected = roles_.connected(now);
        if (connected == wasConnected_) return;
        wasConnected_ = connected;
        if (!connected) io_.log("[BUS] no other controller heard");
        else if (roles_.role() == BusRole::None) io_.log("[BUS] another controller is connected: hold the pedal 3 s to be the master");
        else io_.log("[BUS] another controller is connected");
    }

    RunIo      &io_;
    RunTiming   t_;
    RoleTracker roles_;
    uint32_t    self_ = 0;
    bool        soundOk_ = false;

    bool     down_ = false;          // the pedal
    bool     seenUp_ = false;
    bool     used_ = true;           // true = this press has been handled
    uint32_t downAt_ = 0;

    RunPhase phase_ = RunPhase::Idle;
    bool     following_ = false;
    uint16_t run_ = 0;               // the runs started here, or the master's run a slave follows
    uint32_t since_ = 0;             // start of the phase
    uint32_t waitMs_ = 0;

    bool     slaveDue_ = false;      // "I am slave" still to be said
    uint32_t slaveAt_ = 0;

    uint32_t lastRx_ = 0;
    uint32_t roleSendAt_ = 0;
    int      claimRepeats_ = 0;
    char     runMsg_[MAX_MESSAGE] = {};
    int      runRepeats_ = 0;
    uint32_t runSendAt_ = 0;
    bool     wasConnected_ = false;
};

}  // namespace gate
