#pragma once
#include <stdint.h>

// Packets sent by a checkpoint to the display via ESP-NOW (broadcast, so no MAC addresses to configure).
// The packet size changed when `flags` was added: flash the display and both checkpoints together,
// an old device simply ignores packets of the wrong size.
#define ESPNOW_CHANNEL 1
#define PACKET_MAGIC   0xC7

#define PKT_TRIGGER 1   // beam broken / distance changed
#define PKT_STATUS  2   // heartbeat, sent every STATUS_INTERVAL_MS: proves the checkpoint is alive,
                        // reports its battery, its idle distance and whether its sensor works

#define STATUS_INTERVAL_MS 1000

// CheckpointPacket.flags
#define FLAG_SENSOR_FAULT 0x01   // the distance sensor does not answer (unplugged, bad wiring, failed)

struct __attribute__((packed)) CheckpointPacket {
  uint8_t  magic;       // PACKET_MAGIC
  uint8_t  type;        // PKT_TRIGGER or PKT_STATUS
  uint16_t seq;         // trigger: same seq for the repeated sends of one trigger
  uint16_t distanceMm;  // trigger: the reading that caused it
                        // status: current idle distance (smoothed). 0 = sensor unavailable,
                        //         8190 = nothing in range
  uint16_t baselineMm;  // normal distance the checkpoint measured at start-up
  uint16_t batteryMv;   // battery voltage in millivolts
  uint8_t  batteryPct;  // battery charge 0..100
  uint8_t  flags;       // FLAG_*
};
