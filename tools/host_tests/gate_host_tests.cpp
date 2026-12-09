// Checks of the gate controller set's hardware-free logic, run on a computer: tools/run-gate-host-tests.sh
// (message formats, who starts, lost messages, simultaneous pedals, battery levels, MAC addresses)
#include <assert.h>
#include <stdio.h>
#include <stdint.h>
#include <string.h>
#include <initializer_list>

#include <gate_protocol.h>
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

int main() {
    gateProtocol(); startCoordinator(); battery(); macAddress();
    puts("all gate host checks passed");
}
