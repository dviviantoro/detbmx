#pragma once
#include "esp_wifi.h"
// Pad hold: what the real chip keeps while it sleeps. The test records which pads were held.
typedef int gpio_num_t;
esp_err_t gpio_hold_en(gpio_num_t pin);
esp_err_t gpio_hold_dis(gpio_num_t pin);
void gpio_deep_sleep_hold_en(void);
void gpio_deep_sleep_hold_dis(void);
