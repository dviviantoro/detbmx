#include <Arduino.h>
#include <ESP8266WiFi.h>
#include <espnow.h>
#include <gate_protocol.h>
#include "config.h"
#include "light_bar.h"

// Light indicator, ESP-01.
//
//   gate controller --ESP-NOW--> ESP-01 --> level converter --> 4 LED rings

static volatile bool goReceived = false;

// Runs in the WiFi system context, where delay() returns at once. Only record the
// event here; loop() does the work.
static void onDataReceived(uint8_t *, uint8_t *data, uint8_t len) {
    if (gate::isLightGo(data, len)) goReceived = true;
}

static bool initEspNow() {
    if (esp_now_init() != 0) return false;
    esp_now_set_self_role(ESP_NOW_ROLE_SLAVE);
    return esp_now_register_recv_cb(onDataReceived) == 0;
}

void setup() {
    Serial.begin(115200);

    lightBarBegin();

    WiFi.persistent(false);   // do not wear the flash with WiFi settings
    WiFi.mode(WIFI_STA);
    WiFi.disconnect();        // stop auto-connect from moving the radio off channel
    wifi_set_channel(gate::ESPNOW_CHANNEL);

    Serial.printf("\n[BOOT] light indicator, MAC %s\n", WiFi.macAddress().c_str());
    Serial.println("[BOOT] on its gate controller's serial monitor type: pair <this MAC>");

    if (!initEspNow()) {
        Serial.println("[ESP-NOW] init failed, restarting");
        delay(3000);
        ESP.restart();
    }

    lightBarSelfTest();
    goReceived = false;       // ignore anything that arrived during the test
}

void loop() {
    uint32_t now = millis();

    if (goReceived) {
        goReceived = false;
        Serial.println("[LIGHT] go");
        lightBarStart(now);
    }
    lightBarUpdate(now);
}
