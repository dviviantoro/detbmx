// Checks of auto sleep's hardware-free part (include/idle_sleep.h), run on a computer: tools/run-idle-host-tests.sh
// The record the website writes, and how long it has been quiet. The programs that use it are run for real in
// tools/host_tests/timer (display and checkpoint); this is what both sets, gate controller and light included, share.
#include <assert.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>
#include <initializer_list>

#include <idle_sleep.h>

// ---------------------------------------------------------------------------------
// The record: "DBMI", version 1, minutes (low byte first), check byte
// ---------------------------------------------------------------------------------

static void record() {
    uint8_t r[idle::RECORD_LENGTH];
    uint16_t minutes = 99;

    // laid out by hand, so the format is pinned and not just agreed with itself: 30 minutes
    const uint8_t by_hand[8] = {'D', 'B', 'M', 'I', 1, 30, 0, (uint8_t)(0xA5 ^ 1 ^ 30 ^ 0)};
    assert(idle::readRecord(by_hand, minutes) && minutes == 30);

    for (uint16_t m : {0, 1, 15, 30, 60, 255, 256, 720, 1440}) {   // 255 and 256: the low and the high byte both matter
        idle::makeRecord(m, r);
        minutes = 99;
        assert(idle::readRecord(r, minutes) && minutes == m);
    }
    idle::makeRecord(15, r);
    assert(r[5] == 15 && r[6] == 0);
    idle::makeRecord(1440, r);
    assert(r[5] == (1440 & 0xFF) && r[6] == (1440 >> 8));

    // what is not a record: erased flash, another record (the address of the peer area), damage, too many minutes
    uint8_t erased[idle::RECORD_LENGTH];
    memset(erased, 0xFF, sizeof(erased));
    minutes = 99;
    assert(!idle::readRecord(erased, minutes) && minutes == 99);       // minutes is left alone when there is no record

    const uint8_t peer[8] = {'D', 'B', 'M', 'X', 2, 0, 0, 0};
    assert(!idle::readRecord(peer, minutes));
    const uint8_t gate[8] = {'D', 'B', 'M', 'G', 1, 0, 0, 0};
    assert(!idle::readRecord(gate, minutes));

    idle::makeRecord(30, r);
    r[7] ^= 0x01;                                                      // the check byte
    assert(!idle::readRecord(r, minutes));
    for (int i = 0; i < 8; i++) {                                      // any single flipped bit is noticed
        for (int bit = 0; bit < 8; bit++) {
            idle::makeRecord(30, r);
            r[i] ^= (uint8_t)(1 << bit);
            assert(!idle::readRecord(r, minutes));
        }
    }
    idle::makeRecord(30, r);
    r[4] = 2;                                                          // a later version of the record is not read by this one
    r[7] = idle::recordCheck(r, 7);
    assert(!idle::readRecord(r, minutes));

    idle::makeRecord(idle::MAX_MINUTES + 1, r);                        // a day is the most: more is a mistake, not a time
    assert(!idle::readRecord(r, minutes));
    idle::makeRecord(0xFFFF, r);
    assert(!idle::readRecord(r, minutes));
}

// ---------------------------------------------------------------------------------
// How long it has been quiet
// ---------------------------------------------------------------------------------

static void timer() {
    const uint32_t MIN = idle::MS_PER_MINUTE;
    idle::Timer t;
    assert(!t.enabled() && !t.due(0) && !t.due(0xFFFFFFFFu));          // never begun: never due

    t.begin(1000, 15);
    assert(t.enabled() && t.minutes() == 15);
    assert(!t.due(1000) && !t.due(1000 + 15 * MIN - 1));
    assert(t.due(1000 + 15 * MIN) && t.due(1000 + 15 * MIN + 1) && t.due(1000 + 100 * MIN));
    assert(t.quietMs(1000 + 5000) == 5000);

    t.activity(1000 + 14 * MIN);                                       // something happens: the quiet starts over
    assert(!t.due(1000 + 15 * MIN) && !t.due(1000 + 29 * MIN - 1) && t.due(1000 + 29 * MIN));

    // activity stamped with an older time (a crossing that was handled late) cannot bring the quiet time back
    t.activity(1000 + 20 * MIN);
    t.activity(1000 + 19 * MIN);
    assert(t.quietMs(1000 + 21 * MIN) == MIN);

    // "never"
    idle::Timer never;
    never.begin(0, 0);
    assert(!never.enabled() && !never.due(0xFFFFFFFFu) && never.minutes() == 0);

    // the three choices of the website, and the longest the record allows
    for (uint16_t m : {15, 30, 60, 1440}) {
        idle::Timer x;
        x.begin(0, m);
        assert(!x.due(m * MIN - 1) && x.due(m * MIN));
    }

    // millis() wraps round after 49.7 days: only differences count
    {
        idle::Timer w;
        const uint32_t start = 0xFFFFFFFFu - 5 * MIN;                  // 5 minutes before the wrap
        w.begin(start, 15);
        assert(!w.due(start + 14 * MIN) && w.due(start + 15 * MIN));   // both sides of the wrap
        w.activity(start + 10 * MIN);                                  // after the wrap
        assert(!w.due(start + 24 * MIN) && w.due(start + 25 * MIN));
        w.activity(start + 9 * MIN);                                   // older: ignored
        assert(w.due(start + 25 * MIN));
    }
}

// ---------------------------------------------------------------------------------
// Battery or cable
// ---------------------------------------------------------------------------------

static void battery() {
    assert(!idle::onBattery(0) && !idle::onBattery(4999));             // USB power, or no divider fitted
    assert(idle::onBattery(5000) && idle::onBattery(9000) && idle::onBattery(12600));
}

int main() {
    record(); timer(); battery();
    puts("all idle sleep host checks passed");
}
