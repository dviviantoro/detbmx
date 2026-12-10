#include <Arduino.h>
#include <ESP8266WiFi.h>
#include <espnow.h>
#include <gate_protocol.h>
#include <light_view.h>
#include "config.h"
#include "battery.h"
#include "light_bar.h"

// Light indicator, ESP-01.
//
//   gate controller --ESP-NOW--> ESP-01 --> level converter --> 4 LED rings
//   battery --divider--> ESP-01 analog input
//
// "go" runs the ring sequence. Otherwise the two bottom rings are battery gauges (see lib/gate_protocol/light_view.h):
// ring 4 shows the gate controller's battery, which comes with its link check, ring 3 shows this light's own.

static volatile bool     goReceived = false;
static volatile bool     checkReceived = false;
static volatile bool     pingReceived = false;
static volatile uint16_t pingDeciVolts = 0;
static volatile uint8_t  pingLevel = 0;

static gate::LightView view;

// Runs in the WiFi system context, where delay() returns at once. Only record the event here; loop() does the work.
static void onDataReceived(uint8_t *, uint8_t *data, uint8_t len) {
    gate::LightMessage m;
    if (!gate::parseLight(data, len, m)) return;
    switch (m.kind) {
        case gate::LightKind::Go:    goReceived = true; break;
        case gate::LightKind::Check: checkReceived = true; break;
        case gate::LightKind::Ping:
            pingDeciVolts = m.deciVolts;
            pingLevel = m.level;
            pingReceived = true;
            break;
        default: break;
    }
}

static bool initEspNow() {
    if (esp_now_init() != 0) return false;
    esp_now_set_self_role(ESP_NOW_ROLE_SLAVE);
    return esp_now_register_recv_cb(onDataReceived) == 0;
}

static int ownMilliVolts() { return (int)(batteryVolts() * 1000.0f + 0.5f); }

void setup() {
    Serial.begin(115200);

    lightBarBegin();
    batteryBegin();

    WiFi.persistent(false);   // do not wear the flash with WiFi settings
    WiFi.mode(WIFI_STA);
    WiFi.disconnect();        // stop auto-connect from moving the radio off channel
    wifi_set_channel(gate::ESPNOW_CHANNEL);

    Serial.printf("\n[BOOT] light indicator, MAC %s\n", WiFi.macAddress().c_str());
    Serial.println("[BOOT] on its gate controller's serial monitor type: pair <this MAC>");
    if (batteryLevel() == BatteryLevel::Unknown) Serial.println("[BOOT] battery: no reading");
    else Serial.printf("[BOOT] battery %.2f V\n", batteryVolts());

    if (!initEspNow()) {
        Serial.println("[ESP-NOW] init failed, restarting");
        delay(3000);
        ESP.restart();
    }

    lightBarSelfTest();
    goReceived = false;       // ignore anything that arrived during the test
    view.begin(millis(), BAT_EMPTY_MV, BAT_FULL_MV);
}

void loop() {
    uint32_t now = millis();

    if (goReceived) {
        goReceived = false;
        Serial.println("[LIGHT] go");
        lightBarStart(now);
    }
    if (pingReceived) {
        pingReceived = false;
        view.setController(now, pingDeciVolts, pingLevel);
    }
    if (checkReceived) {
        checkReceived = false;
        Serial.println("[LIGHT] battery check");
        view.requestCheck(now);
    }

    batteryUpdate(now);
    view.setOwn(batteryLevel(), ownMilliVolts());

    static uint32_t lastLogMs = 0;
    if (now - lastLogMs >= 30000) {
        lastLogMs = now;
        if (batteryLevel() == BatteryLevel::Unknown) Serial.println("[BATTERY] no reading");
        else Serial.printf("[BATTERY] %.2f V\n", batteryVolts());
    }

    lightBarUpdate(now);
    if (!lightBarBusy()) lightBarShow(view.frame(now));
}
