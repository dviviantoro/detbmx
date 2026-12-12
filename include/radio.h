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
