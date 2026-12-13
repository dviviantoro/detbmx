#!/usr/bin/env node
// Every program that talks by ESP-NOW must lower the radio's transmit power (include/radio.h).
// At the default power nothing arrives on these ESP32-C3 boards; the header records the measurement.
'use strict';
const fs = require('fs');
const path = require('path');

const src = path.join(__dirname, '..', 'src');
let found = 0, failed = 0;

for (const name of fs.readdirSync(src)) {
  const file = path.join(src, name, 'main.cpp');
  if (!fs.existsSync(file)) continue;
  const code = fs.readFileSync(file, 'utf8').replace(/\/\/.*$/gm, '');
  if (!code.includes('esp_now_init(')) continue;
  found++;
  const started = code.indexOf('WiFi.mode(WIFI_STA)');
  const capped = code.search(/esp_wifi_set_max_tx_power\(RADIO_TX_POWER\w*\)/);
  const ok = started >= 0 && capped > started;      // the cap only works once Wi-Fi has started
  console.log((ok ? 'ok    ' : 'FAIL  ') + 'src/' + name + '/main.cpp lowers the transmit power after starting Wi-Fi');
  if (!ok) failed++;
}

if (found < 4) { console.log('FAIL  expected at least 4 radio programs, found ' + found); failed++; }
console.log(failed ? failed + ' failed' : 'all ' + found + ' radio programs lower the transmit power');
process.exit(failed ? 1 : 0);
