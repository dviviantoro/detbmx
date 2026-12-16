#pragma once
#include "Arduino.h"
#define WIFI_OFF 0
#define WIFI_STA 1
struct HostWiFi {
  void mode(int);
  bool setSleep(bool enabled);
  std::string macAddress();
};
extern HostWiFi WiFi;
