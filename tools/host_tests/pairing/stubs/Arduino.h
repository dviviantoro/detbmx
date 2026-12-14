#pragma once
// Just enough of Arduino for lib/device_status/peer_pairing.cpp: a serial port that is two strings.
#include <stdarg.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>
#include <string>

struct FakeSerial {
    std::string in, out;
    int available() { return (int)in.size(); }
    int read() {
        if (in.empty()) return -1;
        unsigned char c = in[0];
        in.erase(0, 1);
        return c;
    }
    void println(const char *text) { out += text; out += '\n'; }
    void printf(const char *format, ...) {
        char line[200];
        va_list args;
        va_start(args, format);
        vsnprintf(line, sizeof(line), format, args);
        va_end(args);
        out += line;
    }
};
extern FakeSerial Serial;
