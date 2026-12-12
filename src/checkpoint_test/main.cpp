// Bench test of one checkpoint on an ESP32-C3: the VL53L0X distance sensor and the battery reading.
// No ESP-NOW, no timer needed. Open the serial monitor (115200 baud) and read:
//
//   [DIST]    the distance: the average of the last 250 ms with the smallest and largest reading, so you see
//             how much it wobbles. "nothing in range" when the target is too far or too dark.
//   [BATTERY] the voltage and percent of the 3S lithium-ion pack (12.6 V full) every 2 s, with the millivolts
//             the ADC pin sees.
//
// Wiring (3.3 V logic):
//   VL53L0X  VIN -> 3V3, GND -> GND, SDA -> GPIO8, SCL -> GPIO9
//   battery + --- 100k ---+--- 18k --- GND      100 nF across the 18k, the middle point to GPIO0 (1.92 V at 12.6 V),
//                                              the same divider as the gate controller. Never 100k + 100k here:
//                                              that puts 6.3 V on the pin.
//
// The sensor is set up exactly like src/checkpoint/main.cpp (long-range profile, 33 ms per reading), so the
// numbers are the ones the real checkpoint would see. Point it at a light, flat target 1.5 to 2 m away: that is
// the idle distance the display wants. If the sensor does not answer, the test scans the I2C bus once, retries
// every 2 s and keeps logging the battery.
#include <Arduino.h>
#include <Wire.h>
#include <VL53L0X.h>
#include <battery.h>   // include/battery.h: the ADC reading and the discharge curve of one lithium-ion cell

constexpr uint8_t  PIN_SDA = 8;
constexpr uint8_t  PIN_SCL = 9;
constexpr uint8_t  PIN_BATTERY = 0;           // ADC1
constexpr float    BATTERY_DIVIDER_RATIO = 6.5556f; // (100k + 18k) / 18k; if the voltage differs from a multimeter, change it here
constexpr uint8_t  BATTERY_CELLS = 3;               // 3S pack: the percent is read from the voltage of one cell
constexpr uint16_t BATTERY_PRESENT_MV = 5000;       // below this there is no battery (USB only or no divider)

constexpr bool     LONG_RANGE_MODE = true;    // as src/checkpoint/main.cpp
constexpr uint32_t TIMING_BUDGET_US = 33000;
constexpr uint16_t NOTHING_IN_RANGE_MM = 8000;     // the sensor answers about 8190 when it sees nothing
constexpr uint32_t SENSOR_FAULT_MS = 1500;    // no valid reading for this long = sensor lost
constexpr uint32_t SENSOR_RETRY_MS = 2000;
constexpr uint32_t DISTANCE_LOG_MS = 250;
constexpr uint32_t BATTERY_LOG_MS = 2000;

VL53L0X sensor;
bool     sensorOk = false;
bool     scanned = false;           // the I2C scan runs once per loss, not at every retry
uint32_t lastGoodMs = 0, lastRetryMs = 0, lastDistanceLogMs = 0, lastBatteryLogMs = 0;

// What the sensor said since the last [DIST] line.
struct Window {
    uint32_t sum = 0;
    uint16_t count = 0, minMm = 0xFFFF, maxMm = 0, nothing = 0, invalid = 0;
    void clear() { *this = Window(); }
    void add(uint16_t mm, bool valid) {
        if (!valid) { invalid++; return; }
        if (mm >= NOTHING_IN_RANGE_MM) { nothing++; return; }
        sum += mm;
        count++;
        if (mm < minMm) minMm = mm;
        if (mm > maxMm) maxMm = mm;
    }
};
Window window;

// Lists the devices on the I2C bus, to tell a wrong address from a wrong wire.
void scanI2c() {
    Serial.print("[I2C] devices found:");
    uint8_t found = 0;
    for (uint8_t address = 1; address < 127; address++) {
        Wire.beginTransmission(address);
        if (Wire.endTransmission() == 0) {
            Serial.printf(" 0x%02X", address);
            found++;
        }
    }
    if (found == 0) Serial.printf(" none. Check SDA on GPIO%u, SCL on GPIO%u, 3.3 V and GND of the sensor", PIN_SDA, PIN_SCL);
    else Serial.print(" (the VL53L0X is at 0x29)");
    Serial.println();
}

bool startSensor() {
    sensor.setTimeout(100);
    if (!sensor.init()) return false;
    if (LONG_RANGE_MODE) {
        sensor.setSignalRateLimit(0.1);   // accept weaker reflections
        sensor.setVcselPulsePeriod(VL53L0X::VcselPeriodPreRange, 18);
        sensor.setVcselPulsePeriod(VL53L0X::VcselPeriodFinalRange, 14);
    }
    sensor.setMeasurementTimingBudget(TIMING_BUDGET_US);
    sensor.startContinuous();
    return true;
}

void reportDistance() {
    if (window.count > 0) {
        Serial.printf("[DIST] %4u mm   (smallest %u, largest %u, %u readings", (unsigned)(window.sum / window.count),
                      window.minMm, window.maxMm, window.count);
        if (window.nothing > 0) Serial.printf(", %u with nothing in range", window.nothing);
        Serial.println(")");
    } else if (window.nothing > 0) {
        Serial.printf("[DIST] nothing in range (%u readings): the target is too far, too dark or not facing the sensor\n",
                      window.nothing);
    } else {
        Serial.printf("[DIST] no valid reading (%u timeouts)\n", window.invalid);
    }
    window.clear();
}

void reportBattery() {
    uint16_t mv = readBatteryMv(PIN_BATTERY, BATTERY_DIVIDER_RATIO);
    uint16_t pinMv = (uint16_t)(mv / BATTERY_DIVIDER_RATIO);
    if (mv < BATTERY_PRESENT_MV) {
        Serial.printf("[BATTERY] no reading: GPIO%u sees %u mV (USB only, or the divider is not connected)\n", PIN_BATTERY, pinMv);
    } else {
        Serial.printf("[BATTERY] %.2f V, %u %% (GPIO%u sees %u mV)\n", mv / 1000.0f, batteryPercentFromMv(mv / BATTERY_CELLS), PIN_BATTERY, pinMv);
    }
}

void setup() {
    Serial.begin(115200);
#if ARDUINO_USB_CDC_ON_BOOT
    Serial.setTxTimeoutMs(0);   // logging never stalls the readings when no PC is reading
#endif
    Wire.begin(PIN_SDA, PIN_SCL);
    delay(1500);   // give the USB serial monitor time to connect
    Serial.printf("\n[TEST] checkpoint test: VL53L0X on SDA GPIO%u, SCL GPIO%u, battery on GPIO%u (divider ratio %.2f)\n", PIN_SDA,
                  PIN_SCL, PIN_BATTERY, BATTERY_DIVIDER_RATIO);
    reportBattery();
    sensorOk = startSensor();
    if (sensorOk) {
        Serial.printf("[SENSOR] VL53L0X OK, %s profile\n", LONG_RANGE_MODE ? "long-range" : "standard");
    } else {
        Serial.println("[SENSOR] VL53L0X not found, retrying every 2 s");
        scanI2c();
        scanned = true;
    }
    lastGoodMs = lastRetryMs = lastDistanceLogMs = lastBatteryLogMs = millis();
}

void loop() {
    uint32_t now = millis();

    if (sensorOk) {
        bool valid;
        uint16_t mm = sensor.readRangeContinuousMillimeters();   // waits for a reading, 65535 on a timeout
        valid = !sensor.timeoutOccurred() && sensor.last_status == 0;
        if (valid) lastGoodMs = now;
        window.add(mm, valid);
        if (now - lastGoodMs >= SENSOR_FAULT_MS) {
            sensorOk = false;
            scanned = false;
            lastRetryMs = now;
            window.clear();
            Serial.println("[SENSOR] lost: no valid reading for 1.5 s, retrying every 2 s");
        }
    } else {
        if (now - lastRetryMs >= SENSOR_RETRY_MS) {
            lastRetryMs = now;
            if (!scanned) {
                scanI2c();
                scanned = true;
            }
            sensorOk = startSensor();
            if (sensorOk) {
                lastGoodMs = now;
                Serial.println("[SENSOR] VL53L0X is back");
            } else {
                Serial.println("[SENSOR] VL53L0X still not answering");
            }
        }
        delay(10);
    }

    if (sensorOk && now - lastDistanceLogMs >= DISTANCE_LOG_MS) {
        lastDistanceLogMs = now;
        reportDistance();
    }
    if (now - lastBatteryLogMs >= BATTERY_LOG_MS) {
        lastBatteryLogMs = now;
        reportBattery();
    }
}
