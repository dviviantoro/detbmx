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
// Wiring: VL53L0X VIN->3V3, GND->GND, SDA->SDA_PIN, SCL->SCL_PIN.

#define SDA_PIN 21               // ESP32 default; change for other boards
#define SCL_PIN 22
#define TRIGGER_DELTA_MM  150    // distance change that counts as a crossing
#define CONFIRM_SAMPLES   2      // consecutive readings needed (filters noise)
#define TIMING_BUDGET_US  20000  // measurement time; lower = faster response, noisier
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

void updateBattery() {
  batteryMv = readBatteryMv(BATTERY_ADC_PIN, BATTERY_DIVIDER_RATIO);
  batteryPct = batteryPercentFromMv(batteryMv);
}

void sendTrigger(uint16_t distance) {
  CheckpointPacket p = {PACKET_MAGIC, PKT_TRIGGER, ++seq, distance, (uint16_t)baseline, batteryMv, batteryPct};
  for (int i = 0; i < SEND_REPEATS; i++) {
    esp_now_send(BROADCAST, (const uint8_t *)&p, sizeof(p));
    delay(3);
  }
  Serial.printf("TRIGGER seq=%u distance=%u baseline=%.0f\n", seq, distance, baseline);
}

// Heartbeat: tells the display this checkpoint is alive and how full its battery is.
void sendStatus() {
  updateBattery();
  CheckpointPacket p = {PACKET_MAGIC, PKT_STATUS, 0, 0, (uint16_t)baseline, batteryMv, batteryPct};
  esp_now_send(BROADCAST, (const uint8_t *)&p, sizeof(p));
  Serial.printf("status battery=%u mV (%u%%)\n", batteryMv, batteryPct);
}

uint16_t readMm() { return sensor.readRangeContinuousMillimeters(); }  // 65535 on timeout

void calibrate() {
  Serial.println("Calibrating baseline, keep the path clear...");
  float sum = 0;
  int n = 0;
  for (int i = 0; i < 30; i++) {
    uint16_t d = readMm();
    if (!sensor.timeoutOccurred() && d < 8000) { sum += d; n++; }
  }
  baseline = n ? sum / n : 8190;  // nothing in range -> sensor's "far" value
  Serial.printf("Baseline = %.0f mm\n", baseline);
}

void setup() {
  Serial.begin(115200);
  Wire.begin(SDA_PIN, SCL_PIN);
  sensor.setTimeout(100);
  if (!sensor.init()) {
    Serial.println("VL53L0X not found - check wiring");
    while (true) delay(1000);
  }
  sensor.setMeasurementTimingBudget(TIMING_BUDGET_US);
  sensor.startContinuous();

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
  calibrate();
}

void loop() {
  if (millis() - lastStatusMs >= STATUS_INTERVAL_MS) {
    lastStatusMs = millis();
    sendStatus();
  }

  uint16_t d = readMm();
  if (sensor.timeoutOccurred()) return;
  if (d > 8000) d = 8190;  // normalise "out of range"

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
