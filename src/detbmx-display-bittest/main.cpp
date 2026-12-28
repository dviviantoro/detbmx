#include <Arduino.h>

// Raw bit walk for the 74HC595 display board (ESP32-C3).
//
// Lights ONE hardware bit at a time on all four digits, 4 s per bit, and prints which bit it is.
// Write down which segment lights for each bit (use the standard names A-G and DP), then compare
// with HW_BIT in src/detbmx-display/main.cpp. Only needed when you build a display that is not identical
// to the one this project was written for.
//
//     aaa
//    f   b
//     ggg
//    e   c
//     ddd   (dp = the dot)

#define PIN_DATA   4
#define PIN_CLK    5
#define PIN_LATCH  6
#define NUM_DIGITS 4

void shiftByte(uint8_t v) {
  for (uint8_t i = 0; i < 8; i++) {
    digitalWrite(PIN_DATA, v & 0x80);   // MSB first
    digitalWrite(PIN_CLK, HIGH);
    digitalWrite(PIN_CLK, LOW);
    v <<= 1;
  }
}

void showAll(uint8_t v) {
  digitalWrite(PIN_LATCH, LOW);
  for (int i = 0; i < NUM_DIGITS; i++) shiftByte(v);
  digitalWrite(PIN_LATCH, HIGH);
  digitalWrite(PIN_LATCH, LOW);
}

void setup() {
  Serial.begin(115200);
  pinMode(PIN_DATA, OUTPUT);
  pinMode(PIN_CLK, OUTPUT);
  pinMode(PIN_LATCH, OUTPUT);
  showAll(0);
  delay(1000);
  Serial.println("=== bit test: one hardware bit at a time on all digits ===");
}

void loop() {
  for (int b = 0; b < 8; b++) {
    showAll(1 << b);
    Serial.printf("bit %d lit on all digits -> which segment is it?\n", b);
    delay(4000);
  }
  showAll(0);
  Serial.println("--- restart ---");
  delay(1500);
}
