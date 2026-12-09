#include "indicator_leds.h"
#include <Adafruit_NeoPixel.h>

void IndicatorLeds::begin(uint8_t pin, uint8_t count, uint16_t order, uint8_t brightness) {
    count_ = count > MAX_LEDS ? MAX_LEDS : count;
    strip_ = new Adafruit_NeoPixel(count_, pin, order);
    strip_->begin();
    strip_->setBrightness(brightness);
    showAll(led::OFF);
}

void IndicatorLeds::showAll(uint32_t color) {
    strip_->fill(color);
    strip_->show();
    for (uint8_t i = 0; i < count_; i++) shown_[i] = color;
}

void IndicatorLeds::selfTest(uint32_t stepMs) {
    const uint32_t colors[] = {led::RED, led::GREEN, led::BLUE};
    for (uint32_t color : colors) {
        showAll(color);
        delay(stepMs);
    }
    showAll(led::OFF);
}

void IndicatorLeds::update() {
    if (memcmp(wanted_, shown_, sizeof(uint32_t) * count_) == 0) return;
    for (uint8_t i = 0; i < count_; i++) {
        strip_->setPixelColor(i, wanted_[i]);
        shown_[i] = wanted_[i];
    }
    strip_->show();
}
