#pragma once
// MAC address text handling, without hardware.

#include <stdint.h>
#include <stdio.h>

// Accepts "AA:BB:CC:DD:EE:FF" or "aa-bb-cc-dd-ee-ff", with spaces around it.
inline bool parseMac(const char *text, uint8_t out[6]) {
    while (*text == ' ' || *text == '\t') text++;
    uint8_t mac[6];
    for (int i = 0; i < 6; i++) {
        uint8_t value = 0;
        for (int d = 0; d < 2; d++, text++) {
            char c = *text;
            uint8_t digit;
            if (c >= '0' && c <= '9') digit = c - '0';
            else if (c >= 'a' && c <= 'f') digit = c - 'a' + 10;
            else if (c >= 'A' && c <= 'F') digit = c - 'A' + 10;
            else return false;
            value = (uint8_t)(value << 4 | digit);
        }
        mac[i] = value;
        if (i < 5) {
            if (*text != ':' && *text != '-') return false;
            text++;
        }
    }
    while (*text == ' ' || *text == '\t' || *text == '\r' || *text == '\n') text++;
    if (*text != '\0') return false;
    for (int i = 0; i < 6; i++) out[i] = mac[i];
    return true;
}

inline void formatMac(const uint8_t mac[6], char out[18]) {
    snprintf(out, 18, "%02X:%02X:%02X:%02X:%02X:%02X", mac[0], mac[1], mac[2], mac[3], mac[4], mac[5]);
}

inline bool macIsZero(const uint8_t mac[6]) {
    for (int i = 0; i < 6; i++) if (mac[i] != 0) return false;
    return true;
}
