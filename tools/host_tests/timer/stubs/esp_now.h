#pragma once
#include "esp_wifi.h"
struct esp_now_recv_info_t { uint8_t *src_addr; };
struct esp_now_send_info_t {};
enum esp_now_send_status_t { ESP_NOW_SEND_SUCCESS, ESP_NOW_SEND_FAIL };
struct esp_now_peer_info_t { uint8_t peer_addr[6]; uint8_t channel; bool encrypt; };
struct esp_now_rate_config_t { int phymode; int rate; };
typedef void (*esp_now_recv_cb_t)(const esp_now_recv_info_t *, const uint8_t *, int);
typedef void (*esp_now_send_cb_t)(const esp_now_send_info_t *, esp_now_send_status_t);
esp_err_t esp_now_init();
esp_err_t esp_now_set_wake_window(uint16_t ms);
esp_err_t esp_now_register_recv_cb(esp_now_recv_cb_t callback);
inline esp_err_t esp_now_register_send_cb(esp_now_send_cb_t) { return ESP_OK; }
inline esp_err_t esp_now_add_peer(const esp_now_peer_info_t *) { return ESP_OK; }
esp_err_t esp_now_set_peer_rate_config(const uint8_t *peer, esp_now_rate_config_t *config);
esp_err_t esp_now_send(const uint8_t *peer, const uint8_t *data, size_t length);
