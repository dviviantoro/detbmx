// Bench test of one gate controller: pedal, two volume buttons, magnet MOSFET, I2S DAC and battery.
// No light indicator, no ESP-NOW, no RS-485.
//
//   Pedal held 0.5 s : "ready" voice, random wait, "go" tones. The magnet releases on the long
//                      fourth tone and holds again 4 s later.
//   Volume up / down : one step louder / quieter, with a short tone higher / lower than the last.
//   Battery          : the voltage of a 3S pack on GPIO0 (through a divider) is printed every 5 s.
//
// The pins are the real controller's (src/gate_controller/config.h), without its status LEDs and RS-485.
// The magnet is powered from the start, and releases during a run. Keep riders off the gate.
//
//   pio run -e gate_controller_test -t uploadfs    voice clips from data/ (once)
//   pio run -e gate_controller_test -t upload
//   pio device monitor -e gate_controller_test

#include <Arduino.h>
#include <ESP_I2S.h>
#include <LittleFS.h>
#include <math.h>
#include <battery_monitor.h>   // the controller's own battery code, from lib/device_status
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

// ---------------------------------------------------------------- how it is wired
constexpr int BUTTON_PRESSED = HIGH;   // all three buttons are pull-down: pressing connects the pin to 3V3
constexpr int MAGNET_HOLD  = HIGH;   // swap these two if the gate is released while idle
constexpr int MAGNET_DROP  = LOW;

// ---------------------------------------------------------------- timing and volume
constexpr uint32_t FOOT_HOLD_MS = 500;
constexpr uint32_t DEBOUNCE_MS  = 30;
constexpr uint32_t WAIT_MIN_MS  = 2000;   // random wait between "ready" and the tones
constexpr uint32_t WAIT_MAX_MS  = 6000;
constexpr uint32_t DROP_AT_MS   = 860;    // where the long tone starts in go.wav. 0 = release as the clip starts
constexpr uint32_t DROP_MS      = 4000;   // how long the magnet stays off

constexpr int VOLUME_MIN     = 1;         // never mute: every press should be heard
constexpr int VOLUME_MAX     = 10;
constexpr int VOLUME_DEFAULT = VOLUME_MIN;   // every power-up starts at the quietest step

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

// ---------------------------------------------------------------- the run
enum class Race : uint8_t { Idle, Ready, Wait, Go };
Race     race = Race::Idle;
uint32_t stageAt = 0;
uint32_t waitMs = 0;
uint32_t releasedAt = 0;
bool     released = false;

void setMagnet(bool hold) {
    digitalWrite(PIN_MAGNET, hold ? MAGNET_HOLD : MAGNET_DROP);
    Serial.println(hold ? "[MAGNET] on, gate held" : "[MAGNET] off, gate released");
}

void startRace() {
    if (race != Race::Idle) {
        Serial.println("[RACE] already running");
        return;
    }
    if (!i2sOk || !clipsOk) {
        Serial.println("[RACE] cannot start without sound, see the messages at start-up");
        return;
    }
    Serial.println("[RACE] ready voice");
    playClip("/ready.wav");
    race = Race::Ready;
}

void updateRace(uint32_t now) {
    switch (race) {
        case Race::Idle:
            break;
        case Race::Ready:
            if (soundBusy()) break;
            waitMs = random(WAIT_MIN_MS, WAIT_MAX_MS + 1);
            stageAt = now;
            race = Race::Wait;
            Serial.printf("[RACE] random wait %lu ms\n", (unsigned long)waitMs);
            break;
        case Race::Wait:
            if (now - stageAt < waitMs) break;
            Serial.println("[RACE] go tones");
            playClip("/go.wav");
            stageAt = now;
            released = false;
            race = Race::Go;
            break;
        case Race::Go:
            if (!released) {
                if (now - stageAt < DROP_AT_MS) break;
                setMagnet(false);
                released = true;
                releasedAt = now;
            } else if (now - releasedAt >= DROP_MS) {
                setMagnet(true);
                race = Race::Idle;
                Serial.println("[RACE] finished, ready for the next one");
            }
            break;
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

void updatePedal(uint32_t now) {
    bool wasDown = foot.down;
    if (foot.pressed(now)) {
        footDownAt = now;
        footUsed = false;
        Serial.println("[PEDAL] down");
    }
    if (wasDown && !foot.down && !footUsed) {
        footUsed = true;
        Serial.printf("[PEDAL] let go too early, hold it %lu ms\n", (unsigned long)FOOT_HOLD_MS);
    }
    if (foot.down && !footUsed && now - footDownAt >= FOOT_HOLD_MS) {
        footUsed = true;
        startRace();
    }
}

void changeVolume(int step) {
    int next = constrain(volume + step, VOLUME_MIN, VOLUME_MAX);
    bool atEnd = next == volume;
    volume = next;
    uint32_t hz = 300 + 100 * volume;          // 400 Hz at volume 1 up to 1300 Hz at volume 10
    if (race == Race::Idle) playTone(hz);      // during a run only the loudness changes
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

    clipsOk = LittleFS.begin(false) && openClip("/ready.wav") > 0 && openClip("/go.wav") > 0;
    if (!clipsOk) Serial.println("[TEST] no voice clips. Run: pio run -e gate_controller_test -t uploadfs");

    battery.begin({PIN_BATTERY, BAT_DIVIDER_RATIO, BAT_CALIBRATION,
                   {BAT_GOOD_V, BAT_MEDIUM_V, BAT_LOW_V, BAT_HYSTERESIS_V, BAT_PRESENT_V}});
    Serial.printf("[BATTERY] divider %.0fk + %.0fk, ratio %.3f\n", BAT_R_TOP_K, BAT_R_BOTTOM_K, BAT_DIVIDER_RATIO);
    reportBattery(millis());

    playTone(300 + 100 * volume);    // "I am alive"
    Serial.printf("[TEST] ready, volume %d/%d. Hold the pedal to start.\n", volume, VOLUME_MAX);
}

void loop() {
    uint32_t now = millis();
    updatePedal(now);
    if (volUp.pressed(now)) changeVolume(+1);
    if (volDown.pressed(now)) changeVolume(-1);
    updateRace(now);
    battery.update(now);
    reportBattery(now);

    if (source != Source::None) pumpSound();    // waits for room in the DMA buffer, 16 ms at most
    else delay(2);
}
