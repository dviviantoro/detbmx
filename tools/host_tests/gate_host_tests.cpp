// Checks of the gate controller set's hardware-free logic, run on a computer: tools/run-gate-host-tests.sh
// (message formats, who starts, lost messages, simultaneous pedals, master and slave, battery levels, MAC addresses)
#include <assert.h>
#include <stdio.h>
#include <stdint.h>
#include <string.h>
#include <initializer_list>

#include <gate_protocol.h>
#include <gate_role.h>
#include <light_view.h>
#include <start_coordinator.h>
#include <battery_level.h>
#include <mac_address.h>

// ---------------------------------------------------------------------------------
// Gate messages
// ---------------------------------------------------------------------------------

static void gateProtocol() {
    using namespace gate;
    char m[MAX_MESSAGE]; BusMessage out;

    formatPresence(m, sizeof m, 0xDEADBEEF);
    assert(parseBus(m, out) && out.kind == BusKind::Presence && out.from == 0xDEADBEEF);
    formatPresence(m, sizeof m, 0x0000002A);
    assert(!strcmp(m, "bmx,0000002a,P,") && parseBus(m, out) && out.from == 0x2A);

    for (uint32_t d : {RANDOM_DELAY_MIN_MS, 4321u, RANDOM_DELAY_MAX_MS}) {
        formatStart(m, sizeof m, 0x12345678, d, 65535);
        assert(parseBus(m, out) && out.kind == BusKind::Start && out.from == 0x12345678 && out.delayMs == d && out.nonce == 65535);
    }
    formatAck(m, sizeof m, 0xABCDEF01, 0);
    assert(parseBus(m, out) && out.kind == BusKind::Ack && out.from == 0xABCDEF01 && out.nonce == 0);
    assert(parseBus("bmx,ABCDEF01,A,7,", out) && out.from == 0xABCDEF01);        // upper case id is fine

    for (const char *b : {"", "bmx", "bmx,", "bmx,1234567,P,", "bmx,123456789,P,", "bmx,1234567g,P,", "bmx,12345678,P", "bmx,12345678,P,x",
                          "bmx,12345678,Q,", "bmx,12345678,S,3000,5", "bmx,12345678,S,3000,5,x", "bmx,12345678,S,1999,5,",
                          "bmx,12345678,S,6001,5,", "bmx,12345678,S,-3000,5,", "bmx,12345678,S,3000,65536,", "bmx,12345678,S,3000,,",
                          "bmx,12345678,S,,5,", "bmx,12345678,S,3000x,5,", "bmx,12345678,A,", "bmx,12345678,A,99999999999,",
                          "xbmx,12345678,P,", "bmx_cp,12345678,0,", "bmx_gate_1,3000,"})
        assert(!parseBus(b, out));

    int n = formatLightGo(m, sizeof m);
    assert(isLightGo((const uint8_t *)m, n) && isLightGo((const uint8_t *)m, n + 1) && !isLightGo((const uint8_t *)m, n - 1));
    n = formatLightPing(m, sizeof m);
    assert(!isLightGo((const uint8_t *)m, n) && !isLightGo((const uint8_t *)m, n + 1) && !isLightGo((const uint8_t *)m, 0));
}

// ---------------------------------------------------------------------------------
// Two controllers on a bus: who starts, repeats, lost messages, simultaneous pedals
// ---------------------------------------------------------------------------------

using gate::StartCoordinator;
using Role = StartCoordinator::Role;

struct Node {
    uint32_t id;
    StartCoordinator c;
    bool running = false;          // a run is under way
    uint32_t delayMs = 0;          // the delay it runs with
    int runsStarted = 0;
    int acksSent = 0;
    explicit Node(uint32_t i) : id(i), c(i) {}

    // returns the START to put on the bus, if one is due
    bool pedal(uint16_t nonce, uint32_t delay, uint32_t now) {
        if (!c.beginAsMaster(nonce, delay, now)) return false;
        running = true; delayMs = delay; runsStarted++;     // master starts as soon as it has sent
        return true;
    }
    // receive a START; returns true if an ACK must be sent
    bool receiveStart(uint32_t from, uint16_t nonce, uint32_t delay, uint32_t now, bool canYield = true) {
        auto d = c.onStart(from, nonce, delay, canYield, now);
        if (d.beginRun) { running = true; delayMs = d.delayMs; runsStarted++; }
        if (d.sendAck) acksSent++;
        return d.sendAck;
    }
    void finish() { c.finish(); running = false; }
};

static void startCoordinator() {
    const uint32_t A = 5, B = 9;     // A has the lower id

    {   // one pedal: the other gate follows, then the repeats stop
        Node a(A), b(B); uint32_t t = 1000;
        assert(a.pedal(100, 4000, t) && a.c.role() == Role::Master);
        assert(a.c.shouldResend(t) && a.c.sends() == 1);
        assert(b.receiveStart(A, 100, 4000, t + 2) && b.c.role() == Role::Slave && b.running && b.delayMs == 4000);
        a.c.onAck(B, 100);
        assert(a.c.acked() && !a.c.shouldResend(t + 1000));
        assert(!b.pedal(7, 3000, t + 50));                        // a controller already in a run cannot start another
    }
    {   // the START is lost twice: it is repeated every 80 ms, never earlier
        Node a(A), b(B); uint32_t t = 0;
        a.pedal(1, 3000, t);
        assert(a.c.shouldResend(t));                              // lost
        assert(!a.c.shouldResend(t + 79));
        assert(a.c.shouldResend(t + 80));                         // lost
        assert(!a.c.shouldResend(t + 100));
        assert(a.c.shouldResend(t + 160));
        assert(b.receiveStart(A, 1, 3000, t + 162) && b.running);
        a.c.onAck(B, 1);
        assert(!a.c.shouldResend(t + 1000));
    }
    {   // only the ACK is lost: the repeat is acknowledged again but does not restart the run
        Node a(A), b(B); uint32_t t = 0;
        a.pedal(2, 5000, t); a.c.shouldResend(t);
        assert(b.receiveStart(A, 2, 5000, t + 1) && b.runsStarted == 1);
        assert(a.c.shouldResend(t + 80));
        assert(b.receiveStart(A, 2, 5000, t + 81) && b.runsStarted == 1 && b.acksSent == 2);
    }
    {   // nobody answers: it gives up after 8 sends and runs alone
        Node a(A); uint32_t t = 0; int sent = 0;
        a.pedal(3, 2500, t);
        for (uint32_t k = 0; k < 100; k++) if (a.c.shouldResend(t + k * 80)) sent++;
        assert(sent == StartCoordinator::MAX_SENDS && !a.c.acked() && a.running);
    }
    {   // both pedals at once: the lower id stays master, the other follows its delay
        Node a(A), b(B); uint32_t t = 0;
        a.pedal(10, 3000, t); b.pedal(20, 5500, t);
        a.c.shouldResend(t); b.c.shouldResend(t);
        assert(!a.receiveStart(B, 20, 5500, t + 2));              // A ignores B
        assert(a.c.role() == Role::Master && a.delayMs == 3000);
        assert(b.receiveStart(A, 10, 3000, t + 2));               // B yields and acknowledges
        assert(b.c.role() == Role::Slave && b.delayMs == 3000 && b.runsStarted == 2);
        a.c.onAck(B, 10);
        assert(a.c.acked() && !b.c.shouldResend(t + 500));        // B stops repeating its own START
    }
    {   // both pedals at once and the first STARTs collide: a repeat gets through and settles it
        Node a(A), b(B); uint32_t t = 0;
        a.pedal(10, 3000, t); b.pedal(20, 5500, t);
        a.c.shouldResend(t); b.c.shouldResend(t);                 // both lost in the collision
        assert(!a.c.shouldResend(t + 79) && !b.c.shouldResend(t + 79));
        assert(b.c.shouldResend(t + 80));                         // B repeats first; A hears it and ignores it
        assert(!a.receiveStart(B, 20, 5500, t + 82) && a.c.role() == Role::Master);
        assert(a.c.shouldResend(t + 83));                         // A repeats; B yields
        assert(b.receiveStart(A, 10, 3000, t + 85) && b.c.role() == Role::Slave && b.delayMs == 3000);
    }
    {   // too late to yield: a run that has reached "go" is never taken over
        Node a(A), b(B); uint32_t t = 0;
        b.pedal(20, 5500, t);
        assert(!b.receiveStart(A, 10, 3000, t + 6000, /*canYield*/ false));
        assert(b.c.role() == Role::Master && b.delayMs == 5500);
    }
    {   // a follower ignores a second master while it follows the first
        Node a(A), b(B);
        assert(b.receiveStart(A, 1, 3000, 0));
        assert(!b.receiveStart(0x77, 9, 4000, 10) && b.delayMs == 3000);
    }
    {   // our own echo on the bus is ignored
        Node a(A); a.pedal(1, 3000, 0);
        assert(!a.receiveStart(A, 1, 3000, 1) && a.runsStarted == 1);
        a.c.onAck(A, 1); assert(!a.c.acked());
    }
    {   // after a run: a late repeat is not a new run, a new nonce is
        Node a(A), b(B);
        assert(b.receiveStart(A, 50, 3000, 0)); b.finish();
        assert(b.c.role() == Role::None);
        assert(b.receiveStart(A, 50, 3000, 15000) && b.runsStarted == 1);   // repeat: only acknowledged
        assert(b.receiveStart(A, 51, 4000, 16000) && b.runsStarted == 2 && b.delayMs == 4000);
    }
    {   // a wrong acknowledgement does not count
        Node a(A); a.pedal(5, 3000, 0);
        a.c.onAck(B, 6); assert(!a.c.acked());
        a.c.onAck(B, 5); assert(a.c.acked());
    }
    {   // millis() wrapping around must not break the timing
        Node a(A); uint32_t t = 0xFFFFFFF0u;
        a.pedal(1, 3000, t);
        assert(a.c.shouldResend(t) && !a.c.shouldResend(t + 40) && a.c.shouldResend(t + 80));
    }
}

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
    assert(isLightGo(reinterpret_cast<const uint8_t *>("bmx_light,1,"), 12));
    assert(!isLightGo(reinterpret_cast<const uint8_t *>("bmx_light,0,117,4,"), 18));

    for (const char *b : {"", "bmx_light", "bmx_light,", "bmx_light,3,", "bmx_light,x,", "bmx_light,0,117,", "bmx_light,0,117,5,",
                          "bmx_light,0,1000,4,", "bmx_light,0,117,4,x", "bmx_light,0,-1,4,", "bmx_light,0,,4,", "bmx_light,01,",
                          "bmx_cp,12345678,0,", "xbmx_light,1,"})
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
    // at power-up the controller is not known yet: three purple LEDs on its ring, the own gauge is there
    View f = v.frame(T0 + 10);
    assert(v.checking(T0 + 10));
    assert(f.ring[0].leds == 0 && f.ring[1].leds == 0);
    assert(f.ring[CONTROLLER_RING].tint == Tint::Purple && f.ring[CONTROLLER_RING].leds == UNKNOWN_LEDS);
    assert(f.ring[OWN_RING].tint == Tint::Green && f.ring[OWN_RING].leds == 9);
    // the controller answers with 11.0 V, medium
    v.setController(T0 + 600, 110, 3);
    f = v.frame(T0 + 700);
    assert(f.ring[CONTROLLER_RING].tint == Tint::Yellow && f.ring[CONTROLLER_RING].leds == 5);
    // the check ends after CHECK_MS: with two healthy batteries nothing is shown
    assert(v.checking(T0 + CHECK_MS - 1) && !v.checking(T0 + CHECK_MS));
    v.setController(T0 + CHECK_MS, 110, 3);
    f = v.frame(T0 + CHECK_MS + 100);
    for (auto &r : f.ring) assert(r.leds == 0 && r.tint == Tint::Off);
    // a low battery flashes briefly every two seconds; a nearly empty one blinks
    v.setOwn(BatteryLevel::Low, 10500);
    uint32_t base = (T0 + CHECK_MS + 2000) / LOW_FLASH_PERIOD_MS * LOW_FLASH_PERIOD_MS;      // start of a period
    v.setController(base, 110, 3);
    assert(v.frame(base + 10).ring[OWN_RING].tint == Tint::Red && v.frame(base + 10).ring[OWN_RING].leds == 2);
    assert(v.frame(base + LOW_FLASH_ON_MS).ring[OWN_RING].leds == 0);
    assert(v.frame(base + 1000).ring[OWN_RING].leds == 0);
    v.setOwn(BatteryLevel::Critical, 9800);
    int on = 0, off = 0;
    for (uint32_t t = base; t < base + 1000; t += 50) (v.frame(t).ring[OWN_RING].leds ? on : off)++;
    assert(on > 0 && off > 0 && on == off);
    assert(v.frame(base).ring[OWN_RING].tint == Tint::Red && v.frame(base).ring[OWN_RING].leds == 1);
    // the controller goes quiet: its ring is not trusted any more, and shows nothing outside a check
    v.setOwn(BatteryLevel::Good, 12000);
    v.setController(base, 90, 1);
    assert(v.frame(base + 100).ring[CONTROLLER_RING].leds > 0 || ((base + 100) / CRITICAL_BLINK_MS) % 2 == 1);
    assert(v.frame(base + CONTROLLER_STALE_MS + 10).ring[CONTROLLER_RING].leds == 0);
    // a check on request
    v.requestCheck(base + 10000);
    f = v.frame(base + 10010);
    assert(f.ring[CONTROLLER_RING].tint == Tint::Purple && f.ring[OWN_RING].tint == Tint::Green);
    // no reading from this light itself: purple in a check, nothing otherwise
    v.setOwn(BatteryLevel::Unknown, 0);
    assert(v.frame(base + 10020).ring[OWN_RING].tint == Tint::Purple && v.frame(base + 10020).ring[OWN_RING].leds == UNKNOWN_LEDS);
    assert(v.frame(base + 10000 + CHECK_MS + 10).ring[OWN_RING].leds == 0);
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

int main() {
    gateProtocol(); startCoordinator(); battery(); lightMessages(); lightView(); macAddress(); roleMessages(); runMessages(); busRole();
    puts("all gate host checks passed");
}
