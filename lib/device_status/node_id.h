#pragma once
#include <Arduino.h>

// A number that is different on every chip and the same on every boot, taken from
// the chip's MAC address. It lets identical firmware tell units apart.
inline uint32_t nodeId() {
    uint64_t mac = ESP.getEfuseMac();
    uint32_t id = (uint32_t)((mac * 0x9E3779B97F4A7C15ULL) >> 32);
    return id == 0 ? 1 : id;
}
