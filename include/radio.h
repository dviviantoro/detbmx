#pragma once
// Transmit power of every program that talks by ESP-NOW, in steps of 0.25 dBm: 34 = 8.5 dBm.
//
// Measured on the timer boards (ESP32-C3) on 2026-12-13, one display and one checkpoint on a desk:
//   20 to 13 dBm       not one packet arrived, in either direction
//   11 dBm             one direction only
//   8.5 dBm and below  every packet arrived (400 of 400 each way)
// Both ends need it, because the receiver's radio-level reply is a transmission too.
// Set it after WiFi.mode(WIFI_STA), with esp_wifi_set_max_tx_power().
#define RADIO_TX_POWER 34

// The gate controller sends lower still, 20 = 5 dBm. One controller board (2026-12-13, sending to its light) got
// 100 of 100 through at 2 and 5 dBm and only 3 or 4 of 100 at 8.5 dBm (13 to 17 dBm worked on that board too).
#define RADIO_TX_POWER_GATE 20

#include <esp_now.h>
#include <esp_wifi.h>

// ---- radio sleep, only for a board that never receives a message (checkpoint, gate controller) ----
// A board that listens for messages must not use this: it would miss them.
#define RADIO_WAKE_INTERVAL_MS 1000

// The radio is off except while this board sends (and hears the receiver's reply to it). Call after esp_now_init().
inline bool radioSleepBetweenSends() {
  return esp_wifi_set_ps(WIFI_PS_MIN_MODEM) == ESP_OK && esp_now_set_wake_window(0) == ESP_OK &&
         esp_wifi_connectionless_module_set_wake_interval(RADIO_WAKE_INTERVAL_MS) == ESP_OK;
}

// Fully on until radioSleepBetweenSends(): the next message leaves without waiting for the radio to start.
inline bool radioStayAwake() { return esp_wifi_set_ps(WIFI_PS_NONE) == ESP_OK; }

// ---- long range mode (the timer set, see LONG_RANGE_RADIO in protocol.h) ----

// Listen for long range packets as well as ordinary ones. Call after WiFi.mode(WIFI_STA), on both ends.
inline bool radioListenLongRange() {
  return esp_wifi_set_protocol(WIFI_IF_STA, WIFI_PROTOCOL_11B | WIFI_PROTOCOL_11G | WIFI_PROTOCOL_11N |
                                                WIFI_PROTOCOL_LR) == ESP_OK;
}

// Send to `peer` (already added) in long range mode. The acknowledgement comes back the same way by itself.
inline bool radioSendLongRange(const uint8_t *peer) {
  esp_now_rate_config_t rate = {};
  rate.phymode = WIFI_PHY_MODE_LR;
  rate.rate = WIFI_PHY_RATE_LORA_250K;
  return esp_now_set_peer_rate_config(peer, &rate) == ESP_OK;
}
