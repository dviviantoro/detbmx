#include <Arduino.h>
#include <Wire.h>
#include <WiFi.h>
#include <esp_now.h>
#include <esp_wifi.h>
#include <VL53L0X.h>
#include "protocol.h"
#include "battery.h"

// Checkpoint: ESP32 + VL53L0X. Flash the same firmware to BOTH checkpoints.
// When the measured distance changes by more than TRIGGER_DELTA_MM from the normal (baseline)
// distance, it broadcasts a trigger over ESP-NOW. The display decides which one is start/finish:
// the first checkpoint triggered starts the timer, the other one stops it.
//
// The display wants an idle distance of about 1.5 to 2 m. The VL53L0X only reaches that in its
// long-range mode (LONG_RANGE_MODE) and with a good target, so this firmware enables it.
//
// Every STATUS_INTERVAL_MS it also reports its current idle distance and whether the sensor works.
// If the sensor is missing or stops answering, the checkpoint keeps running (so the display can show
// it) and retries every SENSOR_RETRY_MS.
//
// Wiring: VL53L0X VIN->3V3, GND->GND, SDA->SDA_PIN, SCL->SCL_PIN.

#define SDA_PIN 21               // ESP32 default; change for other boards
#define SCL_PIN 22
#define TRIGGER_DELTA_MM  250    // distance change that counts as a crossing (long range is noisier: was 150 at ~1 m)
#define CONFIRM_SAMPLES   3      // consecutive readings needed (filters noise and range-edge dropouts)
#define LONG_RANGE_MODE   true   // VL53L0X long-range profile: reaches about 2 m, noisier and more sensitive to light
#define TIMING_BUDGET_US  33000  // measurement time; lower = faster response, shorter range, noisier
#define SENSOR_FAULT_MS   1500   // no valid reading for this long = sensor unavailable
#define SENSOR_RETRY_MS   2000   // how often to try to start a missing / lost sensor again
#define REARM_MS          500    // minimum time between two triggers
#define SEND_REPEATS      3      // each trigger is sent several times (ESP-NOW broadcast has no ack)

// Battery: 1-cell Li-ion through a divider to an ADC1 pin (see include/battery.h)
#define BATTERY_ADC_PIN        34     // input-only ADC1 pin on the ESP32
#define BATTERY_DIVIDER_RATIO  2.0f   // (R1 + R2) / R2, e.g. 100k + 100k

VL53L0X sensor;
const uint8_t BROADCAST[6] = {0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF};

float baseline = 0;
bool triggered = false;      // true while the beam is broken; re-arms when distance returns to baseline
uint8_t confirmCount = 0;
uint32_t lastTriggerMs = 0;
uint16_t seq = 0;
uint16_t batteryMv = 0;
uint8_t batteryPct = 0;
uint32_t lastStatusMs = 0;

bool sensorOk = false;       // the sensor answered recently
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

void sendTrigger(uint16_t distance) {
  CheckpointPacket p = {PACKET_MAGIC, PKT_TRIGGER, ++seq, distance, (uint16_t)baseline, batteryMv, batteryPct, currentFlags()};
  for (int i = 0; i < SEND_REPEATS; i++) {
    esp_now_send(BROADCAST, (const uint8_t *)&p, sizeof(p));
    delay(3);
  }
  Serial.printf("TRIGGER seq=%u distance=%u baseline=%.0f\n", seq, distance, baseline);
}

// Heartbeat: tells the display this checkpoint is alive, its battery, its idle distance and sensor health.
void sendStatus() {
  updateBattery();
  CheckpointPacket p = {PACKET_MAGIC, PKT_STATUS, 0, reportedIdleMm(), (uint16_t)baseline, batteryMv, batteryPct, currentFlags()};
  esp_now_send(BROADCAST, (const uint8_t *)&p, sizeof(p));
  Serial.printf("status battery=%u mV (%u%%) idle=%u mm%s\n", batteryMv, batteryPct, reportedIdleMm(),
                sensorOk ? "" : "  SENSOR UNAVAILABLE");
}

// One reading. `valid` is false on a timeout or when the I2C transfer failed (e.g. unplugged);
// "nothing in range" is a valid reading, it comes back as a large number.
uint16_t readMm(bool &valid) {
  uint16_t d = sensor.readRangeContinuousMillimeters();  // 65535 on timeout
  valid = !sensor.timeoutOccurred() && sensor.last_status == 0;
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
  Serial.printf("Baseline = %.0f mm\n", baseline);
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
  Wire.begin(SDA_PIN, SCL_PIN);

  WiFi.mode(WIFI_STA);
  esp_wifi_set_channel(ESPNOW_CHANNEL, WIFI_SECOND_CHAN_NONE);
  if (esp_now_init() != ESP_OK) {
    Serial.println("ESP-NOW init failed");
    while (true) delay(1000);
  }
  esp_now_peer_info_t peer = {};
  memcpy(peer.peer_addr, BROADCAST, 6);
  peer.channel = ESPNOW_CHANNEL;
  peer.encrypt = false;
  esp_now_add_peer(&peer);

  Serial.print("MAC: ");
  Serial.println(WiFi.macAddress());
  updateBattery();

  // A missing sensor is not fatal: keep running so the display can show "sensor unavailable".
  sensorOk = startSensor();
  Serial.println(sensorOk ? "Sensor OK" : "VL53L0X not found - check wiring (retrying)");
  lastRetryMs = millis();
}

void loop() {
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

  bool changed = abs((int)d - (int)baseline) > TRIGGER_DELTA_MM;

  if (!triggered) {
    if (changed) {
      if (++confirmCount >= CONFIRM_SAMPLES && millis() - lastTriggerMs > REARM_MS) {
        triggered = true;
        lastTriggerMs = millis();
        confirmCount = 0;
        sendTrigger(d);
      }
    } else {
      confirmCount = 0;
      baseline += (d - baseline) * 0.02f;  // follow slow drift while idle
    }
  } else if (!changed) {
    triggered = false;  // path clear again -> armed
  }
}
