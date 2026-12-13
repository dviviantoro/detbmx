#include <Arduino.h>
#include <Wire.h>
#include <WiFi.h>
#include <esp_now.h>
#include <esp_wifi.h>
#include <esp_partition.h>
#include <esp_idf_version.h>
#include <VL53L0X.h>
#include "protocol.h"
#include "battery.h"
#include "radio.h"

// Checkpoint: ESP32-C3 + VL53L0X. Flash the same firmware to BOTH checkpoints.
// When something comes closer than a share of the normal (baseline) distance (70 % unless set otherwise),
// it sends a trigger over ESP-NOW. The display decides which one is start/finish:
// the first checkpoint triggered starts the timer, the other one stops it.
//
// Settings: that share, and the distance range in which the board behind the beam may stand. They are chosen
// on the guide page and stored next to the timer's address, or typed over USB while it runs:
//   set 150 200 70   board between 150 and 200 cm, trigger closer than 70 %
//   c                measure the normal distance again (after moving the board)
//   ?                show what this checkpoint is set to
//
// Registering: the checkpoint sends only to ONE display, whose address is stored in the "peer" flash area
// (the guide page writes it while flashing; or type "p 7C:DF:A1:00:42:18" in the serial monitor; or build with
// -DTIMER_MAC=\"7C:DF:A1:00:42:18\"). A checkpoint without an address broadcasts, so any display hears it.
// Because the checkpoint sends to a single address, it also learns whether the display really received each
// packet and reports "timer does not answer" in the serial log when it did not.
//
// By default the board stands 1.5 to 2 m away. The VL53L0X only reaches that in its
// long-range mode (LONG_RANGE_MODE) and with a good target, so this firmware enables it.
//
// Every STATUS_INTERVAL_MS it also reports its current idle distance and whether the sensor works.
// If the sensor is missing or stops answering, the checkpoint keeps running (so the display can show
// it) and retries every SENSOR_RETRY_MS.
//
// Wiring: VL53L0X VIN->3V3, GND->GND, SDA->SDA_PIN, SCL->SCL_PIN.

#define SDA_PIN 8
#define SCL_PIN 9
#define DRIFT_MM          250    // closer readings move the normal distance only within this (temperature, light)
#define CONFIRM_SAMPLES   3      // consecutive readings needed (filters noise and range-edge dropouts)
#define LONG_RANGE_MODE   true   // VL53L0X long-range profile: reaches about 2 m, noisier and more sensitive to light
#define TIMING_BUDGET_US  33000  // measurement time; lower = faster response, shorter range, noisier
#define SENSOR_FAULT_MS   1500   // no valid reading for this long = sensor unavailable
#define SENSOR_RETRY_MS   2000   // how often to try to start a missing / lost sensor again
#define REARM_MS          500    // minimum time between two triggers
#define SEND_REPEATS      3      // each trigger is sent several times (the display ignores the repeats)
#define RANGE_STATUS_OK   11     // the sensor's own mark on a good reading

// Battery: 3S lithium-ion pack (12.6 V full) through a divider to an ADC1 pin (see include/battery.h)
#define BATTERY_ADC_PIN        0      // ESP32-C3 ADC1 pin (GPIO 0-4)
#define BATTERY_DIVIDER_RATIO  6.5556f // (R1 + R2) / R2 = (100k + 18k) / 18k

VL53L0X sensor;
const uint8_t BROADCAST[6] = {0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF};
uint8_t target[6] = {0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF};   // where packets go: the registered display, or broadcast
bool registered = false;
volatile uint16_t sendOk = 0, sendFail = 0;                  // delivery results of unicast sends (reset every status line)

CheckpointSettings settings = defaultSettings();
uint8_t savedMac[6] = {0};   // the timer address in flash (all zero = none)

float baseline = 0;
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

uint8_t currentFlags() { return sensorOk ? 0 : FLAG_SENSOR_FAULT; }

// Anything closer than this is a crossing.
float triggerBelowMm() { return baseline * settings.triggerPct / 100.0f; }

CheckpointPacket newPacket(uint8_t type, uint16_t number, uint16_t distance) {
  return {PACKET_MAGIC, type, number, distance, (uint16_t)baseline, batteryMv, batteryPct, currentFlags(), 0, 0,
          settings.boardMinMm, settings.boardMaxMm};
}

void sendTrigger(uint16_t distance) {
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
  Serial.printf("status battery=%u mV (%u%%) idle=%u mm failed=%u/%u%s\n", batteryMv, batteryPct, reportedIdleMm(),
                failedReadings, readings, sensorOk ? "" : "  SENSOR UNAVAILABLE");
  readings = failedReadings = 0;
  if (registered && sendFail > 0 && sendOk == 0)
    Serial.println("timer does not answer: is it switched on, and is this the right address? (type  p <address>  to change it)");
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
  Serial.printf("Settings: board %u-%u cm, trigger closer than %u %% of the normal distance\n",
                settings.boardMinMm / 10, settings.boardMaxMm / 10, settings.triggerPct);
}

void printTimer() {
  if (registered)
    Serial.printf("Registered to timer %02X:%02X:%02X:%02X:%02X:%02X\n", target[0], target[1], target[2], target[3], target[4], target[5]);
  else
    Serial.println("Not registered to a timer: broadcasting to any display. (type  p <timer address>  to register)");
}

#if ESP_IDF_VERSION >= ESP_IDF_VERSION_VAL(5, 5, 0)
void onSent(const esp_now_send_info_t *, esp_now_send_status_t status) {
#else
void onSent(const uint8_t *, esp_now_send_status_t status) {
#endif
  if (status == ESP_NOW_SEND_SUCCESS) sendOk++; else sendFail++;
}

void calibrate();   // below

// "set 150 200 70": board range in cm and the trigger share in percent. Stored, and used at once.
void changeSettings(const char *text) {
  unsigned minCm = 0, maxCm = 0, pct = 0;
  CheckpointSettings s = {};
  if (sscanf(text, "%u %u %u", &minCm, &maxCm, &pct) == 3 && minCm <= 1000 && maxCm <= 1000 && pct <= 100)
    s = {(uint8_t)pct, (uint16_t)(minCm * 10), (uint16_t)(maxCm * 10)};
  if (!validSettings(s)) {
    Serial.printf("Not accepted. Example:  set 150 200 70   (board %d to %d cm, first number smaller; %d to %d %%)\n",
                  BOARD_LIMIT_MIN_MM / 10, BOARD_LIMIT_MAX_MM / 10, TRIGGER_PCT_MIN, TRIGGER_PCT_MAX);
    return;
  }
  settings = s;
  triggered = false;
  confirmCount = 0;
  if (savePeerRecord(savedMac, settings)) Serial.println("Settings saved.");
  else Serial.println("Could not store the settings: they hold until the next restart");
  printSettings();
  Serial.printf("Triggers below %.0f mm now\n", triggerBelowMm());
}

// Serial, one command per line:
//   p 7C:DF:A1:00:42:18   register that display        p    forget it (back to broadcast)
//   set 150 200 70        board range (cm) and share   c    measure the normal distance again
//   ?                     show everything
void handleSerial() {
  static char line[40];
  static uint8_t len = 0;
  while (Serial.available()) {
    char c = Serial.read();
    if (c != '\n' && c != '\r') { if (len < sizeof(line) - 1) line[len++] = c; continue; }
    line[len] = 0;
    len = 0;
    if (strncmp(line, "set ", 4) == 0) {
      changeSettings(line + 4);
    } else if (strcmp(line, "c") == 0) {
      if (sensorOk) { calibrate(); triggered = false; confirmCount = 0; lastGoodMs = millis(); }
      else Serial.println("The distance sensor is not available");
    } else if (strcmp(line, "?") == 0) {
      Serial.print("MAC: ");
      Serial.println(WiFi.macAddress());
      printTimer();
      printSettings();
      Serial.printf("Normal distance %.0f mm, triggers below %.0f mm\n", baseline, triggerBelowMm());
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
        Serial.println("Could not store the address (is this the checkpoint firmware with its own partition table?)");
      }
    } else if (line[0]) {
      Serial.println("Commands:  ?   c   set <min cm> <max cm> <percent>   p <timer address>");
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

void calibrate() {
  Serial.println("Calibrating baseline, keep the path clear...");
  float sum = 0;
  int n = 0;
  for (int i = 0; i < 30; i++) {
    bool valid;
    uint16_t d = readMm(valid);
    if (valid && d < 8000) { sum += d; n++; }
  }
  baseline = n ? sum / n : 8190;  // nothing in range -> sensor's "far" value
  idleMm = n ? baseline : 0;
  noTargetStreak = n ? 0 : 5;
  Serial.printf("Baseline = %.0f mm (triggers below %.0f mm)\n", baseline, triggerBelowMm());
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
  calibrate();
  lastGoodMs = millis();
  return true;
}

void setup() {
  Serial.begin(115200);
#if ARDUINO_USB_CDC_ON_BOOT
  Serial.setTxTimeoutMs(0);   // logging never delays a trigger when no PC is reading
#endif
  Wire.begin(SDA_PIN, SCL_PIN);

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

  Serial.print("MAC: ");
  Serial.println(WiFi.macAddress());
  printTimer();
  printSettings();
  updateBattery();

  // A missing sensor is not fatal: keep running so the display can show "sensor unavailable".
  sensorOk = startSensor();
  Serial.println(sensorOk ? "Sensor OK" : "VL53L0X not found - check wiring (retrying)");
  lastRetryMs = millis();
}

void loop() {
  handleSerial();
  if (millis() - lastStatusMs >= STATUS_INTERVAL_MS) {
    lastStatusMs = millis();
    sendStatus();
  }

  if (!sensorOk) {   // try to bring a missing / lost sensor back
    if (millis() - lastRetryMs >= SENSOR_RETRY_MS) {
      lastRetryMs = millis();
      sensorOk = startSensor();
      if (sensorOk) Serial.println("Sensor OK");
    }
    delay(5);
    return;
  }

  bool valid;
  uint16_t d = readMm(valid);
  if (!valid) {
    if (millis() - lastGoodMs > SENSOR_FAULT_MS) {
      sensorOk = false;
      triggered = false;
      confirmCount = 0;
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

  // A failed reading usually says "nothing in range": not a rider. It tells nothing about the path, so leave it
  // out. Only where nothing in range is the normal state (no target behind the beam) does it count, as "clear".
  if (readingFailed && baseline < 8000) return;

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
      // Follow the normal distance while idle. Farther than it is always the board (a rider is nearer), so a
      // value measured too short at start-up corrects itself. Much nearer is something in the way: left alone.
      if (d < 8000 && baseline - d <= DRIFT_MM) baseline += (d - baseline) * 0.02f;
    }
  } else if (!closeBy) {
    triggered = false;  // path clear again -> armed
    Serial.println("path clear again");
  }
}
