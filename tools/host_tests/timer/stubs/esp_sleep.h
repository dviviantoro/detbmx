#pragma once
#include "esp_wifi.h"
// Deep sleep on a computer: starting it ends the board's program (the test catches that), like the real chip.
typedef int esp_sleep_source_t;
#define ESP_SLEEP_WAKEUP_ALL 0
esp_err_t esp_sleep_disable_wakeup_source(esp_sleep_source_t source);
[[noreturn]] void esp_deep_sleep_start();
