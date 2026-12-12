#pragma once
#include "Arduino.h"
#define WIFI_STA 1
struct HostWiFi {
  void mode(int) {}
  std::string macAddress();
};
extern HostWiFi WiFi;
