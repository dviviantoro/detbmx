// Simulates one start of the two gate controllers on the RS-485 bus, on this
// computer, without any hardware.
//
// It runs the firmware's own StartCoordinator and its own message formatting and
// parsing (lib/gate_protocol). Around them is a model of the main loop in
// src/gate_controller/main.cpp: pedal, resend timer, bus access, ready voice,
// random delay, gate drop. Not modelled: audio, the radio link to the light
// indicator, and the electrical side of RS-485.
//
//   tools/run_simulation.sh [--pedal a|b|both] [--loss PERCENT] [--seed N]
//                           [--offset MS] [--runs N]
//
//   --pedal   which pedal is held (default a). Gate A has the lower id.
//   --loss    chance in percent that a message on the bus is lost (default 0)
//   --seed    random seed (default 1)
//   --offset  with --pedal both: how many ms later pedal B reaches 0.5 s (default 0)
//   --runs    run many starts and print statistics instead of one timeline

#include <gate_protocol.h>
#include <start_coordinator.h>

#include <cstdarg>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <random>
#include <string>
#include <vector>

using gate::StartCoordinator;

// Copied from src/gate_controller/config.h and data/ready.wav (that file cannot be
// included here because it needs Arduino). Keep them in step.
constexpr uint32_t GATE_DROP_MS    = 4000;   // magnet stays released after "go"
constexpr uint32_t START_JITTER_MS = 4;      // random pause before the first START
constexpr uint32_t BUS_BUSY_MS     = 3;
constexpr uint32_t MAX_DEFER_MS    = 50;
constexpr uint32_t READY_VOICE_MS  = 5540;   // length of data/ready.wav
constexpr uint32_t WIRE_MS         = 3;      // ~25 bytes at 115200 baud, rounded up
constexpr uint32_t GIVE_UP_MS      = 40000;

enum class Phase { Idle, Ready, Wait, Go };

struct Slot {
    bool pending = false;
    uint32_t sendAt = 0;
    std::string text;
};

struct Gate {
    char name;
    uint32_t id;
    StartCoordinator coordinator;
    Phase phase = Phase::Idle;
    uint32_t phaseStart = 0;
    uint32_t delay = 0;
    bool masterStartPending = false;
    Slot txStart, txAck;
    uint16_t nextNonce;
    long dropAt = -1;     // time of the first "go", -1 = never
    uint32_t pedalAt = 0;
    bool pedalPending = false;

    Gate(char n, uint32_t i, uint16_t nonce) : name(n), id(i), coordinator(i), nextNonce(nonce) {}
};

struct Wire {
    uint32_t startedAt;
    uint32_t arrivesAt;
    int from;
    std::string text;
    bool lost;
};

class Simulation {
public:
    Simulation(unsigned seed, int lossPercent, bool verbose)
        : a_('A', 0x1a2b3c4d, 0), b_('B', 0x5e6f7a8b, 0), rng_(seed), loss_(lossPercent), verbose_(verbose) {
        a_.nextNonce = (uint16_t)rng_();     // the firmware starts its nonce at a random number
        b_.nextNonce = (uint16_t)rng_();
    }

    Gate a_, b_;

    void pedal(Gate &g, uint32_t at) { g.pedalAt = at; g.pedalPending = true; }

    void run() {
        for (t_ = 0; t_ < GIVE_UP_MS; t_++) {
            deliver();
            for (Gate *g : {&a_, &b_}) {
                if (g->pedalPending && t_ >= g->pedalAt) startAsMaster(*g);
                if (g->coordinator.shouldResend(t_)) queueStart(*g);
                serviceBusTx(*g);
                updateRun(*g);
            }
            if (finished()) return;
        }
        log('-', "gave up waiting (simulation limit)");
    }

private:
    uint32_t t_ = 0;
    std::mt19937 rng_;
    int loss_;
    bool verbose_;
    std::vector<Wire> wire_;
    uint32_t busyStart_ = 0, busyUntil_ = 0;
    bool anyTransmission_ = false;       // nothing has been heard on the bus yet

    uint32_t between(uint32_t lo, uint32_t hi) { return lo + (uint32_t)(rng_() % (hi - lo + 1)); }

    void log(char who, const char *fmt, ...) {
        if (!verbose_) return;
        char text[160];
        va_list args;
        va_start(args, fmt);
        vsnprintf(text, sizeof(text), fmt, args);
        va_end(args);
        printf("%8u  %c     %s\n", t_, who, text);
    }

    Gate &other(Gate &g) { return &g == &a_ ? b_ : a_; }

    bool finished() {
        for (Gate *g : {&a_, &b_}) {
            if (g->pedalPending || g->phase != Phase::Idle || g->masterStartPending) return false;
        }
        for (const Wire &w : wire_) if (w.arrivesAt > t_) return false;
        return true;
    }

    // --- the parts of main.cpp that matter for the start ------------------------

    void startAsMaster(Gate &g) {
        g.pedalPending = false;
        uint32_t delay = between(gate::RANDOM_DELAY_MIN_MS, gate::RANDOM_DELAY_MAX_MS);
        if (!g.coordinator.beginAsMaster(g.nextNonce++, delay, t_)) return;
        g.masterStartPending = true;
        log(g.name, "pedal held 0.5 s: this gate is the master, random delay %u ms", delay);
    }

    void queueStart(Gate &g) {
        char msg[gate::MAX_MESSAGE];
        gate::formatStart(msg, sizeof(msg), g.id, g.coordinator.delayMs(), g.coordinator.nonce());
        uint32_t jitter = g.coordinator.sends() == 1 ? between(0, START_JITTER_MS) : 0;
        g.txStart = {true, t_ + jitter, msg};
    }

    void startRun(Gate &g, uint32_t delayMs) {
        g.delay = delayMs;
        g.phase = Phase::Ready;
        g.phaseStart = t_;
        log(g.name, "ready voice starts (%u ms), then waits %u ms", READY_VOICE_MS, delayMs);
    }

    void transmit(Gate &g, const std::string &text) {
        bool collision = t_ < busyUntil_ && t_ == busyStart_;     // two senders in the same millisecond
        bool lost = collision || (int)(rng_() % 100) < loss_;
        if (collision) {
            for (Wire &w : wire_) if (w.startedAt == t_) w.lost = true;
        }
        wire_.push_back({t_, t_ + WIRE_MS, &g == &a_ ? 0 : 1, text, lost});
        busyStart_ = t_;
        busyUntil_ = t_ + WIRE_MS;
        anyTransmission_ = true;
        log(g.name, "sends %s%s", text.c_str(), collision ? "   (collision, lost)" : lost ? "   (lost on the bus)" : "");
    }

    void serviceBusTx(Gate &g) {
        bool busy = anyTransmission_ && t_ > busyStart_ && t_ < busyUntil_ + BUS_BUSY_MS;   // a byte was heard recently
        for (Slot *slot : {&g.txStart, &g.txAck}) {
            if (!slot->pending || t_ < slot->sendAt) continue;
            if (busy && t_ - slot->sendAt < MAX_DEFER_MS) continue;
            transmit(g, slot->text);
            slot->pending = false;
            if (slot == &g.txStart && g.masterStartPending) {
                g.masterStartPending = false;      // the other gate has the START now
                startRun(g, g.coordinator.delayMs());
            }
            return;
        }
    }

    void deliver() {
        for (size_t i = 0; i < wire_.size(); i++) {
            if (wire_[i].arrivesAt != t_ || wire_[i].lost) continue;
            Gate &to = wire_[i].from == 0 ? b_ : a_;
            receive(to, wire_[i].text.c_str());
        }
    }

    void receive(Gate &g, const char *line) {
        gate::BusMessage m;
        if (!gate::parseBus(line, m) || m.from == g.id) return;

        if (m.kind == gate::BusKind::Ack) {
            g.coordinator.onAck(m.from, m.nonce);
            if (g.coordinator.acked()) log(g.name, "receives the acknowledgement: stops repeating the START");
        } else if (m.kind == gate::BusKind::Start) {
            auto d = g.coordinator.onStart(m.from, m.nonce, m.delayMs, g.phase != Phase::Go, t_);
            if (d.beginRun) {
                bool tookOver = g.masterStartPending || g.phase != Phase::Idle;
                g.masterStartPending = false;
                g.txStart.pending = false;
                log(g.name, "%s the other gate's start", tookOver ? "yields to" : "follows");
                startRun(g, d.delayMs);
            } else if (!d.sendAck) {
                log(g.name, "receives the other gate's START and ignores it (this gate stays master)");
            }
            if (d.sendAck) {
                char msg[gate::MAX_MESSAGE];
                gate::formatAck(msg, sizeof(msg), g.id, d.ackNonce);
                g.txAck = {true, t_, msg};
            }
        }
    }

    void updateRun(Gate &g) {
        switch (g.phase) {
            case Phase::Idle:
                break;
            case Phase::Ready:
                if (t_ - g.phaseStart >= READY_VOICE_MS) { g.phase = Phase::Wait; g.phaseStart = t_; }
                break;
            case Phase::Wait:
                if (t_ - g.phaseStart >= g.delay) {
                    g.phase = Phase::Go;
                    g.phaseStart = t_;
                    if (g.dropAt < 0) g.dropAt = t_;
                    log(g.name, "GO: the gate drops, the light indicator gets \"go\"");
                }
                break;
            case Phase::Go:
                if (t_ - g.phaseStart >= GATE_DROP_MS) {
                    g.phase = Phase::Idle;
                    g.coordinator.finish();
                    log(g.name, "magnet energized again, gate held");
                }
                break;
        }
    }
};

static void usage() {
    fprintf(stderr, "usage: simulate_start [--pedal a|b|both] [--loss PERCENT] [--seed N] [--offset MS] [--runs N]\n");
    exit(2);
}

static void setup(Simulation &s, char pedal, uint32_t offset) {
    if (pedal == 'a' || pedal == 'x') s.pedal(s.a_, 0);
    if (pedal == 'b') s.pedal(s.b_, 0);
    if (pedal == 'x') s.pedal(s.b_, offset);
}

int main(int argc, char **argv) {
    char pedal = 'a';
    int loss = 0, runs = 0;
    unsigned seed = 1;
    uint32_t offset = 0;

    for (int i = 1; i < argc; i++) {
        auto value = [&]() -> const char * { if (i + 1 >= argc) usage(); return argv[++i]; };
        if (!strcmp(argv[i], "--pedal")) {
            const char *v = value();
            if (!strcmp(v, "a")) pedal = 'a';
            else if (!strcmp(v, "b")) pedal = 'b';
            else if (!strcmp(v, "both")) pedal = 'x';
            else usage();
        } else if (!strcmp(argv[i], "--loss"))   { loss = atoi(value()); if (loss < 0 || loss > 100) usage(); }
        else if (!strcmp(argv[i], "--seed"))     seed = (unsigned)strtoul(value(), nullptr, 10);
        else if (!strcmp(argv[i], "--offset"))   offset = (uint32_t)strtoul(value(), nullptr, 10);
        else if (!strcmp(argv[i], "--runs"))     { runs = atoi(value()); if (runs < 1) usage(); }
        else usage();
    }

    if (runs == 0) {
        Simulation s(seed, loss, true);
        printf("BMX gate start simulation\n");
        printf("  pedal: %s   message loss on the bus: %d%%   seed: %u\n",
               pedal == 'a' ? "A" : pedal == 'b' ? "B" : "A and B", loss, seed);
        printf("  gate A id %08lx (lower id, wins a tie)   gate B id %08lx\n", (unsigned long)s.a_.id, (unsigned long)s.b_.id);
        printf("  time 0 = the moment the first pedal has been held 0.5 s\n\n");
        printf("  time ms  gate  what happens\n");
        setup(s, pedal, offset);
        s.run();

        printf("\n");
        for (const Gate *g : {&s.a_, &s.b_}) {
            if (g->dropAt >= 0) printf("  gate %c drops at %ld ms\n", g->name, g->dropAt);
            else printf("  gate %c never dropped\n", g->name);
        }
        if (s.a_.dropAt >= 0 && s.b_.dropAt >= 0) {
            long skew = s.a_.dropAt > s.b_.dropAt ? s.a_.dropAt - s.b_.dropAt : s.b_.dropAt - s.a_.dropAt;
            printf("  the two gates drop %ld ms apart\n", skew);
        }
        return 0;
    }

    int bothDropped = 0, oneOnly = 0, neither = 0, within10 = 0, within100 = 0, over100 = 0;
    long worst = 0;
    for (int r = 0; r < runs; r++) {
        Simulation s(seed + r, loss, false);
        setup(s, pedal, offset);
        s.run();
        bool a = s.a_.dropAt >= 0, b = s.b_.dropAt >= 0;
        if (a && b) {
            bothDropped++;
            long skew = labs(s.a_.dropAt - s.b_.dropAt);
            if (skew > worst) worst = skew;
            if (skew <= 10) within10++; else if (skew <= 100) within100++; else over100++;
        } else if (a || b) oneOnly++;
        else neither++;
    }
    printf("BMX gate start simulation: %d starts, pedal %s, %d%% message loss, seeds %u..%u\n", runs,
           pedal == 'a' ? "A" : pedal == 'b' ? "B" : "A and B", loss, seed, seed + runs - 1);
    printf("  both gates dropped:          %d\n", bothDropped);
    printf("    within 10 ms of each other:  %d\n", within10);
    printf("    11 to 100 ms apart:          %d\n", within100);
    printf("    more than 100 ms apart:      %d\n", over100);
    printf("    largest gap:                 %ld ms\n", worst);
    printf("  only one gate dropped:       %d\n", oneOnly);
    printf("  no gate dropped:             %d\n", neither);
    return 0;
}
