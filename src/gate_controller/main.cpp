#include <Arduino.h>
#include <WiFi.h>
#include <esp_now.h>
#include <esp_wifi.h>
#include <esp_random.h>
#include <Preferences.h>
#include <gate_protocol.h>
#include <start_coordinator.h>
#include <battery_monitor.h>
#include <debounced_button.h>
#include <node_id.h>
#include <peer_pairing.h>
#include "config.h"
#include "audio.h"
#include "status_led.h"

// Gate controller, ESP32-C3. Every controller runs this same firmware.
//
//   foot switch --> ESP32-C3 --> MOSFET --> magnetic switch (the gate)
//   volume +/-  -->    |    --> I2S DAC --> amplifier --> speaker
//   RS-485 <---------->|    --> ESP-NOW --> its light indicator
//   battery (ADC) ---->+    --> 3 x WS2818 status LEDs
//
// The battery goes to the light too, with every link check, and the light shows it on its rings.
//
// Two controllers share an RS-485 bus. Whichever pedal is held for FOOT_HOLD_MS
// first makes its controller the master of that run. It picks the random delay and
// sends a START, repeating it until the other controller acknowledges. Both gates
// then run the same sequence:
//
//   Ready (voice) -> Wait (random delay) -> Go (gate drops, light, "go" sound) -> Idle
//
// If both pedals are held at once, the controller with the lower id stays master
// and the other follows it (lib/gate_protocol/start_coordinator.h). Everything is
// non-blocking, so RS-485, the buttons and the audio keep running during a start.

using Role = gate::StartCoordinator::Role;
enum class Phase : uint8_t { Idle, Ready, Wait, Go };

static uint32_t selfId = 0;
static gate::StartCoordinator coordinator;
static uint16_t nextNonce = 0;

static Phase    phase = Phase::Idle;
static uint32_t phaseStartMs = 0;
static uint32_t randomDelayMs = 0;
static bool     audioOk = false;
static bool     masterStartPending = false;   // pedal accepted, START not on the bus yet

static bool     peerSeen = false;
static uint32_t lastPeerMs = 0;
static uint32_t lastPingMs = 0;

// Written by the ESP-NOW send callback, which runs in the WiFi task.
static volatile bool     lightResultSeen = false;
static volatile bool     lightAnswered = false;
static volatile uint32_t lightAnsweredMs = 0;
static volatile bool     reportGoResult = false;

static BatteryMonitor battery;
static PeerPairing    lightPairing;
static uint8_t        volume = VOLUME_DEFAULT;
static Preferences    prefs;

// ---------------------------------------------------------------------------
// ESP-NOW (controller -> its light indicator)
// ---------------------------------------------------------------------------

static bool    espNowReady = false;
static bool    lightPeerAdded = false;
static uint8_t lightPeerMac[6] = {};

static void onDataSent(const esp_now_send_info_t *, esp_now_send_status_t status) {
    bool delivered = status == ESP_NOW_SEND_SUCCESS;
    if (delivered) {
        lightAnsweredMs = millis();
        lightAnswered = true;
    }
    lightResultSeen = true;
    if (reportGoResult) {
        reportGoResult = false;
        Serial.printf("[ESP-NOW] go %s\n", delivered ? "delivered" : "FAILED");
    }
}

// Makes the paired light indicator the one ESP-NOW peer. Called at boot and again
// whenever the pairing changes.
static void syncLightPeer() {
    if (!espNowReady) return;
    if (lightPeerAdded) {
        esp_now_del_peer(lightPeerMac);
        lightPeerAdded = false;
    }
    lightResultSeen = false;
    lightAnswered = false;
    if (!lightPairing.paired()) return;

    esp_now_peer_info_t peer = {};
    memcpy(peer.peer_addr, lightPairing.mac(), 6);
    peer.channel = gate::ESPNOW_CHANNEL;
    peer.encrypt = false;
    if (esp_now_add_peer(&peer) == ESP_OK) {
        memcpy(lightPeerMac, lightPairing.mac(), 6);
        lightPeerAdded = true;
    } else {
        Serial.println("[ESP-NOW] could not add the light indicator as peer");
    }
}

static bool initEspNow() {
    WiFi.mode(WIFI_STA);
    esp_wifi_set_channel(gate::ESPNOW_CHANNEL, WIFI_SECOND_CHAN_NONE);
    if (esp_now_init() != ESP_OK) {
        Serial.println("[ESP-NOW] init failed");
        return false;
    }
    esp_now_register_send_cb(onDataSent);
    espNowReady = true;
    syncLightPeer();
    return true;
}

static bool sendToLight(const char *msg, int len) {
    if (!lightPeerAdded) return false;
    return esp_now_send(lightPeerMac, (const uint8_t *)msg, len + 1) == ESP_OK;
}

static void sendLightGo() {
    char msg[gate::MAX_MESSAGE];
    int len = gate::formatLightGo(msg, sizeof(msg));
    reportGoResult = true;
    if (!sendToLight(msg, len)) {
        reportGoResult = false;
        Serial.println(lightPeerAdded ? "[ESP-NOW] send error" : "[ESP-NOW] no light indicator paired, go not sent");
    }
}

static void pingLight(uint32_t now) {
    if (now - lastPingMs < LIGHT_PING_MS) return;
    // Keep the radio free just before "go".
    if (phase == Phase::Wait && now - phaseStartMs + PING_GUARD_MS >= randomDelayMs) return;
    lastPingMs = now;

    // The link check carries this controller's battery, which the light shows on its rings.
    bool known = battery.level() != BatteryLevel::Unknown;
    char msg[gate::MAX_MESSAGE];
    int len = gate::formatLightStatus(msg, sizeof(msg), known ? (unsigned)(battery.volts() * 10.0f + 0.5f) : 0u,
                                      (unsigned)battery.level());
    sendToLight(msg, len);
}

// Both volume buttons held: ask the light to show the batteries now.
static void sendLightCheck() {
    char msg[gate::MAX_MESSAGE];
    int len = gate::formatLightCheck(msg, sizeof(msg));
    Serial.println(sendToLight(msg, len) ? "[LIGHT] battery check requested" : "[LIGHT] battery check: no light indicator paired");
}

static LinkState lightLink() {
    if (!lightPeerAdded) return LinkState::Lost;
    if (!lightResultSeen) return LinkState::Unknown;
    if (!lightAnswered) return LinkState::Lost;
    uint32_t answeredAt = lightAnsweredMs;   // read before millis(), the callback may update it
    return millis() - answeredAt < LIGHT_TIMEOUT_MS ? LinkState::Connected : LinkState::Lost;
}

// ---------------------------------------------------------------------------
// RS-485 (controller <-> controller)
// ---------------------------------------------------------------------------

static uint32_t lastRxByteMs = 0;

static void rs485Send(const char *text) {
#ifdef DE_485
    digitalWrite(DE_485, HIGH);
#endif
    Serial1.print(text);
    Serial1.print("\r\n");
    Serial1.flush();
#ifdef DE_485
    digitalWrite(DE_485, LOW);
#endif
}

// Collects bytes without blocking. Returns true once a whole line is in `line`.
// Lines too long for the buffer are thrown away.
static bool rs485ReadLine(char *line, size_t cap) {
    static size_t len = 0;
    static bool overflow = false;
    while (Serial1.available() > 0) {
        char c = (char)Serial1.read();
        lastRxByteMs = millis();
        if (c == '\r') continue;
        if (c == '\n') {
            bool usable = len > 0 && !overflow;
            line[len] = '\0';
            len = 0;
            overflow = false;
            if (usable) return true;
            continue;
        }
        if (len < cap - 1) {
            line[len++] = c;
        } else {
            overflow = true;
        }
    }
    return false;
}

// Messages wait here until the bus is quiet. One slot per kind; a START goes
// first, then an acknowledgement, then presence.
struct TxSlot {
    bool     pending = false;
    uint32_t sendAtMs = 0;
    char     text[gate::MAX_MESSAGE] = {};
};
static TxSlot txStart, txAck, txPresence;

static void queueTx(TxSlot &slot, const char *text, uint32_t sendAtMs) {
    strlcpy(slot.text, text, sizeof(slot.text));
    slot.sendAtMs = sendAtMs;
    slot.pending = true;
}

static void startRun(uint32_t delayMs);

static void serviceBusTx(uint32_t now) {
    bool busy = now - lastRxByteMs < BUS_BUSY_MS;
    TxSlot *order[] = {&txStart, &txAck, &txPresence};
    for (TxSlot *slot : order) {
        if (!slot->pending || (int32_t)(now - slot->sendAtMs) < 0) continue;
        if (busy && now - slot->sendAtMs < MAX_DEFER_MS) continue;   // somebody is talking: wait a little
        rs485Send(slot->text);
        slot->pending = false;
        if (slot == &txStart && masterStartPending) {
            // The other gate has the START now, so both gates begin together.
            masterStartPending = false;
            startRun(coordinator.delayMs());
        }
        return;
    }
}

static void servicePresence(uint32_t now) {
    static uint32_t nextMs = 0;
    if (!audioOk || (int32_t)(now - nextMs) < 0) return;
    nextMs = now + PRESENCE_MS + random(0, 100);
    char msg[gate::MAX_MESSAGE];
    gate::formatPresence(msg, sizeof(msg), selfId);
    queueTx(txPresence, msg, now);
}

// ---------------------------------------------------------------------------
// Foot switch
// ---------------------------------------------------------------------------

struct FootSwitch {
    bool     latched = true;     // must be released once before it can start a run
    bool     counting = false;
    uint32_t pressedAt = 0;

    // Ignore the pedal until it is released.
    void latch() { latched = true; counting = false; }

    // True once, after the pedal has been held for FOOT_HOLD_MS while armed.
    bool triggered(uint32_t now, bool armed) {
        if (digitalRead(FOOT_PIN) != HIGH) {
            latched = false;
            counting = false;
            return false;
        }
        if (latched) return false;       // still held from before
        if (!armed) {                    // pressed during a run, wait for release
            latch();
            return false;
        }
        if (!counting) {
            counting = true;
            pressedAt = now;
        }
        if (now - pressedAt < FOOT_HOLD_MS) return false;
        latch();
        return true;
    }
};

static FootSwitch footSwitch;

// ---------------------------------------------------------------------------
// The run: Ready -> Wait -> Go -> Idle
// ---------------------------------------------------------------------------

static void startRun(uint32_t delayMs) {
    randomDelayMs = delayMs;
    phase = Phase::Ready;
    Serial.printf("[RUN] ready voice, then random delay %lu ms\n", (unsigned long)delayMs);
    audioPlay(Clip::Ready);
}

static void fireGo(uint32_t now) {
    // Release the gate first so nothing else delays it.
    digitalWrite(SWITCH_PIN, GATE_DROP_LEVEL);
    sendLightGo();
    audioPlay(Clip::Go);
    phase = Phase::Go;
    phaseStartMs = now;
    Serial.println("[RUN] GO");
}

static void updateRun(uint32_t now) {
    switch (phase) {
        case Phase::Idle:
            break;
        case Phase::Ready:
            if (!audioIsPlaying()) {
                phase = Phase::Wait;
                phaseStartMs = now;
            }
            break;
        case Phase::Wait:
            if (now - phaseStartMs >= randomDelayMs) fireGo(now);
            break;
        case Phase::Go:
            if (now - phaseStartMs >= GATE_DROP_MS) {
                digitalWrite(SWITCH_PIN, GATE_HOLD_LEVEL);
                phase = Phase::Idle;
                coordinator.finish();
                Serial.println("[RUN] finished, gate held again");
            }
            break;
    }
}

// The pedal has been held: this controller starts the run.
static void startAsMaster(uint32_t now) {
    uint32_t delayMs = random(gate::RANDOM_DELAY_MIN_MS, gate::RANDOM_DELAY_MAX_MS + 1);
    if (!coordinator.beginAsMaster(nextNonce++, delayMs, now)) return;
    masterStartPending = true;
    Serial.printf("[FOOT] held %d ms, this controller starts the run\n", FOOT_HOLD_MS);
}

static void queueStart(uint32_t now) {
    char msg[gate::MAX_MESSAGE];
    gate::formatStart(msg, sizeof(msg), selfId, coordinator.delayMs(), coordinator.nonce());
    // A small random pause on the first send, so two controllers that start at the same
    // moment rarely transmit at the same moment.
    uint32_t jitter = coordinator.sends() == 1 ? random(0, START_JITTER_MS + 1) : 0;
    queueTx(txStart, msg, now + jitter);
}

static void handleBus(const char *line, uint32_t now) {
    gate::BusMessage m;
    if (!gate::parseBus(line, m) || m.from == selfId) return;   // not ours, or our own echo

    peerSeen = true;
    lastPeerMs = now;

    switch (m.kind) {
        case gate::BusKind::Presence:
            break;

        case gate::BusKind::Ack:
            coordinator.onAck(m.from, m.nonce);
            break;

        case gate::BusKind::Start: {
            if (!audioOk) {
                // Stay silent: the other gate then shows this one as missing.
                Serial.println("[RUN] start ignored: audio unavailable, gate stays held");
                break;
            }
            // Giving up our own start is only allowed before "go".
            gate::StartCoordinator::Decision d =
                coordinator.onStart(m.from, m.nonce, m.delayMs, phase != Phase::Go, now);
            if (d.beginRun) {
                bool tookOver = masterStartPending || phase != Phase::Idle;
                masterStartPending = false;
                txStart.pending = false;
                footSwitch.latch();
                Serial.printf("[RUN] %s the other gate's start\n", tookOver ? "yielding to" : "following");
                startRun(d.delayMs);
            }
            if (d.sendAck) {
                char msg[gate::MAX_MESSAGE];
                gate::formatAck(msg, sizeof(msg), selfId, d.ackNonce);
                queueTx(txAck, msg, now);
            }
            break;
        }

        default:
            break;
    }
}

// ---------------------------------------------------------------------------
// Status LEDs
// ---------------------------------------------------------------------------

static GateState gateState(uint32_t now) {
    if (!audioOk) return GateState::AudioFault;
    if (phase != Phase::Idle || masterStartPending) {
        return coordinator.role() == Role::Master ? GateState::RunningAsMaster : GateState::RunningAsSlave;
    }
    bool peerPresent = peerSeen && now - lastPeerMs < PEER_TIMEOUT_MS;
    if (peerPresent) return GateState::Ready;
    if (!peerSeen && now < PEER_GRACE_MS) return GateState::Waiting;
    return GateState::ReadyAlone;
}

static void updateStatus(uint32_t now) {
    battery.update(now);
    LinkState light = lightLink();

    static LinkState lastLight = LinkState::Unknown;
    if (light != lastLight) {
        lastLight = light;
        Serial.printf("[ESP-NOW] light indicator %s\n",
                      light == LinkState::Connected ? "connected" : "not answering");
    }

    static bool lastPeerPresent = false;
    bool peerPresent = peerSeen && now - lastPeerMs < PEER_TIMEOUT_MS;
    if (peerPresent != lastPeerPresent) {
        lastPeerPresent = peerPresent;
        Serial.printf("[BUS] other gate %s\n", peerPresent ? "answering" : "not heard");
    }

    static uint32_t lastLogMs = 0;
    if (now - lastLogMs >= 30000) {
        lastLogMs = now;
        Serial.printf("[BATTERY] %.2f V\n", battery.volts());
    }

    statusLedUpdate({battery.level(), light, gateState(now)}, now);
}

// ---------------------------------------------------------------------------
// Volume buttons
// ---------------------------------------------------------------------------

static DebouncedButton volUp(VOL_UP_PIN, BUTTON_DEBOUNCE_MS, true);      // to 3V3, HIGH = pressed
static DebouncedButton volDown(VOL_DOWN_PIN, BUTTON_DEBOUNCE_MS, true);

static void changeVolume(int step) {
    int next = constrain((int)volume + step, 0, VOLUME_MAX);
    if (next == volume) return;
    volume = (uint8_t)next;
    audioSetVolume(volume);
    prefs.putUChar("volume", volume);
    Serial.printf("[VOLUME] %u/%u\n", volume, VOLUME_MAX);
}

// ---------------------------------------------------------------------------

void setup() {
    // Hold the gate before anything else.
    pinMode(SWITCH_PIN, OUTPUT);
    digitalWrite(SWITCH_PIN, GATE_HOLD_LEVEL);

    Serial.begin(115200);
#if ARDUINO_USB_CDC_ON_BOOT
    Serial.setTxTimeoutMs(0);   // never let logging stall timing when no PC is reading
#endif

    statusLedBegin();
    statusLedSelfTest();
    const BatteryConfig batteryConfig = {
        BAT_ADC_PIN, BAT_DIVIDER_RATIO, BAT_CALIBRATION,
        {BAT_GOOD_V, BAT_MEDIUM_V, BAT_LOW_V, BAT_HYSTERESIS_V, BAT_PRESENT_V},
    };
    battery.begin(batteryConfig);

    pinMode(FOOT_PIN, INPUT_PULLDOWN);    // to 3V3 when pressed; the external 10k pull-down is the main one
    volUp.begin();
    volDown.begin();

#ifdef DE_485
    pinMode(DE_485, OUTPUT);
    digitalWrite(DE_485, LOW);
#endif
    Serial1.begin(gate::RS485_BAUD, SERIAL_8N1, RX_485, TX_485);

    selfId = nodeId();
    coordinator = gate::StartCoordinator(selfId);
    nextNonce = (uint16_t)esp_random();

    prefs.begin("bmx-gate", false);
    volume = constrain((int)prefs.getUChar("volume", VOLUME_DEFAULT), 0, VOLUME_MAX);
    audioSetVolume(volume);
    audioOk = audioBegin();

    lightPairing.begin("light indicator");
    initEspNow();   // the gate still works without the light if this fails

    Serial.printf("[BOOT] gate controller %08lx, MAC %s, volume %u/%u\n", (unsigned long)selfId,
                  WiFi.macAddress().c_str(), volume, VOLUME_MAX);
    if (!audioOk) {
        // A gate that drops without the "ready" voice gives the rider no warning.
        Serial.println("[BOOT] audio unavailable, starts are DISABLED");
    }
}

void loop() {
    uint32_t now = millis();

    char line[gate::MAX_MESSAGE];
    while (rs485ReadLine(line, sizeof(line))) {
        handleBus(line, now);
    }
    if (lightPairing.pollConsole()) syncLightPeer();

    bool free = phase == Phase::Idle && coordinator.role() == Role::None;
    if (footSwitch.triggered(now, free && audioOk)) startAsMaster(now);
    if (coordinator.shouldResend(now)) queueStart(now);

    servicePresence(now);
    serviceBusTx(now);
    updateRun(now);
    pingLight(now);
    updateStatus(now);

    // A volume button counts as a volume press only while the other one is up: both together mean "show the batteries".
    if (volUp.pressed(now) && !volDown.down())   changeVolume(+1);
    if (volDown.pressed(now) && !volUp.down())   changeVolume(-1);
    static uint32_t bothSince = 0;
    static bool     bothSent = false;
    if (volUp.down() && volDown.down()) {
        if (bothSince == 0) bothSince = now;
        if (!bothSent && now - bothSince >= BATTERY_CHECK_HOLD_MS) { bothSent = true; sendLightCheck(); }
    } else {
        bothSince = 0;
        bothSent = false;
    }

    delay(1);
}
