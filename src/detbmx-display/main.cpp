#include <Arduino.h>
#include <WiFi.h>
#include <esp_now.h>
#include <esp_wifi.h>
#include "protocol.h"
#include "battery.h"
#include "radio.h"
#include "clock_sync.h"
#include "idle_sleep.h"
#include "deep_sleep.h"
#include <board_update.h>

// Race timer display: ESP32-C3 + large 4-digit 7-segment (74HC595 driver board), laid out M M : S S
//
// Two unlabeled checkpoints send ESP-NOW triggers. The FIRST checkpoint triggered starts the timer,
// the OTHER checkpoint stops it (so you can swap them around freely).
//
// The next rider needs no reset: once a race is finished, the first crossing of EITHER checkpoint clears the
// finished time and starts the timer again. Crossings in the first RESTART_LOCKOUT_MS after the finish are
// ignored: they are the same rider still passing (rear wheel, a trailing arm), not a new one.
//
// Button (3V3 to GPIO BUTTON_PIN, pulled down by a resistor):  short press = reset      long press (1.5 s) = next mode
//   A reset is still needed to cancel a race that is running, and to see the status screens (link, battery) again.
// Modes (shown briefly as "P1", "P2", "P3" after a long press):
//   1 STOPWATCH : counts up, SS.hh below 100 s, then MM:SS
//   2 COUNTDOWN : counts down from COUNTDOWN_SECONDS (MM:SS), blinks 0.00 at zero
//   3 TEST      : all digits cycle 0-9 (checks the display)
//
// Before a race (state READY) the display cycles through status screens:
//   "1o2o"  link:    checkpoint 1 and 2. o = ready, - = no signal for LINK_TIMEOUT_MS,
//                    E = distance sensor not available, r = idle distance out of range
//   "b0:85" battery: b + device (0 = this display, 1 / 2 = checkpoints) + percent 0 - 99,
//                    "--" = no reading (checkpoint not connected, or no battery on that board)
//   " 0.00" ready:   the timer start value (no zero in front of a time)
// Checkpoints are numbered 1 and 2 in the order they were first heard.
//
// The display is the one place that tells whether the system is ready. A checkpoint is READY when it is
// connected, its sensor works and it says so itself (FLAG_READY): a board has stood still behind its beam
// for 5 s inside its range (30 - 180 cm unless set otherwise).
// While a checkpoint is NOT ready, its half of the display blinks on every screen before the race:
//   digits 1-2 blink = checkpoint 1 not ready      digits 3-4 blink = checkpoint 2 not ready
// Nothing blinking = both checkpoints ready. A checkpoint that is not ready sends no crossings; the display
// itself locks nothing and times whatever it receives.
//
// Low battery (below LOW_BATTERY_PCT): that battery's screen blinks. LOW_BATTERY_DOTS (off) can also blink
// a dot on every screen: dot 1 = checkpoint 1, dot 2 = checkpoint 2, dot 4 = this display. Dot 2 is also the
// lower half of the colon / the decimal point, so it then blinks with the time.
//
// Serial (115200): r = reset, m = next mode, a / b = simulate a trigger of checkpoint A / B,
//                  A / B = simulate a heartbeat of a ready checkpoint (test without hardware).
// The serial log also reports when a checkpoint becomes ready / not ready and why.
//
// Registering: the checkpoints are flashed with THIS display's address, so they send to it alone. The display
// repeats "DETBMX timer=7C:DF:A1:00:42:18" on the serial port every ADDRESS_LINE_MS; the guide page reads that
// line so you do not have to copy the address by hand.
//
// Auto sleep: when nothing has happened for the time chosen on the guide page (15 / 30 / 60 minutes, written into the
// "idle" flash area while the display is installed), the display goes dark and into deep sleep, to save the battery.
// A crossing, a press of the button, a checkpoint that becomes ready or a command over USB all count as something
// happening; the checkpoints' heartbeat does not. It never sleeps on USB power (no battery to measure). To wake it,
// switch it off and on. Nothing chosen = it never sleeps.

#define NUM_DIGITS 4

// ---------- Pins ----------
#define PIN_DATA   4
#define PIN_CLK    5
#define PIN_LATCH  6
#define BUTTON_PIN 0          // button between 3V3 and this pin, 10 k to GND: HIGH while pressed

// ---------- Display settings ----------
#define SEG_ACTIVE_HIGH     true
#define MSB_FIRST           true
#define REVERSE_DIGITS      true   // digit 1 is leftmost
#define ROTATED_DIGITS_MASK 0x04   // digit 3 (index 2) is mounted upside down

// ---------- Timer settings ----------
#define COUNTDOWN_SECONDS   300    // countdown mode start value (max 5999)
#define MIN_RACE_MS         200    // ignore a "finish" trigger this soon after the start
#define RESTART_LOCKOUT_MS  3000   // after a finish, crossings this soon are the same rider: they do not start a new race
#define LONG_PRESS_MS       1500
#define LINK_TIMEOUT_MS     3500   // checkpoint counts as disconnected after this long without a packet
#define READY_INDICATOR     true   // false switches the blinking "not ready" halves off
#define READY_BLINK_MS      500    // digits are shown for this long, then blank for this long
#define LOW_BATTERY_PCT     15     // below this that battery's page blinks
#define LOW_BATTERY_CLEAR_PCT 18   // the dot only stops again at or above this (no flicker near the limit)
#define LOW_BATTERY_DOTS    false  // true also blinks a dot on every screen while a battery is low
#define NO_BATTERY_MV       5000   // below this there is no battery to measure (USB power, or no divider)
#define DOT_BLINK_MS        400    // dot is on for this long, then off for this long
#define ADDRESS_LINE_MS     2000   // how often the serial port repeats this display's address
#define REPORT_MS           5000   // how often the serial port says what each checkpoint reports
#define IDLE_SLEEP_MIN_DEFAULT 0   // minutes of nothing before it sleeps, when the installer chose none. 0 = never

// ---------- Battery of this display unit (see include/battery.h) ----------
#define BATTERY_ADC_PIN        1      // ESP32-C3 ADC1 pin (GPIO 0-4)
#define BATTERY_DIVIDER_RATIO  6.5556f // (R1 + R2) / R2 = (100k + 18k) / 18k, for the 3S pack

idle::Timer idleTimer;   // how long nothing has happened

// Logical segment bits used in the font: a=0 b=1 c=2 d=3 e=4 f=5 g=6 dp=7
const uint8_t FONT[10] = {0x3F, 0x06, 0x5B, 0x4F, 0x66, 0x6D, 0x7D, 0x07, 0x7F, 0x6F};
const uint8_t SEG_P = 0x73;
const uint8_t SEG_DP = 0x80;
const uint8_t SEG_B = 0x7C;      // lowercase b
const uint8_t SEG_O = 0x5C;      // lowercase o
const uint8_t SEG_MINUS = 0x40;
const uint8_t SEG_E = 0x79;      // E: sensor not available
const uint8_t SEG_R = 0x50;      // lowercase r: connected, but its board is not (yet) in place

// Measured with the bit test: hardware bit 0..7 lights C, D, E, G, F, DP, A, B.
// Hardware bit for each logical segment (a b c d e f g dp):
const uint8_t HW_BIT[8] = {6, 7, 0, 1, 2, 4, 3, 5};

uint8_t frame[NUM_DIGITS];  // logical segments, frame[0] = leftmost digit
uint8_t shown[NUM_DIGITS];  // what is currently on the display

// ======================= Display driver =======================
uint8_t rotate180(uint8_t v) {  // a<->d, b<->e, c<->f; g and dp stay
  return (v & 0xC0) | ((v & 0x07) << 3) | ((v >> 3) & 0x07);
}

uint8_t toHardware(int idx, uint8_t v) {
  if (ROTATED_DIGITS_MASK & (1 << idx)) v = rotate180(v);
  uint8_t out = 0;
  for (uint8_t s = 0; s < 8; s++)
    if (v & (1 << s)) out |= 1 << HW_BIT[s];
  return out;
}

void shiftByte(uint8_t v) {
  if (!SEG_ACTIVE_HIGH) v = ~v;
  for (uint8_t i = 0; i < 8; i++) {
    digitalWrite(PIN_DATA, MSB_FIRST ? (v & 0x80) : (v & 0x01));
    digitalWrite(PIN_CLK, HIGH);
    digitalWrite(PIN_CLK, LOW);
    if (MSB_FIRST) v <<= 1; else v >>= 1;
  }
}

void refresh() {
  digitalWrite(PIN_LATCH, LOW);
  for (int i = 0; i < NUM_DIGITS; i++) {
    int idx = REVERSE_DIGITS ? i : (NUM_DIGITS - 1 - i);
    shiftByte(toHardware(idx, frame[idx]));
  }
  digitalWrite(PIN_LATCH, HIGH);
  digitalWrite(PIN_LATCH, LOW);
  memcpy(shown, frame, NUM_DIGITS);
}

void clearFrame() { memset(frame, 0, NUM_DIGITS); }

// ======================= ESP-NOW events =======================
#define EV_SIZE 16
// t = when the packet arrived (this clock); sentMs / eventMs = the checkpoint's clock.
struct Event { uint8_t mac[6]; uint8_t type; uint16_t seq; uint32_t t; uint16_t mv; uint8_t pct; uint16_t dist; uint8_t flags;
               uint32_t sentMs; uint32_t eventMs; uint16_t boardMinMm; uint16_t boardMaxMm; };
Event events[EV_SIZE];
volatile uint8_t evHead = 0, evTail = 0;

void pushEvent(const uint8_t *mac, uint8_t type, uint16_t seq, uint16_t mv, uint8_t pct, uint16_t dist, uint8_t flags,
               uint32_t sentMs, uint32_t eventMs, uint16_t boardMinMm, uint16_t boardMaxMm) {
  uint8_t next = (evHead + 1) % EV_SIZE;
  if (next == evTail) return;  // full, drop
  memcpy(events[evHead].mac, mac, 6);
  events[evHead].type = type;
  events[evHead].seq = seq;
  events[evHead].t = millis();  // timestamp as early as possible
  events[evHead].mv = mv;
  events[evHead].pct = pct;
  events[evHead].dist = dist;
  events[evHead].flags = flags;
  events[evHead].sentMs = sentMs;
  events[evHead].eventMs = eventMs;
  events[evHead].boardMinMm = boardMinMm;
  events[evHead].boardMaxMm = boardMaxMm;
  evHead = next;
}

volatile int oddLength = 0;   // size of a message of ours that does not fit; reported from loop()
uint8_t oddMac[6];

void onRecv(const esp_now_recv_info_t *info, const uint8_t *data, int len) {
  if (len != sizeof(CheckpointPacket)) {
    if (len >= 2 && data[0] == PACKET_MAGIC && !oddLength) {
      memcpy(oddMac, info->src_addr, 6);
      oddLength = len;
    }
    return;
  }
  CheckpointPacket p;
  memcpy(&p, data, sizeof(p));
  if (p.magic != PACKET_MAGIC || (p.type != PKT_TRIGGER && p.type != PKT_STATUS)) return;
  pushEvent(info->src_addr, p.type, p.seq, p.batteryMv, p.batteryPct, p.distanceMm, p.flags, p.sentMs, p.eventMs,
            p.boardMinMm, p.boardMaxMm);
}

// ======================= Timer state =======================
enum Mode { MODE_STOPWATCH, MODE_COUNTDOWN, MODE_TEST, MODE_COUNT };
enum State { ST_READY, ST_RUNNING, ST_STOPPED };

Mode mode = MODE_STOPWATCH;
State state = ST_READY;
uint32_t startMs = 0, stopMs = 0;
int startSlot = -1;
bool timeUp = false;
uint32_t bannerUntil = 0;

// Every checkpoint heard so far. Slot 0 / 1 = "checkpoint 1" / "checkpoint 2" on the status screens.
struct Source {
  uint8_t mac[6];
  uint16_t lastSeq;
  bool used;
  uint32_t lastSeen;   // millis() of the last packet of any type
  uint16_t mv;
  uint8_t pct;
  uint16_t idleMm;     // idle distance from the last heartbeat (0 = sensor unavailable, 8190 = nothing in range)
  uint8_t flags;       // FLAG_* of the last packet
  uint16_t boardMinMm, boardMaxMm;   // the range set for this checkpoint
  ClockSync clock;     // its clock, translated into this one
} sources[4];

uint16_t ownMv = 0;      // this display's own battery
uint8_t ownPct = 0;

int sourceSlot(const uint8_t *mac) {
  for (int i = 0; i < 4; i++)
    if (sources[i].used && memcmp(sources[i].mac, mac, 6) == 0) return i;
  for (int i = 0; i < 4; i++)
    if (!sources[i].used) {
      sources[i].used = true;
      memcpy(sources[i].mac, mac, 6);
      sources[i].lastSeq = 0xFFFF;
      sources[i].lastSeen = 0;
      Serial.printf("new detbmx-checkpoint %d: %02X:%02X:%02X:%02X:%02X:%02X\n", i + 1,
                    mac[0], mac[1], mac[2], mac[3], mac[4], mac[5]);
      return i;
    }
  return -1;
}

bool connected(int slot, uint32_t now) {
  return sources[slot].used && now - sources[slot].lastSeen < LINK_TIMEOUT_MS;
}

// Why a checkpoint is (not) ready for a race.
enum SensorState { SS_OFFLINE, SS_FAULT, SS_RANGE, SS_READY };

SensorState sensorState(int slot, uint32_t now) {
  if (!connected(slot, now)) return SS_OFFLINE;                       // no signal
  if (sources[slot].flags & FLAG_SENSOR_FAULT) return SS_FAULT;       // sensor unplugged / failed
  if (!(sources[slot].flags & FLAG_READY)) return SS_RANGE;           // board not in place, or not still yet
  return SS_READY;
}

void updateOwnBattery() {
  ownMv = readBatteryMv(BATTERY_ADC_PIN, BATTERY_DIVIDER_RATIO);
  ownPct = batteryPercentFromMv(ownMv);
}

void resetTimer() {
  state = ST_READY;
  timeUp = false;
  startSlot = -1;
  for (int i = 0; i < 4; i++) sources[i].lastSeq = 0xFFFF;
  Serial.println("reset -> ready");
}

void nextMode() {
  mode = (Mode)((mode + 1) % MODE_COUNT);
  resetTimer();
  bannerUntil = millis() + 1200;
  Serial.printf("mode %d\n", mode + 1);
}

void handleEvent(const Event &e) {
  int s = sourceSlot(e.mac);
  if (s < 0) return;

  // Any packet proves the checkpoint is alive and carries its battery level and sensor health.
  sources[s].lastSeen = e.t;
  sources[s].mv = e.mv;
  sources[s].pct = e.pct;
  sources[s].flags = e.flags;
  sources[s].boardMinMm = e.boardMinMm;
  sources[s].boardMaxMm = e.boardMaxMm;
  sources[s].clock.add(e.sentMs, e.t);
  if (e.type == PKT_STATUS) sources[s].idleMm = e.dist;   // heartbeat: carries the idle distance
  if (e.type != PKT_TRIGGER) return;
  idleTimer.activity(e.t);                  // a rider went through, whatever is done with it below

  if (sources[s].lastSeq == e.seq) return;  // repeat of an already handled trigger
  sources[s].lastSeq = e.seq;

  if (mode == MODE_TEST) return;
  const uint32_t at = sources[s].clock.toLocal(e.eventMs);   // when it happened, not when the message got here
  const unsigned long late = e.t - at;
  // After a finished race (or a countdown that ran out) the next crossing starts a new race by itself.
  // Not within RESTART_LOCKOUT_MS of the finish though: that is the rider who just finished still passing.
  const bool restart = state == ST_STOPPED;
  if (restart && (int32_t)(at - stopMs) <= RESTART_LOCKOUT_MS) {
    Serial.printf("crossing ignored: %ld ms after the finish, the same rider is still passing\n", (long)(int32_t)(at - stopMs));
    return;
  }
  if (state == ST_READY || restart) {
    startSlot = s;
    startMs = at;
    timeUp = false;
    state = ST_RUNNING;
    Serial.printf("START by detbmx-checkpoint %02X:%02X  (heard %lu ms after the crossing%s)\n", e.mac[4], e.mac[5], late,
                  restart ? ", the finished time is cleared" : "");
  } else if (state == ST_RUNNING && s != startSlot && (int32_t)(at - startMs) > MIN_RACE_MS) {
    stopMs = at;
    state = ST_STOPPED;
    Serial.printf("FINISH by detbmx-checkpoint %02X:%02X  time = %lu ms  (heard %lu ms after the crossing)\n",
                  e.mac[4], e.mac[5], (unsigned long)(stopMs - startMs), late);
  }
}

// ======================= Rendering =======================
// The first place of the time: left blank instead of showing a zero.
uint8_t leading(uint32_t tens) { return tens ? FONT[tens] : 0; }

// ms < 100 s -> SS.hh,  otherwise MM:SS.  roundUp: for countdowns (show 5:00 for the first second).
void renderMs(uint32_t ms, bool roundUp) {
  if (ms < 100000UL) {
    uint32_t s = ms / 1000, hh = (ms % 1000) / 10;
    frame[0] = leading(s / 10);
    frame[1] = FONT[s % 10] | SEG_DP;
    frame[2] = FONT[hh / 10];
    frame[3] = FONT[hh % 10];
  } else {
    uint32_t total = roundUp ? (ms + 999) / 1000 : ms / 1000;
    if (total > 5999) total = 5999;
    uint32_t m = total / 60, s = total % 60;
    frame[0] = leading(m / 10);
    frame[1] = FONT[m % 10] | SEG_DP;  // dp of digit 2 + dp of digit 3 = colon
    frame[2] = FONT[s / 10] | SEG_DP;
    frame[3] = FONT[s % 10];
  }
}

// Start value shown when ready.
void renderReadyTime() {
  if (mode == MODE_COUNTDOWN) renderMs(COUNTDOWN_SECONDS * 1000UL, true);
  else renderMs(0, false);
}

// One letter for a checkpoint: o = ready, - = offline, E = sensor not available, r = out of range
uint8_t stateGlyph(int slot, uint32_t now) {
  switch (sensorState(slot, now)) {
    case SS_READY: return SEG_O;
    case SS_FAULT: return SEG_E;
    case SS_RANGE: return SEG_R;
    default:       return SEG_MINUS;
  }
}

// "1o2o": checkpoint 1 and 2 status
void renderLink(uint32_t now) {
  frame[0] = FONT[1];
  frame[1] = stateGlyph(0, now);
  frame[2] = FONT[2];
  frame[3] = stateGlyph(1, now);
}

// "b1:85": battery of device `id` (0 = this display, 1 / 2 = checkpoints), 0 - 99 %.
// "b1:--" = no reading: not connected (mv = 0), or nothing on its battery pin.
void renderBattery(int id, uint16_t mv, uint8_t pct, uint32_t now) {
  const bool known = mv >= NO_BATTERY_MV;
  if (known && pct < LOW_BATTERY_PCT && (now / 400) % 2 == 1) return;  // blink when low
  frame[0] = SEG_B;
  frame[1] = FONT[id] | SEG_DP;  // dp of digit 2 + dp of digit 3 = colon
  if (!known) {
    frame[2] = SEG_MINUS | SEG_DP;
    frame[3] = SEG_MINUS;
    return;
  }
  if (pct > 99) pct = 99;        // two places
  frame[2] = leading(pct / 10) | SEG_DP;
  frame[3] = FONT[pct % 10];
}

// Blanks the half of the display that belongs to a checkpoint that is not ready:
// digits 1-2 = checkpoint 1, digits 3-4 = checkpoint 2.
void applyNotReadyBlink(uint32_t now) {
  if (!READY_INDICATOR) return;
  if ((now / READY_BLINK_MS) % 2 == 0) return;  // digits visible phase
  if (sensorState(0, now) != SS_READY) frame[0] = frame[1] = 0;
  if (sensorState(1, now) != SS_READY) frame[2] = frame[3] = 0;
}

// Shown while READY: link status, the three batteries, then the start time.
void renderStatus(uint32_t now) {
  enum { PG_LINK, PG_BAT_OWN, PG_BAT_CP1, PG_BAT_CP2, PG_READY };
  static const uint16_t dur[] = {2000, 1500, 1500, 1500, 3000};
  const int n = sizeof(dur) / sizeof(dur[0]);

  uint32_t total = 0;
  for (int i = 0; i < n; i++) total += dur[i];
  uint32_t t = now % total;
  int i = 0;
  while (t >= dur[i]) { t -= dur[i]; i++; }

  const uint16_t mv1 = connected(0, now) ? sources[0].mv : 0;   // no old value of a checkpoint that is gone
  const uint16_t mv2 = connected(1, now) ? sources[1].mv : 0;
  switch (i) {
    case PG_LINK:    renderLink(now); break;
    case PG_BAT_OWN: renderBattery(0, ownMv, ownPct, now); break;
    case PG_BAT_CP1: renderBattery(1, mv1, sources[0].pct, now); break;
    case PG_BAT_CP2: renderBattery(2, mv2, sources[1].pct, now); break;
    default:         renderReadyTime(); break;
  }
}

void renderBody(uint32_t now) {
  clearFrame();

  if (now < bannerUntil) {  // "P1" / "P2" / "P3" after a mode change
    frame[2] = SEG_P;
    frame[3] = FONT[mode + 1];
    return;
  }

  if (mode == MODE_TEST) {
    uint8_t n = (now / 1000) % 10;
    for (int d = 0; d < NUM_DIGITS; d++) frame[d] = FONT[n];
    return;
  }

  if (state == ST_READY) {
    renderStatus(now);
    applyNotReadyBlink(now);
    return;
  }

  uint32_t elapsed = 0;
  if (state == ST_RUNNING) elapsed = now - startMs;
  else if (state == ST_STOPPED) elapsed = stopMs - startMs;

  if (mode == MODE_STOPWATCH) {
    renderMs(elapsed, false);
  } else {  // countdown
    const uint32_t total = COUNTDOWN_SECONDS * 1000UL;
    if (state == ST_RUNNING && elapsed >= total) {  // time is up
      stopMs = startMs + total;
      state = ST_STOPPED;
      timeUp = true;
      elapsed = total;
    }
    uint32_t remaining = elapsed >= total ? 0 : total - elapsed;
    if (timeUp && (now / 500) % 2 == 1) return;  // blink 00.00
    renderMs(remaining, true);
  }
}

// ======================= Low-battery dots =======================
bool lowOwn = false;          // this display
bool lowCp[2] = {false, false};  // checkpoint 1 and 2

// Set when the charge drops below LOW_BATTERY_PCT, cleared at LOW_BATTERY_CLEAR_PCT.
// A checkpoint that is not connected has no fresh reading, so it shows no dot.
void updateLowFlag(bool &flag, bool valid, uint8_t pct) {
  if (!valid) flag = false;
  else if (pct < LOW_BATTERY_PCT) flag = true;
  else if (pct >= LOW_BATTERY_CLEAR_PCT) flag = false;
}

void updateLowBatteryFlags(uint32_t now) {
  updateLowFlag(lowOwn, true, ownPct);
  for (int i = 0; i < 2; i++) updateLowFlag(lowCp[i], connected(i, now), sources[i].pct);
}

void setDot(int digit, bool on) {
  if (on) frame[digit] |= SEG_DP;
  else frame[digit] &= ~SEG_DP;
}

// Drawn over whatever screen is showing: dot 1 = checkpoint 1, dot 2 = checkpoint 2, dot 4 = this display.
void applyLowBatteryDots(uint32_t now) {
  if (!LOW_BATTERY_DOTS) return;
  bool on = (now / DOT_BLINK_MS) % 2 == 0;
  if (lowCp[0]) setDot(0, on);
  if (lowCp[1]) setDot(1, on);
  if (lowOwn)   setDot(3, on);
}

// Log every change of a checkpoint's readiness (helps to see why the display is blinking).
void logReadiness(uint32_t now) {
  static int8_t last[2] = {-1, -1};
  for (int i = 0; i < 2; i++) {
    int st = sensorState(i, now);
    if (st == last[i]) continue;
    last[i] = st;
    if (st == SS_READY) idleTimer.activity(now);   // somebody switched it on or put its board in place
    switch (st) {
      case SS_READY:   Serial.printf("detbmx-checkpoint %d: ready (idle %u mm)\n", i + 1, sources[i].idleMm); break;
      case SS_RANGE:   Serial.printf("detbmx-checkpoint %d: NOT READY, board not in place: idle %u mm (wanted %u-%u mm, still for 5 s)\n",
                                     i + 1, sources[i].idleMm, sources[i].boardMinMm, sources[i].boardMaxMm); break;
      case SS_FAULT:   Serial.printf("detbmx-checkpoint %d: NOT READY, distance sensor not available\n", i + 1); break;
      default:         Serial.printf("detbmx-checkpoint %d: NOT READY, offline\n", i + 1); break;
    }
  }
}

// This display's battery and what every checkpoint last reported, for the serial log.
void printCheckpoints(uint32_t now) {
  Serial.printf("detbmx-display battery %u%% (%u mV)\n", ownPct, ownMv);
  if (!sources[0].used) Serial.println("no detbmx-checkpoint heard yet");
  for (int i = 0; i < 4; i++) {
    const Source &src = sources[i];
    if (!src.used) continue;
    Serial.printf("detbmx-checkpoint %d %02X:%02X:%02X:%02X:%02X:%02X: heard %lu ms ago, %s, idle %u mm (wanted %u-%u), sensor %s, battery %u%% (%u mV)\n",
                  i + 1, src.mac[0], src.mac[1], src.mac[2], src.mac[3], src.mac[4], src.mac[5],
                  (unsigned long)(now - src.lastSeen), (src.flags & FLAG_READY) ? "ready" : "not ready",
                  src.idleMm, src.boardMinMm, src.boardMaxMm,
                  (src.flags & FLAG_SENSOR_FAULT) ? "FAULT" : "ok", src.pct, src.mv);
  }
}

// A message with our marker but another size: a board that still runs another version of the program.
void reportOddMessage(uint32_t now) {
  static uint32_t lastMs = 0;
  static bool told = false;
  if (!oddLength) return;
  if (!told || now - lastMs >= REPORT_MS) {
    told = true;
    lastMs = now;
    Serial.printf("%02X:%02X:%02X:%02X:%02X:%02X sends messages of %d bytes, this detbmx-display expects %u: it runs an %s program. Install all three boards again.\n",
                  oddMac[0], oddMac[1], oddMac[2], oddMac[3], oddMac[4], oddMac[5], oddLength,
                  (unsigned)sizeof(CheckpointPacket), oddLength < (int)sizeof(CheckpointPacket) ? "older" : "newer");
  }
  oddLength = 0;
}

void render(uint32_t now) {
  renderBody(now);
  applyLowBatteryDots(now);
}

// ======================= Button =======================
// Every press is written to the serial log: nothing printed when it is pressed means the pin never
// reaches 3V3 (the button or its wires).
bool buttonDown = false, longFired = false;
uint32_t buttonDownAt = 0;

// A button that reads pressed at start is ignored until it lets go: usually two wires on legs that are
// always joined inside a 4-leg button.
void startButton() {
  buttonDown = longFired = digitalRead(BUTTON_PIN) == HIGH;
  buttonDownAt = millis();
  if (buttonDown) Serial.println("button: already pressed at start. If nobody is pressing it, check its two wires");
}

void handleButton(uint32_t now) {
  static uint32_t lastChange = 0;
  bool pressed = digitalRead(BUTTON_PIN) == HIGH;

  if (pressed != buttonDown && now - lastChange > 30) {  // debounce
    lastChange = now;
    buttonDown = pressed;
    idleTimer.activity(now);
    if (buttonDown) {
      buttonDownAt = now;
      longFired = false;
      Serial.println("button: pressed");
    } else {
      Serial.printf("button: released after %lu ms\n", (unsigned long)(now - buttonDownAt));
      if (!longFired) resetTimer();  // short press
    }
  }
  if (buttonDown && !longFired && now - buttonDownAt >= LONG_PRESS_MS) {
    longFired = true;
    nextMode();
  }
}

// A made-up packet of a ready checkpoint with the default settings.
void pushFake(const uint8_t *mac, uint8_t type, uint16_t seq, uint16_t dist) {
  pushEvent(mac, type, seq, 3900, 63, dist, FLAG_READY, millis(), millis(), BOARD_MIN_MM_DEFAULT, BOARD_MAX_MM_DEFAULT);
}

void handleSerial() {
  while (Serial.available()) {
    char c = Serial.read();
    idleTimer.activity(millis());
    static uint16_t fakeSeq = 0;
    if (c == 'r') resetTimer();
    else if (c == 'm') nextMode();
    else if (c == 'A' || c == 'B') {  // fake heartbeat of a ready checkpoint (idle 1.75 m, sensor ok)
      uint8_t mac[6] = {0, 0, 0, 0, 0, (uint8_t)(c == 'A' ? 0xA : 0xB)};
      pushFake(mac, PKT_STATUS, 0, 1750);
    }
    else if (c == 'a' || c == 'b') {  // fake trigger (preceded by a ready heartbeat)
      uint8_t mac[6] = {0, 0, 0, 0, 0, (uint8_t)(c == 'a' ? 0xA : 0xB)};
      pushFake(mac, PKT_STATUS, 0, 1750);
      pushFake(mac, PKT_TRIGGER, ++fakeSeq, 1000);
    }
  }
}

// Nothing has happened for the chosen time: everything dark, then deep sleep. The three lines to the driver board are
// held low, so the segments cannot light by themselves while the chip sleeps.
[[noreturn]] void sleepNow() {
  Serial.printf("detbmx-display auto sleep: nothing happened for %u min. Switching off to save the battery. Switch the power off and on to start again.\n",
                idleTimer.minutes());
  Serial.flush();
  clearFrame();
  refresh();
  WiFi.mode(WIFI_OFF);
  static const HeldPin held[] = {{PIN_DATA, LOW}, {PIN_CLK, LOW}, {PIN_LATCH, LOW}};
  idleDeepSleep(held, sizeof(held) / sizeof(held[0]));
}


// ---------- Update mode (lib/board_update): the digits say what it is doing ----------
// "Srch" looking for the hotspot, "UPd" on it, "U" and the percent while a program arrives, "donE", "Err".
static int  updBatteryMv() { return ownMv >= NO_BATTERY_MV ? (int)ownMv : 0; }
static bool updBatteryLow() { return ownMv >= NO_BATTERY_MV && ownPct < LOW_BATTERY_PCT; }
static bool updLeave() { return digitalRead(BUTTON_PIN) == HIGH; }          // the button held: back to normal work
static void updTick() {
  static uint32_t at = 0;
  if (millis() - at >= 2000) { at = millis(); updateOwnBattery(); }
}
static void updShow(boardupdate::Phase phase, int pct) {
  static const uint8_t SEG_U = 0x3E, SEG_S = 0x6D, SEG_C = 0x58, SEG_H = 0x74, SEG_D = 0x5E, SEG_N = 0x54;
  uint8_t f[NUM_DIGITS] = {0, 0, 0, 0};
  switch (phase) {
    case boardupdate::Searching: f[0] = SEG_S; f[1] = SEG_R; f[2] = SEG_C; f[3] = SEG_H; break;
    case boardupdate::Joined:    f[0] = SEG_U; f[1] = SEG_P; f[2] = SEG_D; break;
    case boardupdate::Receiving: f[0] = SEG_U; f[1] = pct >= 100 ? FONT[1] : 0; f[2] = pct >= 10 ? FONT[(pct / 10) % 10] : 0; f[3] = FONT[pct % 10]; break;
    case boardupdate::Done:      f[0] = SEG_D; f[1] = SEG_O; f[2] = SEG_N; f[3] = SEG_E; break;
    case boardupdate::Failed:    f[0] = SEG_E; f[1] = SEG_R; f[2] = SEG_R; break;
  }
  memcpy(frame, f, NUM_DIGITS);
  refresh();
}
static const boardupdate::Hooks updateHooks = {
  nullptr, nullptr, nullptr, nullptr,
  nullptr, nullptr,
  nullptr, nullptr,
  updBatteryMv, updBatteryLow, updLeave, updShow, updTick,
};

void setup() {
#if ARDUINO_USB_CDC_ON_BOOT
  Serial.setTxBufferSize(1024);   // a whole report at once
#endif
  Serial.begin(115200);
#if ARDUINO_USB_CDC_ON_BOOT
  Serial.setTxTimeoutMs(0);       // never freeze the display when a computer is connected but not reading
#endif
  pinMode(PIN_DATA, OUTPUT);
  pinMode(PIN_CLK, OUTPUT);
  pinMode(PIN_LATCH, OUTPUT);
  pinMode(BUTTON_PIN, INPUT_PULLDOWN);   // beside the resistor: keeps the pin at 0 without it too
  static const uint8_t heldPins[] = {PIN_DATA, PIN_CLK, PIN_LATCH};   // a reset after an auto sleep: let go of them
  idleReleasePins(heldPins, sizeof(heldPins));
  updateOwnBattery();

  // Lamp test: everything on for 1.5 s
  memset(frame, 0xFF, NUM_DIGITS);
  refresh();
  delay(1500);

  // With the hotspot in range, the display stops here and offers its update page (lib/board_update); otherwise this
  // returns at once. It comes before the radio starts.
  boardupdate::begin(updateHooks);

  WiFi.setSleep(false);   // it must hear every crossing: the core would let the radio sleep. Before mode()
  WiFi.mode(WIFI_STA);
  esp_wifi_set_max_tx_power(RADIO_TX_POWER);   // full power never arrives (radio.h)
  esp_wifi_set_channel(ESPNOW_CHANNEL, WIFI_SECOND_CHAN_NONE);
  if (LONG_RANGE_RADIO && !radioListenLongRange()) Serial.println("long range mode not available");
  if (esp_now_init() == ESP_OK) {
    esp_now_register_recv_cb(onRecv);
    Serial.println("ESP-NOW ready");
  } else {
    Serial.println("ESP-NOW init failed");
  }
  Serial.print("detbmx-display MAC: ");
  Serial.println(WiFi.macAddress());
  startButton();
  resetTimer();

  const uint16_t sleepMin = idleMinutesInstalled(IDLE_SLEEP_MIN_DEFAULT);
  idleTimer.begin(millis(), sleepMin);
  if (sleepMin) Serial.printf("detbmx-display auto sleep: after %u min with no crossing and no button press, on battery power\n", sleepMin);
  else Serial.println("detbmx-display auto sleep: off");
}

void loop() {
  uint32_t now = millis();
  boardupdate::confirm();   // a program that was just installed over the air is kept once it has run a while
  handleButton(now);
  handleSerial();

  while (evTail != evHead) {
    Event e = events[evTail];
    evTail = (evTail + 1) % EV_SIZE;
    handleEvent(e);
  }
  now = millis();   // a crossing just handled can be newer than the time read above

  static uint32_t lastAddressMs = 0;
  if (now - lastAddressMs >= ADDRESS_LINE_MS) {
    lastAddressMs = now;
    Serial.printf("detbmx-display=%s\n", WiFi.macAddress().c_str());
  }

  static uint32_t lastReportMs = 0;
  if (now - lastReportMs >= REPORT_MS) {
    lastReportMs = now;
    printCheckpoints(now);
  }
  reportOddMessage(now);

  static uint32_t lastBatteryMs = 0;
  if (now - lastBatteryMs >= 2000) {
    lastBatteryMs = now;
    updateOwnBattery();
  }

  if (idleTimer.due(now) && idle::onBattery(ownMv)) sleepNow();

  updateLowBatteryFlags(now);
  logReadiness(now);
  render(now);
  if (memcmp(frame, shown, NUM_DIGITS) != 0) refresh();
  delay(1);   // lets the chip idle. Crossings are stamped when they arrive, not here
}
