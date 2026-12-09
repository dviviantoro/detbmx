#include <Arduino.h>
#include <ESP_I2S.h>
#include <LittleFS.h>
#include <wav_file.h>
#include "../gate_controller/config.h"   // same pins and volume range as the real firmware

// Bench test of the gate controller's audio output. It needs no buttons: every
// WAV file plays at volume 1, then every file again one step louder, up to
// VOLUME_MAX, and then it starts over. The serial monitor shows what is playing.
//
// The magnet stays released while this firmware runs. Keep riders off the gate.

namespace {

struct Sound {
    const char *path;
    uint8_t     times;    // how often in a row
};

const Sound SOUNDS[] = {
    {"/test_tone.wav", 2},    // 1 kHz tone, 1 s long
    {"/ready.wav", 1},
    {"/go.wav", 1},
    {"/master.wav", 1},
};

constexpr uint32_t SAMPLE_RATE    = 16000;
constexpr size_t   CHUNK_SAMPLES  = 256;
constexpr uint32_t SOUND_GAP_MS   = 500;     // silence after each sound
constexpr uint32_t LEVEL_GAP_MS   = 1000;    // extra silence before the next volume
constexpr uint32_t RESTART_GAP_MS = 3000;    // extra silence before starting over

I2SClass i2s;
bool     i2sOk = false;
bool     fsOk = false;
int16_t  mono[CHUNK_SAMPLES];
int16_t  stereo[CHUNK_SAMPLES * 2];

// Silence is written, not just waited out, or the DMA may repeat old audio.
void playSilence(uint32_t ms) {
    memset(stereo, 0, sizeof(stereo));
    for (uint32_t frames = SAMPLE_RATE / 1000 * ms; frames > 0;) {
        size_t n = frames < CHUNK_SAMPLES ? frames : CHUNK_SAMPLES;
        i2s.write((const uint8_t *)stereo, n * 4);
        frames -= n;
    }
}

// Plays one file from start to end. i2s.write() waits for room in the DMA buffer,
// so this returns shortly before the sound has left the speaker.
void playFile(const char *path, int volume) {
    File file = LittleFS.open(path, "r");
    uint32_t remaining = file ? wav::openData(file, SAMPLE_RATE) : 0;
    if (remaining == 0) {
        Serial.printf("[TEST] %s is missing or not 16 kHz mono 16-bit WAV. Run: "
                      "pio run -e gate_controller_test -t uploadfs\n", path);
        return;
    }

    // Same squared volume curve as the real firmware.
    int32_t gain = (volume * volume * 256) / (VOLUME_MAX * VOLUME_MAX);

    while (remaining >= 2) {
        size_t want = remaining < sizeof(mono) ? remaining : sizeof(mono);
        size_t got = file.read((uint8_t *)mono, want) & ~(size_t)1;
        if (got == 0) break;

        size_t samples = got / 2;
        for (size_t i = 0; i < samples; i++) {
            int16_t s = (int16_t)((mono[i] * gain) >> 8);
            stereo[2 * i] = stereo[2 * i + 1] = s;
        }
        i2s.write((const uint8_t *)stereo, samples * 4);
        remaining -= got;
    }
}

}  // namespace

void setup() {
    pinMode(SWITCH_PIN, OUTPUT);
    digitalWrite(SWITCH_PIN, GATE_DROP_LEVEL);   // magnet off, never left floating

    Serial.begin(115200);
    delay(1500);    // give the USB serial monitor time to connect
    Serial.println("\n[TEST] gate controller audio test (the magnet stays released)");

    fsOk = LittleFS.begin(false);
    i2s.setPins(I2S_BCLK, I2S_LRC, I2S_DIN);
    i2sOk = i2s.begin(I2S_MODE_STD, SAMPLE_RATE, I2S_DATA_BIT_WIDTH_16BIT, I2S_SLOT_MODE_STEREO);
}

void loop() {
    if (!i2sOk || !fsOk) {
        Serial.println(!i2sOk ? "[TEST] I2S did not start: check I2S_BCLK, I2S_LRC and I2S_DIN in config.h"
                              : "[TEST] no filesystem. Run: pio run -e gate_controller_test -t uploadfs");
        delay(3000);
        return;
    }

    for (int volume = 1; volume <= VOLUME_MAX; volume++) {
        for (const Sound &sound : SOUNDS) {
            Serial.printf("[TEST] volume %2d/%d  %s\n", volume, VOLUME_MAX, sound.path);
            for (uint8_t i = 0; i < sound.times; i++) playFile(sound.path, volume);
            playSilence(SOUND_GAP_MS);
        }
        playSilence(LEVEL_GAP_MS);
    }

    Serial.println("[TEST] reached the highest volume, starting again at volume 1\n");
    playSilence(RESTART_GAP_MS);
}
