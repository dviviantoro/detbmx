// Debug program for one fault: the rings work on USB power and stop when the battery supply is switched on, while
// the serial monitor keeps working. Runs on the light indicator's ESP32-C3. No ESP-NOW.
//
// It keeps the rings moving and prints one line a second, so the moment the battery comes on shows up next to what
// the board saw then: a reset, the battery pin, and what is on the LED data line.
//
//   pio run -e light_indicator_debug -t upload
//   pio device monitor -e light_indicator_debug
//
// Each ring has its own colour (in chain order red, yellow, green, blue) and a white LED running round it.
// When the battery comes on:
//   white LED stops, colours stay   the rings have power but no longer take in data
//   rings go dark                   the rings lost their power
//   wrong colours or flicker        the data reaches them damaged
//
// Keys, typed in the serial monitor:
//   1  moving rings (the start state)
//   2  still picture: sent once, then nothing more is sent
//   3  data pin held HIGH      for a multimeter: at GPIO4, both sides of the
//   4  data pin held LOW       level converter and DIN of the first ring
//   5  HIGH 2 s, LOW 2 s
//   b  brightness 100, 30, 8
//   ?  this list
//
// The BOOT button on the board does the multimeter keys, so they work on battery alone with no computer:
// press for data pin HIGH, again for LOW, again for the moving rings. Press it only after the board has started.

#include <Adafruit_NeoPixel.h>
#include <Arduino.h>
#include <esp_system.h>

namespace {

constexpr uint8_t  PIN_LEDS = 4;
constexpr uint8_t  PIN_BATTERY = 0;
constexpr uint8_t  PIN_BOOT = 9;                         // the board's BOOT button, LOW when pressed
constexpr uint8_t  RING_COUNT = 4;
constexpr uint8_t  LEDS_PER_RING = 12;
constexpr uint16_t LED_COUNT = RING_COUNT * LEDS_PER_RING;
constexpr float    BAT_DIVIDER_RATIO = 118.0f / 18.0f;   // (100k + 18k) / 18k

// Battery pin reading, in pack volts, at which the supply counts as switched on and off again.
// This board read 5.7 V with the battery off, so both sit well above that.
constexpr float SUPPLY_ON_V = 8.0f;
constexpr float SUPPLY_OFF_V = 7.0f;

constexpr uint32_t FRAME_MS = 100;
constexpr uint32_t SAMPLE_MS = 10;
constexpr uint32_t REPORT_MS = 1000;
constexpr uint32_t TOGGLE_MS = 2000;
constexpr uint32_t RMT_HZ = 10000000;                    // 0.1 us per tick

// Only the picture buffer, colour order and brightness of this library are used. The sending is done below.
Adafruit_NeoPixel strip(LED_COUNT, PIN_LEDS, NEO_GRB + NEO_KHZ800);
rmt_data_t symbols[LED_COUNT * 24];

enum class Mode : uint8_t { Moving, Still, High, Low, Toggle };
Mode mode = Mode::Moving;

const uint8_t BRIGHTNESS[] = {100, 30, 8};
uint8_t brightnessIndex = 0;

bool     claimed = false;       // the data pin belongs to the RMT transmitter
uint32_t framesOk = 0, framesFailed = 0;
uint8_t  step = 0;              // position of the white LED
bool     toggleHigh = false;
bool     supplyOn = false;

uint32_t sumMv = 0, sampleCount = 0, minMv = UINT32_MAX, maxMv = 0;

RTC_NOINIT_ATTR uint32_t bootMagic;
RTC_NOINIT_ATTR uint32_t bootCount;   // survives a reset, not a power cut

const char *resetReason() {
    switch (esp_reset_reason()) {
        case ESP_RST_POWERON:  return "power on";
        case ESP_RST_EXT:      return "reset pin";
        case ESP_RST_SW:       return "software";
        case ESP_RST_PANIC:    return "CRASH";
        case ESP_RST_INT_WDT:
        case ESP_RST_TASK_WDT:
        case ESP_RST_WDT:      return "WATCHDOG";
        case ESP_RST_BROWNOUT: return "BROWNOUT, the supply dipped";
        case ESP_RST_USB:      return "USB";
        default:               return "other";
    }
}

// ---------------------------------------------------------------- data line
void claimPin() {
    if (claimed) return;
    claimed = rmtInit(PIN_LEDS, RMT_TX_MODE, RMT_MEM_NUM_BLOCKS_1, RMT_HZ);
    delayMicroseconds(400);     // a quiet line, so the rings start a fresh frame
}

void releasePin() {
    if (claimed) rmtDeinit(PIN_LEDS);
    claimed = false;
}

// What is on the data line while the board is not driving it. The chip's own pull resistors are weak (about 45k),
// so anything soldered to the line wins over them.
const char *probeLine() {
    releasePin();
    pinMode(PIN_LEDS, INPUT_PULLDOWN);
    delayMicroseconds(200);
    bool highWithPullDown = digitalRead(PIN_LEDS);
    pinMode(PIN_LEDS, INPUT_PULLUP);
    delayMicroseconds(200);
    bool highWithPullUp = digitalRead(PIN_LEDS);
    pinMode(PIN_LEDS, INPUT);

    if (highWithPullDown && highWithPullUp) return "pulled HIGH";
    if (!highWithPullDown && highWithPullUp) return "free";
    if (!highWithPullDown && !highWithPullUp) return "pulled LOW";
    return "unsteady";
}

void sendFrame() {
    claimPin();
    const uint8_t *bytes = strip.getPixels();
    size_t n = 0;
    for (uint16_t i = 0; i < LED_COUNT * 3; i++) {
        for (int bit = 7; bit >= 0; bit--, n++) {
            bool one = bytes[i] & (1 << bit);
            symbols[n].level0 = 1;
            symbols[n].duration0 = one ? 8 : 4;
            symbols[n].level1 = 0;
            symbols[n].duration1 = one ? 4 : 8;
        }
    }
    if (claimed && rmtWrite(PIN_LEDS, symbols, n, 50)) framesOk++;
    else framesFailed++;
}

void draw() {
    static const uint32_t COLOURS[RING_COUNT] = {0xFF0000, 0xFFB000, 0x00FF00, 0x0000FF};
    for (uint8_t r = 0; r < RING_COUNT; r++) {
        strip.fill(COLOURS[r], (uint16_t)r * LEDS_PER_RING, LEDS_PER_RING);
        strip.setPixelColor((uint16_t)r * LEDS_PER_RING + step, 0xFFFFFF);
    }
}

// ---------------------------------------------------------------- modes
void holdPin(bool high) {
    releasePin();
    pinMode(PIN_LEDS, OUTPUT);
    digitalWrite(PIN_LEDS, high ? HIGH : LOW);
}

void setMode(Mode m) {
    mode = m;
    switch (m) {
        case Mode::Moving: Serial.println("[MODE] 1: moving rings"); break;
        case Mode::Still:
            draw();
            sendFrame();
            Serial.println("[MODE] 2: still picture, sent once. Nothing more is sent: switch the battery on and watch");
            break;
        case Mode::High:
            holdPin(true);
            Serial.println("[MODE] 3: data pin HIGH. Measure GPIO4, converter LV and HV, DIN of the first ring");
            break;
        case Mode::Low:
            holdPin(false);
            Serial.println("[MODE] 4: data pin LOW. Measure the same points");
            break;
        case Mode::Toggle:
            toggleHigh = false;
            holdPin(false);
            Serial.println("[MODE] 5: data pin changes between HIGH and LOW every 2 s");
            break;
    }
}

void help() {
    Serial.println("[KEYS] 1 moving  2 still  3 pin HIGH  4 pin LOW  5 HIGH/LOW every 2 s  b brightness  ? list");
}

void readKeys() {
    while (Serial.available() > 0) {
        switch ((char)Serial.read()) {
            case '1': setMode(Mode::Moving); break;
            case '2': setMode(Mode::Still); break;
            case '3': setMode(Mode::High); break;
            case '4': setMode(Mode::Low); break;
            case '5': setMode(Mode::Toggle); break;
            case 'b':
                brightnessIndex = (brightnessIndex + 1) % (sizeof(BRIGHTNESS) / sizeof(BRIGHTNESS[0]));
                strip.setBrightness(BRIGHTNESS[brightnessIndex]);
                Serial.printf("[MODE] brightness %u\n", BRIGHTNESS[brightnessIndex]);
                if (mode == Mode::Still) setMode(Mode::Still);
                break;
            case '?': help(); break;
            default: break;
        }
    }
}

void readButton(uint32_t now) {
    static bool wasDown = false;
    static uint32_t changedAt = 0;
    bool down = digitalRead(PIN_BOOT) == LOW;
    if (down == wasDown || now - changedAt < 50) return;   // 50 ms against contact bounce
    wasDown = down;
    changedAt = now;
    if (!down) return;
    if (mode == Mode::High) setMode(Mode::Low);
    else if (mode == Mode::Low) setMode(Mode::Moving);
    else setMode(Mode::High);
}

// ---------------------------------------------------------------- battery pin and report
void sampleBattery(uint32_t now) {
    uint32_t mv = analogReadMilliVolts(PIN_BATTERY);
    sumMv += mv;
    sampleCount++;
    if (mv < minMv) minMv = mv;
    if (mv > maxMv) maxMv = mv;

    float volts = mv / 1000.0f * BAT_DIVIDER_RATIO;
    if (!supplyOn && volts >= SUPPLY_ON_V) {
        supplyOn = true;
        Serial.printf("\n*** %.2f s: BATTERY SUPPLY ON (%.2f V). What do the rings do? ***\n\n", now / 1000.0f, volts);
    } else if (supplyOn && volts < SUPPLY_OFF_V) {
        supplyOn = false;
        Serial.printf("\n*** %.2f s: BATTERY SUPPLY OFF (%.2f V) ***\n\n", now / 1000.0f, volts);
    }
}

void report(uint32_t now) {
    if (sampleCount == 0) return;
    uint32_t mv = sumMv / sampleCount;
    const char *line = mode == Mode::Moving ? probeLine() : "not checked in this mode";
    Serial.printf("%4lus boot %lu (%s) | GPIO0 %lu mV (%lu-%lu) = %.2f V, battery %s | data line %s | frames %lu, failed %lu\n",
                  (unsigned long)(now / 1000), (unsigned long)bootCount, resetReason(), (unsigned long)mv,
                  (unsigned long)minMv, (unsigned long)maxMv, mv / 1000.0f * BAT_DIVIDER_RATIO, supplyOn ? "ON" : "off",
                  line, (unsigned long)framesOk, (unsigned long)framesFailed);
    sumMv = sampleCount = maxMv = 0;
    minMv = UINT32_MAX;
}

}  // namespace

void setup() {
    if (bootMagic != 0x1EDB0071) {
        bootMagic = 0x1EDB0071;
        bootCount = 0;
    }
    bootCount++;

    Serial.begin(115200);
#if ARDUINO_USB_CDC_ON_BOOT
    Serial.setTxTimeoutMs(0);   // never let logging stall the program when no PC is reading
#endif
    strip.setBrightness(BRIGHTNESS[brightnessIndex]);
    pinMode(PIN_BOOT, INPUT_PULLUP);
    delay(1500);                // give the USB serial monitor time to connect
    Serial.printf("\n[DEBUG] light indicator debug. Reset reason: %s. LEDs on GPIO%u, battery on GPIO%u\n", resetReason(),
                  PIN_LEDS, PIN_BATTERY);
    help();
}

void loop() {
    static uint32_t lastFrame = 0, lastSample = 0, lastReport = 0, lastToggle = 0;
    uint32_t now = millis();

    readKeys();
    readButton(now);

    if (now - lastSample >= SAMPLE_MS) {
        lastSample = now;
        sampleBattery(now);
    }
    if (now - lastReport >= REPORT_MS) {
        lastReport = now;
        report(now);            // releases the data pin for a moment; the next frame takes it back
    }
    if (mode == Mode::Moving && now - lastFrame >= FRAME_MS) {
        lastFrame = now;
        step = (step + 1) % LEDS_PER_RING;
        draw();
        sendFrame();
    }
    if (mode == Mode::Toggle && now - lastToggle >= TOGGLE_MS) {
        lastToggle = now;
        toggleHigh = !toggleHigh;
        holdPin(toggleHigh);
        Serial.printf("[PIN] %s\n", toggleHigh ? "HIGH" : "LOW");
    }
}
