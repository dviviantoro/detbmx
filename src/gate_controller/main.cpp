#include <Arduino.h>
#include <WiFi.h>
#include <esp_now.h>
#include <esp_wifi.h>
#include <esp_partition.h>
#include <Preferences.h>
#include <gate_protocol.h>
#include <gate_run.h>
#include <gate_wait.h>
#include <battery_monitor.h>
#include <debounced_button.h>
#include <node_id.h>
#include <peer_pairing.h>
#include <board_update.h>
#include "config.h"
#include "audio.h"
#include "radio.h"
#include "idle_sleep.h"
#include "deep_sleep.h"

// A slave starts its timeout with the "ready" voice (about 5.5 s), so the wait has to leave room for it.
static_assert(GATE_WAIT_MIN_MS <= GATE_WAIT_MAX_MS, "GATE_WAIT_MIN_MS must not be above GATE_WAIT_MAX_MS");
static_assert(GATE_WAIT_MIN_MS >= gate::wait::MIN_ALLOWED_MS && GATE_WAIT_MAX_MS <= gate::wait::MAX_ALLOWED_MS,
              "the wait is outside what the website offers (gate_wait.h)");
static_assert(gate::wait::MAX_ALLOWED_MS + 6000 < FOLLOW_TIMEOUT_MS, "the longest allowed wait is too long: the slaves would give up before \"go\"");

// The wait the website wrote while it installed this controller (lib/gate_protocol/gate_wait.h), or the defaults of
// config.h when there is no record. Returns true when it came from the website.
static bool waitInstalled(uint32_t &minMs, uint32_t &maxMs) {
    minMs = GATE_WAIT_MIN_MS;
    maxMs = GATE_WAIT_MAX_MS;
    const esp_partition_t *part = esp_partition_find_first(
        ESP_PARTITION_TYPE_DATA, (esp_partition_subtype_t)gate::wait::PARTITION_SUBTYPE, gate::wait::PARTITION_NAME);
    uint8_t bytes[gate::wait::RECORD_LENGTH];
    uint32_t lo = 0, hi = 0;
    if (!part || esp_partition_read(part, 0, bytes, sizeof(bytes)) != ESP_OK || !gate::wait::readRecord(bytes, lo, hi)) return false;
    minMs = lo;
    maxMs = hi;
    return true;
}

// Gate controller, ESP32-C3. Every controller runs this same firmware.
//
//   foot switch --> ESP32-C3 --> MOSFET --> magnetic switch (the gate)
//   volume +/-  -->    |    --> I2S DAC --> amplifier --> speaker
//   RS-485 <---------->|    --> ESP-NOW --> its light indicator
//   battery (ADC) ---->+
//
// The battery and what this controller is doing go to the light too, with every link check, and the light shows both on
// its rings.
//
// Controllers on one RS-485 bus: holding a pedal 3 s makes that controller the master and all the
// others its slaves. From then on the master's pedal starts every gate:
//
//   Ready (voice) -> Wait (random delay) -> Go (tones) -> gate drops and its light runs -> held again
//
// What the pedal, the cable and the clock mean is all in lib/gate_protocol/gate_run.h, which has no
// hardware in it. This file connects it to the pins. Everything is non-blocking, so RS-485, the
// buttons and the audio keep running during a start.
//
// Auto sleep: when nothing has happened for the time chosen on the website (include/idle_sleep.h), the controller
// RELEASES THE MAGNET (the gate drops), stops the audio and the cable, and goes into deep sleep. A pedal or button
// that is down, and every start (the master's own or one it follows), count as something happening; the "I am here"
// on the cable and the link check to the light do not. It never sleeps without a battery reading (USB power), nor
// during a start. To wake it, switch it off and on: nothing else wakes it.

static uint32_t selfId = 0;
static bool     audioOk = false;
static bool     peerSeen = false;        // another controller has been heard since power-up
static uint32_t lastPingMs = 0;

// Written by the ESP-NOW send callback, which runs in the WiFi task.
static volatile bool     lightResultSeen = false;
static volatile bool     lightAnswered = false;
static volatile uint32_t lightAnsweredMs = 0;
static volatile bool     reportGoResult = false;

using gate::GateState;

// Whether the light answers the link check: for the serial log.
enum class LinkState : uint8_t { Unknown, Connected, Lost };

static BatteryMonitor battery;
static PeerPairing    lightPairing;
static uint8_t        volume = VOLUME_DEFAULT;
static Preferences    prefs;
static idle::Timer    idleTimer;         // how long nothing has happened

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
    esp_wifi_set_max_tx_power(RADIO_TX_POWER_GATE);   // full power never arrives (radio.h)
    esp_wifi_set_channel(gate::ESPNOW_CHANNEL, WIFI_SECOND_CHAN_NONE);
    if (esp_now_init() != ESP_OK) {
        Serial.println("[ESP-NOW] init failed");
        return false;
    }
    esp_now_register_send_cb(onDataSent);
    espNowReady = true;
    syncLightPeer();
    if (!radioSleepBetweenSends()) Serial.println("[ESP-NOW] radio sleep not available");   // this board only sends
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

static void rs485Send(const char *text) {
    Serial1.print("\n");         // ends whatever noise the receivers have collected
    Serial1.print(text);
    Serial1.print("\r\n");
    Serial1.flush();             // back when the last byte has left
}

// ---------------------------------------------------------------------------
// What the run controller does to the hardware
// ---------------------------------------------------------------------------

static Clip clipFor(gate::Sound sound) {
    switch (sound) {
        case gate::Sound::Ready:  return Clip::Ready;
        case gate::Sound::Go:     return Clip::Go;
        case gate::Sound::Master: return Clip::Master;
        case gate::Sound::Slave:  return Clip::Slave;
        default:                  return Clip::Stop;
    }
}

struct Hardware : gate::RunIo {
    void send(const char *line) override { rs485Send(line); }
    void play(gate::Sound sound) override { audioPlay(clipFor(sound)); }
    bool soundPlaying() override { return audioIsPlaying(); }
    void magnet(bool hold) override { digitalWrite(SWITCH_PIN, hold ? GATE_HOLD_LEVEL : GATE_DROP_LEVEL); }
    void lightGo() override { sendLightGo(); }
    uint32_t randomMs(uint32_t lo, uint32_t hi) override { return random(lo, hi + 1); }
    void log(const char *text) override { Serial.println(text); }
};

static Hardware hardware;
static gate::RunController controller(hardware);

// The radio sleeps between link checks. From the start of a run to its end it stays awake, so "go" leaves for the
// light without any delay.
static void radioFollowRun() {
    static bool awake = false;
    bool running = controller.phase() != gate::RunPhase::Idle;
    if (!espNowReady || running == awake) return;
    awake = running;
    if (running) radioStayAwake();
    else radioSleepBetweenSends();
}

// Collects bytes without blocking and hands every complete line to the controller.
static void rs485Poll(uint32_t now) {
    static char line[gate::MAX_MESSAGE];
    static size_t len = 0;
    while (Serial1.available() > 0) {
        char c = (char)Serial1.read();
        controller.heardByte(now);
        if (c == '\n') {
            line[len] = '\0';
            len = 0;
            controller.line(line, now);
        } else if (c >= ' ' && c <= '~') {       // drops '\r' and the stray bytes of a direction switch
            if (len < sizeof(line) - 1) line[len++] = c;
            else len = 0;
        }
    }
}

static GateState gateState(uint32_t now);

// The link check carries this controller's battery and state, which the light shows on its rings.
static void pingLight(uint32_t now) {
    static GateState sentState = GateState::Unknown;
    // During a start the light's mark stays dark: riders should see nothing but the start light.
    GateState state = controller.phase() == gate::RunPhase::Idle ? gateState(now) : GateState::Running;
    if (state == sentState && now - lastPingMs < LIGHT_PING_MS) return;     // a new state goes at once
    // Keep the radio free for "go", which follows the tones.
    if (controller.phase() == gate::RunPhase::Go) return;
    lastPingMs = now;
    sentState = state;

    bool known = battery.level() != BatteryLevel::Unknown;
    char msg[gate::MAX_MESSAGE];
    int len = gate::formatLightStatus(msg, sizeof(msg), known ? (unsigned)(battery.volts() * 10.0f + 0.5f) : 0u,
                                      (unsigned)battery.level(), state);
    sendToLight(msg, len);
}

// ---------------------------------------------------------------------------
// What this controller is doing (its light shows it), and what it logs
// ---------------------------------------------------------------------------

static GateState gateState(uint32_t now) {
    if (!audioOk) return GateState::AudioFault;
    if (controller.phase() != gate::RunPhase::Idle) return controller.following() ? GateState::Slave : GateState::Master;
    if (controller.role() == gate::BusRole::Slave) return GateState::Slave;
    if (controller.connected(now)) {
        return controller.role() == gate::BusRole::Master ? GateState::Master : GateState::NoMaster;
    }
    if (!peerSeen && now < PEER_GRACE_MS) return GateState::Waiting;
    return GateState::Alone;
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

    if (controller.connected(now)) peerSeen = true;

    static uint32_t lastLogMs = 0;
    if (now - lastLogMs >= 30000) {
        lastLogMs = now;
        Serial.printf("[BATTERY] %.2f V\n", battery.volts());
    }
}

// ---------------------------------------------------------------------------
// Pedal and volume buttons
// ---------------------------------------------------------------------------

static DebouncedButton foot(FOOT_PIN, BUTTON_DEBOUNCE_MS, true);         // to 3V3, HIGH = pressed
static DebouncedButton volUp(VOL_UP_PIN, BUTTON_DEBOUNCE_MS, true);
static DebouncedButton volDown(VOL_DOWN_PIN, BUTTON_DEBOUNCE_MS, true);

// Every change at the three input pins, as the chip sees it, so a wiring fault shows on the serial monitor.
static const struct { uint8_t pin; const char *name; } INPUTS[] = {
    {FOOT_PIN, "pedal"}, {VOL_UP_PIN, "volume up"}, {VOL_DOWN_PIN, "volume down"}};
static bool     inputWas[3];                           // the level last seen
static bool     inputTold[3];                          // the level last printed: shorter changes are only counted
static uint32_t inputAt[3];                            // when the pin last changed
static uint32_t inputSpikes[3];
constexpr uint32_t INPUT_SPIKE_MS = 10;                // under the buttons' debounce time: it cannot count as a press

// Before the buttons start. Each pin has a 10k pull-down, which wins over the chip's weak pull-up.
static void probeInputs() {
    for (int i = 0; i < 3; i++) {
        uint8_t pin = INPUTS[i].pin;
        pinMode(pin, INPUT_PULLUP);
        delay(5);
        bool highPulledUp = digitalRead(pin);
        pinMode(pin, INPUT_PULLDOWN);
        delay(5);
        inputWas[i] = inputTold[i] = digitalRead(pin);
        Serial.printf("[INPUT] %s (GPIO%u): %s\n", INPUTS[i].name, pin,
                      inputWas[i]    ? "HIGH at rest, so pressed or shorted to 3V3"
                      : highPulledUp ? "no pull-down on the pin, its wiring is open"
                                     : "low at rest, held by its pull-down (correct)");
    }
}

static void logInputs(uint32_t now) {
    static uint32_t summaryAt = 0;
    for (int i = 0; i < 3; i++) {
        bool high = digitalRead(INPUTS[i].pin);
        if (high != inputWas[i]) {
            if (inputWas[i] != inputTold[i]) inputSpikes[i]++;   // it went back before it was worth a line
            inputWas[i] = high;
            inputAt[i] = now;
        }
        if (high != inputTold[i] && now - inputAt[i] >= INPUT_SPIKE_MS) {
            static uint32_t toldAt[3];
            Serial.printf("[INPUT] %s pin %s after %lu ms\n", INPUTS[i].name, high ? "HIGH (pressed)" : "LOW (released)",
                          (unsigned long)(inputAt[i] - toldAt[i]));
            toldAt[i] = inputAt[i];
            inputTold[i] = high;
        }
    }
    if (now - summaryAt >= 10000) {
        summaryAt = now;
        for (int i = 0; i < 3; i++) {
            if (inputSpikes[i] == 0) continue;
            Serial.printf("[INPUT] %s pin: %lu spikes under %lu ms in the last 10 s\n", INPUTS[i].name,
                          (unsigned long)inputSpikes[i], (unsigned long)INPUT_SPIKE_MS);
            inputSpikes[i] = 0;
        }
    }
}

static void changeVolume(int step) {
    int next = constrain((int)volume + step, VOLUME_MIN, VOLUME_MAX);
    if (next != volume) {
        volume = (uint8_t)next;
        audioSetVolume(volume);
        prefs.putUChar("volume", volume);
        Serial.printf("[VOLUME] %u/%u\n", volume, VOLUME_MAX);
    }
    // Every press is heard, also at either end. During a start only the loudness changes.
    if (controller.phase() == gate::RunPhase::Idle) audioBeep(volume);
}


// ---------------------------------------------------------------------------
// Update mode (lib/board_update): what this controller adds to its page, and how it says what it is doing
// ---------------------------------------------------------------------------

static bool updPartnerGet(uint8_t mac[6]) {
    if (!lightPairing.paired()) return false;
    memcpy(mac, lightPairing.mac(), 6);
    return true;
}
static bool updPartnerSet(const uint8_t mac[6], bool on) { return lightPairing.set(mac, on); }
static bool updWaitGet(uint32_t &minMs, uint32_t &maxMs) { waitInstalled(minMs, maxMs); return true; }
static bool updWaitSet(uint32_t minMs, uint32_t maxMs) {
    uint8_t rec[gate::wait::RECORD_LENGTH];
    gate::wait::makeRecord((uint16_t)minMs, (uint16_t)maxMs, rec);
    return boardupdate::writeArea(gate::wait::PARTITION_NAME, gate::wait::PARTITION_SUBTYPE, rec, sizeof(rec));
}
static int  updBatteryMv() { return battery.level() == BatteryLevel::Unknown ? 0 : (int)(battery.volts() * 1000.0f + 0.5f); }
static bool updBatteryLow() { return battery.level() == BatteryLevel::Low || battery.level() == BatteryLevel::Critical; }
static bool updLeave() { return digitalRead(FOOT_PIN) == HIGH; }        // the pedal held: back to normal work
static void updTick() { battery.update(millis()); }
static void updShow(boardupdate::Phase phase, int) {
    // The magnet stays held all through update mode. A beep says the controller is on the hotspot, and when it is done.
    if (phase == boardupdate::Joined || phase == boardupdate::Done || phase == boardupdate::Failed) audioBeep(volume);
}

static const boardupdate::Hooks updateHooks = {
    "light indicator", "light", updPartnerGet, updPartnerSet,
    updWaitGet, updWaitSet,
    nullptr, nullptr,
    updBatteryMv, updBatteryLow, updLeave, updShow, updTick,
};

// ---------------------------------------------------------------------------

// Nothing has happened for the chosen time. The gate is let go first, then everything that could keep drawing or make
// noise is stopped, and the pins that matter are held at their idle levels, because a floating pin of the chip could
// switch the magnet, spam the cable or hiss in the speaker.
[[noreturn]] static void sleepNow() {
    Serial.printf("[SLEEP] nothing happened for %u min: the magnet is released (the gate drops) and this controller switches off. "
                  "Switch the power off and on to start again.\n", idleTimer.minutes());
    Serial.flush();
    digitalWrite(SWITCH_PIN, GATE_DROP_LEVEL);
    Serial1.end();
    WiFi.mode(WIFI_OFF);
    static const HeldPin held[] = {{SWITCH_PIN, GATE_DROP_LEVEL}, {TX_485, HIGH}, {I2S_BCLK, LOW}, {I2S_LRC, LOW}, {I2S_DIN, LOW}};
    idleDeepSleep(held, sizeof(held) / sizeof(held[0]));
}

void setup() {
    // Hold the gate before anything else.
    pinMode(SWITCH_PIN, OUTPUT);
    digitalWrite(SWITCH_PIN, GATE_HOLD_LEVEL);
    // A reset after an auto sleep leaves these pins frozen: let go of them, now that the magnet's switch has its level.
    static const uint8_t heldPins[] = {SWITCH_PIN, TX_485, I2S_BCLK, I2S_LRC, I2S_DIN};
    idleReleasePins(heldPins, sizeof(heldPins));

    Serial.begin(115200);
#if ARDUINO_USB_CDC_ON_BOOT
    Serial.setTxTimeoutMs(0);   // never let logging stall timing when no PC is reading
#endif

    const BatteryConfig batteryConfig = {
        BAT_ADC_PIN, BAT_DIVIDER_RATIO, BAT_CALIBRATION,
        {BAT_GOOD_V, BAT_MEDIUM_V, BAT_LOW_V, BAT_HYSTERESIS_V, BAT_PRESENT_V},
    };
    battery.begin(batteryConfig);

    probeInputs();
    foot.begin();                         // the external 10k pull-down is the main one
    volUp.begin();
    volDown.begin();

    Serial1.begin(gate::RS485_BAUD, SERIAL_8N1, RX_485, TX_485);
    selfId = nodeId();

    prefs.begin("bmx-gate", false);
    volume = constrain((int)prefs.getUChar("volume", VOLUME_DEFAULT), VOLUME_MIN, VOLUME_MAX);
    audioSetVolume(volume);
    audioOk = audioBegin();

    lightPairing.begin("light indicator");
    // With the hotspot in range, the controller stops here, paused with the magnet held, and offers its update page
    // (lib/board_update). Otherwise this returns at once. It comes before the radio starts.
    boardupdate::begin(updateHooks);
    initEspNow();   // the gate still works without the light if this fails

    Serial.printf("[BOOT] gate controller %08lx, MAC %s, volume %u/%u\n", (unsigned long)selfId,
                  WiFi.macAddress().c_str(), volume, VOLUME_MAX);
    if (!audioOk) {
        // A gate that drops without the "ready" voice gives the rider no warning.
        Serial.println("[BOOT] audio unavailable, starts are DISABLED");
    }

    gate::RunTiming timing;
    timing.footHoldMs = FOOT_HOLD_MS;
    timing.masterHoldMs = MASTER_HOLD_MS;
    timing.slaveAfterMs = SLAVE_AFTER_MS;
    timing.masterClipMs = audioClipMs(Clip::Master);
    timing.dropAtMs = GATE_DROP_AT_MS;
    timing.dropMs = GATE_DROP_MS;
    const bool waitFromSite = waitInstalled(timing.waitMinMs, timing.waitMaxMs);
    Serial.printf("[BOOT] random wait %lu to %lu ms (%s)\n", (unsigned long)timing.waitMinMs, (unsigned long)timing.waitMaxMs,
                  waitFromSite ? "chosen on the website" : "config.h default");
    timing.followTimeoutMs = FOLLOW_TIMEOUT_MS;
    controller.begin(selfId, audioOk, timing, millis());

    const uint16_t sleepMin = idleMinutesInstalled(IDLE_SLEEP_MIN_DEFAULT);
    idleTimer.begin(millis(), sleepMin);
    if (sleepMin) Serial.printf("[SLEEP] after %u min with nothing happening, on battery power, the magnet is released and this controller switches off\n", sleepMin);
    else Serial.println("[SLEEP] auto sleep is off");
}

void loop() {
    uint32_t now = millis();

    boardupdate::confirm();               // a program that was just installed over the air is kept once it has run a while
    rs485Poll(now);
    if (lightPairing.pollConsole()) syncLightPeer();

    logInputs(now);
    foot.pressed(now);                    // updates the debounced level
    controller.pedal(foot.down(), now);
    controller.update(now);
    radioFollowRun();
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

    // Something is happening while a pedal or a button is down, or a start is under way.
    const bool idleNow = controller.phase() == gate::RunPhase::Idle;
    if (foot.down() || volUp.down() || volDown.down() || !idleNow) idleTimer.activity(now);
    if (idleTimer.due(now) && idleNow && !audioIsPlaying() && battery.level() != BatteryLevel::Unknown) sleepNow();

    delay(1);
}
