#pragma once
#include <stdint.h>

// Packets sent by a checkpoint to the display via ESP-NOW.
// A checkpoint sends to the display's own (MAC) address once it is "registered": the address is stored in a
// small flash area called "peer" (see PeerConfig below and partitions_checkpoint.csv). A checkpoint that was
// never registered broadcasts instead, so a bench setup still works without any address.
// The packet size changes when fields are added: flash the display and both checkpoints together,
// an old device simply ignores packets of the wrong size.
// Both kinds of packet carry the checkpoint's clock, so the display times a crossing by when it happened,
// not by when the message got through (include/clock_sync.h).
#define ESPNOW_CHANNEL 1
#define LONG_RANGE_RADIO true   // ESP-NOW long range mode (Espressif LR, 250 kbit/s): slower, reaches further.
                                // The display and both checkpoints must agree.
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
  uint32_t sentMs;      // the checkpoint's millis() when this copy was handed to the radio
  uint32_t eventMs;     // trigger: its millis() when the sensor first saw the crossing. status: = sentMs
};

// ---- Registering a checkpoint to its display (timer) ----
// The guide page flashes the checkpoint program and, next to it, a 4 KB image holding this record at the
// start of the "peer" partition (offset PEER_FLASH_OFFSET, must match partitions_checkpoint.csv).
#define PEER_PARTITION_NAME    "peer"
#define PEER_PARTITION_SUBTYPE 0x40          // custom data partition
#define PEER_FLASH_OFFSET      0x150000
#define PEER_MAGIC             "DBMX"
#define PEER_VERSION           1

struct __attribute__((packed)) PeerConfig {
  char    magic[4];    // PEER_MAGIC
  uint8_t version;     // PEER_VERSION
  uint8_t mac[6];      // the display's Wi-Fi (station) address
  uint8_t check;       // version ^ mac[0..5] ^ 0xA5
};

inline uint8_t peerCheck(const PeerConfig &c) {
  uint8_t x = c.version ^ 0xA5;
  for (int i = 0; i < 6; i++) x ^= c.mac[i];
  return x;
}
