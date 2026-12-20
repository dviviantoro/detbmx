// Host-side check for tools/net-test.js: the REAL code of lib/board_update/board_net.h (what every board's firmware uses).
//   net-check layout                       the offset, subtype, name and size of the "net" area, and the limits
//   net-check read <kind> <4 KB image>     the six texts the firmware would take from the image, one per line; exit 1 = refused
//   net-check sha <file>                   SHA-256 of a file, as the board computes it
//   net-check upload <kind> <slot size> <file> [sha256 hex]   how a board of that kind judges that program: prints the verdict
//   net-check bundle <kind> <has> <file>   how a board of that kind reads an update file (<has>: wait,range,partner or -): the verdict, then
//                                          what it asks for, one setting per line, then the program's size and SHA-256 (as the header says
//                                          and as the bytes after the header are)
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <vector>
#include <board_net.h>
#include <board_bundle.h>

static std::vector<uint8_t> load(const char *path) {
  std::vector<uint8_t> out;
  FILE *f = fopen(path, "rb");
  if (!f) return out;
  uint8_t buf[65536];
  size_t n;
  while ((n = fread(buf, 1, sizeof(buf), f)) > 0) out.insert(out.end(), buf, buf + n);
  fclose(f);
  return out;
}

int main(int argc, char **argv) {
  using namespace boardnet;
  if (argc < 2) return 2;
  if (!strcmp(argv[1], "layout")) {
    printf("%#lx %#x %s %u %u %u %u %u %u\n", FLASH_OFFSET, PARTITION_SUBTYPE, PARTITION_NAME, (unsigned)AREA_SIZE, (unsigned)NAME_CHARS,
           (unsigned)SSID_CHARS, (unsigned)PASS_CHARS, (unsigned)SITE_CHARS, (unsigned)RECORD_MAX);
    return 0;
  }
  if (!strcmp(argv[1], "read") && argc == 4) {
    const std::vector<uint8_t> img = load(argv[3]);
    if (img.size() != AREA_SIZE) { printf("size %zu, expected %u\n", img.size(), (unsigned)AREA_SIZE); return 1; }
    Network n;
    if (!readRecord(img.data(), img.size(), argv[2], n)) { printf("not accepted\n"); return 1; }
    printf("%s\n%s\n%s\n%s\n%s\n%s\n", n.name, n.ssid, n.pass, n.ssid2, n.pass2, n.site);
    return 0;
  }
  if (!strcmp(argv[1], "sha") && argc == 3) {
    const std::vector<uint8_t> data = load(argv[2]);
    Sha256 s;
    s.update(data.data(), data.size());
    uint8_t out[32];
    s.finish(out);
    for (int i = 0; i < 32; i++) printf("%02x", out[i]);
    printf("\n");
    return 0;
  }
  if (!strcmp(argv[1], "bundle") && argc == 5) {
    const std::vector<uint8_t> data = load(argv[4]);
    uint8_t has = 0;
    if (strstr(argv[3], "wait")) has |= HAS_WAIT;
    if (strstr(argv[3], "range")) has |= HAS_RANGE;
    if (strstr(argv[3], "partner")) has |= HAS_PARTNER;
    BundleReader r;
    BundleVerdict v = r.begin(argv[2], has, data.size());
    size_t used = 0, at = 0;
    // pieces of 1436 bytes, as the network brings them
    while (v == BundleVerdict::Ok && at < data.size() && !r.done()) {
      const size_t n = data.size() - at < 1436 ? data.size() - at : 1436;
      size_t u = 0;
      v = r.feed(data.data() + at, n, u);
      used += u;
      at += n;
      if (v == BundleVerdict::NeedMore) v = BundleVerdict::Ok;
      if (r.done()) break;
    }
    if (v == BundleVerdict::Ok && !r.done()) v = BundleVerdict::NeedMore;
    if (v != BundleVerdict::Ok) { printf("%s\n", bundleVerdictText(v)); return 1; }
    // `used` counted only the pieces up to the one that finished the header; the header's length is what is left of that piece
    const FileSettings &f = r.settings();
    printf("ok\n");
    if (f.sleep) printf("sleep %u\n", f.sleepMinutes);
    if (f.wait) printf("wait %u %u\n", f.waitMinMs, f.waitMaxMs);
    if (f.range) printf("range %u %u %u\n", f.rangeMinCm, f.rangeMaxCm, f.rangePct);
    if (f.partner) {
      if (f.partnerOn) printf("partner %02X:%02X:%02X:%02X:%02X:%02X\n", f.partnerMac[0], f.partnerMac[1], f.partnerMac[2], f.partnerMac[3], f.partnerMac[4], f.partnerMac[5]);
      else printf("partner none\n");
    }
    if (f.net) printf("net %s|%s|%s|%d\n", f.suffix, f.ssid, f.pass, f.backup ? 1 : 0);
    const size_t headerLength = data.size() - r.programSize();
    Sha256 sh;
    sh.update(data.data() + headerLength, r.programSize());
    uint8_t got[32];
    sh.finish(got);
    printf("program %zu %s\n", r.programSize(), memcmp(got, r.programSha(), 32) == 0 ? "sha-matches" : "sha-differs");
    for (int i = 0; i < 32; i++) printf("%02x", r.programSha()[i]);
    printf("\n");
    (void)used;
    return 0;
  }
  if (!strcmp(argv[1], "upload") && (argc == 5 || argc == 6)) {
    const std::vector<uint8_t> data = load(argv[4]);
    uint8_t sha[32];
    const bool haveSha = argc == 6 && parseSha256(argv[5], sha);
    UploadCheck u;
    Verdict v = u.begin(argv[2], data.size(), (size_t)strtoul(argv[3], nullptr, 0), haveSha ? sha : nullptr);
    for (size_t at = 0; v == Verdict::Ok && at < data.size(); at += 1436) v = u.feed(data.data() + at, data.size() - at < 1436 ? data.size() - at : 1436);
    if (v == Verdict::Ok) v = u.finish();
    printf("%s\n", verdictText(v));
    return v == Verdict::Ok ? 0 : 1;
  }
  return 2;
}
