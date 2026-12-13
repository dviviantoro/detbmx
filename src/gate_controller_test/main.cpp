// Bench test of the gate controller: pedal, two volume buttons, magnet MOSFET, I2S DAC, battery,
// and the RS-485 link between controllers. No light indicator, no ESP-NOW.
//
//   Pedal held 0.5 s : "ready" voice, random wait, "go" tones. The magnet releases on the long
//                      fourth tone and holds again 4 s later.
//   With another controller on the RS-485 bus, and no master yet:
//     pedal let go before 3 s       : nothing, a master has to be chosen first
//     pedal held 3 s                : this one is the master and says so, the others are slaves and
//                                     say so 1 s after the master has finished
//   Then only the master's pedal does anything: its run happens on every controller, and all the
//   magnets release together. A slave whose RS-485 cable is unplugged works on its own again.
//   Volume up / down : one step louder / quieter, with a short tone higher / lower than the last.
//   Battery          : the voltage of a 3S pack on GPIO0 (through a divider) is printed every 5 s.
//
// The pins are the real controller's (src/gate_controller/config.h), without its status LEDs, and with
// the RS-485 module (automatic direction) on GPIO20 and GPIO21.
// The magnet is powered from the start, and releases during a run. Keep riders off the gate.
//
//   pio run -e gate_controller_test -t uploadfs    voice clips from data/ (once)
//   pio run -e gate_controller_test -t upload
//   pio device monitor -e gate_controller_test

#include <Arduino.h>
#include <ESP_I2S.h>
#include <esp_timer.h>
#include <LittleFS.h>
#include <math.h>
#include <battery_monitor.h>   // the controller's own battery code, from lib/device_status
#include <gate_role.h>         // master or slave, from lib/gate_protocol
#include <node_id.h>
#include <wav_file.h>

namespace {

// ---------------------------------------------------------------- pins (ESP32-C3)
constexpr int PIN_BATTERY  = 0;   // ADC1, the middle of the battery divider
constexpr int PIN_FOOT     = 1;
constexpr int PIN_VOL_DOWN = 2;   // boot (strapping) pin, see README
constexpr int PIN_VOL_UP   = 3;
constexpr int PIN_MAGNET   = 4;   // MOSFET
constexpr int PIN_BCK      = 5;   // DAC bit clock
constexpr int PIN_DIN      = 6;   // DAC data
constexpr int PIN_LCK      = 7;   // DAC word select
constexpr int PIN_RS485_RX = 20;  // from the RS-485 module (its data out)
constexpr int PIN_RS485_TX = 21;  // to the RS-485 module (its data in)

// ---------------------------------------------------------------- how it is wired
constexpr int BUTTON_PRESSED = HIGH;   // all three buttons are pull-down: pressing connects the pin to 3V3
constexpr int MAGNET_HOLD  = HIGH;   // swap these two if the gate is released while idle
constexpr int MAGNET_DROP  = LOW;

// ---------------------------------------------------------------- timing and volume
constexpr uint32_t FOOT_HOLD_MS = 500;
constexpr uint32_t MASTER_HOLD_MS = 3000;  // held this long with another controller connected: be the master
constexpr uint32_t SLAVE_AFTER_MS = 1000;  // a slave speaks this long after the master has finished
constexpr uint32_t DEBOUNCE_MS  = 30;
constexpr uint32_t WAIT_MIN_MS  = 2000;   // random wait between "ready" and the tones
constexpr uint32_t WAIT_MAX_MS  = 6000;
constexpr uint32_t DROP_AT_MS   = 860;    // where the long tone starts in go.wav. 0 = release as the clip starts
constexpr uint32_t DROP_MS      = 4000;   // how long the magnet stays off

constexpr int VOLUME_MIN     = 1;         // never mute: every press should be heard
constexpr int VOLUME_MAX     = 10;
constexpr int VOLUME_DEFAULT = VOLUME_MIN;   // every power-up starts at the quietest step

// ---------------------------------------------------------------- RS-485
constexpr uint32_t ROLE_SEND_MS      = 1000;   // "I am here" and my role, this often
constexpr int      CLAIM_REPEATS     = 2;      // a new master says it twice more, in case of a collision
constexpr uint32_t CLAIM_REPEAT_MS   = 50;
constexpr uint32_t BUS_QUIET_MS      = 3;      // wait this long after a received byte before sending
constexpr uint32_t BUS_MAX_DEFER_MS  = 50;     // ...but not longer than this
constexpr uint32_t BUS_ALONE_LOG_MS  = 10000;
constexpr int      RUN_REPEATS       = 2;      // the master sends each step of a run twice more
constexpr uint32_t RUN_REPEAT_MS     = 10;
constexpr uint32_t FOLLOW_TIMEOUT_MS = 15000;  // a slave gives up a run when no "go" comes

// ---------------------------------------------------------------- battery
// 3S lithium-ion pack (12.6 V full):   battery + --- 100k ---+--- 18k --- GND      100 nF across the 18k
//                                                            +--> GPIO0           (1.92 V at 12.6 V)
// The levels are the real controller's (src/gate_controller/config.h).
constexpr float BAT_R_TOP_K       = 100.0f;
constexpr float BAT_R_BOTTOM_K    = 18.0f;
constexpr float BAT_DIVIDER_RATIO = (BAT_R_TOP_K + BAT_R_BOTTOM_K) / BAT_R_BOTTOM_K;
constexpr float BAT_CALIBRATION   = 1.000f;   // multimeter volts / volts shown in the log
constexpr float BAT_GOOD_V        = 11.4f;    // good at or above
constexpr float BAT_MEDIUM_V      = 10.8f;
constexpr float BAT_LOW_V         = 10.2f;    // critical below
constexpr float BAT_HYSTERESIS_V  = 0.15f;
constexpr float BAT_PRESENT_V     = 5.0f;     // below this there is no battery reading
constexpr uint32_t BATTERY_LOG_MS = 5000;

constexpr uint32_t SAMPLE_RATE  = 16000;
constexpr size_t   CHUNK        = 256;
constexpr uint32_t FLUSH_FRAMES = 6 * 240;             // the I2S DMA ring: fill it with silence after a sound
constexpr uint32_t TONE_MS      = 200;
constexpr uint32_t FADE_SAMPLES = SAMPLE_RATE / 200;   // 5 ms fade in and out, so the tone does not click

I2SClass i2s;
bool     i2sOk = false;
bool     clipsOk = false;
int      volume = VOLUME_DEFAULT;

// ---------------------------------------------------------------- sound
// One sound at a time, sent to the DAC one small chunk per loop() so the buttons stay alive.
enum class Source : uint8_t { None, Clip, Tone, Silence };
Source   source = Source::None;
File     clip;
uint32_t samplesLeft = 0;
uint32_t toneSamples = 0;
uint32_t toneHz = 0;

bool soundBusy() { return source == Source::Clip || source == Source::Tone; }

// Returns the number of samples in the clip, or 0 if it is missing or has the wrong format.
uint32_t openClip(const char *path) {
    clip = LittleFS.open(path, "r");
    return clip ? wav::openData(clip, SAMPLE_RATE) / 2 : 0;
}

void playClip(const char *path) {
    samplesLeft = openClip(path);
    source = Source::Clip;
}

void playTone(uint32_t hz) {
    if (!i2sOk) return;
    toneHz = hz;
    toneSamples = samplesLeft = SAMPLE_RATE * TONE_MS / 1000;
    source = Source::Tone;
}

void pumpSound() {
    static int16_t mono[CHUNK];
    static int16_t stereo[CHUNK * 2];
    size_t n = samplesLeft < CHUNK ? samplesLeft : CHUNK;

    if (source == Source::Clip) {
        n = clip.read((uint8_t *)mono, n * 2) / 2;
    } else if (source == Source::Tone) {
        for (size_t i = 0; i < n; i++) {
            uint32_t pos = toneSamples - samplesLeft + i;
            uint32_t edge = pos < toneSamples - pos ? pos : toneSamples - pos;
            float fade = edge < FADE_SAMPLES ? (float)edge / FADE_SAMPLES : 1.0f;
            mono[i] = (int16_t)(20000.0f * fade * sinf(2.0f * (float)M_PI * toneHz * pos / SAMPLE_RATE));
        }
    } else {
        memset(mono, 0, sizeof(mono));
    }

    // Squared curve, like the real controller: the steps sound even and 10 is full scale.
    int32_t gain = (volume * volume * 256) / (VOLUME_MAX * VOLUME_MAX);
    for (size_t i = 0; i < n; i++) stereo[2 * i] = stereo[2 * i + 1] = (int16_t)((mono[i] * gain) >> 8);
    if (n > 0) i2s.write((const uint8_t *)stereo, n * 4);

    samplesLeft = n > 0 ? samplesLeft - n : 0;
    if (samplesLeft > 0) return;
    if (source == Source::Silence) {
        source = Source::None;
    } else {                        // push the tail out, or the DMA may repeat old audio
        source = Source::Silence;
        samplesLeft = FLUSH_FRAMES;
    }
}

// ---------------------------------------------------------------- RS-485, sending
gate::RoleTracker roles;         // who is master, from lib/gate_protocol
uint32_t selfId = 0;
uint32_t roleSendAt = 0;
int      claimRepeats = 0;
char     runMsg[gate::MAX_MESSAGE];
int      runRepeats = 0;
uint32_t runSendAt = 0;

void busSend(const char *msg) {
    Serial1.print("\n");         // ends whatever noise the receivers have collected
    Serial1.println(msg);
    Serial1.flush();             // back when the last byte has left
}

// ---------------------------------------------------------------- the run
enum class Race : uint8_t { Idle, Ready, Wait, Go };
Race     race = Race::Idle;
bool     following = false;      // a slave's run: the master says when the go tones start
uint16_t runNumber = 0;          // the runs started here, or the master's run a slave follows
uint32_t stageAt = 0;
uint32_t waitMs = 0;
bool     slaveClipDue = false;   // "I am slave" still to be said
uint32_t slaveClipAt = 0;

// The magnet is released by a timer, not by loop(): sending sound can hold loop() up for 15 ms,
// and gates on one bus should drop together.
esp_timer_handle_t dropTimer = nullptr;
volatile bool      released = false;
volatile uint32_t  releasedAt = 0;
bool               releaseLogged = false;

void releaseMagnet(void *) {
    digitalWrite(PIN_MAGNET, MAGNET_DROP);
    releasedAt = millis();
    released = true;
}

void setMagnet(bool hold) {
    digitalWrite(PIN_MAGNET, hold ? MAGNET_HOLD : MAGNET_DROP);
    Serial.println(hold ? "[MAGNET] on, gate held" : "[MAGNET] off, gate released");
}

// The master tells the slaves a step of its run: at once, and again in case a message collides.
void tellSlaves(gate::RunStep step) {
    if (roles.role() != gate::BusRole::Master) return;
    gate::formatRun(runMsg, sizeof(runMsg), selfId, runNumber, step);
    busSend(runMsg);
    runRepeats = RUN_REPEATS;
    runSendAt = millis() + RUN_REPEAT_MS;
}

void beginReady() {
    released = false;
    releaseLogged = false;
    stageAt = millis();
    race = Race::Ready;
    playClip("/ready.wav");
}

// The "go" tones, with the release timed from their start.
void startGo() {
    Serial.println("[RACE] go tones");
    race = Race::Go;
    playClip("/go.wav");
    esp_timer_start_once(dropTimer, DROP_AT_MS * 1000ULL);
}

// The pedal of this controller.
void startRace() {
    if (race != Race::Idle) {
        Serial.println("[RACE] already running");
        return;
    }
    if (!i2sOk || !clipsOk) {
        Serial.println("[RACE] cannot start without sound, see the messages at start-up");
        return;
    }
    following = false;
    runNumber++;
    tellSlaves(gate::RunStep::Ready);
    Serial.println("[RACE] ready voice");
    beginReady();
}

// Gives up a run before the release: the gate stays held. A released gate holds again on its own.
void abandonRace(const char *why) {
    if (race == Race::Idle || released) return;
    esp_timer_stop(dropTimer);
    race = Race::Idle;
    following = false;
    if (source != Source::None) {
        source = Source::Silence;
        samplesLeft = FLUSH_FRAMES;
    }
    Serial.printf("[RACE] stopped, %s: the gate stays held\n", why);
}

// A slave: a step of the master's run.
void followRun(const gate::RunMessage &m) {
    if (m.step == gate::RunStep::Ready) {
        if (following && race != Race::Idle && m.run == runNumber) return;   // a repeat
        if (race == Race::Go) return;      // its own run is already dropping: let it finish
        if (!i2sOk || !clipsOk) {
            Serial.println("[RACE] no sound here, so the gate stays held: riders would get no warning");
            return;
        }
        slaveClipDue = false;
        following = true;
        runNumber = m.run;
        Serial.println("[RACE] the master's ready voice");
        beginReady();
    } else if (following && race == Race::Ready && m.run == runNumber) {
        startGo();      // only after its "ready": a gate never drops unannounced
    }
}

void updateRace(uint32_t now) {
    switch (race) {
        case Race::Idle:
            break;
        case Race::Ready:
            if (following) {
                if ((int32_t)(now - stageAt) > (int32_t)FOLLOW_TIMEOUT_MS) abandonRace("no go from the master");
                break;
            }
            if (soundBusy()) break;
            waitMs = random(WAIT_MIN_MS, WAIT_MAX_MS + 1);
            stageAt = now;
            race = Race::Wait;
            Serial.printf("[RACE] random wait %lu ms\n", (unsigned long)waitMs);
            break;
        case Race::Wait:
            if (now - stageAt < waitMs) break;
            tellSlaves(gate::RunStep::Go);
            startGo();
            break;
        case Race::Go:
            if (!released) break;
            if (!releaseLogged) {
                releaseLogged = true;
                Serial.println("[MAGNET] off, gate released");
            }
            if ((int32_t)(now - releasedAt) >= (int32_t)DROP_MS) {     // signed: the timer may be ahead of `now`
                setMagnet(true);
                race = Race::Idle;
                following = false;
                Serial.println("[RACE] finished, ready for the next one");
            }
            break;
    }
}

// ---------------------------------------------------------------- master and slave
uint32_t masterClipMs = 0;       // length of master.wav, measured at start-up
uint32_t lastRxAt = 0;
uint32_t rxBytes = 0;

void becomeMaster(uint32_t now) {
    if (race != Race::Idle) {
        Serial.println("[ROLE] not during a run");
        return;
    }
    if (!roles.claim(now)) return;
    Serial.println("[ROLE] MASTER: only this pedal starts runs now");
    slaveClipDue = false;
    if (i2sOk && clipsOk) playClip("/master.wav");
    roleSendAt = now;            // tell them at once
    claimRepeats = CLAIM_REPEATS;
}

void handleLine(const char *line, uint32_t now) {
    gate::RunMessage run;
    if (gate::parseRun(line, run)) {
        if (roles.onRun(run, now)) followRun(run);
        return;
    }
    gate::RoleMessage m;
    if (!gate::parseRole(line, m) || !roles.onMessage(m, now)) return;
    Serial.printf("[ROLE] SLAVE: controller %08lx is the master\n", (unsigned long)m.from);
    if (following) abandonRace("another controller is the master");
    slaveClipDue = true;         // the master started speaking just now
    slaveClipAt = now + masterClipMs + SLAVE_AFTER_MS;
}

void updateBus(uint32_t now) {
    static char line[gate::MAX_MESSAGE];
    static size_t len = 0;
    while (Serial1.available() > 0) {
        int c = Serial1.read();
        lastRxAt = now;
        rxBytes++;
        if (c == '\n') {
            line[len] = '\0';
            len = 0;
            handleLine(line, now);
        } else if (c >= ' ' && c <= '~') {      // drops the stray bytes of a direction switch
            if (len < sizeof(line) - 1) line[len++] = (char)c;
            else len = 0;
        }
    }

    if (roles.update(now)) {
        Serial.println("[ROLE] the master is not heard any more: this controller is on its own again");
        slaveClipDue = false;
        if (following) abandonRace("the master is gone");
    }

    if (runRepeats > 0 && (int32_t)(now - runSendAt) >= 0) {
        busSend(runMsg);
        runRepeats--;
        runSendAt = now + RUN_REPEAT_MS;
    }

    if ((int32_t)(now - roleSendAt) >= 0 && (now - lastRxAt >= BUS_QUIET_MS || now - roleSendAt >= BUS_MAX_DEFER_MS)) {
        char msg[gate::MAX_MESSAGE];
        roles.format(msg, sizeof(msg));
        busSend(msg);
        if (claimRepeats > 0) {
            claimRepeats--;
            roleSendAt = now + CLAIM_REPEAT_MS;
        } else {
            roleSendAt = now + ROLE_SEND_MS + random(0, 200);   // random, so two boards drift apart
        }
    }

    static bool wasConnected = false;
    static uint32_t aloneLogAt = BUS_ALONE_LOG_MS;
    bool connected = roles.connected(now);
    if (connected != wasConnected) {
        wasConnected = connected;
        if (!connected) Serial.println("[BUS] no other controller heard");
        else if (roles.role() == gate::BusRole::None) Serial.println("[BUS] another controller is connected: hold the pedal 3 s to be the master");
        else Serial.println("[BUS] another controller is connected");
    }
    if (!connected && (int32_t)(now - aloneLogAt) >= 0) {
        aloneLogAt = now + BUS_ALONE_LOG_MS;
        Serial.printf("[BUS] no other controller heard, %lu bytes received so far\n", (unsigned long)rxBytes);
    }

    if (slaveClipDue && (int32_t)(now - slaveClipAt) >= 0 && race == Race::Idle) {
        slaveClipDue = false;
        if (i2sOk && clipsOk) playClip("/slave.wav");
    }
}

// ---------------------------------------------------------------- buttons
struct Button {
    int  pin;
    int  pressedLevel;
    bool down = false;       // debounced
    bool raw = false;
    uint32_t changedAt = 0;

    Button(int p, int level) : pin(p), pressedLevel(level) {}

    void begin() {
        pinMode(pin, pressedLevel == HIGH ? INPUT_PULLDOWN : INPUT_PULLUP);
        delay(5);
        raw = down = digitalRead(pin) == pressedLevel;   // held at start-up does not count as a press
    }

    // True once for each new press.
    bool pressed(uint32_t now) {
        bool r = digitalRead(pin) == pressedLevel;
        if (r != raw) {
            raw = r;
            changedAt = now;
        }
        if (raw == down || now - changedAt < DEBOUNCE_MS) return false;
        down = raw;
        return down;
    }
};

Button foot(PIN_FOOT, BUTTON_PRESSED);
Button volUp(PIN_VOL_UP, BUTTON_PRESSED);
Button volDown(PIN_VOL_DOWN, BUTTON_PRESSED);

uint32_t footDownAt = 0;
bool     footUsed = true;     // true = this press has already been handled

// Alone, or as the master, holding the pedal for FOOT_HOLD_MS starts a run. With another controller on
// the bus and no master yet, only holding it until MASTER_HOLD_MS does anything: "be the master". No gate
// starts before there is one. A slave's pedal does nothing.
void updatePedal(uint32_t now) {
    bool wasDown = foot.down;
    if (foot.pressed(now)) {
        footDownAt = now;
        footUsed = false;
        Serial.println("[PEDAL] down");
    }
    if (roles.role() == gate::BusRole::Slave) {
        if (foot.down && !footUsed) {
            footUsed = true;
            Serial.println("[PEDAL] ignored: this is a slave. Unplug the RS-485 cable to use it on its own");
        }
        return;
    }
    bool choosing = roles.role() == gate::BusRole::None && roles.connected(now);
    if (wasDown && !foot.down && !footUsed) {
        footUsed = true;
        if (choosing) Serial.println("[PEDAL] ignored: choose a master first, hold 3 s");
        else Serial.printf("[PEDAL] let go too early, hold it %lu ms\n", (unsigned long)FOOT_HOLD_MS);
    }
    if (foot.down && !footUsed && now - footDownAt >= (choosing ? MASTER_HOLD_MS : FOOT_HOLD_MS)) {
        footUsed = true;
        if (choosing) becomeMaster(now);
        else startRace();
    }
}

void changeVolume(int step) {
    int next = constrain(volume + step, VOLUME_MIN, VOLUME_MAX);
    bool atEnd = next == volume;
    volume = next;
    uint32_t hz = 300 + 100 * volume;          // 400 Hz at volume 1 up to 1300 Hz at volume 10
    // During a run or an announcement only the loudness changes.
    if (race == Race::Idle && source != Source::Clip) playTone(hz);
    Serial.printf("[VOLUME] %s %d/%d, tone %lu Hz%s\n", step > 0 ? "up" : "down", volume, VOLUME_MAX,
                  (unsigned long)hz, atEnd ? " (already at the end)" : "");
}

// ---------------------------------------------------------------- battery
BatteryMonitor battery;
BatteryLevel   shownLevel = BatteryLevel::Unknown;
uint32_t       shownAt = 0;
bool           batteryShown = false;

const char *levelName(BatteryLevel level) {
    switch (level) {
        case BatteryLevel::Good:     return "good";
        case BatteryLevel::Medium:   return "medium";
        case BatteryLevel::Low:      return "low";
        case BatteryLevel::Critical: return "CRITICAL, charge it";
        default:                     return "no reading";
    }
}

// Prints the voltage every BATTERY_LOG_MS, and at once when the level changes.
void reportBattery(uint32_t now) {
    BatteryLevel level = battery.level();
    if (batteryShown && level == shownLevel && now - shownAt < BATTERY_LOG_MS) return;
    batteryShown = true;
    shownLevel = level;
    shownAt = now;
    if (level == BatteryLevel::Unknown) {
        Serial.println("[BATTERY] no reading (under 5 V): USB only, or the divider is not connected to GPIO0");
    } else {
        Serial.printf("[BATTERY] %.2f V, %s\n", battery.volts(), levelName(level));
    }
}

}  // namespace

void setup() {
    pinMode(PIN_MAGNET, OUTPUT);
    digitalWrite(PIN_MAGNET, MAGNET_HOLD);

    Serial.begin(115200);
#if ARDUINO_USB_CDC_ON_BOOT
    Serial.setTxTimeoutMs(0);   // never let logging stall the bus or the sound when no PC is reading
#endif
    delay(1500);    // give the USB serial monitor time to connect
    Serial.println("\n[TEST] gate controller test: pedal GPIO1, volume down GPIO2, volume up GPIO3,");
    Serial.println("[TEST] magnet GPIO4, DAC BCK GPIO5, DIN GPIO6, LCK GPIO7, battery GPIO0. The magnet is ON.");

    foot.begin();
    volUp.begin();
    volDown.begin();
    if (foot.down) Serial.println("[TEST] the pedal reads PRESSED: check its wiring and pull-down");
    if (volUp.down) Serial.println("[TEST] volume up reads PRESSED: check its wiring and pull-down");
    if (volDown.down) Serial.println("[TEST] volume down reads PRESSED: check its wiring and pull-down");

    i2s.setPins(PIN_BCK, PIN_LCK, PIN_DIN);    // order: bit clock, word select, data out
    i2sOk = i2s.begin(I2S_MODE_STD, SAMPLE_RATE, I2S_DATA_BIT_WIDTH_16BIT, I2S_SLOT_MODE_STEREO);
    if (!i2sOk) Serial.println("[TEST] I2S did not start: check the DAC pins");

    clipsOk = LittleFS.begin(false) && openClip("/ready.wav") > 0 && openClip("/go.wav") > 0 &&
              openClip("/slave.wav") > 0;
    masterClipMs = clipsOk ? openClip("/master.wav") * 1000 / SAMPLE_RATE : 0;
    clipsOk = clipsOk && masterClipMs > 0;
    if (!clipsOk) Serial.println("[TEST] no voice clips. Run: pio run -e gate_controller_test -t uploadfs");

    battery.begin({PIN_BATTERY, BAT_DIVIDER_RATIO, BAT_CALIBRATION,
                   {BAT_GOOD_V, BAT_MEDIUM_V, BAT_LOW_V, BAT_HYSTERESIS_V, BAT_PRESENT_V}});
    Serial.printf("[BATTERY] divider %.0fk + %.0fk, ratio %.3f\n", BAT_R_TOP_K, BAT_R_BOTTOM_K, BAT_DIVIDER_RATIO);
    reportBattery(millis());

    esp_timer_create_args_t dropArgs = {};
    dropArgs.callback = releaseMagnet;
    dropArgs.name = "drop";
    esp_timer_create(&dropArgs, &dropTimer);

    Serial1.begin(gate::RS485_BAUD, SERIAL_8N1, PIN_RS485_RX, PIN_RS485_TX);
    selfId = nodeId();
    roles = gate::RoleTracker(selfId);
    Serial.printf("[BUS] RS-485 on RX GPIO20, TX GPIO21, this controller is %08lx\n", (unsigned long)selfId);

    playTone(300 + 100 * volume);    // "I am alive"
    Serial.printf("[TEST] ready, volume %d/%d. Hold the pedal to start.\n", volume, VOLUME_MAX);
}

void loop() {
    uint32_t now = millis();
    updateBus(now);
    updatePedal(now);
    if (volUp.pressed(now)) changeVolume(+1);
    if (volDown.pressed(now)) changeVolume(-1);
    updateRace(now);
    battery.update(now);
    reportBattery(now);

    if (source != Source::None) pumpSound();    // waits for room in the DMA buffer, 16 ms at most
    else delay(2);
}
