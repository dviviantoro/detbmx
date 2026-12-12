// Bench test of the display unit on an ESP32-C3: the 4-digit 7-segment display, its button and the battery reading.
// No ESP-NOW, no checkpoints needed. Flash it and watch the digits and the serial monitor (115200 baud).
//
// Wiring (as the real display unit, except that the battery is on GPIO1 here):
//   74HC595 driver board  DATA -> GPIO4, CLK -> GPIO5, LATCH -> GPIO6, GND common with the ESP32
//   button                GPIO3 to GND (internal pull-up)
//   battery (3S, 12.6 V)  battery + --- 100k ---+--- 18k --- GND, 100 nF across the 18k, the middle point to GPIO1
//                         (1.92 V at 12.6 V; never 100k + 100k with this pack)
//
// The patterns run one after another. The button skips to the next one. In the serial monitor, type 1 to 5 to
// repeat one of them and a to run all of them again.
//   1  all       every segment and every dot on: dead segments, weak digits, the power supply
//   2  digits    0 to 9 on all four digits
//   3  segments  one segment at a time (A to G, then the dot) on all digits, to check the wiring order
//   4  places    1, 2, 3, 4 one place at a time from the left, then "1234"
//   5  battery   the pack voltage ("10.6U") and the percent the way the real display shows it ("b0:04")
//
// The driver settings and the segment mapping below are the ones of src/display/main.cpp (measured on the real
// display): digit 3 is mounted upside down, so its dot sits at the top and makes the colon with digit 2's dot.
#include <Arduino.h>
#include <battery.h>   // include/battery.h, shared with the real display and the checkpoints

constexpr uint8_t PIN_DATA = 4;
constexpr uint8_t PIN_CLK = 5;
constexpr uint8_t PIN_LATCH = 6;
constexpr uint8_t PIN_BUTTON = 3;
constexpr uint8_t PIN_BATTERY = 1;                      // ADC1; the real display firmware uses GPIO0
constexpr float    BATTERY_DIVIDER_RATIO = 6.5556f;     // (100k + 18k) / 18k; if the voltage differs from a multimeter, change it here
constexpr uint16_t BATTERY_PRESENT_MV = 5000;           // below this there is no battery (USB only or no divider)
constexpr uint32_t BATTERY_READ_MS = 500;
constexpr uint32_t BATTERY_LOG_MS = 5000;
constexpr uint32_t DEBOUNCE_MS = 30;

// ---------------------------------------------------------------- display driver (as src/display/main.cpp)
constexpr uint8_t NUM_DIGITS = 4;
constexpr bool    SEG_ACTIVE_HIGH = true;
constexpr bool    MSB_FIRST = true;
constexpr bool    REVERSE_DIGITS = true;                // digit 1 is leftmost
constexpr uint8_t ROTATED_DIGITS_MASK = 0x04;           // digit 3 (index 2) is mounted upside down

// Logical segment bits: a=0 b=1 c=2 d=3 e=4 f=5 g=6 dp=7
const uint8_t FONT[10] = {0x3F, 0x06, 0x5B, 0x4F, 0x66, 0x6D, 0x7D, 0x07, 0x7F, 0x6F};
const uint8_t SEG_DP = 0x80;
const uint8_t SEG_B = 0x7C;       // lowercase b
const uint8_t SEG_F = 0x71;
const uint8_t SEG_U = 0x3E;
const uint8_t SEG_MINUS = 0x40;
// Hardware bit for each logical segment (a b c d e f g dp):
const uint8_t HW_BIT[8] = {6, 7, 0, 1, 2, 4, 3, 5};

uint8_t frame[NUM_DIGITS];        // logical segments, frame[0] = leftmost digit

uint8_t rotate180(uint8_t v) {    // a<->d, b<->e, c<->f; g and dp stay
    return (v & 0xC0) | ((v & 0x07) << 3) | ((v >> 3) & 0x07);
}

uint8_t toHardware(int idx, uint8_t v) {
    if (ROTATED_DIGITS_MASK & (1 << idx)) v = rotate180(v);
    uint8_t out = 0;
    for (uint8_t s = 0; s < 8; s++)
        if (v & (1 << s)) out |= 1 << HW_BIT[s];
    return out;
}

void shiftByte(uint8_t v) {
    if (!SEG_ACTIVE_HIGH) v = ~v;
    for (uint8_t i = 0; i < 8; i++) {
        digitalWrite(PIN_DATA, MSB_FIRST ? (v & 0x80) : (v & 0x01));
        digitalWrite(PIN_CLK, HIGH);
        digitalWrite(PIN_CLK, LOW);
        if (MSB_FIRST) v <<= 1; else v >>= 1;
    }
}

void refresh() {
    digitalWrite(PIN_LATCH, LOW);
    for (int i = 0; i < NUM_DIGITS; i++) {
        int idx = REVERSE_DIGITS ? i : (NUM_DIGITS - 1 - i);
        shiftByte(toHardware(idx, frame[idx]));
    }
    digitalWrite(PIN_LATCH, HIGH);
    digitalWrite(PIN_LATCH, LOW);
}

void show(uint8_t d1, uint8_t d2, uint8_t d3, uint8_t d4) {
    frame[0] = d1;
    frame[1] = d2;
    frame[2] = d3;
    frame[3] = d4;
    refresh();
}

// ---------------------------------------------------------------- battery
uint16_t batteryMv = 0;
uint32_t lastBatteryReadMs = 0, lastBatteryLogMs = 0;

bool batteryPresent() { return batteryMv >= BATTERY_PRESENT_MV; }

void logBattery() {
    unsigned pinMv = (unsigned)(batteryMv / BATTERY_DIVIDER_RATIO);
    if (!batteryPresent()) {
        Serial.printf("[BATTERY] no reading: GPIO%u sees %u mV (USB only, or the divider is not connected)\n", PIN_BATTERY, pinMv);
    } else {
        Serial.printf("[BATTERY] %.2f V, %u %% (GPIO%u sees %u mV)\n", batteryMv / 1000.0f, batteryPercentFromMv(batteryMv),
                      PIN_BATTERY, pinMv);
    }
}

void updateBattery(uint32_t now) {
    if (now - lastBatteryReadMs >= BATTERY_READ_MS) {
        lastBatteryReadMs = now;
        batteryMv = readBatteryMv(PIN_BATTERY, BATTERY_DIVIDER_RATIO);
    }
    if (now - lastBatteryLogMs >= BATTERY_LOG_MS) {
        lastBatteryLogMs = now;
        logBattery();
    }
}

// The voltage with one decimal and a U: "12.6U", " 9.8U". "----" without a battery.
void showVolts() {
    if (!batteryPresent()) {
        show(SEG_MINUS, SEG_MINUS, SEG_MINUS, SEG_MINUS);
        return;
    }
    unsigned tenths = (batteryMv + 50) / 100;
    show(tenths >= 100 ? FONT[tenths / 100 % 10] : 0, FONT[tenths / 10 % 10] | SEG_DP, FONT[tenths % 10], SEG_U);
}

// The battery screen of the real display: "b0:85", "FU" for 100 %.
void showPercent() {
    if (!batteryPresent()) {
        show(SEG_B, FONT[0] | SEG_DP, SEG_MINUS | SEG_DP, SEG_MINUS);
        return;
    }
    uint8_t pct = batteryPercentFromMv(batteryMv);
    if (pct >= 100) show(SEG_B, FONT[0] | SEG_DP, SEG_F | SEG_DP, SEG_U);
    else show(SEG_B, FONT[0] | SEG_DP, FONT[pct / 10] | SEG_DP, FONT[pct % 10]);
}

// ---------------------------------------------------------------- button
bool     buttonStable = false;    // true = pressed
bool     buttonRaw = false;
uint32_t buttonChangedMs = 0;
bool     skipRequested = false;

void updateButton(uint32_t now) {
    bool raw = digitalRead(PIN_BUTTON) == LOW;
    if (raw != buttonRaw) {
        buttonRaw = raw;
        buttonChangedMs = now;
    }
    if (raw != buttonStable && now - buttonChangedMs >= DEBOUNCE_MS) {
        buttonStable = raw;
        Serial.printf("[BUTTON] %s\n", raw ? "pressed" : "released");
        if (raw) skipRequested = true;
    }
}

// ---------------------------------------------------------------- patterns
// Waits while the battery and the button are watched. False = stop the pattern (button or something typed).
bool wait(uint32_t ms) {
    uint32_t start = millis();
    while (millis() - start < ms) {
        uint32_t now = millis();
        updateBattery(now);
        updateButton(now);
        if (skipRequested || Serial.available() > 0) return false;
        delay(5);
    }
    return true;
}

bool patternAll() {
    Serial.println("[ALL] every segment and dot on");
    const uint8_t all = 0xFF;
    show(all, all, all, all);
    return wait(3000);
}

bool patternDigits() {
    Serial.println("[DIGITS] 0 to 9 on all digits");
    for (uint8_t n = 0; n < 10; n++) {
        show(FONT[n], FONT[n], FONT[n], FONT[n]);
        if (!wait(600)) return false;
    }
    return true;
}

bool patternSegments() {
    static const char *NAMES[8] = {"A (top)", "B (top right)", "C (bottom right)", "D (bottom)", "E (bottom left)",
                                   "F (top left)", "G (middle)", "DP (dot)"};
    Serial.println("[SEGMENTS] one segment at a time on all digits (digit 3 is upside down, so its dot is at the top)");
    for (uint8_t s = 0; s < 8; s++) {
        uint8_t v = 1 << s;
        show(v, v, v, v);
        Serial.printf("[SEGMENTS] %s\n", NAMES[s]);
        if (!wait(900)) return false;
    }
    return true;
}

bool patternPlaces() {
    Serial.println("[PLACES] 1, 2, 3, 4 one place at a time from the left, then 1234");
    for (uint8_t p = 0; p < NUM_DIGITS; p++) {
        memset(frame, 0, sizeof(frame));
        frame[p] = FONT[p + 1];
        refresh();
        if (!wait(900)) return false;
    }
    show(FONT[1], FONT[2], FONT[3], FONT[4]);
    return wait(2000);
}

bool patternBattery() {
    Serial.println("[BATTERY] on the display: the voltage, then the percent");
    for (uint8_t i = 0; i < 2; i++) {
        batteryMv = readBatteryMv(PIN_BATTERY, BATTERY_DIVIDER_RATIO);
        showVolts();
        logBattery();
        if (!wait(2000)) return false;
        showPercent();
        if (!wait(2000)) return false;
    }
    return true;
}

constexpr uint8_t PATTERN_COUNT = 5;
bool (*const PATTERNS[PATTERN_COUNT])() = {patternAll, patternDigits, patternSegments, patternPlaces, patternBattery};

uint8_t current = 0;       // index into PATTERNS
bool    repeating = false; // true = stay on the current pattern

void setup() {
    pinMode(PIN_DATA, OUTPUT);
    pinMode(PIN_CLK, OUTPUT);
    pinMode(PIN_LATCH, OUTPUT);
    pinMode(PIN_BUTTON, INPUT_PULLUP);
    show(0, 0, 0, 0);      // the driver powers up with random segments
    Serial.begin(115200);
#if ARDUINO_USB_CDC_ON_BOOT
    Serial.setTxTimeoutMs(0);   // never let logging stall the patterns when no PC is reading
#endif
    delay(1500);           // give the USB serial monitor time to connect
    Serial.printf("\n[TEST] display test: DATA GPIO%u, CLK GPIO%u, LATCH GPIO%u, button GPIO%u, battery GPIO%u (ratio %.3f)\n",
                  PIN_DATA, PIN_CLK, PIN_LATCH, PIN_BUTTON, PIN_BATTERY, BATTERY_DIVIDER_RATIO);
    batteryMv = readBatteryMv(PIN_BATTERY, BATTERY_DIVIDER_RATIO);
    logBattery();
    lastBatteryReadMs = lastBatteryLogMs = millis();
    Serial.println("[TEST] Button = next pattern. Type 1 all, 2 digits, 3 segments, 4 places, 5 battery, a to run all.");
}

void loop() {
    while (Serial.available() > 0) {
        char c = (char)Serial.read();
        if (c >= '1' && c <= '0' + PATTERN_COUNT) {
            current = (uint8_t)(c - '1');
            repeating = true;
            Serial.printf("[TEST] repeating pattern %c\n", c);
        } else if (c == 'a') {
            current = 0;
            repeating = false;
            Serial.println("[TEST] all patterns");
        }
    }
    if (skipRequested) {
        skipRequested = false;
        current = (current + 1) % PATTERN_COUNT;
    }
    if (PATTERNS[current]() && !repeating) current = (current + 1) % PATTERN_COUNT;
}
