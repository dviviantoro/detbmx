#pragma once
#include <Arduino.h>

// Plays WAV clips (16 kHz, mono, 16-bit PCM) from LittleFS through an I2S DAC.
// Playback runs in its own task, so none of these calls block.

enum class Clip : uint8_t { None = 0, Ready, Go, Master, Slave, Stop, Beep };   // Stop = silence, Beep = audioBeep()

// Mounts LittleFS, checks every clip, starts I2S and the playback task.
// Returns false if any of these fail.
bool audioBegin();

// Starts a clip right away. A clip that is already playing is cut off.
void audioPlay(Clip clip);

// The answer to a volume press: a short tone, higher for a higher level. Ignored while a clip is playing or waiting,
// so it never cuts a voice off.
void audioBeep(uint8_t level);

// Length of a clip, 0 if it cannot be read. Valid after audioBegin().
uint32_t audioClipMs(Clip clip);

// True from the moment audioPlay() is called until the clip has fully played out.
bool audioIsPlaying();

// 0 = mute, VOLUME_MAX = full scale. Takes effect within a few milliseconds.
void audioSetVolume(uint8_t level);
