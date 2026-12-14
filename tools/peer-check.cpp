// Host-side check for tools/peer-test.js: reads the 4 KB image the guide page builds (the timer's address and
// the checkpoint's settings) with the REAL code from include/protocol.h (what the checkpoint firmware uses).
// usage: peer-check <image file>   prints what the firmware would take from it, exit code 0 = accepted
//        peer-check --limits       prints the defaults and limits of the settings
//        peer-check --light <file> the same for a gate controller's image (its light's address),
//                                  read with lib/device_status/installed_peer.h
#include <cstdio>
#include <cstring>
#include "../include/protocol.h"
#include "../lib/device_status/installed_peer.h"

static int checkLight(const char *file) {
  FILE *f = fopen(file, "rb");
  if (!f) return 2;
  unsigned char buf[4096];
  size_t n = fread(buf, 1, sizeof(buf), f);
  fclose(f);
  uint8_t mac[6];
  if (n != sizeof(buf) || !readInstalledPeer(buf, mac)) { printf("not accepted\n"); return 1; }
  printf("%02X:%02X:%02X:%02X:%02X:%02X\n", mac[0], mac[1], mac[2], mac[3], mac[4], mac[5]);
  printf("offset %#lx\n", INSTALLED_PEER_OFFSET);
  return 0;
}

int main(int argc, char **argv) {
  if (argc < 2) return 2;
  if (argc == 3 && strcmp(argv[1], "--light") == 0) return checkLight(argv[2]);
  if (strcmp(argv[1], "--limits") == 0) {
    printf("%d %d %d %d %d %d %d\n", BOARD_MIN_MM_DEFAULT, BOARD_MAX_MM_DEFAULT, TRIGGER_PCT_DEFAULT,
           BOARD_LIMIT_MIN_MM, BOARD_LIMIT_MAX_MM, TRIGGER_PCT_MIN, TRIGGER_PCT_MAX);
    return 0;
  }
  FILE *f = fopen(argv[1], "rb");
  if (!f) return 2;
  unsigned char buf[4096];
  size_t n = fread(buf, 1, sizeof(buf), f);
  fclose(f);
  if (n != sizeof(buf)) { printf("size %zu, expected 4096\n", n); return 1; }

  uint8_t mac[6];
  CheckpointSettings s;
  if (!readPeerRecord(buf, mac, s)) { printf("not accepted\n"); return 1; }
  if (mac[0] & 0x01) { printf("group address\n"); return 1; }
  printf("%02X:%02X:%02X:%02X:%02X:%02X\n", mac[0], mac[1], mac[2], mac[3], mac[4], mac[5]);
  printf("offset %#x\n", PEER_FLASH_OFFSET);
  printf("%u %u %u\n", s.boardMinMm, s.boardMaxMm, s.triggerPct);
  return 0;
}
