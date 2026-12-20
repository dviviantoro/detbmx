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
#include "idle_sleep.h"
#include "deep_sleep.h"
#include <board_update.h>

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
//
// Auto sleep: when nothing has been heard from its gate controller for the time chosen on the website
// (include/idle_sleep.h), the rings go dark and the light goes into deep sleep. Every message of the controller
// counts, the link check it sends every second too, so a light never sleeps while its controller is awake: it follows
// its controller, up to one idle time later. It never sleeps without a battery reading (USB power), nor during a start.
// To wake it, switch it off and on: nothing else wakes it.

static volatile bool     goReceived = false;
static volatile bool     checkReceived = false;
static volatile bool     pingReceived = false;
static volatile uint16_t pingDeciVolts = 0;
static volatile uint8_t  pingLevel = 0;
static volatile uint8_t  pingState = 0;

static gate::LightView view;
static char ownMac[18] = "";
static idle::Timer idleTimer;   // how long nothing has been heard from the controller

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


// Update mode (lib/board_update): the rings say what it is doing (light_bar.h), the battery is read as in the status panel.
static int  updBatteryMv() { return batteryLevel() == BatteryLevel::Unknown ? 0 : ownMilliVolts(); }
static bool updBatteryLow() { return batteryLevel() == BatteryLevel::Low || batteryLevel() == BatteryLevel::Critical; }
static void updTick() { batteryUpdate(millis()); }
static void updShow(boardupdate::Phase phase, int percent) { lightBarUpdateMode((uint8_t)phase, percent); }
static const boardupdate::Hooks updateHooks = {
    nullptr, nullptr, nullptr, nullptr,
    nullptr, nullptr,
    nullptr, nullptr,
    updBatteryMv, updBatteryLow, nullptr, updShow, updTick,
};

// Nothing heard from the controller for the chosen time. The data line is held low so the rings stay dark.
[[noreturn]] static void sleepNow() {
    Serial.printf("[LIGHT] auto sleep: nothing heard from the controller for %u min. The rings go dark and this light switches off. "
                  "Switch the power off and on to start again.\n", idleTimer.minutes());
    Serial.flush();
    lightBarOff();
    WiFi.mode(WIFI_OFF);
    static const HeldPin held[] = {{NEO_PIN, LOW}};
    idleDeepSleep(held, sizeof(held) / sizeof(held[0]));
}

void setup() {
    Serial.begin(115200);
#if ARDUINO_USB_CDC_ON_BOOT
    Serial.setTxTimeoutMs(0);   // never let logging stall the lights when no PC is reading
#endif

    lightBarBegin();
    static const uint8_t heldPins[] = {NEO_PIN};   // a reset after an auto sleep: let go of the data line
    idleReleasePins(heldPins, sizeof(heldPins));
    batteryBegin();

    uint8_t mac[6] = {};
    esp_read_mac(mac, ESP_MAC_WIFI_STA);
    formatMac(mac, ownMac);

    Serial.println();
    printAddress();
    Serial.println("[BOOT] on its gate controller's serial monitor type: pair <this MAC>");
    printBattery();

    // With the hotspot in range, the light stops here and offers its update page (lib/board_update); otherwise this
    // returns at once. It comes before the radio starts.
    boardupdate::begin(updateHooks);

    if (!initEspNow()) {
        Serial.println("[ESP-NOW] init failed, restarting");
        delay(3000);
        ESP.restart();
    }

    lightBarSelfTest();
    goReceived = false;       // ignore anything that arrived during the test
    view.begin(millis(), BAT_EMPTY_MV, BAT_FULL_MV);

    const uint16_t sleepMin = idleMinutesInstalled(IDLE_SLEEP_MIN_DEFAULT);
    idleTimer.begin(millis(), sleepMin);
    if (sleepMin) Serial.printf("[LIGHT] auto sleep: after %u min without a word from its controller, on battery power\n", sleepMin);
    else Serial.println("[LIGHT] auto sleep is off");
}

void loop() {
    uint32_t now = millis();

    boardupdate::confirm();   // a program that was just installed over the air is kept once it has run a while
    if (goReceived) {
        goReceived = false;
        idleTimer.activity(now);
        Serial.println("[LIGHT] go");
        lightBarStart(now);
    }
    if (pingReceived) {
        pingReceived = false;
        idleTimer.activity(now);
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
        idleTimer.activity(now);
        Serial.println("[LIGHT] battery check");
        view.requestCheck(now);
    }

    batteryUpdate(now);
    view.setOwn(batteryLevel(), ownMilliVolts());
    if (idleTimer.due(now) && !lightBarBusy() && batteryLevel() != BatteryLevel::Unknown) sleepNow();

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
