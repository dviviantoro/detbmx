#include "status_led.h"
#include "config.h"
#include <Adafruit_NeoPixel.h>

namespace {

IndicatorLeds leds;

uint32_t gateColor(GateState gate, bool blinkIsOn) {
    switch (gate) {
        case GateState::AudioFault:      return blinkIsOn ? led::RED : led::OFF;
        case GateState::RunningAsMaster: return led::WHITE;
        case GateState::RunningAsSlave:  return led::BLUE;
        case GateState::Ready:           return led::GREEN;
        case GateState::ReadyAlone:      return led::YELLOW;
        default:                         return led::PURPLE;
    }
}

}  // namespace

void statusLedBegin() {
    leds.begin(STATUS_LED_PIN, STATUS_LED_COUNT, STATUS_LED_ORDER + NEO_KHZ800, STATUS_LED_BRIGHTNESS);
}

void statusLedSelfTest() { leds.selfTest(); }

void statusLedUpdate(const Status &status, uint32_t now) {
    bool blinkIsOn = led::blinkOn(now);
    leds.set(0, led::batteryColor(status.battery, blinkIsOn));
    leds.set(1, led::linkColor(status.light));
    leds.set(2, gateColor(status.gate, blinkIsOn));
    leds.update();
}
