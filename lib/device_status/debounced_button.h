#pragma once
#include <Arduino.h>

// A push button between a pin and GND, using the internal pull-up. LOW = pressed.

class DebouncedButton {
public:
    explicit DebouncedButton(uint8_t pin, uint32_t debounceMs = 30) : pin_(pin), debounceMs_(debounceMs) {}

    void begin() {
        pinMode(pin_, INPUT_PULLUP);
        raw_ = state_ = (digitalRead(pin_) == LOW);
    }

    // Call once per loop. True once per press, after the contact has been steady
    // for the debounce time.
    bool pressed(uint32_t now) {
        bool reading = (digitalRead(pin_) == LOW);
        if (reading != raw_) {
            raw_ = reading;
            changedAt_ = now;
        }
        if (raw_ != state_ && now - changedAt_ >= debounceMs_) {
            state_ = raw_;
            if (state_) nextRepeatAt_ = now + holdMs_;
            return state_;
        }
        return false;
    }

    bool down() const { return state_; }

    // For hold-to-repeat: true every `repeatMs` once the button has been held for
    // `holdMs`. Call after pressed(), once per loop.
    bool repeated(uint32_t now, uint32_t holdMs, uint32_t repeatMs) {
        if (!state_) return false;
        if (holdMs_ != holdMs) { nextRepeatAt_ += holdMs - holdMs_; holdMs_ = holdMs; }
        if ((int32_t)(now - nextRepeatAt_) < 0) return false;
        nextRepeatAt_ = now + repeatMs;
        return true;
    }

private:
    uint8_t  pin_;
    uint32_t debounceMs_;
    uint32_t holdMs_ = 500;
    bool     raw_ = false;
    bool     state_ = false;
    uint32_t changedAt_ = 0;
    uint32_t nextRepeatAt_ = 0;
};
