#pragma once
#include <stdint.h>

// Packets sent by a checkpoint to the display via ESP-NOW (broadcast, so no MAC addresses to configure).
#define ESPNOW_CHANNEL 1
#define PACKET_MAGIC   0xC7

#define PKT_TRIGGER 1   // beam broken / distance changed
#define PKT_STATUS  2   // heartbeat, sent every STATUS_INTERVAL_MS: proves the checkpoint is alive + battery

#define STATUS_INTERVAL_MS 1000

struct __attribute__((packed)) CheckpointPacket {
  uint8_t  magic;       // PACKET_MAGIC
  uint8_t  type;        // PKT_TRIGGER or PKT_STATUS
  uint16_t seq;         // trigger: same seq for the repeated sends of one trigger
  uint16_t distanceMm;  // trigger: reading that caused it
  uint16_t baselineMm;  // normal distance
  uint16_t batteryMv;   // battery voltage in millivolts
  uint8_t  batteryPct;  // battery charge 0..100
};
