// Checks of the gate controller set's hardware-free logic, run on a computer: tools/run-gate-host-tests.sh
// (message formats, master and slave, whole runs on several controllers, battery levels, MAC addresses)
#include <assert.h>
#include <stdio.h>
#include <stdint.h>
#include <string.h>
#include <initializer_list>
#include <string>
#include <utility>
#include <vector>

#include <gate_protocol.h>
#include <gate_role.h>
#include <light_view.h>
#include <gate_run.h>
#include <battery_level.h>
#include <mac_address.h>

// ---------------------------------------------------------------------------------
// Battery levels and MAC addresses
// ---------------------------------------------------------------------------------

static void battery() {
    BatteryThresholds th{11.4f, 10.8f, 10.2f, 0.15f, 5.0f};
    assert(classifyBattery(12.6f, th) == BatteryLevel::Good && classifyBattery(11.4f, th) == BatteryLevel::Good);
    assert(classifyBattery(11.0f, th) == BatteryLevel::Medium && classifyBattery(10.5f, th) == BatteryLevel::Low);
    assert(classifyBattery(9.0f, th) == BatteryLevel::Critical && classifyBattery(1.0f, th) == BatteryLevel::Unknown);
    BatteryLevel l = nextBatteryLevel(BatteryLevel::Unknown, 12.0f, th); assert(l == BatteryLevel::Good);
    l = nextBatteryLevel(l, 11.3f, th); assert(l == BatteryLevel::Medium);
    l = nextBatteryLevel(l, 11.45f, th); assert(l == BatteryLevel::Medium);
    l = nextBatteryLevel(l, 11.6f, th); assert(l == BatteryLevel::Good);
    l = nextBatteryLevel(l, 0.0f, th); assert(l == BatteryLevel::Unknown);
    l = nextBatteryLevel(l, 12.0f, th); assert(l == BatteryLevel::Good);
}

// ---------------------------------------------------------------------------------
// The light indicator's battery view
// ---------------------------------------------------------------------------------

static void lightMessages() {
    using namespace gate;
    char m[MAX_MESSAGE]; LightMessage out;
    const uint8_t *u = reinterpret_cast<const uint8_t *>(m);

    int n = formatLightGo(m, sizeof m);
    assert(parseLight(u, n, out) && out.kind == LightKind::Go);
    assert(parseLight(u, n + 1, out) && out.kind == LightKind::Go);              // the controller sends the NUL too
    n = formatLightPing(m, sizeof m);
    assert(parseLight(u, n, out) && out.kind == LightKind::Ping && out.deciVolts == 0 && out.level == 0);   // the old, plain ping
    n = formatLightStatus(m, sizeof m, 117, 4);
    assert(!strcmp(m, "bmx_light,0,117,4,"));
    assert(parseLight(u, n + 1, out) && out.kind == LightKind::Ping && out.deciVolts == 117 && out.level == 4);
    n = formatLightStatus(m, sizeof m, 5000, 9);
    assert(!strcmp(m, "bmx_light,0,999,0,"));                                      // out-of-range numbers are held in range
    n = formatLightCheck(m, sizeof m);
    assert(!strcmp(m, "bmx_light,2,") && parseLight(u, n, out) && out.kind == LightKind::Check);
    // the link check can say what the controller is doing
    n = formatLightStatus(m, sizeof m, 117, 4, GateState::Slave);
    assert(!strcmp(m, "bmx_light,0,117,4,5,"));
    assert(parseLight(u, n + 1, out) && out.state == GateState::Slave && out.deciVolts == 117 && out.level == 4);
    n = formatLightStatus(m, sizeof m, 117, 4, GateState::Running);
    assert(parseLight(u, n, out) && out.state == GateState::Running);
    n = formatLightStatus(m, sizeof m, 117, 4);                                   // without it, as before
    assert(parseLight(u, n, out) && out.state == GateState::Unknown);
    assert(isLightGo(reinterpret_cast<const uint8_t *>("bmx_light,1,"), 12));
    assert(!isLightGo(reinterpret_cast<const uint8_t *>("bmx_light,0,117,4,"), 18));

    for (const char *b : {"", "bmx_light", "bmx_light,", "bmx_light,3,", "bmx_light,x,", "bmx_light,0,117,", "bmx_light,0,117,5,",
                          "bmx_light,0,1000,4,", "bmx_light,0,117,4,x", "bmx_light,0,-1,4,", "bmx_light,0,,4,", "bmx_light,01,",
                          "bmx_cp,12345678,0,", "xbmx_light,1,",
                          "bmx_light,0,117,4,8,", "bmx_light,0,117,4,1", "bmx_light,0,117,4,1,2,"})
        assert(!parseLight(reinterpret_cast<const uint8_t *>(b), strlen(b), out));
}

static void lightView() {
    using namespace gate;
    // 12.6 V fills the ring, 10.2 V is the one LED that is always there, in between is in proportion
    assert(gaugeLeds(12600, 10200, 12600) == 12 && gaugeLeds(13000, 10200, 12600) == 12);
    assert(gaugeLeds(10200, 10200, 12600) == 1 && gaugeLeds(9000, 10200, 12600) == 1);
    assert(gaugeLeds(11400, 10200, 12600) == 7);                                    // exactly half: rounds up
    assert(gaugeLeds(11000, 10200, 12600) == 5 && gaugeLeds(12000, 10200, 12600) == 9);
    for (int mv = 10200; mv < 12600; mv += 10) assert(gaugeLeds(mv, 10200, 12600) <= gaugeLeds(mv + 10, 10200, 12600));   // never goes down

    const uint32_t T0 = 1000;
    LightView v; v.begin(T0, 10200, 12600);
    v.setOwn(BatteryLevel::Good, 12000);
    // at power-up the controller is not known yet: ring 2 blinks purple, the own gauge is there
    View f = v.frame(T0 + 10);
    assert(v.checking(T0 + 10));
    assert(f.ring[STATUS_RING].leds == 0);
    assert(f.ring[READY_RING].tint == Tint::Purple && f.ring[READY_RING].leds == STATUS_LEDS);
    assert(f.ring[CONTROLLER_RING].tint == Tint::Purple && f.ring[CONTROLLER_RING].leds == UNKNOWN_LEDS);
    assert(f.ring[OWN_RING].tint == Tint::Green && f.ring[OWN_RING].leds == 9);
    // the controller answers with 11.0 V, medium: in the check the whole gauge
    v.setController(T0 + 600, 110, 3, GateState::Alone);
    f = v.frame(T0 + 700);
    assert(f.ring[CONTROLLER_RING].tint == Tint::Yellow && f.ring[CONTROLLER_RING].leds == 5);
    // the check ends after CHECK_MS: the battery rings stay gauges, the two marks above them stay a few LEDs
    assert(v.checking(T0 + CHECK_MS - 1) && !v.checking(T0 + CHECK_MS));
    v.setController(T0 + CHECK_MS, 110, 3, GateState::Alone);
    f = v.frame(T0 + CHECK_MS + 100);
    assert(f.ring[STATUS_RING].leds == STATUS_LEDS && f.ring[READY_RING].leds == STATUS_LEDS);
    assert(f.ring[OWN_RING].leds == 9 && f.ring[CONTROLLER_RING].leds == 5);       // 12.0 V and 11.0 V
    assert(f.ring[STATUS_RING].tint == Tint::Yellow && f.ring[READY_RING].tint == Tint::Cyan);
    assert(f.ring[OWN_RING].tint == Tint::Green && f.ring[CONTROLLER_RING].tint == Tint::Yellow);
    // low is steady red, nearly empty blinks
    uint32_t base = T0 + CHECK_MS + 2000;
    v.setOwn(BatteryLevel::Low, 10500);
    v.setController(base, 110, 3, GateState::Alone);
    for (uint32_t t = base; t < base + 1000; t += 50)
        assert(v.frame(t).ring[OWN_RING].tint == Tint::Red && v.frame(t).ring[OWN_RING].leds == 2);      // 10.5 V
    v.setOwn(BatteryLevel::Critical, 9800);
    int on = 0, off = 0;
    for (uint32_t t = base; t < base + 1000; t += 50) (v.frame(t).ring[OWN_RING].leds ? on : off)++;
    assert(on > 0 && off > 0 && on == off);
    // the controller goes quiet: its battery is not trusted any more
    v.setOwn(BatteryLevel::Good, 12000);
    assert(v.frame(base + CONTROLLER_STALE_MS + 10).ring[CONTROLLER_RING].leds == 0);
    // a check on request also shows ring 4 while the controller is quiet
    v.requestCheck(base + 10000);
    f = v.frame(base + 10010);
    assert(f.ring[CONTROLLER_RING].tint == Tint::Purple && f.ring[OWN_RING].tint == Tint::Green && f.ring[OWN_RING].leds == 9);
    // no reading from this light itself: purple, in a check and outside
    v.setOwn(BatteryLevel::Unknown, 0);
    assert(v.frame(base + 10020).ring[OWN_RING].tint == Tint::Purple && v.frame(base + 10020).ring[OWN_RING].leds == UNKNOWN_LEDS);
    assert(v.frame(base + 10000 + CHECK_MS + 10).ring[OWN_RING].leds == UNKNOWN_LEDS);
    // ring 1 is the role, ring 2 whether a start is possible
    LightView s; s.begin(T0, 10200, 12600);
    struct Case { GateState state; Tint role, ready; };
    for (const Case &c : {Case{GateState::Waiting, Tint::Off, Tint::Purple}, Case{GateState::Alone, Tint::Yellow, Tint::Cyan},
                          Case{GateState::NoMaster, Tint::Green, Tint::Off}, Case{GateState::Master, Tint::White, Tint::Cyan},
                          Case{GateState::Slave, Tint::Blue, Tint::Cyan}}) {
        s.setController(20000, 117, 4, c.state);
        for (uint32_t t = 20000; t < 21000; t += STATUS_BLINK_MS)                 // steady, not blinking
            assert(s.frame(t).ring[STATUS_RING].tint == c.role && s.frame(t).ring[READY_RING].tint == c.ready);
    }
    s.setController(20000, 117, 4, GateState::AudioFault);
    assert(s.frame(20000).ring[STATUS_RING].leds == 0);
    assert(s.frame(20000).ring[READY_RING].tint == Tint::Red && s.frame(20000 + STATUS_BLINK_MS).ring[READY_RING].leds == 0);
    s.setController(20000, 117, 4, GateState::Unknown);                           // a controller that does not say
    assert(s.frame(20000).ring[STATUS_RING].leds == 0 && s.frame(20000).ring[READY_RING].leds == 0);
    s.setController(20000, 117, 4, GateState::Running);                           // a start: every ring dark
    for (auto &r : s.frame(20000).ring) assert(r.leds == 0);
    s.setController(20000, 117, 4, GateState::Master);                            // then silence: purple blinking
    assert(s.frame(20000 + CONTROLLER_STALE_MS - 1).ring[STATUS_RING].tint == Tint::White);
    int purple = 0, dark = 0;
    for (uint32_t t = 30000; t < 31000; t += 50) {
        RingView r = s.frame(t).ring[READY_RING];
        if (r.tint == Tint::Purple) purple++; else if (r.leds == 0) dark++;
    }
    assert(purple == 10 && dark == 10);
    // the clock wrapping round does not matter
    LightView w; w.begin(0xFFFFFFF0u, 10200, 12600); w.setOwn(BatteryLevel::Good, 12600);
    assert(w.checking(0xFFFFFFF5u) && w.checking(100) && !w.checking(0xFFFFFFF0u + CHECK_MS));
}

static void macAddress() {
    uint8_t m[6]; char text[18];
    assert(parseMac("AA:BB:CC:DD:EE:FF", m) && m[0] == 0xAA && m[5] == 0xFF);
    assert(parseMac("  5c-cf-7f-7d-6c-4a \r\n", m) && m[0] == 0x5C && m[5] == 0x4A);
    formatMac(m, text); assert(!strcmp(text, "5C:CF:7F:7D:6C:4A"));
    assert(!macIsZero(m));
    uint8_t zero[6] = {0}; assert(macIsZero(zero));
    uint8_t keep[6] = {1, 2, 3, 4, 5, 6};
    for (const char *b : {"", "AA:BB:CC:DD:EE", "AA:BB:CC:DD:EE:FF:00", "AA:BB:CC:DD:EE:GG", "AABBCCDDEEFF", "AA:BB:CC:DD:EE:F", "AA BB CC DD EE FF", "AA:BB:CC:DD:EE:FF x"}) {
        assert(!parseMac(b, keep));
        assert(keep[0] == 1 && keep[5] == 6);                                   // a bad address leaves the output alone
    }
}

// ---------------------------------------------------------------------------------
// Master and slave: which controller on the bus is in charge
// ---------------------------------------------------------------------------------

// Puts `from`'s message on the bus; true when it made `to` a slave of a new claim.
static bool deliver(const gate::RoleTracker &from, gate::RoleTracker &to, uint32_t now) {
    char line[gate::MAX_MESSAGE];
    gate::RoleMessage m;
    from.format(line, sizeof line);
    assert(gate::parseRole(line, m));
    return to.onMessage(m, now);
}

static void roleMessages() {
    using namespace gate;
    char m[MAX_MESSAGE]; RoleMessage out;
    formatRole(m, sizeof m, 0x2A, BusRole::Master, 7);
    assert(!strcmp(m, "bmx,0000002a,R,1,7,"));
    assert(parseRole(m, out) && out.from == 0x2A && out.role == BusRole::Master && out.claim == 7);
    assert(parseRole("bmx,DEADBEEF,R,2,4294967295,", out) && out.from == 0xDEADBEEF && out.role == BusRole::Slave);
    for (const char *b : {"", "bmx,", "bmx,12345678,P,", "bmx,1234567,R,1,1,", "bmx,12345678,R,3,1,", "bmx,12345678,R,1,",
                          "bmx,12345678,R,1,1", "bmx,12345678,R,1,1,x", "bmx,12345678,R,,1,", "bmx,12345678,R,1,-1,",
                          "xbmx,12345678,R,1,1,"})
        assert(!parseRole(b, out));
}

static void runMessages() {
    using namespace gate;
    char m[MAX_MESSAGE]; RunMessage out; RoleMessage role;
    formatRun(m, sizeof m, 0x2A, 7, RunStep::Ready);
    assert(!strcmp(m, "bmx,0000002a,C,7,1,") && !parseRole(m, role));
    assert(parseRun(m, out) && out.from == 0x2A && out.run == 7 && out.step == RunStep::Ready);
    formatRun(m, sizeof m, 0xDEADBEEF, 65535, RunStep::Go);
    assert(parseRun(m, out) && out.run == 65535 && out.step == RunStep::Go);
    for (const char *b : {"", "bmx,", "bmx,12345678,R,1,1,", "bmx,12345678,C,1,0,", "bmx,12345678,C,1,3,", "bmx,12345678,C,65536,1,",
                          "bmx,12345678,C,1,1", "bmx,12345678,C,1,1,x", "bmx,12345678,C,,1,", "bmx,1234567,C,1,1,"})
        assert(!parseRun(b, out));
}

static void busRole() {
    using namespace gate;
    {   // alone on the bus: holding the pedal does not make a master
        RoleTracker a(1);
        assert(a.role() == BusRole::None && !a.connected(1000) && !a.claim(1000) && a.role() == BusRole::None);
        char line[MAX_MESSAGE]; RoleMessage echo;                  // its own echo is not another controller
        a.format(line, sizeof line);
        assert(parseRole(line, echo) && !a.onMessage(echo, 1000) && !a.connected(1000));
    }
    {   // the controller whose pedal is held becomes master, the others become slaves, each told once
        RoleTracker a(1), b(2), c(3);
        assert(!deliver(a, b, 100) && !deliver(b, a, 100) && !deliver(c, b, 100));
        assert(b.connected(100) && b.claim(200) && b.role() == BusRole::Master && b.masterId() == 2);
        assert(deliver(b, a, 201) && a.role() == BusRole::Slave && a.masterId() == 2);
        assert(deliver(b, c, 201) && c.role() == BusRole::Slave);
        assert(!deliver(b, a, 1200));                              // the same claim again changes nothing
        assert(!deliver(a, b, 1200) && b.role() == BusRole::Master);
        assert(!a.claim(1300) && a.role() == BusRole::Slave);      // a slave cannot take over
        assert(!a.update(1300) && !b.update(99999) && b.role() == BusRole::Master);   // the master stays master
    }
    {   // a slave whose cable is unplugged is on its own again, and joins again when plugged back
        RoleTracker a(1), b(2);
        deliver(a, b, 100); deliver(b, a, 100);
        a.claim(200); deliver(a, b, 201);
        deliver(a, b, 1200); deliver(a, b, 2200);                  // the master keeps saying so
        assert(!b.update(2200 + ROLE_PEER_TIMEOUT_MS - 1) && b.role() == BusRole::Slave);
        assert(b.update(2200 + ROLE_PEER_TIMEOUT_MS) && b.role() == BusRole::None);
        assert(!b.update(2200 + ROLE_PEER_TIMEOUT_MS + 1));        // reported once
        assert(deliver(a, b, 9000) && b.role() == BusRole::Slave); // plugged back: told again
    }
    {   // the master is switched off: slaves that still hear each other are let go too
        RoleTracker a(1), b(2), c(3);
        deliver(a, b, 100); deliver(b, a, 100);
        a.claim(200); deliver(a, b, 201); deliver(a, c, 201);
        deliver(b, c, 3000); deliver(c, b, 3000);
        assert(b.update(201 + ROLE_PEER_TIMEOUT_MS) && c.update(201 + ROLE_PEER_TIMEOUT_MS));
        assert(b.connected(3800) && b.claim(3800) && deliver(b, c, 3801) && c.masterId() == 2);
        assert(deliver(b, a, 3802) && a.role() == BusRole::Slave);  // the old master returns as a slave
    }
    {   // only the master's run steps count, and they show it is still there
        RoleTracker a(1), b(2), c(3);
        deliver(a, b, 100); deliver(b, a, 100);
        a.claim(200); deliver(a, b, 201);
        char line[MAX_MESSAGE]; RunMessage run;
        formatRun(line, sizeof line, 1, 4, RunStep::Ready);
        assert(parseRun(line, run));
        assert(b.onRun(run, 3000) && !c.onRun(run, 3000) && c.connected(3000) && !a.onRun(run, 3000));
        assert(!b.update(3000 + ROLE_PEER_TIMEOUT_MS - 1));
        run.from = 3;
        assert(!b.onRun(run, 3100));
    }
    {   // both pedals at the same moment: one master, the lower id
        RoleTracker a(1), b(2);
        deliver(a, b, 100); deliver(b, a, 100);
        assert(a.claim(200) && b.claim(200));
        assert(!deliver(b, a, 201) && a.role() == BusRole::Master);
        assert(deliver(a, b, 201) && b.role() == BusRole::Slave && b.masterId() == 1);
    }
    {   // a controller switched on later learns who the master is
        RoleTracker a(1), b(2), late(3);
        deliver(a, b, 100); deliver(b, a, 100);
        a.claim(200); deliver(a, b, 201);
        assert(deliver(a, late, 900) && late.role() == BusRole::Slave && late.masterId() == 1);
    }
    {   // the master restarts and is chosen again: its slave follows the newer claim
        RoleTracker a(1), b(2);
        deliver(b, a, 100); deliver(a, b, 100);
        b.claim(200); deliver(b, a, 201);
        RoleTracker restarted(2);
        assert(!deliver(a, restarted, 400) && restarted.role() == BusRole::None);
        assert(restarted.claim(500) && deliver(restarted, a, 501) && a.masterId() == 2);
    }
    {   // silence disconnects, also across the clock wrapping round
        RoleTracker a(1), b(2);
        deliver(b, a, 0xFFFFFF00u);
        assert(a.connected(100) && !a.connected(0xFFFFFF00u + ROLE_PEER_TIMEOUT_MS));
    }
}

// ---------------------------------------------------------------------------------
// A whole controller: pedal, roles and the run (lib/gate_protocol/gate_run.h)
// ---------------------------------------------------------------------------------

constexpr uint32_t WIRE_MS = 3;          // a line takes this long on the cable
constexpr uint32_t READY_MS = 5540, GO_MS = 2556, SPEAK_MS = 1330;   // lengths of the clips in data/

struct Board : gate::RunIo {
    gate::RunController ctl{*this};
    std::vector<Board *> *bus = nullptr;
    const uint32_t *clock = nullptr;
    bool plugged = true, on = true, pedal = false, held = true;
    int  drop = 0;                        // swallow this many of the next run messages addressed to it
    uint32_t soundUntil = 0, random = 4000;
    std::vector<std::pair<gate::Sound, uint32_t>> sounds;
    std::vector<uint32_t> releases, holds, lights;
    std::vector<std::pair<uint32_t, std::string>> inbox;   // arrival time, line
    int sent = 0;

    void send(const char *line) override {
        sent++;
        if (!plugged) return;
        for (Board *other : *bus)
            if (other != this && other->plugged && other->on) other->inbox.push_back({*clock + WIRE_MS, line});
    }
    void play(gate::Sound s) override {
        uint32_t len = s == gate::Sound::Ready ? READY_MS : s == gate::Sound::Go ? GO_MS : s == gate::Sound::None ? 0 : SPEAK_MS;
        soundUntil = *clock + len;
        sounds.push_back({s, *clock});
    }
    bool soundPlaying() override { return (int32_t)(*clock - soundUntil) < 0; }
    void magnet(bool hold) override { held = hold; (hold ? holds : releases).push_back(*clock); }
    void lightGo() override { lights.push_back(*clock); }
    uint32_t randomMs(uint32_t lo, uint32_t hi) override { return random < lo ? lo : random > hi ? hi : random; }
    void log(const char *) override {}

    int heard(gate::Sound s) const { int n = 0; for (auto &x : sounds) n += x.first == s; return n; }
    uint32_t heardAt(gate::Sound s) const { for (auto &x : sounds) if (x.first == s) return x.second; return 0; }
    void forget() { sounds.clear(); releases.clear(); holds.clear(); lights.clear(); }
};

struct World {
    uint32_t now;
    std::vector<Board *> boards;
    Board b[3];
    explicit World(int n, uint32_t start = 1000, int withoutSound = -1, uint32_t dropAtMs = gate::RunTiming{}.dropAtMs) : now(start) {
        gate::RunTiming timing;
        timing.dropAtMs = dropAtMs;
        for (int i = 0; i < n; i++) boards.push_back(&b[i]);
        for (int i = 0; i < n; i++) {
            b[i].bus = &boards;
            b[i].clock = &now;
            b[i].ctl.begin(0x11u * (i + 1), i != withoutSound, timing, now);
        }
    }
    void run(uint32_t ms) {
        for (uint32_t k = 0; k < ms; k++) {
            now++;
            for (Board *x : boards) {
                if (!x->on) continue;
                for (size_t i = 0; i < x->inbox.size();) {
                    if (x->inbox[i].first != now) { i++; continue; }
                    std::string line = x->inbox[i].second;
                    x->inbox.erase(x->inbox.begin() + i);
                    gate::RunMessage m;
                    if (x->drop > 0 && gate::parseRun(line.c_str(), m)) { x->drop--; continue; }
                    x->ctl.heardByte(now);
                    x->ctl.line(line.c_str(), now);
                }
                x->ctl.pedal(x->pedal, now);
                x->ctl.update(now);
            }
        }
    }
    void hold(int i, uint32_t ms) { b[i].pedal = true; run(ms); b[i].pedal = false; run(1); }
    void forget() { for (Board *x : boards) x->forget(); }
    // hold pedal i for 3 s and let the announcements finish
    void master(int i) { hold(i, 3100); run(4000); forget(); }
};

static void runAlone() {
    using namespace gate;
    {   // one controller: half a second on the pedal, voice, random wait, then release as the tones start
        World w(1); Board &a = w.b[0];
        w.run(10);
        w.hold(0, 480);
        assert(a.sounds.empty() && a.ctl.phase() == RunPhase::Idle);                 // a tap starts nothing
        uint32_t t = w.now;
        a.pedal = true; w.run(505);
        assert(a.heard(Sound::Ready) == 1 && a.ctl.phase() == RunPhase::Ready && a.held);
        assert(a.heardAt(Sound::Ready) >= t + 500 && a.heardAt(Sound::Ready) <= t + 502);
        a.pedal = false;
        w.run(READY_MS + 2700);                                                       // voice, then the longest wait
        assert(a.heard(Sound::Go) == 1);
        uint32_t go = a.heardAt(Sound::Go);
        w.run(900);
        assert(a.lights.size() == 1 && a.lights[0] - go <= 1);                        // the light starts with the first beep
        assert(a.releases.size() == 1 && a.releases[0] - go == 360);                  // the magnet in the same moment as the green and the long tone
        assert(a.releases[0] - a.lights[0] >= 359 && a.releases[0] - a.lights[0] <= 361);   // the light's green is 3 steps of 120 ms after its start
        w.run(4100);
        assert(a.holds.size() == 1 && a.holds[0] == a.releases[0] + 4000 && a.held && a.ctl.phase() == RunPhase::Idle);
    }
    {   // a pedal that is down at power-up does nothing until it has been let go
        World w(1); Board &a = w.b[0];
        a.pedal = true; w.run(3000);
        assert(a.sounds.empty());
        a.pedal = false; w.run(10);
        w.hold(0, 600);
        assert(a.heard(Sound::Ready) == 1);
    }
    {   // pressing during a run does nothing, also when it lasts beyond the run
        World w(1); Board &a = w.b[0];
        w.run(10); w.hold(0, 600); w.run(2000);
        a.pedal = true; w.run(20000);
        assert(a.heard(Sound::Ready) == 1 && a.releases.size() == 1 && a.ctl.phase() == RunPhase::Idle);
        a.pedal = false; w.run(10); w.hold(0, 600);
        assert(a.heard(Sound::Ready) == 2);
    }
    {   // without sound it does not start, and keeps quiet on the cable
        World w(2, 1000, 0); Board &a = w.b[0];
        w.run(3000); w.hold(0, 600); w.run(2000);
        assert(a.sounds.empty() && a.releases.empty() && a.sent == 0 && a.held);
    }
}

static void runChoosing() {
    using namespace gate;
    {   // another controller connected and no master yet: a shorter hold starts nothing
        World w(2); Board &a = w.b[0], &b = w.b[1];
        w.run(3000);
        assert(a.ctl.connected(w.now) && a.ctl.role() == BusRole::None);
        b.pedal = true; w.run(1500);
        assert(b.sounds.empty());
        b.pedal = false; w.run(16000);
        assert(b.sounds.empty() && b.releases.empty() && b.lights.empty());
        assert(a.sounds.empty() && a.releases.empty() && a.lights.empty());
    }
    {   // three seconds: that one is master and says so, the others are slaves and say so a second later
        World w(3); Board &a = w.b[0], &b = w.b[1], &c = w.b[2];
        w.run(3000);
        uint32_t t = w.now;
        b.pedal = true; w.run(3005);
        assert(b.ctl.role() == BusRole::Master && b.heardAt(Sound::Master) >= t + 3000 && b.heardAt(Sound::Master) <= t + 3002);
        b.pedal = false; w.run(20);
        assert(a.ctl.role() == BusRole::Slave && c.ctl.role() == BusRole::Slave);
        w.run(4000);
        for (Board *x : {&a, &c}) {
            uint32_t after = x->heardAt(Sound::Slave) - b.heardAt(Sound::Master);
            assert(x->heard(Sound::Slave) == 1 && after >= SPEAK_MS + 1000 && after <= SPEAK_MS + 1010);
        }
        assert(b.heard(Sound::Slave) == 0 && b.releases.empty());
    }
    {   // both pedals held at the same moment: exactly one master
        World w(2); Board &a = w.b[0], &b = w.b[1];
        w.run(3000);
        a.pedal = b.pedal = true; w.run(3200); a.pedal = b.pedal = false; w.run(100);
        assert((a.ctl.role() == BusRole::Master) != (b.ctl.role() == BusRole::Master));
        assert((a.ctl.role() == BusRole::Slave) != (b.ctl.role() == BusRole::Slave));
    }
}

static void runTogether() {
    using namespace gate;
    {   // only the master's pedal does anything, and its run happens on every controller
        World w(3); Board &a = w.b[0], &b = w.b[1], &c = w.b[2];
        w.run(3000); w.master(0);
        w.hold(1, 600); w.run(500); w.hold(1, 4000); w.run(500);
        assert(a.sounds.empty() && b.sounds.empty() && c.sounds.empty() && b.ctl.role() == BusRole::Slave);
        for (int run = 0; run < 3; run++) {
            w.forget();
            w.hold(0, 600);
            w.run(READY_MS + 4000 + 6000);
            for (Board *x : {&a, &b, &c}) {
                assert(x->heard(Sound::Ready) == 1 && x->heard(Sound::Go) == 1);
                assert(x->releases.size() == 1 && x->lights.size() == 1 && x->releases[0] - x->lights[0] == 360);
                assert(x->holds.size() == 1 && x->held && x->ctl.phase() == RunPhase::Idle);
                assert(x->releases[0] - a.releases[0] <= WIRE_MS + 1);                // together
            }
        }
    }
    {   // lost messages: the repeats get through
        World w(2); Board &a = w.b[0], &b = w.b[1];
        w.run(3000); w.master(0);
        b.drop = 2;                                  // the "ready" and its first repeat
        w.hold(0, 600); w.run(2000);
        assert(b.heard(Sound::Ready) == 1);
        b.drop = 2;                                  // the "go" and its first repeat
        w.run(READY_MS + 4000 + 6000);
        assert(a.releases.size() == 1 && b.releases.size() == 1 && b.releases[0] - a.releases[0] <= 30);
    }
    {   // "go" lost completely: the slave stays held, and gives the run up
        World w(2); Board &b = w.b[1];
        w.run(3000); w.master(0);
        w.hold(0, 600); w.run(2000);
        b.drop = 100;
        w.run(20000);
        assert(b.releases.empty() && b.held && b.ctl.phase() == RunPhase::Idle);
    }
    {   // unplugging is how a slave leaves: on its own again, and back when plugged in
        World w(2); Board &a = w.b[0], &b = w.b[1];
        w.run(3000); w.master(0);
        b.plugged = false; w.run(4000);
        assert(b.ctl.role() == BusRole::None && a.ctl.role() == BusRole::Master);
        w.hold(1, 600); w.run(16000);
        assert(b.releases.size() == 1 && a.releases.empty());
        w.forget();
        w.hold(0, 600); w.run(16000);
        assert(a.releases.size() == 1 && b.releases.empty());
        b.plugged = true; w.run(1500);
        assert(b.ctl.role() == BusRole::Slave);
    }
    {   // unplugged halfway through: held stays held, and a voice that is talking is stopped
        World w(2); Board &a = w.b[0], &b = w.b[1];
        w.run(3000); w.master(0);
        w.hold(0, 600); w.run(2000);
        b.plugged = false; w.run(20000);
        assert(a.releases.size() == 1 && b.releases.empty() && b.lights.empty() && b.held);
        assert(b.ctl.phase() == RunPhase::Idle && b.sounds.back().first == Sound::None);
    }
    {   // a slave without sound never drops
        World w(2, 1000, 1); Board &a = w.b[0], &b = w.b[1];
        w.run(3000);
        b.on = true;
        w.hold(0, 600); w.run(16000);                // the silent one is not heard: A is alone and just runs
        assert(a.releases.size() == 1 && b.releases.empty() && b.held);
    }
    {   // the clock wrapping round
        World w(2, 0xFFFFFFFFu - 9000); Board &a = w.b[0], &b = w.b[1];
        w.run(3000); w.master(0);
        w.hold(0, 600); w.run(20000);
        assert(a.releases.size() == 1 && b.releases.size() == 1 && a.held && b.held);
    }
}

static void runRelease() {
    using namespace gate;
    {   // the release is a setting of its own: the light and the sound start together, the magnet dropAtMs later
        for (uint32_t dropAt : {0u, 240u, 300u, 320u, 360u}) {
            World w(1, 1000, -1, dropAt); Board &a = w.b[0];
            w.run(10); w.hold(0, 600);
            w.run(READY_MS + 2700 + 900);
            assert(a.heard(Sound::Go) == 1 && a.lights.size() == 1 && a.releases.size() == 1);
            uint32_t go = a.heardAt(Sound::Go);
            assert(a.lights[0] - go <= 1);                                            // never delayed with the magnet
            assert(a.releases[0] - go == dropAt || (dropAt == 0 && a.releases[0] - go <= 1));
            assert(a.releases[0] - a.lights[0] <= dropAt + 1);
            w.run(4100);
            assert(a.holds.size() == 1 && a.holds[0] == a.releases[0] + 4000 && a.held);   // 4 s counted from the release
        }
    }
    {   // the magnet is still held while the light runs red, yellow, yellow
        World w(1); Board &a = w.b[0];
        w.run(10); w.hold(0, 600);
        while (a.heard(Sound::Go) == 0) w.run(1);
        uint32_t go = a.heardAt(Sound::Go);
        w.run(359 - (w.now - go));                                                    // 1 ms before the release
        assert(w.now - go == 359 && a.lights.size() == 1 && a.releases.empty() && a.held && a.ctl.phase() == RunPhase::Go);
        w.run(2);
        assert(a.releases.size() == 1 && !a.held && a.ctl.phase() == RunPhase::Dropped);
    }
    {   // once the go tones play the gate drops, also if another controller claims to be master just then
        World w(2); Board &a = w.b[0], &b = w.b[1];
        w.run(3000); w.master(0);
        w.hold(0, 600);
        while (b.heard(Sound::Go) == 0) w.run(1);
        w.run(100);
        assert(b.ctl.phase() == RunPhase::Go && b.ctl.following() && b.lights.size() == 1 && b.releases.empty());
        char claim[48];
        formatRole(claim, sizeof(claim), 0x99u, BusRole::Master, 99);                 // a newer master than a
        b.ctl.heardByte(w.now);
        b.ctl.line(claim, w.now);
        assert(b.ctl.phase() == RunPhase::Go && b.releases.empty());                  // not given up
        w.run(2000);
        assert(a.releases.size() == 1 && b.releases.size() == 1 && b.lights.size() == 1);
        assert(b.releases[0] - b.lights[0] == 360);
        assert(b.sounds.back().first != Sound::None || b.heard(Sound::Go) == 1);      // its sound was not cut
    }
    {   // before the go tones a master's new claim still stops a slave: the gate stays held
        World w(2); Board &a = w.b[0], &b = w.b[1];
        w.run(3000); w.master(0);
        w.hold(0, 600); w.run(1500);
        assert(b.ctl.phase() == RunPhase::Ready && b.ctl.following());
        char claim[48];
        formatRole(claim, sizeof(claim), 0x99u, BusRole::Master, 99);
        b.ctl.heardByte(w.now);
        b.ctl.line(claim, w.now);
        assert(b.ctl.phase() == RunPhase::Idle && b.lights.empty());
        w.run(READY_MS + 6000);
        assert(a.releases.size() == 1 && b.releases.empty() && b.lights.empty() && b.held);
    }
}

int main() {
    battery(); lightMessages(); lightView(); macAddress(); roleMessages(); runMessages(); busRole();
    runAlone(); runChoosing(); runTogether(); runRelease();
    puts("all gate host checks passed");
}
