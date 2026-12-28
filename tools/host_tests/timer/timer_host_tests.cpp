// Runs the REAL timer programs (src/detbmx-display and two copies of src/detbmx-checkpoint) on a computer. Each board has
// its own clock, the sensors are scripted and the radio delivers packets late, so the question "does the
// display show the time the rider really took?" can be asked without hardware.
#include <algorithm>
#include <deque>
#include <functional>
#include <random>
#include <string>
#include <vector>
#include "Arduino.h"
#include "WiFi.h"
#include "Wire.h"
#include "VL53L0X.h"
#include "esp_now.h"
#include "esp_wifi.h"
#include "esp_partition.h"
#include "esp_idf_version.h"
#include "protocol.h"
#include "triggerlimit.h"
#include "battery.h"
#include "radio.h"
#include "idle_sleep.h"
#include "deep_sleep.h"
#include "board_update.h"

// Update over the air (lib/board_update) needs a real radio, an access point and flash: it is checked by
// tools/run-update-host-tests.sh and tools/board-page-test.js. Here the boards run as if no hotspot was ever
// typed in: they never look for one (boardupdate::begin returns at once) and a program is always "kept".
namespace boardupdate {
void begin(const Hooks &) {}
void confirm() {}
const char *marker() { return "DETBMX-FW:host"; }
bool writeArea(const char *, int, const uint8_t *, size_t) { return true; }
}

namespace display {
#include "../../../src/detbmx-display/main.cpp"
}
#undef BATTERY_ADC_PIN   // each board has its own
namespace first {
#include "../../../src/detbmx-checkpoint/main.cpp"
}
namespace second {
#include "../../../src/detbmx-checkpoint/main.cpp"
}

// ======================= the world =======================
enum BoardId { DISPLAY, CP1, CP2, BOARDS };

// One reading as the VL53L0X reports it: a distance and its range status (11 = good).
struct Reading { uint16_t mm; uint8_t status; };
static const Reading FAILED = {8190, 9};   // what it gives in bright light: "nothing in range", marked as failed

struct Board {
  double bootAt = 0;             // world time (ms) at which this board's clock was 0
  double rate = 1.0;             // its crystal: 1.00003 = 30 ppm fast
  double nextLoop = 0;
  uint16_t distance = 1750;      // what its sensor sees now
  std::deque<Reading> script;    // readings to give first, before it goes back to `distance`
  uint8_t status = 11;           // of the last reading
  double sawRider = -1;          // world time of the first reading that saw somebody
  double noiseMm = 0;            // how much its readings jump (standard deviation)
  int failEvery = 0;             // every n-th reading is marked as failed, as in daylight
  int readings = 0;
  uint8_t mac[6] = {};
  uint8_t protocols = 0;         // set by esp_wifi_set_protocol
  int rateMode = 0, rate_ = 0;   // set by esp_now_set_peer_rate_config
  std::string out, in;           // its serial port: what it printed, what was typed to it
  int txWaitMs = 100;            // the library's defaults for the log port
  size_t txBuffer = 256;
  double readyAt = 0;            // world time the sensor has its next reading
  bool silent = false;           // the sensor stops giving readings
  bool timedOut = false;
  int earlyReads = 0;            // asked before a reading was there: the library then spins until it is
  double restedMs = 0;           // time spent in delay()
  int busyPasses = 0;            // rounds of loop() that neither paused nor took a reading
  int readsDone = 0;
  bool espNowUp = false;
  int powerSave = -1;            // the radio's modem sleep, -1 = Wi-Fi not started
  bool stationStarted = false;
  int sleepWanted = WIFI_PS_MIN_MODEM;   // the Arduino core's default, applied when the station starts
  int wakeWindow = 65535;        // esp_now_set_wake_window: 65535 = the radio listens all the time (the default)
  int wakeInterval = 0;
  bool asleep = false;           // went into deep sleep: its program is over until the board is switched on again
  bool sleepHoldAll = false;     // gpio_deep_sleep_hold_en()
  bool wakeSourcesOff = false;   // every wake-up source disabled: nothing but the power switch starts it
  bool sensorStopped = false;    // the distance sensor was told to stop
  bool wifiOff = false;
  int  pinLevel[32] = {};        // what the board drives on each pin
  bool pinHeld[32] = {};         // pads whose level the chip keeps through the sleep
  int  heldAtSleep = 0;          // how many pads were held when it went to sleep
  uint32_t sleptAtMs = 0;        // its own clock when it went to sleep
};
static Board boards[BOARDS];
struct BoardAsleep {};           // thrown by esp_deep_sleep_start(): the program does not go on
static BoardId running = DISPLAY;
static double world = 0;
static esp_now_recv_cb_t displayReceive = nullptr;

struct Packet { double at; int from; std::vector<uint8_t> data; };
static std::vector<Packet> air;
static uint8_t flash[BOARDS][4096];       // the "peer" area of each board
static uint8_t idleFlash[BOARDS][4096];   // the "idle" area of each board: what the website wrote for auto sleep

// How late a packet arrives, in ms. The base is the shortest possible travel time, the same for every
// packet; a test adds more for the packets it wants to be late.
static const double BASE_DELAY = 4;
static std::function<double(int from, const CheckpointPacket &)> lateness;
static double lastArrival[BOARDS];   // a board's radio sends one message after the other: none overtakes another

uint32_t millis() { return (uint32_t)((world - boards[running].bootAt) * boards[running].rate); }
// The display's button connects its pin to 3V3; a resistor holds the pin at GND while it is not pressed.
static bool buttonHeld = false;
static uint32_t dividerMv[3] = {1900, 1900, 1900};   // what each board's battery pin reads
uint32_t analogReadMilliVolts(int) { return dividerMv[running]; }
int digitalRead(int pin) {
  if (running == DISPLAY && pin == BUTTON_PIN) return buttonHeld ? HIGH : LOW;
  return HIGH;
}
void delay(uint32_t ms) { world += ms; boards[running].restedMs += ms; }
HostSerial Serial;
HostWiFi WiFi;
HostWire Wire;
HostEsp ESP;
void HostSerial::printf(const char *format, ...) {
  static const char *NAMES[BOARDS] = {"display", "cp1    ", "cp2    "};
  char text[400];
  va_list args;
  va_start(args, format);
  vsnprintf(text, sizeof(text), format, args);
  va_end(args);
  boards[running].out += text;
  if (getenv("TIMER_TEST_LOG")) ::printf("%8.0f %s| %s", world, NAMES[running], text);
}
void HostSerial::setTxTimeoutMs(int ms) { boards[running].txWaitMs = ms; }
size_t HostSerial::setTxBufferSize(size_t bytes) { return boards[running].txBuffer = bytes; }
int HostSerial::available() { return (int)boards[running].in.size(); }
int HostSerial::read() {
  if (boards[running].in.empty()) return -1;
  const char c = boards[running].in.front();
  boards[running].in.erase(0, 1);
  return c;
}
static const esp_partition_t PEER_AREA = {4096, 0};
static const esp_partition_t IDLE_AREA = {4096, 1};
const esp_partition_t *esp_partition_find_first(int, int, const char *name) {
  return strcmp(name, "idle") == 0 ? &IDLE_AREA : &PEER_AREA;
}
esp_err_t esp_partition_read(const esp_partition_t *part, size_t offset, void *out, size_t length) {
  memcpy(out, (part->which ? idleFlash[running] : flash[running]) + offset, length);
  return ESP_OK;
}
esp_err_t esp_partition_erase_range(const esp_partition_t *, size_t offset, size_t length) {
  memset(flash[running] + offset, 0xFF, length);
  return ESP_OK;
}
esp_err_t esp_partition_write(const esp_partition_t *, size_t offset, const void *data, size_t length) {
  memcpy(flash[running] + offset, data, length);
  return ESP_OK;
}
std::string HostWiFi::macAddress() { return "AA:BB:CC:00:00:00"; }
void HostWiFi::mode(int m) {
  if (m == WIFI_OFF) { boards[running].stationStarted = false; boards[running].wifiOff = true; return; }
  boards[running].stationStarted = true;
  boards[running].powerSave = boards[running].sleepWanted;
}
bool HostWiFi::setSleep(bool enabled) {
  boards[running].sleepWanted = enabled ? WIFI_PS_MIN_MODEM : WIFI_PS_NONE;
  if (boards[running].stationStarted) boards[running].powerSave = boards[running].sleepWanted;
  return true;
}
esp_err_t esp_wifi_set_protocol(int, uint8_t protocols) { boards[running].protocols = protocols; return ESP_OK; }
esp_err_t esp_now_set_peer_rate_config(const uint8_t *, esp_now_rate_config_t *c) {
  boards[running].rateMode = c->phymode;
  boards[running].rate_ = c->rate;
  return ESP_OK;
}
esp_err_t esp_now_register_recv_cb(esp_now_recv_cb_t callback) { displayReceive = callback; return ESP_OK; }
esp_err_t esp_now_init() { boards[running].espNowUp = true; return ESP_OK; }
esp_err_t esp_wifi_set_ps(wifi_ps_type_t type) { boards[running].powerSave = type; return ESP_OK; }
esp_err_t esp_wifi_connectionless_module_set_wake_interval(uint16_t ms) { boards[running].wakeInterval = ms; return ESP_OK; }
esp_err_t esp_now_set_wake_window(uint16_t ms) {
  if (!boards[running].espNowUp) return -1;      // the real one refuses before esp_now_init()
  boards[running].wakeWindow = ms;
  return ESP_OK;
}
esp_err_t esp_now_send(const uint8_t *, const uint8_t *data, size_t length) {
  CheckpointPacket p = {};
  memcpy(&p, data, std::min(length, sizeof(p)));
  const double extra = lateness ? lateness(running, p) : 0;
  if (extra >= 0) {                                                                                // < 0: lost
    lastArrival[running] = std::max(world + BASE_DELAY + extra, lastArrival[running] + 0.01);
    air.push_back({lastArrival[running], running, {data, data + length}});
  }
  return ESP_OK;
}
void digitalWrite(int pin, int level) { if (pin >= 0 && pin < 32) boards[running].pinLevel[pin] = level; }
void VL53L0X::stopContinuous() { boards[running].sensorStopped = true; }
esp_err_t gpio_hold_en(gpio_num_t pin) { if (pin >= 0 && pin < 32) boards[running].pinHeld[pin] = true; return ESP_OK; }
esp_err_t gpio_hold_dis(gpio_num_t pin) { if (pin >= 0 && pin < 32) boards[running].pinHeld[pin] = false; return ESP_OK; }
void gpio_deep_sleep_hold_en(void) { boards[running].sleepHoldAll = true; }
void gpio_deep_sleep_hold_dis(void) { boards[running].sleepHoldAll = false; }
esp_err_t esp_sleep_disable_wakeup_source(esp_sleep_source_t) { boards[running].wakeSourcesOff = true; return ESP_OK; }
[[noreturn]] void esp_deep_sleep_start() {
  Board &b = boards[running];
  b.asleep = true;
  b.sleptAtMs = millis();
  for (bool held : b.pinHeld) b.heldAtSleep += held;
  throw BoardAsleep{};
}
bool VL53L0X::init() { return !boards[running].silent; }
bool VL53L0X::timeoutOccurred() { return boards[running].timedOut; }
uint16_t VL53L0X::readRangeContinuousMillimeters() {
  Board &b = boards[running];
  b.timedOut = b.silent;
  if (b.silent) { world += 100; return 65535; }        // the 100 ms timeout the program sets
  if (world < b.readyAt) { b.earlyReads++; world = b.readyAt; }
  const double measured = b.readyAt > 0 ? b.readyAt : world;   // when the sensor saw what it reports
  b.readyAt = world + 33;
  b.readsDone++;
  Reading r = {b.distance, (uint8_t)(b.distance >= 8000 ? 4 : 11)};
  if (!b.script.empty()) { r = b.script.front(); b.script.pop_front(); }
  else if (b.noiseMm > 0 && r.mm < 8000) {
    static std::mt19937 random(1);      // the same numbers every run
    std::normal_distribution<double> jump(0, b.noiseMm);
    r.mm = (uint16_t)std::max(30.0, r.mm + jump(random));
  }
  if (b.failEvery && ++b.readings % b.failEvery == 0) r = FAILED;
  b.status = r.status;
  if (r.status == 11 && r.mm < 1000 && b.sawRider < 0) b.sawRider = measured;
  return r.mm;
}
uint8_t VL53L0X::readReg(uint8_t reg) {
  const Board &b = boards[running];
  if (reg == RESULT_INTERRUPT_STATUS) return !b.silent && world >= b.readyAt ? 0x04 : 0;
  return reg == RESULT_RANGE_STATUS ? (uint8_t)(b.status << 3) : 0;
}

// Run everything, in time order, up to world time `until`.
static void runUntil(double until) {
  for (;;) {
    int who = 0;
    for (int i = 1; i < BOARDS; i++)
      if (boards[i].nextLoop < boards[who].nextLoop) who = i;
    size_t packet = air.size();
    for (size_t i = 0; i < air.size(); i++)
      if (packet == air.size() || air[i].at < air[packet].at) packet = i;
    const bool radioFirst = packet < air.size() && air[packet].at <= boards[who].nextLoop;
    const double next = radioFirst ? air[packet].at : boards[who].nextLoop;
    if (next > until) break;
    world = next;
    if (radioFirst) {
      Packet p = air[packet];
      air.erase(air.begin() + packet);
      running = DISPLAY;
      esp_now_recv_info_t info = {boards[p.from].mac};
      if (world >= boards[DISPLAY].bootAt && !boards[DISPLAY].asleep)   // a display that is not switched on yet, or asleep, hears nothing
        displayReceive(&info, p.data.data(), (int)p.data.size());
    } else {
      running = (BoardId)who;
      const double rested = boards[who].restedMs;
      const int reads = boards[who].readsDone;
      try {
        if (who == DISPLAY) display::loop();
        else if (who == CP1) first::loop();
        else second::loop();
      } catch (const BoardAsleep &) {
        boards[who].nextLoop = 1e18;   // it is off: its program never runs again, and it hears and sends nothing
        continue;
      }
      if (boards[who].restedMs == rested && boards[who].readsDone == reads) boards[who].busyPasses++;
      boards[who].nextLoop = world + 1;
    }
  }
  world = until;
}

static void boot(BoardId id, double at, double ppm, uint16_t idle = 1750) {
  Board &b = boards[id];
  b = Board();
  b.distance = idle;
  b.bootAt = at;
  b.rate = 1.0 + ppm * 1e-6;
  b.mac[0] = 0x14;
  b.mac[5] = (uint8_t)(id + 1);
  world = at;
  running = id;
  if (id == DISPLAY) display::setup();
  else if (id == CP1) { first::lastTriggerMs = first::lastStatusMs = 0; first::setup(); }     // a restart
  else { second::lastTriggerMs = second::lastStatusMs = 0; second::setup(); }               // clears these
  b.nextLoop = world + 1;
}

// Somebody stands in the beam of checkpoint `id` from world time `at`, for 0.3 s.
static void cross(BoardId id, double at) {
  runUntil(at);
  const uint16_t idle = boards[id].distance;
  boards[id].sawRider = -1;
  boards[id].distance = 500;
  runUntil(at + 300);
  boards[id].distance = idle;
}

// Something stands at `mm` in front of checkpoint `id` for 0.3 s. True if the checkpoint reported a crossing.
static bool seen(BoardId id, uint16_t mm) {
  uint16_t &seq = id == CP1 ? first::seq : second::seq;
  const uint16_t before = seq, idle = boards[id].distance;
  boards[id].distance = mm;
  runUntil(world + 300);
  boards[id].distance = idle;
  runUntil(world + 900);
  return seq != before;
}

// What the display says about checkpoint 1 or 2 (slot 0 or 1).
static bool isReady(int slot) {
  return display::sensorState(slot, display::sources[slot].lastSeen) == display::SS_READY;
}

// Switch a checkpoint on with its board at `mm`, and wait long enough for it to be ready.
static void bootAndWait(BoardId id, uint16_t mm, double wait = 8000) {
  boot(id, world + 100, id == CP1 ? +30 : -30, mm);
  runUntil(world + wait);
}

// Put the board of a running checkpoint somewhere else.
static void moveBoard(BoardId id, uint16_t mm, double wait = 10000) {
  boards[id].distance = mm;
  runUntil(world + wait);
}

// Type a line into a board's serial port.
static void type(BoardId id, const char *line) {
  boards[id].in += line;
  boards[id].in += '\n';
  runUntil(world + 200);
}

// The address record the website writes at install time, laid out by hand: this pins the format.
// Version 1 (before there were settings) is the address alone; version 2 adds the settings.
static void install(BoardId id, int version, uint8_t percent = 0, uint16_t minMm = 0, uint16_t maxMm = 0) {
  uint8_t r[17] = {'D', 'B', 'M', 'X', (uint8_t)version, 0xAA, 0xBB, 0xCC, 0, 0, 0, percent,
                   (uint8_t)minMm, (uint8_t)(minMm >> 8), (uint8_t)maxMm, (uint8_t)(maxMm >> 8), 0};
  const int end = version == 1 ? 11 : 16;    // where the check byte goes
  uint8_t check = 0xA5;
  for (int i = 4; i < end; i++) check ^= r[i];
  r[end] = check;
  memset(flash[id], 0xFF, sizeof(flash[id]));
  memcpy(flash[id], r, end + 1);
}

static bool said(BoardId id, const char *text) { return boards[id].out.find(text) != std::string::npos; }

// The record the website writes for auto sleep, laid out by hand to pin the format: "DBMI", version 1, the minutes
// (low byte first), then the check byte. `damage` flips a bit of the check byte.
static void installIdle(BoardId id, unsigned minutes, bool damage = false) {
  uint8_t r[8] = {'D', 'B', 'M', 'I', 1, (uint8_t)minutes, (uint8_t)(minutes >> 8), 0};
  uint8_t check = 0xA5;
  for (int i = 4; i < 7; i++) check ^= r[i];
  r[7] = damage ? (uint8_t)(check ^ 0x08) : check;
  memset(idleFlash[id], 0xFF, sizeof(idleFlash[id]));
  memcpy(idleFlash[id], r, sizeof(r));
}
static bool asleep(BoardId id) { return boards[id].asleep; }
static const double MINUTE = 60000.0;

// Switch all three boards on, on battery power, and let the checkpoints get ready. Returns when the display came on.
static double startAll() {
  dividerMv[DISPLAY] = dividerMv[CP1] = dividerMv[CP2] = 1900;
  const double on = world + 100;
  boot(DISPLAY, on, 0);
  bootAndWait(CP1, 1750, 100);
  bootAndWait(CP2, 1750, 9000);
  return on;
}

// Press the display's button for `ms`, then let go.
static void press(double ms) {
  buttonHeld = true;
  runUntil(world + ms);
  buttonHeld = false;
  runUntil(world + 100);
}

// The four digits as they are shown: a blank place is a space, a lit dot follows its digit.
static std::string digits() {
  std::string text;
  for (int i = 0; i < 4; i++) {
    const uint8_t v = display::frame[i] & 0x7F;
    char c = v ? '?' : ' ';
    for (int n = 0; n < 10; n++)
      if (display::FONT[n] == v) c = (char)('0' + n);
    if (v == display::SEG_B) c = 'b';
    if (v == display::SEG_MINUS) c = '-';
    text += c;
    if (display::frame[i] & 0x80) text += '.';
  }
  return text;
}

// Watch the ready screens for a whole round: is `text` among them?
static bool showsSoon(const std::string &text) {
  for (int i = 0; i < 150; i++) {
    runUntil(world + 100);
    if (digits() == text) return true;
  }
  return false;
}

// ======================= checks =======================
static int passed = 0, failed = 0;
static void check(bool ok, const char *what) {
  ok ? passed++ : failed++;
  printf("%s  %s\n", ok ? "ok  " : "FAIL", what);
}

// One race: cp1 at `start`, cp2 `length` ms later. Returns displayed time minus the real one, in ms
// (the real one: between the first readings that saw the rider). 1e9 = no finished time.
static double race(double start, double length) {
  running = DISPLAY;
  display::resetTimer();
  cross(CP1, start);
  cross(CP2, start + length);
  runUntil(start + length + 2000);
  if (display::state != display::ST_STOPPED) return 1e9;
  return (double)(uint32_t)(display::stopMs - display::startMs) - (boards[CP2].sawRider - boards[CP1].sawRider);
}

static void report(const char *what, double error, double allowed) {
  char line[200];
  if (error >= 1e8) snprintf(line, sizeof(line), "%s: no finished time", what);
  else snprintf(line, sizeof(line), "%s: displayed time is off by %+.0f ms (allowed %.0f)", what, error, allowed);
  check(fabs(error) <= allowed, line);
}

int main() {
  memset(flash, 0xFF, sizeof(flash));
  boot(DISPLAY, 0, 0);
  boot(CP1, 500, +30);       // switched on at different moments, crystals that differ
  boot(CP2, 7300, -30);
  runUntil(30000);
  check(display::sensorState(0, display::sources[0].lastSeen) == display::SS_READY &&
        display::sensorState(1, display::sources[1].lastSeen) == display::SS_READY, "both checkpoints are ready");
  check(boards[DISPLAY].txWaitMs == 0 && boards[DISPLAY].txBuffer >= 1024,
        "the display never waits for a computer to read its log, and a whole report fits its buffer");

  check((boards[DISPLAY].protocols & WIFI_PROTOCOL_LR) && (boards[CP1].protocols & WIFI_PROTOCOL_LR) &&
        (boards[CP2].protocols & WIFI_PROTOCOL_LR), "all three boards listen in long range mode");
  check(boards[CP1].rateMode == WIFI_PHY_MODE_LR && boards[CP1].rate_ == WIFI_PHY_RATE_LORA_250K &&
        boards[CP2].rateMode == WIFI_PHY_MODE_LR, "the checkpoints send in long range mode");

  report("every packet travels equally fast", race(31000, 5000), 5);
  const double late = (double)display::startMs - boards[CP1].sawRider;   // the display's clock is the world's
  check(late >= 0 && late <= BASE_DELAY + 3, "the start is when the sensor first saw the rider, not when it was confirmed");

  lateness = [](int from, const CheckpointPacket &p) { return p.type == PKT_TRIGGER && from == CP2 ? 80.0 : 0.0; };
  report("the finish message arrives 80 ms late", race(40000, 5000), 5);

  lateness = [](int from, const CheckpointPacket &p) { return p.type == PKT_TRIGGER && from == CP1 ? 150.0 : 0.0; };
  report("the start message arrives 150 ms late", race(50000, 5000), 5);

  int copies = 0;
  lateness = [&](int from, const CheckpointPacket &p) {   // only the third copy of the finish gets through
    if (p.type != PKT_TRIGGER || from != CP2) return 0.0;
    return ++copies < 3 ? -1.0 : 60.0;
  };
  report("two of the three finish copies are lost", race(60000, 5000), 5);

  int beat = 0;
  lateness = [&](int, const CheckpointPacket &) { return (double)((beat++ * 37) % 90); };
  runUntil(95000);
  report("every packet late by a different amount", race(96000, 5000), 12);

  lateness = nullptr;
  report("a long race, 4 minutes", race(120000, 240000), 15);

  boot(CP2, world + 100, -30);       // checkpoint 2 restarts: its clock starts from 0 again
  runUntil(world + 8000);
  report("after checkpoint 2 restarted", race(world + 1000, 5000), 5);

  boot(CP1, world + 100, +30);       // and checkpoint 1, with its first trigger soon after it is ready
  runUntil(world + 7000);
  report("right after checkpoint 1 restarted", race(world + 500, 5000), 12);

  // ---- readings the sensor itself marks as failed ----
  lateness = nullptr;
  display::resetTimer();
  const uint16_t before = first::seq;
  for (int n = 3; n <= 6; n++) {             // nobody there, several readings in a row fail
    boards[CP1].script.assign(n, FAILED);
    runUntil(world + 700);
  }
  check(first::seq == before, "failed readings with nobody there do not count as a crossing");

  const Reading rider = {500, 11};
  const uint16_t again = first::seq;
  boards[CP1].script = {rider, rider, FAILED, FAILED, rider, rider};
  runUntil(world + 1500);
  check(first::seq == again + 1, "a rider is still seen when some of the readings fail in between");

  bootAndWait(CP2, 8190);                    // nothing behind the beam at all
  check(!isReady(1), "without a board a checkpoint is not ready");
  check(!seen(CP2, 500), "and it reports no crossing");

  // ---- how close something must come: by default automatic, 10 cm below the normal distance when the readings are steady ----
  boards[CP1].out.clear();
  bootAndWait(CP1, 1750);                            // nothing installed: the defaults
  check(said(CP1, "triggers below 1650 mm (automatic"), "nothing installed: the trigger is automatic, 10 cm below a steady board");
  check(!seen(CP1, 1700), "something 5 cm closer than the board is not a crossing");
  check(seen(CP1, 1600), "something 15 cm closer is");
  check(seen(CP1, 1140), "and so is something at 65% of the distance");
  check(!seen(CP1, 2500), "a reading farther than usual is not a crossing");

  // ---- a margin that follows how much the readings jump ----
  boards[CP2].out.clear();
  bootAndWait(CP2, 1500);
  check(seen(CP2, 1350), "steady readings: something 15 cm closer is a crossing");
  boards[CP2].noiseMm = 40;                          // the light changes: the readings start to jump
  runUntil(world + 12000);
  check(isReady(1), "and the checkpoint stays ready");
  check(!seen(CP2, 1400), "jumpy readings: something 10 cm closer is no crossing any more (the margin grew)");
  check(seen(CP2, 1000), "but something 50 cm closer still is");
  boards[CP2].noiseMm = 0;                           // the light is steady again
  runUntil(world + 60000);
  check(seen(CP2, 1350), "steady again: the margin shrinks back, 15 cm closer is a crossing again");

  // ---- half an hour of nothing in bright light: not one crossing out of nothing ----
  boot(CP1, world + 100, +30, 1200);
  boards[CP1].noiseMm = 60;
  boards[CP1].failEvery = 5;
  runUntil(world + 9000);
  check(isReady(0), "very jumpy readings (6 cm) still become ready");
  const uint16_t quiet = first::seq;
  int notReady = 0;
  for (int i = 0; i < 1800; i++) { runUntil(world + 1000); notReady += !isReady(0); }
  check(notReady == 0 && first::seq == quiet, "and nothing is reported in half an hour with nobody there");
  check(seen(CP1, 300), "while a rider close to the checkpoint is still seen (in this light the margin can take half the distance)");
  boards[CP1].noiseMm = 0;
  boards[CP1].failEvery = 0;

  // ---- ready: the board stands still for 5 s between 30 and 180 cm ----
  bootAndWait(CP1, 1000, 4000);
  check(!isReady(0) && !seen(CP1, 300), "after 4 s it is not ready yet, and reports no crossing");
  runUntil(world + 4000);
  check(isReady(0) && seen(CP1, 300), "after 5 s of standing still it is ready and reports crossings");

  bootAndWait(CP1, 1000, 500);
  bool everReady = false;
  for (int i = 0; i < 15; i++) {             // somebody is still shifting the board about
    moveBoard(CP1, i % 2 ? 1000 : 1200, 900);
    everReady |= isReady(0);
  }
  check(!everReady, "a board that keeps moving never counts as ready");
  moveBoard(CP1, 1100);
  check(isReady(0), "and does once it is left alone");

  const struct { uint16_t mm; bool ready; const char *what; } PLACES[] = {
    {230, false, "23 cm is too near"},        {260, true, "26 cm is inside the 5 cm slack"},
    {1840, true, "184 cm is inside the slack"}, {1870, false, "187 cm is too far"},
    {2200, false, "220 cm is too far"},
  };
  for (const auto &place : PLACES) {
    bootAndWait(CP1, place.mm);
    check(isReady(0) == place.ready, place.what);
  }
  moveBoard(CP1, 900);                       // the board that was too far is brought closer
  check(isReady(0), "a board moved into the range becomes ready, without a restart");

  // ---- the board is moved while ready ----
  bootAndWait(CP1, 1750);
  moveBoard(CP1, 1000, 3500);
  check(!isReady(0), "moving the board ends ready within a few seconds");
  moveBoard(CP1, 1000, 7000);
  check(isReady(0), "ready again once it stands still at the new place");
  check(!seen(CP1, 950) && seen(CP1, 800), "and the trigger works from the new distance");
  moveBoard(CP1, 8190, 4000);
  check(!isReady(0) && !seen(CP1, 500), "board taken away: not ready, no crossings");

  // ---- a sensor as jumpy as the real one was on 2026-12-13 in daylight ----
  boot(CP1, world + 100, +30, 740);
  boards[CP1].noiseMm = 50;
  boards[CP1].failEvery = 6;
  runUntil(world + 9000);
  check(isReady(0), "noisy readings with failures still become ready");
  const uint16_t calm = first::seq;
  int unready = 0;
  for (int i = 0; i < 120; i++) { runUntil(world + 1000); unready += !isReady(0); }
  check(unready == 0 && first::seq == calm, "and stay ready for 2 minutes without a false crossing");

  // ---- settings installed with the program: 40%, board between 50 and 90 cm ----
  install(CP2, 2, 40, 500, 900);
  bootAndWait(CP2, 750);
  check(!seen(CP2, 340), "set to 40%: something at 45% is not a crossing");
  check(seen(CP2, 260), "set to 40%: something at 35% is");
  check(display::sensorState(1, display::sources[1].lastSeen) == display::SS_READY,
        "a board 75 cm away is ready when the settings say 50 to 90 cm");
  check(said(CP2, "Registered to detbmx-display AA:BB:CC"),
        "the address in the same record is used");

  // ---- a checkpoint installed before there were settings keeps working ----
  install(CP2, 1);
  bootAndWait(CP2, 750);
  check(second::registered && second::target[0] == 0xAA, "an address-only record is still read");
  check(seen(CP2, 500) && !seen(CP2, 700), "and it works with the automatic trigger");
  check(isReady(1), "and with the board range 30 to 180 cm");

  // ---- the record can say "automatic" (0) or a share ----
  install(CP2, 2, 0, 300, 1800);
  bootAndWait(CP2, 750);
  check(seen(CP2, 500) && !seen(CP2, 700), "a record with 0 % is the automatic trigger");
  install(CP2, 2, 70, 300, 1800);
  bootAndWait(CP2, 750);
  check(!seen(CP2, 600) && seen(CP2, 500), "a record with 70 % keeps a fixed share (limit 52 cm)");

  // ---- changing them over USB ----
  type(CP2, "set 90 120 50");
  runUntil(world + 8000);
  check(!isReady(1), "set 90 120 50: a board at 75 cm is now outside the range");
  type(CP2, "set 60 90 50");
  runUntil(world + 8000);
  check(!seen(CP2, 450) && seen(CP2, 340), "set 60 90 50 applies");
  check(display::sensorState(1, display::sources[1].lastSeen) == display::SS_READY, "and the display follows");
  bootAndWait(CP2, 750);
  check(!seen(CP2, 450) && seen(CP2, 340), "and it survives a restart");
  check(second::registered && second::target[0] == 0xAA, "with the address still there");
  type(CP2, "set 200 100 70");
  type(CP2, "set 50 90 99");
  type(CP2, "set 50 90 5");
  type(CP2, "set 50 90 70x");
  type(CP2, "set 50 90 -5");
  type(CP2, "set 50 90 autumn");
  runUntil(world + 1500);
  check(!seen(CP2, 450) && seen(CP2, 340), "settings that make no sense are refused (a share must be 10 to 95, or auto)");
  boards[CP2].out.clear();
  type(CP2, "set 60 90 auto");
  runUntil(world + 8000);
  check(said(CP2, "trigger automatic") && !seen(CP2, 700) && seen(CP2, 600), "set 60 90 auto: the checkpoint works the margin out itself");
  type(CP2, "set 60 90 50");
  runUntil(world + 8000);
  bootAndWait(CP2, 750);
  check(!seen(CP2, 450) && seen(CP2, 340), "back to a share, and it survives a restart");
  boards[CP2].out.clear();
  type(CP2, "set 60 90 0");
  runUntil(world + 8000);
  check(said(CP2, "trigger automatic") && !seen(CP2, 700) && seen(CP2, 600), "0 means automatic too");
  type(CP2, "set 60 90 50");
  runUntil(world + 8000);
  type(CP2, "p");
  bootAndWait(CP2, 750);
  check(!second::registered && !seen(CP2, 450) && seen(CP2, 340), "forgetting the address keeps the settings");

  // ---- the display says why it hears nothing from a board with an older program ----
  boards[DISPLAY].out.clear();
  std::vector<uint8_t> old(16, 0);
  old[0] = PACKET_MAGIC;
  old[1] = PKT_STATUS;
  air.push_back({world + 1, CP1, old});
  runUntil(world + 1500);
  check(said(DISPLAY, "older program"), "a message of the old size is explained on the serial port");

  // ---- the display's button ----
  memset(flash, 0xFF, sizeof(flash));
  bootAndWait(CP1, 1750);
  bootAndWait(CP2, 1750);
  running = DISPLAY;
  display::resetTimer();
  double t = world + 500;
  cross(CP1, t);
  cross(CP2, t + 3000);
  runUntil(t + 4000);
  check(display::state == display::ST_STOPPED, "a finished race is on the display");
  boards[DISPLAY].out.clear();
  press(200);
  check(display::state == display::ST_READY && said(DISPLAY, "reset -> ready"), "a tap of the button resets a finished race");
  check(said(DISPLAY, "button: pressed") && said(DISPLAY, "button: released after "), "and the serial log shows the press");
  cross(CP1, world + 500);
  check(display::state == display::ST_RUNNING, "the timer runs again");
  press(200);
  check(display::state == display::ST_READY, "a tap resets a running timer");
  press(1700);
  check(display::mode == display::MODE_COUNTDOWN, "holding it for 1.5 s changes the mode");
  runUntil(world + 2000);
  check(showsSoon(" 5.0.0"), "countdown is ready at 5:00, without a zero in front");
  press(1700);
  press(1700);
  runUntil(world + 2000);
  check(display::mode == display::MODE_STOPWATCH, "two more long presses are back at the stopwatch");

  // ---- the next rider needs no reset: a crossing after a finished race starts a new one ----
  display::resetTimer();
  boards[DISPLAY].out.clear();
  t = world + 500;
  cross(CP1, t);
  cross(CP2, t + 3000);
  runUntil(t + 4000);
  check(display::state == display::ST_STOPPED, "a finished race stays on the display");
  const uint32_t finishedStart = display::startMs, finishedStop = display::stopMs;
  cross(CP2, t + 4300);   // the rider's rear wheel, 1 s after the front one
  runUntil(t + 5000);
  check(display::state == display::ST_STOPPED && display::startMs == finishedStart && display::stopMs == finishedStop,
        "a second break of the beam right after the finish does not start a new race");
  check(said(DISPLAY, "crossing ignored: "), "and the serial log says why");
  boards[DISPLAY].out.clear();
  cross(CP1, t + 7000);   // the next rider, 4 s after the finish
  runUntil(t + 7500);
  check(display::state == display::ST_RUNNING && display::startSlot == 0, "the next rider starts a new race without any reset");
  check((int32_t)(display::startMs - finishedStart) > 6500, "the finished time is gone: the timer counts from the new crossing");
  check(said(DISPLAY, "START by detbmx-checkpoint") && said(DISPLAY, "the finished time is cleared") && !said(DISPLAY, "reset -> ready"),
        "the serial log shows a start, not a reset");
  cross(CP2, t + 9000);
  runUntil(t + 10000);
  check(display::state == display::ST_STOPPED && fabs((double)(uint32_t)(display::stopMs - display::startMs) - 2000) < 100,
        "and the other checkpoint finishes it with the new time");

  // either checkpoint starts the next race, and so does a countdown that ran out
  display::mode = display::MODE_COUNTDOWN;
  display::resetTimer();
  t = world + 500;
  cross(CP1, t);
  runUntil(t + 301000);
  check(display::state == display::ST_STOPPED && display::timeUp, "a countdown that ran out is a finished race too");
  cross(CP2, t + 305000);
  runUntil(t + 305500);
  check(display::state == display::ST_RUNNING && !display::timeUp && display::startSlot == 1,
        "a crossing starts the countdown again, even of the other checkpoint, and the 0.00 stops blinking");
  display::mode = display::MODE_STOPWATCH;
  display::resetTimer();

  // ---- no zero in front of the time ----
  check(showsSoon(" 0.00"), "ready shows 0.00 with the first place blank");
  t = world + 500;
  cross(CP1, t);
  runUntil(t + 5300);
  check(digits().substr(0, 3) == " 5.", "after 5 s it shows 5.xx, not 05.xx");
  runUntil(t + 12300);
  check(digits().substr(0, 3) == "12.", "from 10 s both places are used");
  runUntil(t + 100500);
  check(digits().substr(0, 3) == " 1.", "after 100 s it shows 1:40, not 01:40");

  // ---- a button that reads pressed all the time (two legs of one side of a 4-leg button) ----
  buttonHeld = true;
  boards[DISPLAY].out.clear();
  boot(DISPLAY, world + 100, 0);
  runUntil(world + 4000);
  check(display::mode == display::MODE_STOPWATCH, "pressed from the start does not change the mode");
  check(said(DISPLAY, "button: already pressed at start"), "and the serial log says so");
  buttonHeld = false;
  runUntil(world + 200);
  boards[DISPLAY].out.clear();
  press(200);
  check(said(DISPLAY, "reset -> ready"), "once let go, the button works normally");

  // ---- battery screens: b0 = display, b1 / b2 = checkpoints, 0 - 99 % ----
  // (the pin reads the pack through the divider: 1923 mV = 12.6 V full, 1785 = 11.7 V, 1648 = 10.8 V, 0 = no battery)
  display::bannerUntil = 0;   // a real restart clears it; the simulated one above does not
  bootAndWait(CP1, 1750, 100);
  bootAndWait(CP2, 1750);
  dividerMv[DISPLAY] = 1923; dividerMv[CP1] = 1785; dividerMv[CP2] = 1648;
  boards[DISPLAY].out.clear();
  runUntil(world + 6000);
  check(showsSoon("b0.9.9"), "the display's full battery shows b0:99, not FU");
  check(showsSoon("b1.6.3"), "checkpoint 1 shows b1:63");
  check(showsSoon("b2. .5"), "checkpoint 2 shows b2: 5, no zero in front");
  check(said(DISPLAY, "detbmx-display battery 100% (1260"), "the serial log gives the display's own battery");

  dividerMv[DISPLAY] = dividerMv[CP1] = dividerMv[CP2] = 1648;   // all three low
  runUntil(world + 6000);
  bool dot = false, blanked = false;
  for (int i = 0; i < 400; i++) {
    runUntil(world + 50);
    if (digits() == " 0.00") continue;   // the ready time has its own decimal point
    if (display::frame[0] == 0 && display::frame[1] == 0 && display::frame[2] == 0 && display::frame[3] == 0) blanked = true;
    if ((display::frame[0] | display::frame[3]) & 0x80) dot = true;
  }
  check(!dot, "low batteries light no dot on digit 1 or 4");
  check(blanked, "a low battery still blinks its own screen");
  cross(CP1, world + 500);
  runUntil(world + 1500);
  dot = false;
  for (int i = 0; i < 40; i++) {
    runUntil(world + 100);
    if ((display::frame[0] | display::frame[2] | display::frame[3]) & 0x80) dot = true;
  }
  check(display::state == display::ST_RUNNING && !dot, "while timing, the only dot is the decimal point");
  display::resetTimer();

  dividerMv[DISPLAY] = 0;
  runUntil(world + 4000);
  check(showsSoon("b0.-.-"), "no battery on the display shows b0:--");

  boards[CP2].nextLoop = 1e18;   // switched off
  runUntil(world + 5000);
  check(showsSoon("b2.-.-"), "a checkpoint that is off shows b2:-- instead of being skipped");

  // ---- power: the boards rest when there is nothing to do ----
  for (int i = 0; i < BOARDS; i++) boards[i].nextLoop = world + 1;
  bootAndWait(CP1, 1750);
  bootAndWait(CP2, 1750);
  for (Board &b : boards) { b.earlyReads = 0; b.busyPasses = 0; b.restedMs = 0; }
  runUntil(world + 5000);
  check(boards[CP1].earlyReads == 0 && boards[CP2].earlyReads == 0,
        "a checkpoint asks the sensor only when a reading is there, so the library never spins");
  check(boards[CP1].restedMs > 1000 && boards[CP2].restedMs > 1000 && boards[CP1].busyPasses == 0 &&
        boards[CP2].busyPasses == 0, "and pauses in between");
  check(boards[DISPLAY].restedMs > 1000 && boards[DISPLAY].busyPasses == 0, "the display pauses between rounds of its loop");
  for (int id = CP1; id <= CP2; id++)
    check(boards[id].powerSave == WIFI_PS_MIN_MODEM && boards[id].wakeWindow == 0 && boards[id].wakeInterval > 0,
          id == CP1 ? "checkpoint 1 lets its radio sleep between messages" : "and so does checkpoint 2");
  check(boards[DISPLAY].wakeWindow == 65535 && boards[DISPLAY].powerSave == WIFI_PS_NONE,
        "the display's radio never sleeps: it must hear every crossing");

  // ---- a sensor that stops answering is still noticed ----
  boards[CP1].out.clear();
  boards[CP1].silent = true;
  runUntil(world + 4000);
  check(said(CP1, "Sensor lost") && display::sensorState(0, display::sources[0].lastSeen) == display::SS_FAULT,
        "a sensor that stops giving readings shows as E");
  boards[CP1].silent = false;
  runUntil(world + 10000);
  check(isReady(0), "and the checkpoint comes back when it answers again");

  // ======================= auto sleep =======================
  // The time comes from what the website wrote while it installed the board. Most runs here use 2 minutes, which
  // is the same program path as 15 and quicker to simulate; the first one uses the real 15.
  memset(idleFlash, 0xFF, sizeof(idleFlash));
  display::bannerUntil = 0;

  for (int i = 0; i < BOARDS; i++) installIdle((BoardId)i, 15);
  double on = startAll();
  check(said(DISPLAY, "detbmx-display auto sleep: after 15 min") && said(CP1, "detbmx-checkpoint auto sleep: after 15 min"),
        "each board says on its serial port how long it waits");
  runUntil(on + 14 * MINUTE);
  check(!asleep(DISPLAY) && !asleep(CP1) && !asleep(CP2), "after 14 minutes of nothing no board has gone to sleep");
  runUntil(on + 16 * MINUTE);
  check(asleep(DISPLAY) && asleep(CP1) && asleep(CP2),
        "after 15 minutes of nothing all three have, though the checkpoints' heartbeat never stopped");
  check(boards[DISPLAY].sleptAtMs >= 15 * MINUTE && boards[CP1].sleptAtMs >= 15 * MINUTE, "and not a second before the 15 minutes");
  check(display::frame[0] == 0 && display::frame[1] == 0 && display::frame[2] == 0 && display::frame[3] == 0 &&
        boards[DISPLAY].pinLevel[PIN_DATA] == LOW && boards[DISPLAY].pinLevel[PIN_CLK] == LOW && boards[DISPLAY].pinLevel[PIN_LATCH] == LOW,
        "the display is dark, and its three lines to the driver board are low");
  check(boards[DISPLAY].pinHeld[PIN_DATA] && boards[DISPLAY].pinHeld[PIN_CLK] && boards[DISPLAY].pinHeld[PIN_LATCH] &&
        boards[DISPLAY].heldAtSleep == 3 && boards[DISPLAY].sleepHoldAll,
        "those three lines are held through the sleep, so the segments cannot light by themselves");
  check(boards[DISPLAY].wakeSourcesOff && boards[CP1].wakeSourcesOff && boards[CP2].wakeSourcesOff,
        "no wake-up source is left: only the power switch starts a board again");
  check(boards[CP1].sensorStopped && boards[CP2].sensorStopped && boards[CP1].wifiOff && boards[DISPLAY].wifiOff,
        "the checkpoints stop their sensors and every board switches its radio off");
  check(said(DISPLAY, "detbmx-display auto sleep: nothing happened for 15 min") && said(CP2, "detbmx-checkpoint auto sleep: nothing happened for 15 min"),
        "and each says why on the serial port");
  const size_t said1 = boards[DISPLAY].out.size() + boards[CP1].out.size();
  runUntil(world + 1 * MINUTE);
  check(boards[DISPLAY].out.size() + boards[CP1].out.size() == said1, "a board that sleeps says and sends nothing more");

  // something happening pushes the sleep back: a crossing (the display and the checkpoint that saw it), a press of the
  // button; a checkpoint that saw nothing goes to sleep on time
  for (int i = 0; i < BOARDS; i++) installIdle((BoardId)i, 2);
  on = startAll();
  cross(CP1, on + 90000);
  runUntil(on + 2.7 * MINUTE);
  check(asleep(CP2) && !asleep(CP1) && !asleep(DISPLAY),
        "a crossing keeps the board that saw it and the display awake: the other checkpoint goes to sleep alone");
  runUntil(on + 3 * MINUTE);
  press(200);
  runUntil(on + 3.9 * MINUTE);
  check(asleep(CP1) && !asleep(DISPLAY), "the checkpoint sleeps 2 minutes after its crossing; the display is kept awake by the button");
  runUntil(on + 5.5 * MINUTE);
  check(asleep(DISPLAY), "and the display sleeps 2 minutes after the press");

  // a board that is moved, a command typed over USB
  installIdle(CP1, 2);
  installIdle(CP2, 2);
  memset(idleFlash[DISPLAY], 0xFF, sizeof(idleFlash[DISPLAY]));
  on = startAll();
  runUntil(on + 1.5 * MINUTE);
  type(CP1, "?");
  moveBoard(CP2, 600);
  runUntil(on + 2.6 * MINUTE);
  check(!asleep(CP1) && !asleep(CP2), "a command over USB, and a board that is moved, both count as something happening");
  runUntil(on + 4.5 * MINUTE);
  check(asleep(CP1) && asleep(CP2), "and the two sleep 2 minutes after that");

  // a checkpoint that goes to sleep does not keep the display awake (going offline is not "something happening")
  installIdle(DISPLAY, 2);
  installIdle(CP1, 1);
  installIdle(CP2, 1);
  on = startAll();
  runUntil(on + 1.7 * MINUTE);
  check(asleep(CP1) && asleep(CP2) && !asleep(DISPLAY), "both checkpoints sleep after 1 minute, the display after 2");
  runUntil(on + 2.5 * MINUTE);
  check(asleep(DISPLAY), "the display does not wait longer because they went offline");

  // switching a checkpoint on is something happening
  installIdle(DISPLAY, 2);
  memset(idleFlash[CP1], 0xFF, sizeof(idleFlash[CP1]));
  memset(idleFlash[CP2], 0xFF, sizeof(idleFlash[CP2]));
  dividerMv[DISPLAY] = dividerMv[CP1] = dividerMv[CP2] = 1900;
  on = world + 100;
  boot(DISPLAY, on, 0);
  runUntil(on + 1.5 * MINUTE);
  bootAndWait(CP1, 1750);
  runUntil(on + 3 * MINUTE);
  check(!asleep(DISPLAY), "a checkpoint switched on at 1:30 keeps the display awake past 2 minutes");
  runUntil(on + 4.2 * MINUTE);
  check(asleep(DISPLAY), "and it sleeps 2 minutes after that");

  // no record, record for "never", a damaged record: none of them ever sleeps
  memset(idleFlash, 0xFF, sizeof(idleFlash));
  installIdle(CP1, 0);
  installIdle(CP2, 1, true);   // 1 minute, but the check byte is wrong: it must be ignored, not obeyed
  on = startAll();
  runUntil(on + 3 * MINUTE);
  check(!asleep(DISPLAY) && !asleep(CP1) && !asleep(CP2),
        "no record, 0 minutes, and a damaged record: none of the three boards ever sleeps");
  check(said(DISPLAY, "detbmx-display auto sleep: off") && said(CP1, "detbmx-checkpoint auto sleep: off"), "and they say that it is off");

  // USB power: no battery to measure, so no sleep. The moment a battery is measured, the overdue sleep happens.
  for (int i = 0; i < BOARDS; i++) installIdle((BoardId)i, 2);
  on = startAll();
  dividerMv[DISPLAY] = dividerMv[CP1] = dividerMv[CP2] = 0;
  runUntil(on + 3 * MINUTE);
  check(!asleep(DISPLAY) && !asleep(CP1) && !asleep(CP2), "on USB power (no battery reading) nothing sleeps, however long it is quiet");
  dividerMv[DISPLAY] = dividerMv[CP1] = dividerMv[CP2] = 1900;
  runUntil(world + 5000);
  check(asleep(DISPLAY) && asleep(CP1) && asleep(CP2), "and once a battery is measured they go to sleep at once");

  memset(idleFlash, 0xFF, sizeof(idleFlash));
  printf("%d passed, %d failed\n", passed, failed);
  return failed ? 1 : 0;
}
