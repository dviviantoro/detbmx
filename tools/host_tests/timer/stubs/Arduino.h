#pragma once
// Just enough of the Arduino API to run the timer set's two programs on a computer (tools/host_tests/timer).
#include <math.h>
#include <stdarg.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <string>

#define HIGH 1
#define LOW 0
#define OUTPUT 1
#define INPUT_PULLUP 2
#define INPUT_PULLDOWN 3
#define ARDUINO_USB_CDC_ON_BOOT 1

uint32_t millis();                          // the running board's own clock
void delay(uint32_t ms);
inline void pinMode(int, int) {}
void digitalWrite(int pin, int level);          // a test can look at what each board drives
int digitalRead(int pin);                       // the display's button: a test can press it
uint32_t analogReadMilliVolts(int pin);      // the battery divider: a test can set it, per board

struct HostSerial {
  void begin(unsigned long) {}
  void setTxTimeoutMs(int ms);                // how long a write may wait for a computer to read
  size_t setTxBufferSize(size_t bytes);
  void flush() {}
  void printf(const char *format, ...) __attribute__((format(printf, 2, 3)));
  void print(const char *text) { printf("%s", text); }
  void println(const char *text) { printf("%s\n", text); }
  void println(const std::string &text) { printf("%s\n", text.c_str()); }
  int available();                             // what a test "typed" to the running board
  int read();
};
extern HostSerial Serial;

struct HostEsp { void restart() {} };
extern HostEsp ESP;
