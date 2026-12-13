// Runs the REAL timer programs (src/display and two copies of src/checkpoint) on a computer. Each board has
// its own clock, the sensors are scripted and the radio delivers packets late, so the question "does the
// display show the time the rider really took?" can be asked without hardware.
#include <algorithm>
#include <deque>
#include <functional>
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
#include "battery.h"
#include "radio.h"

namespace display {
#include "../../../src/display/main.cpp"
}
#undef BATTERY_ADC_PIN   // each board has its own
namespace first {
#include "../../../src/checkpoint/main.cpp"
}
namespace second {
#include "../../../src/checkpoint/main.cpp"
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
  uint8_t mac[6] = {};
  uint8_t protocols = 0;         // set by esp_wifi_set_protocol
  int rateMode = 0, rate_ = 0;   // set by esp_now_set_peer_rate_config
};
static Board boards[BOARDS];
static BoardId running = DISPLAY;
static double world = 0;
static esp_now_recv_cb_t displayReceive = nullptr;

struct Packet { double at; int from; std::vector<uint8_t> data; };
static std::vector<Packet> air;

// How late a packet arrives, in ms. The base is the shortest possible travel time, the same for every
// packet; a test adds more for the packets it wants to be late.
static const double BASE_DELAY = 4;
static std::function<double(int from, const CheckpointPacket &)> lateness;

uint32_t millis() { return (uint32_t)((world - boards[running].bootAt) * boards[running].rate); }
void delay(uint32_t ms) { world += ms; }
HostSerial Serial;
HostWiFi WiFi;
HostWire Wire;
HostEsp ESP;
void HostSerial::printf(const char *format, ...) {
  if (!getenv("TIMER_TEST_LOG")) return;
  static const char *NAMES[BOARDS] = {"display", "cp1    ", "cp2    "};
  va_list args;
  va_start(args, format);
  ::printf("%8.0f %s| ", world, NAMES[running]);
  vprintf(format, args);
  va_end(args);
}
std::string HostWiFi::macAddress() { return "AA:BB:CC:00:00:00"; }
esp_err_t esp_wifi_set_protocol(int, uint8_t protocols) { boards[running].protocols = protocols; return ESP_OK; }
esp_err_t esp_now_set_peer_rate_config(const uint8_t *, esp_now_rate_config_t *c) {
  boards[running].rateMode = c->phymode;
  boards[running].rate_ = c->rate;
  return ESP_OK;
}
esp_err_t esp_now_register_recv_cb(esp_now_recv_cb_t callback) { displayReceive = callback; return ESP_OK; }
esp_err_t esp_now_send(const uint8_t *, const uint8_t *data, size_t length) {
  CheckpointPacket p = {};
  memcpy(&p, data, std::min(length, sizeof(p)));
  const double extra = lateness ? lateness(running, p) : 0;
  if (extra >= 0) air.push_back({world + BASE_DELAY + extra, running, {data, data + length}});   // < 0: lost
  return ESP_OK;
}
uint16_t VL53L0X::readRangeContinuousMillimeters() {
  world += 33;
  Board &b = boards[running];
  Reading r = {b.distance, (uint8_t)(b.distance >= 8000 ? 4 : 11)};
  if (!b.script.empty()) { r = b.script.front(); b.script.pop_front(); }
  b.status = r.status;
  if (r.status == 11 && r.mm < 1000 && b.sawRider < 0) b.sawRider = world;
  return r.mm;
}
uint8_t VL53L0X::readReg(uint8_t reg) { return reg == RESULT_RANGE_STATUS ? (uint8_t)(boards[running].status << 3) : 0; }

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
      displayReceive(&info, p.data.data(), (int)p.data.size());
    } else {
      running = (BoardId)who;
      if (who == DISPLAY) display::loop();
      else if (who == CP1) first::loop();
      else second::loop();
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
  else if (id == CP1) first::setup();
  else second::setup();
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
  boot(DISPLAY, 0, 0);
  boot(CP1, 500, +30);       // switched on at different moments, crystals that differ
  boot(CP2, 7300, -30);
  runUntil(30000);
  check(display::sensorState(0, display::sources[0].lastSeen) == display::SS_READY &&
        display::sensorState(1, display::sources[1].lastSeen) == display::SS_READY, "both checkpoints are ready");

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
  runUntil(world + 4000);
  report("after checkpoint 2 restarted", race(world + 1000, 5000), 5);

  boot(CP1, world + 100, +30);       // and checkpoint 1, with its first trigger soon after
  runUntil(world + 2500);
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

  boot(CP2, world + 100, -30, 8190);         // nothing behind the beam at all
  runUntil(world + 4000);
  const uint16_t open = second::seq;
  cross(CP2, world + 100);
  runUntil(world + 1500);
  cross(CP2, world + 100);
  runUntil(world + 1500);
  check(second::seq == open + 2, "with nothing behind the beam, two riders are two crossings");

  printf("%d passed, %d failed\n", passed, failed);
  return failed ? 1 : 0;
}
