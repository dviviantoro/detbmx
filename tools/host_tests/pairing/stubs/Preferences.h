#pragma once
// The board's saved settings: they survive a restart.
#include <stddef.h>

struct Preferences {
    bool begin(const char *space, bool readOnly);
    size_t getBytes(const char *key, void *out, size_t length);
    size_t putBytes(const char *key, const void *data, size_t length);
};
