// Host-side check for tools/peer-test.js: reads the 4 KB address image the guide page builds and validates
// it with the REAL definitions from include/protocol.h (the ones the checkpoint firmware uses).
// usage: peer-check <image file>   prints the address, exit code 0 = the firmware would accept it
#include <cstdio>
#include <cstring>
#include "../include/protocol.h"

int main(int argc, char **argv) {
  if (argc < 2) return 2;
  FILE *f = fopen(argv[1], "rb");
  if (!f) return 2;
  unsigned char buf[4096];
  size_t n = fread(buf, 1, sizeof(buf), f);
  fclose(f);
  if (n != sizeof(buf)) { printf("size %zu, expected 4096\n", n); return 1; }

  PeerConfig c;
  memcpy(&c, buf, sizeof(c));
  if (memcmp(c.magic, PEER_MAGIC, 4) != 0) { printf("bad magic\n"); return 1; }
  if (c.version != PEER_VERSION) { printf("bad version\n"); return 1; }
  if (c.check != peerCheck(c)) { printf("bad check byte\n"); return 1; }
  if (c.mac[0] & 0x01) { printf("group address\n"); return 1; }
  printf("%02X:%02X:%02X:%02X:%02X:%02X\n", c.mac[0], c.mac[1], c.mac[2], c.mac[3], c.mac[4], c.mac[5]);
  printf("offset %#x\n", PEER_FLASH_OFFSET);
  return 0;
}
