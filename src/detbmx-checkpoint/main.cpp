#include <Arduino.h>
#include <Wire.h>
#include <WiFi.h>
#include <esp_now.h>
#include <esp_wifi.h>
#include <esp_partition.h>
#include <esp_idf_version.h>
#include <VL53L0X.h>
#include "protocol.h"
#include "triggerlimit.h"
#include "battery.h"
#include "radio.h"
#include "idle_sleep.h"
#include "deep_sleep.h"
#include <board_update.h>

// Checkpoint: ESP32-C3 + VL53L0X. Flash the same firmware to BOTH checkpoints.
//
// READY: a board behind the beam must stand still (within 5 cm) for 5 s, between 30 and 180 cm away (both
// with 5 cm to spare; the range can be set). That distance is the "normal" distance. While not ready it
// reports no crossings, so placing and moving the board does not start the timer. A board that is moved
// or taken away ends ready; it comes back after 5 s of standing still again.
//
// While ready, something closer than the normal distance by more than its readings jump about is a crossing:
// it sends a trigger over ESP-NOW. The display decides which one is start/finish: the first checkpoint
// triggered starts the timer, the other one stops it.
//
// "Closer by more than the readings jump" is worked out by the checkpoint itself (include/triggerlimit.h): it
// measures the spread of the board's readings every second and keeps a margin of twice that, at least 10 cm
// and at most half of the normal distance. A calm day gives a narrow margin (a thin wheel is seen), bright
// daylight a wide one (no crossing out of nothing). The person may instead choose a fixed share of the normal
// distance (10 to 95 %).
//
// Settings: that choice, and the board's range. They are chosen on the guide page and stored next to the
// timer's address, or typed over USB while it runs:
//   set 30 180 auto  board between 30 and 180 cm, trigger worked out by the checkpoint (the default)
//   set 30 180 70    board between 30 and 180 cm, trigger closer than 70 % of the normal distance
//   c                start over: ready again after 5 s of standing still
//   ?                show what this checkpoint is set to
//
// Registering: the checkpoint sends only to ONE display, whose address is stored in the "peer" flash area
// (the guide page writes it while flashing; or type "p 7C:DF:A1:00:42:18" in the serial monitor; or build with
// -DTIMER_MAC=\"7C:DF:A1:00:42:18\"). A checkpoint without an address broadcasts, so any display hears it.
// Because the checkpoint sends to a single address, it also learns whether the display really received each
// packet and reports "timer does not answer" in the serial log when it did not.
//
// The VL53L0X only reaches 1.8 m in its long-range mode (LONG_RANGE_MODE) and with a good target, so this
// firmware enables it. Its readings jump by several centimetres (much more in daylight), so "stands still"
// is judged on one middle value per second, not on single readings.
//
// Every STATUS_INTERVAL_MS it also reports its current idle distance and whether the sensor works.
// If the sensor is missing or stops answering, the checkpoint keeps running (so the display can show
// it) and retries every SENSOR_RETRY_MS.
//
// Auto sleep: when nothing has happened for the time chosen on the guide page (15 / 30 / 60 minutes, written into the
// "idle" flash area while the checkpoint is installed), the sensor is stopped and the checkpoint goes into deep sleep,
// to save the battery. A crossing, a board that is put in place or moved, or a command over USB counts as something
// happening; the heartbeat every second does not. It never sleeps on USB power (no battery to measure). To wake it,
// switch it off and on. Nothing chosen = it never sleeps.
//
// Wiring: VL53L0X VIN->3V3, GND->GND, SDA->SDA_PIN, SCL->SCL_PIN.

#define SDA_PIN 8
#define SCL_PIN 9
#define SLICE_MS          1000   // the readings of this long give one value: their middle one (median)
#define SLICE_MIN_GOOD    5      // fewer good readings than this in a slice = no board seen
#define READY_SLICES      5      // ready after this many slices in a row (5 s) ...
#define STILL_MM          50     // ... that all lie within this of their average
#define RANGE_SLACK_MM    50     // the board may stand this far outside its range
#define MOVED_MM          100    // while ready: this far from the normal distance ...
#define MOVED_SLICES      2      // ... for this many slices = the board was moved or taken away
#define CONFIRM_SAMPLES   3      // consecutive readings needed (filters noise and range-edge dropouts)
#define LONG_RANGE_MODE   true   // VL53L0X long-range profile: reaches about 2 m, noisier and more sensitive to light
#define TIMING_BUDGET_US  33000  // measurement time; lower = faster response, shorter range, noisier
#define SENSOR_FAULT_MS   1500   // no valid reading for this long = sensor unavailable
#define SENSOR_RETRY_MS   2000   // how often to try to start a missing / lost sensor again
#define REARM_MS          500    // minimum time between two triggers
#define SEND_REPEATS      3      // each trigger is sent several times (the display ignores the repeats)
#define RANGE_STATUS_OK   11     // the sensor's own mark on a good reading
#define IDLE_SLEEP_MIN_DEFAULT 0 // minutes of nothing before it sleeps, when the installer chose none. 0 = never

// Battery: 3S lithium-ion pack (12.6 V full) through a divider to an ADC1 pin (see include/battery.h)
#define BATTERY_ADC_PIN        0      // ESP32-C3 ADC1 pin (GPIO 0-4)
#define BATTERY_DIVIDER_RATIO  6.5556f // (R1 + R2) / R2 = (100k + 18k) / 18k
#define BATTERY_PRESENT_MV     5000   // below this there is no battery to measure (USB power, or no divider)

VL53L0X sensor;
const uint8_t BROADCAST[6] = {0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF};
uint8_t target[6] = {0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF};   // where packets go: the registered display, or broadcast
bool registered = false;
volatile uint16_t sendOk = 0, sendFail = 0;                  // delivery results of unicast sends (reset every status line)

CheckpointSettings settings = defaultSettings();
uint8_t savedMac[6] = {0};   // the timer address in flash (all zero = none)
idle::Timer idleTimer;       // how long nothing has happened

float baseline = 0;           // normal distance (where the board stands), only meaningful while ready
float spreadMm = 0;           // how much the board's readings jump (triggerlimit.h), only meaningful while ready
bool ready = false;
uint16_t slice[48];           // good readings of the current slice
uint8_t sliceCount = 0;
uint32_t sliceStartMs = 0;
float recent[READY_SLICES];   // the values of the latest slices, oldest first
float recentSpread[READY_SLICES];   // and how much the readings of each of them jumped
uint8_t recentCount = 0;
uint8_t movedSlices = 0;
bool triggered = false;      // true while the beam is broken; re-arms when nothing is that close any more
uint8_t confirmCount = 0;
uint32_t lastTriggerMs = 0;
uint32_t firstSeenMs = 0;     // when the first of the confirming readings saw the change
uint16_t seq = 0;
uint16_t readings = 0, failedReadings = 0;   // since the last status line
uint16_t batteryMv = 0;
uint8_t batteryPct = 0;
uint32_t lastStatusMs = 0;

bool sensorOk = false;       // the sensor answered recently
bool readingFailed = false;  // the sensor marked the last reading as failed (bright light does that often)
uint32_t lastGoodMs = 0;     // last valid reading
uint32_t lastRetryMs = 0;
float idleMm = 0;            // current distance, smoothed (what the display checks against its idle window)
uint8_t noTargetStreak = 0;  // consecutive "nothing in range" readings

void updateBattery() {
  batteryMv = readBatteryMv(BATTERY_ADC_PIN, BATTERY_DIVIDER_RATIO);
  batteryPct = batteryPercentFromMv(batteryMv);
}

// Idle distance to report: 0 = sensor unavailable, 8190 = nothing in range, else the smoothed reading.
uint16_t reportedIdleMm() {
  if (!sensorOk) return 0;
  if (noTargetStreak >= 5) return 8190;
  return (uint16_t)idleMm;
}

uint8_t currentFlags() { return (sensorOk ? 0 : FLAG_SENSOR_FAULT) | (ready ? FLAG_READY : 0); }

// Anything closer than this is a crossing.
float triggerBelowMm() { return triggerLimitMm(settings.triggerPct, baseline, spreadMm); }

CheckpointPacket newPacket(uint8_t type, uint16_t number, uint16_t distance) {
  return {PACKET_MAGIC, type, number, distance, (uint16_t)(ready ? baseline : 0), batteryMv, batteryPct, currentFlags(), 0, 0,
          settings.boardMinMm, settings.boardMaxMm};
}

// ---------- ready: is the board standing still where it may? ----------
bool inRange(float mm) {
  return mm + RANGE_SLACK_MM >= settings.boardMinMm && mm <= settings.boardMaxMm + RANGE_SLACK_MM;
}

// Forget everything about the board: not ready until it has stood still again.
void startOver() {
  ready = false;
  triggered = false;
  confirmCount = 0;
  recentCount = 0;
  movedSlices = 0;
  sliceCount = 0;
  sliceStartMs = millis();
}

// The middle value of the slice's readings (sorts them) and, in sliceSpread, how much they jumped.
float sliceSpread = 0;
float sliceMedian() {
  for (int i = 1; i < sliceCount; i++) {
    const uint16_t v = slice[i];
    int j = i;
    for (; j > 0 && slice[j - 1] > v; j--) slice[j] = slice[j - 1];
    slice[j] = v;
  }
  const float middle = (slice[(sliceCount - 1) / 2] + slice[sliceCount / 2]) / 2.0f;
  sliceSpread = sliceSpreadMm(slice, sliceCount, middle);
  return middle;
}

// How many of the latest slices agree with the newest one: the seconds the board has been still.
uint8_t stillFor() {
  uint8_t n = 0;
  while (n < recentCount && fabsf(recent[recentCount - 1 - n] - recent[recentCount - 1]) <= STILL_MM) n++;
  return n;
}

// Once per slice: keeps the normal distance of a ready checkpoint, or looks for a board that stands still.
void endSlice() {
  const bool seen = sliceCount >= SLICE_MIN_GOOD;
  const float value = seen ? sliceMedian() : 0;
  sliceCount = 0;

  if (ready) {
    if (seen && fabsf(value - baseline) <= MOVED_MM) {
      movedSlices = 0;
      spreadMm = followSpread(spreadMm, spreadWithWander(sliceSpread, value, baseline));   // the light: more jumping = a wider margin
      baseline += (value - baseline) * 0.2f;   // follow slow drift (temperature, light)
    } else if (++movedSlices >= MOVED_SLICES) {
      const float was = baseline;
      startOver();
      if (seen) Serial.printf("NOT READY: the board moved, from %.0f to %.0f mm\n", was, value);
      else Serial.println("NOT READY: no board seen");
    }
    return;
  }

  if (!seen) { recentCount = 0; return; }
  if (recentCount == READY_SLICES) {
    memmove(recent, recent + 1, (READY_SLICES - 1) * sizeof(recent[0]));
    memmove(recentSpread, recentSpread + 1, (READY_SLICES - 1) * sizeof(recentSpread[0]));
    recentCount--;
  }
  recentSpread[recentCount] = sliceSpread;
  recent[recentCount++] = value;
  if (recentCount < READY_SLICES) return;
  float average = 0;
  for (int i = 0; i < READY_SLICES; i++) average += recent[i] / READY_SLICES;
  for (int i = 0; i < READY_SLICES; i++)
    if (fabsf(recent[i] - average) > STILL_MM) return;
  if (!inRange(average)) return;
  ready = true;
  baseline = average;
  float jump = 0, wander = 0;                      // the widest jumping inside a slice, and the widest wander between them
  for (int i = 0; i < READY_SLICES; i++) {
    if (recentSpread[i] > jump) jump = recentSpread[i];
    if (fabsf(recent[i] - average) > wander) wander = fabsf(recent[i] - average);
  }
  spreadMm = jump + SPREAD_WANDER_X * wander;
  movedSlices = 0;
  if (settings.triggerPct == TRIGGER_PCT_AUTO)
    Serial.printf("READY: normal distance %.0f mm, triggers below %.0f mm (automatic: readings jump about %.0f mm, margin %.0f mm)\n",
                  baseline, triggerBelowMm(), spreadMm, baseline - triggerBelowMm());
  else
    Serial.printf("READY: normal distance %.0f mm, triggers below %.0f mm\n", baseline, triggerBelowMm());
}

// For the serial log: ready, or what it is waiting for.
void readyText(char *text, size_t size) {
  if (ready) snprintf(text, size, "READY normal=%.0f mm", baseline);
  else if (!recentCount) snprintf(text, size, "not ready: no board seen");
  else if (!inRange(recent[recentCount - 1]))
    snprintf(text, size, "not ready: board outside %u-%u cm", settings.boardMinMm / 10, settings.boardMaxMm / 10);
  else snprintf(text, size, "not ready: still %u of %d s", stillFor(), READY_SLICES);
}

void sendTrigger(uint16_t distance) {
  idleTimer.activity(millis());
  CheckpointPacket p = newPacket(PKT_TRIGGER, ++seq, distance);
  p.eventMs = firstSeenMs;
  for (int i = 0; i < SEND_REPEATS; i++) {
    p.sentMs = millis();   // per copy, so a late one still carries the right clock
    esp_now_send(target, (const uint8_t *)&p, sizeof(p));
    delay(3);
  }
  Serial.printf("TRIGGER seq=%u distance=%u baseline=%.0f limit=%.0f\n", seq, distance, baseline, triggerBelowMm());
}

// Heartbeat: tells the display this checkpoint is alive, its battery, its idle distance and sensor health.
void sendStatus() {
  updateBattery();
  CheckpointPacket p = newPacket(PKT_STATUS, 0, reportedIdleMm());
  p.sentMs = p.eventMs = millis();
  esp_now_send(target, (const uint8_t *)&p, sizeof(p));
  char state[64];
  readyText(state, sizeof(state));
  Serial.printf("status battery=%u mV (%u%%) idle=%u mm failed=%u/%u  %s\n", batteryMv, batteryPct, reportedIdleMm(),
                failedReadings, readings, sensorOk ? state : "SENSOR UNAVAILABLE");
  readings = failedReadings = 0;
  if (registered && sendFail > 0 && sendOk == 0)
    Serial.println("detbmx-display does not answer: is it switched on, and is this the right address? (type  p <address>  to change it)");
  sendOk = sendFail = 0;
}

// ---------- registering the display (timer) ----------
const esp_partition_t *peerPartition() {
  return esp_partition_find_first(ESP_PARTITION_TYPE_DATA, (esp_partition_subtype_t)PEER_PARTITION_SUBTYPE, PEER_PARTITION_NAME);
}

bool validTarget(const uint8_t *mac) {
  if (mac[0] & 0x01) return false;                    // broadcast / multicast: not a device
  for (int i = 0; i < 6; i++) if (mac[i]) return true;
  return false;                                       // all zero
}

// "7C:DF:A1:00:42:18" (also with - or no separators) -> 6 bytes
bool parseMac(const char *text, uint8_t out[6]) {
  int n = 0, nib = -1;
  for (const char *c = text; *c; c++) {
    int v = (*c >= '0' && *c <= '9') ? *c - '0' : (*c >= 'a' && *c <= 'f') ? *c - 'a' + 10 : (*c >= 'A' && *c <= 'F') ? *c - 'A' + 10 : -1;
    if (v < 0) { if (*c == ':' || *c == '-' || *c == ' ') continue; return false; }
    if (nib < 0) nib = v;
    else { if (n >= 6) return false; out[n++] = (uint8_t)(nib << 4 | v); nib = -1; }
  }
  return n == 6 && nib < 0;
}

// Reads the address and the settings from flash. Without a record: no address and the default settings.
void loadPeerRecord() {
  settings = defaultSettings();
  memset(savedMac, 0, 6);
  const esp_partition_t *part = peerPartition();
  uint8_t bytes[sizeof(PeerConfig)];
  if (!part || esp_partition_read(part, 0, bytes, sizeof(bytes)) != ESP_OK) return;
  readPeerRecord(bytes, savedMac, settings);
}

bool savePeerRecord(const uint8_t mac[6], const CheckpointSettings &s) {
  const esp_partition_t *part = peerPartition();
  if (!part) return false;
  const PeerConfig c = makePeerRecord(mac, s);
  return esp_partition_erase_range(part, 0, part->size) == ESP_OK && esp_partition_write(part, 0, &c, sizeof(c)) == ESP_OK;
}

bool registeredTarget(uint8_t out[6]) {
#ifdef TIMER_MAC
  if (parseMac(TIMER_MAC, out) && validTarget(out)) return true;
#endif
  if (!validTarget(savedMac)) return false;
  memcpy(out, savedMac, 6);
  return true;
}

void printSettings() {
  if (settings.triggerPct == TRIGGER_PCT_AUTO)
    Serial.printf("Settings: board %u-%u cm, trigger automatic (a margin below the normal distance, from how much the readings jump)\n",
                  settings.boardMinMm / 10, settings.boardMaxMm / 10);
  else
    Serial.printf("Settings: board %u-%u cm, trigger closer than %u %% of the normal distance\n",
                  settings.boardMinMm / 10, settings.boardMaxMm / 10, settings.triggerPct);
}

void printTimer() {
  if (registered)
    Serial.printf("Registered to detbmx-display %02X:%02X:%02X:%02X:%02X:%02X\n", target[0], target[1], target[2], target[3], target[4], target[5]);
  else
    Serial.println("Not registered to a detbmx-display: broadcasting to any detbmx-display. (type  p <detbmx-display address>  to register)");
}

#if ESP_IDF_VERSION >= ESP_IDF_VERSION_VAL(5, 5, 0)
void onSent(const esp_now_send_info_t *, esp_now_send_status_t status) {
#else
void onSent(const uint8_t *, esp_now_send_status_t status) {
#endif
  if (status == ESP_NOW_SEND_SUCCESS) sendOk++; else sendFail++;
}

// "set 30 180 70": board range in cm and the trigger share in percent; "set 30 180 auto" lets the checkpoint work the
// margin out itself (0 means the same). Stored, and used at once.
void changeSettings(const char *text) {
  unsigned minCm = 0, maxCm = 0, pct = 0;
  char last[8] = "";
  CheckpointSettings s = {};
  if (sscanf(text, "%u %u %7s", &minCm, &maxCm, last) == 3 && minCm <= 1000 && maxCm <= 1000) {
    char *end = nullptr;
    const bool automatic = strcmp(last, "auto") == 0;
    pct = automatic ? TRIGGER_PCT_AUTO : (unsigned)strtoul(last, &end, 10);
    if ((automatic || (end && *end == '\0' && last[0] >= '0' && last[0] <= '9')) && pct <= 100)
      s = {(uint8_t)pct, (uint16_t)(minCm * 10), (uint16_t)(maxCm * 10)};
  }
  if (!validSettings(s)) {
    Serial.printf("Not accepted. Example:  set 30 180 auto   (board %d to %d cm, first number smaller; auto, or a share of %d to %d %%)\n",
                  BOARD_LIMIT_MIN_MM / 10, BOARD_LIMIT_MAX_MM / 10, TRIGGER_PCT_MIN, TRIGGER_PCT_MAX);
    return;
  }
  settings = s;
  startOver();
  if (savePeerRecord(savedMac, settings)) Serial.println("Settings saved.");
  else Serial.println("Could not store the settings: they hold until the next restart");
  printSettings();
  Serial.printf("Hold the board still: ready after %d s\n", READY_SLICES);
}

// Serial, one command per line:
//   p 7C:DF:A1:00:42:18   register that display        p    forget it (back to broadcast)
//   set 30 180 70         board range (cm) and share   c    start over: ready again after 5 s
//   ?                     show everything
void handleSerial() {
  static char line[40];
  static uint8_t len = 0;
  while (Serial.available()) {
    char c = Serial.read();
    if (c != '\n' && c != '\r') { if (len < sizeof(line) - 1) line[len++] = c; continue; }
    line[len] = 0;
    len = 0;
    idleTimer.activity(millis());
    if (strncmp(line, "set ", 4) == 0) {
      changeSettings(line + 4);
    } else if (strcmp(line, "c") == 0) {
      startOver();
      Serial.printf("Hold the board still: ready after %d s\n", READY_SLICES);
    } else if (strcmp(line, "?") == 0) {
      Serial.print("MAC: ");
      Serial.println(WiFi.macAddress());
      printTimer();
      printSettings();
      char state[64];
      readyText(state, sizeof(state));
      Serial.printf("%s%s\n", state, ready ? "" : " (no crossings are reported)");
      if (ready) Serial.printf("Triggers below %.0f mm\n", triggerBelowMm());
      Serial.printf("Battery %u mV (%u%%), sensor %s\n", batteryMv, batteryPct, sensorOk ? "OK" : "NOT AVAILABLE");
    } else if (line[0] == 'p' || line[0] == 'P') {
      uint8_t mac[6] = {0};
      const bool forget = line[1] == 0;
      if (!forget && !(parseMac(line + 1, mac) && validTarget(mac))) {
        Serial.println("Not an address. Example:  p 7C:DF:A1:00:42:18");
      } else if (savePeerRecord(mac, settings)) {
        Serial.println(forget ? "Registration cleared. Restarting..." : "Registered. Restarting...");
        delay(300);
        ESP.restart();
      } else {
        Serial.println("Could not store the address (is this the detbmx-checkpoint firmware with its own partition table?)");
      }
    } else if (line[0]) {
      Serial.println("Commands:  ?   c   set <min cm> <max cm> <percent>   p <detbmx-display address>");
    }
  }
}

// One reading. `valid` is false on a timeout or when the I2C transfer failed (e.g. unplugged);
// "nothing in range" is a valid reading, it comes back as a large number.
uint16_t readMm(bool &valid) {
  uint16_t d = sensor.readRangeContinuousMillimeters();  // 65535 on timeout
  valid = !sensor.timeoutOccurred() && sensor.last_status == 0;
  readingFailed = ((sensor.readReg(VL53L0X::RESULT_RANGE_STATUS) >> 3) & 0x0F) != RANGE_STATUS_OK;
  readings++;
  if (readingFailed) failedReadings++;
  return d;
}

// Start (or restart) the sensor. Returns false if it does not answer.
bool startSensor() {
  sensor.setTimeout(100);
  if (!sensor.init()) return false;
  if (LONG_RANGE_MODE) {
    sensor.setSignalRateLimit(0.1);   // accept weaker reflections
    sensor.setVcselPulsePeriod(VL53L0X::VcselPeriodPreRange, 18);
    sensor.setVcselPulsePeriod(VL53L0X::VcselPeriodFinalRange, 14);
  }
  sensor.setMeasurementTimingBudget(TIMING_BUDGET_US);
  sensor.startContinuous();
  startOver();
  idleMm = 0;
  noTargetStreak = 0;
  lastGoodMs = millis();
  Serial.printf("Hold the board still: ready after %d s\n", READY_SLICES);
  return true;
}

// Nothing has happened for the chosen time: stop the sensor and go to sleep. The radio is not on between messages, and
// the chip switches the rest off.
[[noreturn]] void sleepNow() {
  Serial.printf("detbmx-checkpoint auto sleep: nothing happened for %u min. Switching off to save the battery. Switch the power off and on to start again.\n",
                idleTimer.minutes());
  Serial.flush();
  if (sensorOk) sensor.stopContinuous();
  WiFi.mode(WIFI_OFF);
  idleDeepSleep(nullptr, 0);
}


// ---------- Update mode (lib/board_update): what this checkpoint adds to its page ----------
// A checkpoint has no light and no button: update mode is only seen on the serial port, and on the hotspot's list of
// devices. It is left by "Finish" on the page, after 10 minutes without a request, or by switching it off.
bool updPartnerGet(uint8_t mac[6]) {
  if (!validTarget(savedMac)) return false;
  memcpy(mac, savedMac, 6);
  return true;
}
bool updPartnerSet(const uint8_t mac[6], bool on) {
  uint8_t next[6] = {0};
  if (on) memcpy(next, mac, 6);
  if (!savePeerRecord(next, settings)) return false;
  memcpy(savedMac, next, 6);
  return true;
}
bool updRangeGet(unsigned &minCm, unsigned &maxCm, unsigned &pct) {
  minCm = settings.boardMinMm / 10;
  maxCm = settings.boardMaxMm / 10;
  pct = settings.triggerPct;
  return true;
}
bool updRangeSet(unsigned minCm, unsigned maxCm, unsigned pct) {
  const CheckpointSettings s = {(uint8_t)pct, (uint16_t)(minCm * 10), (uint16_t)(maxCm * 10)};
  if (!validSettings(s) || !savePeerRecord(savedMac, s)) return false;
  settings = s;
  return true;
}
int updBatteryMv() {
  updateBattery();
  return batteryMv >= BATTERY_PRESENT_MV ? (int)batteryMv : 0;
}
bool updBatteryLow() { return idle::onBattery(batteryMv) && batteryPct < 10; }
const boardupdate::Hooks updateHooks = {
  "detbmx-display", "display", updPartnerGet, updPartnerSet,
  nullptr, nullptr,
  updRangeGet, updRangeSet,
  updBatteryMv, updBatteryLow, nullptr, nullptr, nullptr,
};

void setup() {
  Serial.begin(115200);
#if ARDUINO_USB_CDC_ON_BOOT
  Serial.setTxTimeoutMs(0);   // logging never delays a trigger when no PC is reading
#endif
  Wire.begin(SDA_PIN, SCL_PIN);

  // With the hotspot in range, the checkpoint stops here and offers its update page (lib/board_update); otherwise this
  // returns at once. It comes before the radio starts.
  loadPeerRecord();
  boardupdate::begin(updateHooks);

  WiFi.mode(WIFI_STA);
  esp_wifi_set_max_tx_power(RADIO_TX_POWER);   // full power never arrives (radio.h)
  esp_wifi_set_channel(ESPNOW_CHANNEL, WIFI_SECOND_CHAN_NONE);
  if (LONG_RANGE_RADIO && !radioListenLongRange()) Serial.println("long range mode not available");
  if (esp_now_init() != ESP_OK) {
    Serial.println("ESP-NOW init failed");
    while (true) delay(1000);
  }
  loadPeerRecord();
  registered = registeredTarget(target);
  if (!registered) memcpy(target, BROADCAST, 6);
  esp_now_peer_info_t peer = {};
  memcpy(peer.peer_addr, target, 6);
  peer.channel = ESPNOW_CHANNEL;
  peer.encrypt = false;
  esp_now_add_peer(&peer);
  if (LONG_RANGE_RADIO && !radioSendLongRange(target)) Serial.println("could not send in long range mode");
  esp_now_register_send_cb(onSent);
  if (!radioSleepBetweenSends()) Serial.println("radio sleep not available");   // a checkpoint only sends

  Serial.print("MAC: ");
  Serial.println(WiFi.macAddress());
  printTimer();
  printSettings();
  updateBattery();

  // A missing sensor is not fatal: keep running so the display can show "sensor unavailable".
  sensorOk = startSensor();
  Serial.println(sensorOk ? "Sensor OK" : "VL53L0X not found - check wiring (retrying)");
  lastRetryMs = millis();

  const uint16_t sleepMin = idleMinutesInstalled(IDLE_SLEEP_MIN_DEFAULT);
  idleTimer.begin(millis(), sleepMin);
  if (sleepMin) Serial.printf("detbmx-checkpoint auto sleep: after %u min with no crossing and no board moved, on battery power\n", sleepMin);
  else Serial.println("detbmx-checkpoint auto sleep: off");
}

void loop() {
  boardupdate::confirm();   // a program that was just installed over the air is kept once it has run a while
  handleSerial();
  if (millis() - lastStatusMs >= STATUS_INTERVAL_MS) {
    lastStatusMs = millis();
    sendStatus();
  }

  static bool wasReady = false;
  if (ready != wasReady) {   // a board put in place, moved or taken away: somebody is here
    wasReady = ready;
    idleTimer.activity(millis());
  }
  if (idleTimer.due(millis()) && idle::onBattery(batteryMv)) sleepNow();

  if (!sensorOk) {   // try to bring a missing / lost sensor back
    if (millis() - lastRetryMs >= SENSOR_RETRY_MS) {
      lastRetryMs = millis();
      sensorOk = startSensor();
      if (sensorOk) Serial.println("Sensor OK");
    }
    delay(5);
    return;
  }

  // Rest until the sensor has its next reading (about every 33 ms) instead of waiting for it in a busy loop. A sensor
  // that goes quiet is still read after SENSOR_FAULT_MS: that read times out and it is reported as lost.
  if (!(sensor.readReg(VL53L0X::RESULT_INTERRUPT_STATUS) & 0x07) && millis() - lastGoodMs <= SENSOR_FAULT_MS) {
    delay(1);
    return;
  }

  bool valid;
  uint16_t d = readMm(valid);
  if (!valid) {
    if (millis() - lastGoodMs > SENSOR_FAULT_MS) {
      sensorOk = false;
      startOver();
      Serial.println("Sensor lost");
    }
    return;
  }
  lastGoodMs = millis();
  if (d > 8000) {  // nothing in range: normalise
    d = 8190;
    if (noTargetStreak < 255) noTargetStreak++;
  } else {
    noTargetStreak = 0;
    idleMm = idleMm <= 0 ? d : idleMm + (d - idleMm) * 0.25f;   // smoothed current distance
  }

  // A failed reading (bright light does that often) says nothing about the path: leave it out.
  if (!readingFailed && d < 8000 && sliceCount < sizeof(slice) / sizeof(slice[0])) slice[sliceCount++] = d;
  if (millis() - sliceStartMs >= SLICE_MS) {
    sliceStartMs = millis();
    endSlice();
  }
  if (!ready || readingFailed) return;   // not ready: there is no normal distance to compare with

  const bool closeBy = d < triggerBelowMm();   // farther than usual is never a crossing

  if (!triggered) {
    if (closeBy) {
      if (confirmCount == 0) firstSeenMs = millis();
      if (++confirmCount >= CONFIRM_SAMPLES && millis() - lastTriggerMs > REARM_MS) {
        triggered = true;
        lastTriggerMs = millis();
        confirmCount = 0;
        sendTrigger(d);
      }
    } else {
      confirmCount = 0;
    }
  } else if (!closeBy) {
    triggered = false;  // path clear again -> armed
    Serial.println("path clear again");
  }
}
