#include <Arduino.h>
#include <WiFi.h>
#include <esp_mac.h>
#include <esp_now.h>
#include <esp_wifi.h>
#include <gate_protocol.h>
#include <light_view.h>
#include <mac_address.h>
#include "config.h"
#include "battery.h"
#include "light_bar.h"
#include "radio.h"

// Light indicator, ESP32-C3.
//
//   gate controller --ESP-NOW--> ESP32-C3 GPIO4 --> level converter --> 4 LED rings
//   battery --divider--> GPIO0
//
// "go" runs the ring sequence. Otherwise the rings are a status panel (see lib/gate_protocol/light_view.h): the role,
// ready to start, this light's battery and the gate controller's. The controller's state and battery come with its
// link check.
//
// The serial monitor repeats this light's address every ADDRESS_LINE_MS, so the website can read it whenever the
// cable is plugged in: resetting the board would drop its USB serial port.

static volatile bool     goReceived = false;
static volatile bool     checkReceived = false;
static volatile bool     pingReceived = false;
static volatile uint16_t pingDeciVolts = 0;
static volatile uint8_t  pingLevel = 0;
static volatile uint8_t  pingState = 0;

static gate::LightView view;
static char ownMac[18] = "";

// Runs in the WiFi task, not in loop(). Only record the event here; loop() does the work.
static void onDataReceived(const esp_now_recv_info_t *, const uint8_t *data, int len) {
    gate::LightMessage m;
    if (len <= 0 || !gate::parseLight(data, (size_t)len, m)) return;
    switch (m.kind) {
        case gate::LightKind::Go:    goReceived = true; break;
        case gate::LightKind::Check: checkReceived = true; break;
        case gate::LightKind::Ping:
            pingDeciVolts = m.deciVolts;
            pingLevel = m.level;
            pingState = (uint8_t)m.state;
            pingReceived = true;
            break;
        default: break;
    }
}

static bool initEspNow() {
    WiFi.persistent(false);   // do not wear the flash with WiFi settings
    WiFi.setSleep(false);   // a sleeping radio would miss "go": the core turns sleep on unless told before mode()
    WiFi.mode(WIFI_STA);
    esp_wifi_set_max_tx_power(RADIO_TX_POWER);   // full power never arrives (radio.h)
    esp_wifi_set_channel(gate::ESPNOW_CHANNEL, WIFI_SECOND_CHAN_NONE);
    if (esp_now_init() != ESP_OK) return false;
    return esp_now_register_recv_cb(onDataReceived) == ESP_OK;
}

static const char *stateName(gate::GateState state) {
    switch (state) {
        case gate::GateState::Waiting:    return "just switched on";
        case gate::GateState::Alone:      return "no other controller";
        case gate::GateState::NoMaster:   return "no master yet";
        case gate::GateState::Master:     return "master";
        case gate::GateState::Slave:      return "slave";
        case gate::GateState::AudioFault: return "sound fault";
        case gate::GateState::Running:    return "start under way";
        default:                          return "not said";
    }
}

static void printAddress() { Serial.printf("[BOOT] light indicator, MAC %s\n", ownMac); }

static int ownMilliVolts() { return (int)(batteryVolts() * 1000.0f + 0.5f); }

static void printBattery() {
    if (batteryLevel() == BatteryLevel::Unknown) Serial.println("[BATTERY] no reading");
    else Serial.printf("[BATTERY] %.2f V\n", batteryVolts());
}

void setup() {
    Serial.begin(115200);
#if ARDUINO_USB_CDC_ON_BOOT
    Serial.setTxTimeoutMs(0);   // never let logging stall the lights when no PC is reading
#endif

    lightBarBegin();
    batteryBegin();

    uint8_t mac[6] = {};
    esp_read_mac(mac, ESP_MAC_WIFI_STA);
    formatMac(mac, ownMac);

    Serial.println();
    printAddress();
    Serial.println("[BOOT] on its gate controller's serial monitor type: pair <this MAC>");
    printBattery();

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
        gate::GateState state = (gate::GateState)pingState;
        static gate::GateState logged = gate::GateState::Unknown;
        if (state != logged) {
            logged = state;
            Serial.printf("[LIGHT] controller: %s\n", stateName(state));
        }
        view.setController(now, pingDeciVolts, pingLevel, state);
    }
    if (checkReceived) {
        checkReceived = false;
        Serial.println("[LIGHT] battery check");
        view.requestCheck(now);
    }

    batteryUpdate(now);
    view.setOwn(batteryLevel(), ownMilliVolts());

    static uint32_t lastAddressMs = 0, lastBatteryMs = 0;
    if (now - lastAddressMs >= ADDRESS_LINE_MS) {
        lastAddressMs = now;
        printAddress();
    }
    if (now - lastBatteryMs >= 30000) {
        lastBatteryMs = now;
        printBattery();
    }

    lightBarUpdate(now);
    if (!lightBarBusy()) lightBarShow(view.frame(now), view.checking(now));
    delay(1);   // lets the chip idle; "go" is noticed at most 1 ms later
}
