#pragma once
// WAV header reader, shared by the gate controller and its audio test.
#include <FS.h>
#include <stdint.h>
#include <string.h>

namespace wav {

inline uint32_t le32(const uint8_t *p) { return p[0] | (p[1] << 8) | (p[2] << 16) | ((uint32_t)p[3] << 24); }
inline uint16_t le16(const uint8_t *p) { return p[0] | (p[1] << 8); }

// Leaves `f` at the first PCM byte and returns the length of the PCM data, or 0 if
// the file is not a mono 16-bit PCM WAV at `sampleRate`.
inline uint32_t openData(fs::File &f, uint32_t sampleRate) {
    uint8_t riff[12];
    if (f.read(riff, 12) != 12 || memcmp(riff, "RIFF", 4) != 0 || memcmp(riff + 8, "WAVE", 4) != 0) {
        return 0;
    }

    bool formatOk = false;
    uint8_t head[8];
    while (f.read(head, 8) == 8) {
        uint32_t size = le32(head + 4);

        if (memcmp(head, "fmt ", 4) == 0) {
            uint8_t fmt[16];
            if (size < 16 || f.read(fmt, 16) != 16) return 0;
            formatOk = le16(fmt) == 1 && le16(fmt + 2) == 1 &&
                       le32(fmt + 4) == sampleRate && le16(fmt + 14) == 16;
            if (!formatOk) return 0;
            f.seek(f.position() + (size - 16) + (size & 1));
        } else if (memcmp(head, "data", 4) == 0) {
            if (!formatOk) return 0;
            uint32_t left = f.size() - f.position();
            return size < left ? size : left;
        } else {
            f.seek(f.position() + size + (size & 1));   // LIST and other chunks
        }
    }
    return 0;
}

}  // namespace wav
