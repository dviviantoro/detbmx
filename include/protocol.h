#pragma once
#include <stddef.h>
#include <stdint.h>
#include <string.h>

// Packets sent by a checkpoint to the display via ESP-NOW.
// A checkpoint sends to the display's own (MAC) address once it is "registered": the address is stored in a
// small flash area called "peer" (see PeerConfig below and partitions_checkpoint.csv). A checkpoint that was
// never registered broadcasts instead, so a bench setup still works without any address.
// The packet size changes when fields are added: flash the display and both checkpoints together.
// Devices ignore packets of the wrong size (the display says so on its serial port).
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
#define FLAG_READY        0x02   // the board has stood still in its range: crossings are being watched for

struct __attribute__((packed)) CheckpointPacket {
  uint8_t  magic;       // PACKET_MAGIC
  uint8_t  type;        // PKT_TRIGGER or PKT_STATUS
  uint16_t seq;         // trigger: same seq for the repeated sends of one trigger
  uint16_t distanceMm;  // trigger: the reading that caused it
                        // status: current idle distance (smoothed). 0 = sensor unavailable,
                        //         8190 = nothing in range
  uint16_t baselineMm;  // normal distance (where the board stands); 0 = not ready
  uint16_t batteryMv;   // battery voltage in millivolts
  uint8_t  batteryPct;  // battery charge 0..100
  uint8_t  flags;       // FLAG_*
  uint32_t sentMs;      // the checkpoint's millis() when this copy was handed to the radio
  uint32_t eventMs;     // trigger: its millis() when the sensor first saw the crossing. status: = sentMs
  uint16_t boardMinMm;  // the range the board may stand in (this checkpoint's own setting)
  uint16_t boardMaxMm;
};

// ---- Settings of a checkpoint ----
// Chosen on the guide page (or typed over USB) and kept in the "peer" area next to the timer's address.
#define TRIGGER_PCT_AUTO     0      // no fixed share: the checkpoint measures how much its readings jump and keeps a margin
                                    // below the normal distance that is wider than that (see triggerlimit.h)
#define TRIGGER_PCT_DEFAULT  TRIGGER_PCT_AUTO
#define TRIGGER_PCT_MIN      10     // a fixed share: a crossing = something closer than this share of the normal distance
#define TRIGGER_PCT_MAX      95
#define BOARD_MIN_MM_DEFAULT 300    // the board behind the beam may stand this far away ...
#define BOARD_MAX_MM_DEFAULT 1800   // ... up to this far
#define BOARD_LIMIT_MIN_MM   100    // what the two may be set to
#define BOARD_LIMIT_MAX_MM   2500

struct CheckpointSettings {
  uint8_t  triggerPct;
  uint16_t boardMinMm;
  uint16_t boardMaxMm;
};

inline CheckpointSettings defaultSettings() {
  return {TRIGGER_PCT_DEFAULT, BOARD_MIN_MM_DEFAULT, BOARD_MAX_MM_DEFAULT};
}

inline bool validSettings(const CheckpointSettings &s) {
  return (s.triggerPct == TRIGGER_PCT_AUTO || (s.triggerPct >= TRIGGER_PCT_MIN && s.triggerPct <= TRIGGER_PCT_MAX)) &&
         s.boardMinMm >= BOARD_LIMIT_MIN_MM && s.boardMaxMm <= BOARD_LIMIT_MAX_MM && s.boardMinMm < s.boardMaxMm;
}

// ---- Registering a checkpoint to its display (timer) ----
// The guide page flashes the checkpoint program and, next to it, a 4 KB image holding this record (the
// timer's address and the settings) at the start of the "peer" partition (offset PEER_FLASH_OFFSET, must match partitions_checkpoint.csv).
#define PEER_PARTITION_NAME    "peer"
#define PEER_PARTITION_SUBTYPE 0x40          // custom data partition
#define PEER_FLASH_OFFSET      0x310000
#define PEER_MAGIC             "DBMX"
#define PEER_VERSION           2             // 1 = the address alone; still read, with the default settings

struct __attribute__((packed)) PeerConfig {
  char     magic[4];     // PEER_MAGIC
  uint8_t  version;      // PEER_VERSION
  uint8_t  mac[6];       // the display's Wi-Fi (station) address; all zero = not registered (settings only)
  uint8_t  triggerPct;
  uint16_t boardMinMm;
  uint16_t boardMaxMm;
  uint8_t  check;        // peerCheck over everything before it
};

// Check byte of a record that keeps it at `at`: 0xA5 XOR every byte from the version up to there.
inline uint8_t peerCheck(const uint8_t *record, int at) {
  uint8_t x = 0xA5;
  for (int i = 4; i < at; i++) x ^= record[i];
  return x;
}

inline PeerConfig makePeerRecord(const uint8_t mac[6], const CheckpointSettings &s) {
  PeerConfig c = {};
  memcpy(c.magic, PEER_MAGIC, 4);
  c.version = PEER_VERSION;
  memcpy(c.mac, mac, 6);
  c.triggerPct = s.triggerPct;
  c.boardMinMm = s.boardMinMm;
  c.boardMaxMm = s.boardMaxMm;
  c.check = peerCheck((const uint8_t *)&c, offsetof(PeerConfig, check));
  return c;
}

// Reads the record at the start of the "peer" area (at least sizeof(PeerConfig) bytes). False = there is
// none. `mac` may come out all zero. Settings that are missing or make no sense come out as the defaults.
inline bool readPeerRecord(const uint8_t *bytes, uint8_t mac[6], CheckpointSettings &s) {
  PeerConfig c;
  memcpy(&c, bytes, sizeof(c));
  if (memcmp(c.magic, PEER_MAGIC, 4) != 0) return false;
  s = defaultSettings();
  if (c.version == 1) {
    const int at = offsetof(PeerConfig, triggerPct);      // version 1 ends after the address
    if (bytes[at] != peerCheck(bytes, at)) return false;
  } else if (c.version == PEER_VERSION) {
    if (c.check != peerCheck(bytes, offsetof(PeerConfig, check))) return false;
    const CheckpointSettings saved = {c.triggerPct, c.boardMinMm, c.boardMaxMm};
    if (validSettings(saved)) s = saved;
  } else {
    return false;
  }
  memcpy(mac, c.mac, 6);
  return true;
}
