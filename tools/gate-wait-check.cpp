// Host-side check for tools/gate-wait-test.js: reads the 4 KB image the website builds for the random wait with the REAL
// code from lib/gate_protocol/gate_wait.h (what the gate controller's firmware uses).
// usage: gate-wait-check <image file>   prints "<shortest> <longest>" in ms as the firmware would take them, exit 0 = accepted
//        gate-wait-check --layout       prints the offset, subtype, name, record size and the allowed range
#include <cstdio>
#include <cstring>
#include "../lib/gate_protocol/gate_wait.h"

int main(int argc, char **argv) {
  if (argc < 2) return 2;
  if (strcmp(argv[1], "--layout") == 0) {
    printf("%#lx %#x %s %u %u %u\n", gate::wait::FLASH_OFFSET, gate::wait::PARTITION_SUBTYPE, gate::wait::PARTITION_NAME,
           (unsigned)gate::wait::RECORD_LENGTH, (unsigned)gate::wait::MIN_ALLOWED_MS, (unsigned)gate::wait::MAX_ALLOWED_MS);
    return 0;
  }
  FILE *f = fopen(argv[1], "rb");
  if (!f) return 2;
  unsigned char buf[4096];
  size_t n = fread(buf, 1, sizeof(buf), f);
  fclose(f);
  if (n != sizeof(buf)) { printf("size %zu, expected 4096\n", n); return 1; }
  uint32_t lo = 0, hi = 0;
  if (!gate::wait::readRecord(buf, lo, hi)) { printf("not accepted\n"); return 1; }
  printf("%u %u\n", (unsigned)lo, (unsigned)hi);
  return 0;
}
