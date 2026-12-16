// Host-side check for tools/idle-test.js: reads the 4 KB image the guide page builds for auto sleep with the REAL code
// from include/idle_sleep.h (what every board's firmware uses).
// usage: idle-check <image file>   prints the minutes the firmware would take from it, exit code 0 = accepted
//        idle-check --layout       prints the offset, subtype, name and record size the firmware looks for
#include <cstdio>
#include <cstring>
#include "../include/idle_sleep.h"

int main(int argc, char **argv) {
  if (argc < 2) return 2;
  if (strcmp(argv[1], "--layout") == 0) {
    printf("%#lx %#x %s %u %u\n", idle::FLASH_OFFSET, idle::PARTITION_SUBTYPE, idle::PARTITION_NAME,
           (unsigned)idle::RECORD_LENGTH, (unsigned)idle::MAX_MINUTES);
    return 0;
  }
  FILE *f = fopen(argv[1], "rb");
  if (!f) return 2;
  unsigned char buf[4096];
  size_t n = fread(buf, 1, sizeof(buf), f);
  fclose(f);
  if (n != sizeof(buf)) { printf("size %zu, expected 4096\n", n); return 1; }
  uint16_t minutes = 0;
  if (!idle::readRecord(buf, minutes)) { printf("not accepted\n"); return 1; }
  printf("%u\n", (unsigned)minutes);
  return 0;
}
