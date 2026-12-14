#pragma once
#include "Arduino.h"
typedef int esp_err_t;
#define ESP_OK 0
#define WIFI_SECOND_CHAN_NONE 0
#define WIFI_IF_STA 0
#define WIFI_PROTOCOL_11B 1
#define WIFI_PROTOCOL_11G 2
#define WIFI_PROTOCOL_11N 4
#define WIFI_PROTOCOL_LR 8
#define WIFI_PHY_MODE_LR 1
#define WIFI_PHY_RATE_LORA_250K 0x29
inline esp_err_t esp_wifi_set_channel(int, int) { return ESP_OK; }
inline esp_err_t esp_wifi_set_max_tx_power(int8_t) { return ESP_OK; }
esp_err_t esp_wifi_set_protocol(int interface, uint8_t protocols);
enum wifi_ps_type_t { WIFI_PS_NONE, WIFI_PS_MIN_MODEM, WIFI_PS_MAX_MODEM };
esp_err_t esp_wifi_set_ps(wifi_ps_type_t type);
esp_err_t esp_wifi_connectionless_module_set_wake_interval(uint16_t ms);
