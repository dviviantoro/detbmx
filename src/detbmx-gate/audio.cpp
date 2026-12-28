#include "audio.h"
#include "config.h"
#include <ESP_I2S.h>
#include <LittleFS.h>
#include <wav_file.h>

namespace {

constexpr uint32_t SAMPLE_RATE   = 16000;
constexpr size_t   CHUNK_SAMPLES = 256;       // mono samples read from flash per pass
constexpr size_t   FLUSH_FRAMES  = 6 * 240;   // size of the I2S DMA ring (ESP_I2S default)
constexpr size_t   BEEP_SAMPLES  = SAMPLE_RATE * 150 / 1000;
constexpr size_t   FADE_SAMPLES  = SAMPLE_RATE / 200;   // 5 ms in and out, so the beep does not click
constexpr int      SINE_BITS     = 10;                  // the beep's wave: one cycle of a sine in 2^10 steps
constexpr float    BEEP_PEAK     = 20000.0f;

int16_t      sine[1 << SINE_BITS];    // filled once, in audioBegin()

I2SClass     i2s;
TaskHandle_t audioTaskHandle = nullptr;
portMUX_TYPE lock = portMUX_INITIALIZER_UNLOCKED;

Clip          pending = Clip::None;   // requested, not started yet
Clip          playing = Clip::None;   // what the task is playing
uint32_t      beepHz  = 0;
bool          active  = false;        // task is playing a clip
volatile int  gainQ8  = 0;            // volume as a Q8 multiplier

const char *clipPath(Clip clip) {
    switch (clip) {
        case Clip::Ready:  return "/ready.wav";
        case Clip::Go:     return "/go.wav";
        case Clip::Master: return "/master.wav";
        case Clip::Slave:  return "/slave.wav";
        default:           return nullptr;
    }
}

bool clipUsable(Clip clip) {
    File f = LittleFS.open(clipPath(clip), "r");
    if (!f || wav::openData(f, SAMPLE_RATE) == 0) {
        Serial.printf("[AUDIO] %s is missing or not 16 kHz mono 16-bit WAV\n", clipPath(clip));
        return false;
    }
    return true;
}

bool preempted() {
    portENTER_CRITICAL(&lock);
    bool p = pending != Clip::None;
    portEXIT_CRITICAL(&lock);
    return p;
}

// Silence through the DMA ring, so the tail of what was playing is really out of the speaker.
void flushSilence() {
    static int16_t silence[CHUNK_SAMPLES * 2] = {0};
    for (size_t sent = 0; sent < FLUSH_FRAMES; sent += CHUNK_SAMPLES) {
        i2s.write((const uint8_t *)silence, sizeof(silence));
    }
}

// Whole numbers only: the chip has no floating-point unit, and working out a sine for every sample while playing
// could not keep up with the sound.
void playBeep() {
    int16_t stereo[CHUNK_SAMPLES * 2];
    int32_t g = gainQ8;
    uint32_t phase = 0;                                              // a full turn is 2^32
    const uint32_t step = (uint32_t)(((uint64_t)beepHz << 32) / SAMPLE_RATE);
    for (size_t at = 0; at < BEEP_SAMPLES && !preempted(); at += CHUNK_SAMPLES) {
        size_t n = BEEP_SAMPLES - at < CHUNK_SAMPLES ? BEEP_SAMPLES - at : CHUNK_SAMPLES;
        for (size_t i = 0; i < n; i++, phase += step) {
            size_t pos = at + i;
            size_t edge = pos < BEEP_SAMPLES - pos ? pos : BEEP_SAMPLES - pos;
            int32_t wave = sine[phase >> (32 - SINE_BITS)];
            if (edge < FADE_SAMPLES) wave = wave * (int32_t)edge / (int32_t)FADE_SAMPLES;
            int16_t s = (int16_t)((wave * g) >> 8);
            stereo[2 * i] = stereo[2 * i + 1] = s;
        }
        i2s.write((const uint8_t *)stereo, n * 4);
    }
    flushSilence();
}

void playClip(Clip clip) {
    if (clip == Clip::Stop) {
        flushSilence();
        return;
    }
    if (clip == Clip::Beep) {
        playBeep();
        return;
    }
    const char *path = clipPath(clip);
    File f = LittleFS.open(path, "r");
    if (!f) {
        Serial.printf("[AUDIO] missing %s (run: pio run -t uploadfs)\n", path);
        return;
    }
    uint32_t remaining = wav::openData(f, SAMPLE_RATE);
    if (remaining == 0) {
        Serial.printf("[AUDIO] %s is not 16 kHz mono 16-bit WAV (run tools/convert_audio.sh)\n", path);
        return;
    }

    int16_t mono[CHUNK_SAMPLES];
    int16_t stereo[CHUNK_SAMPLES * 2];

    while (remaining >= 2) {
        if (preempted()) return;   // a new clip was requested; drop this one

        size_t want = remaining < sizeof(mono) ? remaining : sizeof(mono);
        size_t got = f.read((uint8_t *)mono, want & ~(size_t)1);
        if (got < 2) break;

        size_t samples = got / 2;
        int32_t g = gainQ8;
        for (size_t i = 0; i < samples; i++) {
            int16_t s = (int16_t)((mono[i] * g) >> 8);
            stereo[2 * i]     = s;   // the DAC takes stereo frames,
            stereo[2 * i + 1] = s;   // so send the mono sample on both channels
        }
        i2s.write((const uint8_t *)stereo, samples * 4);
        remaining -= got;
    }

    flushSilence();   // before audioIsPlaying() turns false
}

void audioTask(void *) {
    for (;;) {
        ulTaskNotifyTake(pdTRUE, portMAX_DELAY);

        // Take the request and mark the task busy in one step, so audioIsPlaying()
        // never sees a gap between "requested" and "playing".
        while (true) {
            portENTER_CRITICAL(&lock);
            Clip clip = pending;
            pending = Clip::None;
            playing = clip;
            active = clip != Clip::None;
            portEXIT_CRITICAL(&lock);

            if (clip == Clip::None) break;
            playClip(clip);
        }
    }
}

}  // namespace

bool audioBegin() {
    if (!LittleFS.begin(false)) {
        Serial.println("[AUDIO] LittleFS mount failed (run: pio run -t uploadfs)");
        return false;
    }

    bool ready = clipUsable(Clip::Ready);
    bool go = clipUsable(Clip::Go);
    bool master = clipUsable(Clip::Master);
    bool slave = clipUsable(Clip::Slave);
    if (!ready || !go || !master || !slave) {
        Serial.println("[AUDIO] run tools/convert_audio.sh, then upload the filesystem");
        return false;
    }

    i2s.setPins(I2S_BCLK, I2S_LRC, I2S_DIN);
    if (!i2s.begin(I2S_MODE_STD, SAMPLE_RATE, I2S_DATA_BIT_WIDTH_16BIT, I2S_SLOT_MODE_STEREO)) {
        Serial.println("[AUDIO] I2S start failed");
        return false;
    }

    for (int i = 0; i < (1 << SINE_BITS); i++) sine[i] = (int16_t)(BEEP_PEAK * sinf(2.0f * (float)M_PI * i / (1 << SINE_BITS)));

    if (xTaskCreate(audioTask, "audio", 6144, nullptr, 5, &audioTaskHandle) != pdPASS) {
        audioTaskHandle = nullptr;
        Serial.println("[AUDIO] could not start playback task");
        return false;
    }
    Serial.println("[AUDIO] ready");
    return true;
}

void audioPlay(Clip clip) {
    if (audioTaskHandle == nullptr || clip == Clip::None) return;
    portENTER_CRITICAL(&lock);
    pending = clip;
    portEXIT_CRITICAL(&lock);
    xTaskNotifyGive(audioTaskHandle);
}

void audioBeep(uint8_t level) {
    if (audioTaskHandle == nullptr) return;
    portENTER_CRITICAL(&lock);
    bool voice = (active && playing != Clip::Beep) || (pending != Clip::None && pending != Clip::Beep);
    if (!voice) {
        beepHz = 300 + 100 * level;        // 400 Hz at volume 1 up to 1300 Hz at volume 10, as in the bench test
        pending = Clip::Beep;
    }
    portEXIT_CRITICAL(&lock);
    if (!voice) xTaskNotifyGive(audioTaskHandle);
}

uint32_t audioClipMs(Clip clip) {
    const char *path = clipPath(clip);
    if (path == nullptr) return 0;
    File f = LittleFS.open(path, "r");
    return f ? wav::openData(f, SAMPLE_RATE) / 2 * 1000 / SAMPLE_RATE : 0;
}

bool audioIsPlaying() {
    portENTER_CRITICAL(&lock);
    bool busy = active || pending != Clip::None;
    portEXIT_CRITICAL(&lock);
    return busy;
}

void audioSetVolume(uint8_t level) {
    if (level > VOLUME_MAX) level = VOLUME_MAX;
    // Squared curve: the ear hears level steps as even, and VOLUME_MAX is full scale.
    gainQ8 = (level * level * 256) / (VOLUME_MAX * VOLUME_MAX);
}
