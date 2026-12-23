// Checks of the local update's hardware-free part (lib/board_update/board_net.h), run on a computer:
// tools/run-update-host-tests.sh
// What a board keeps about its network, and how it judges a program that is sent to it.
#include <assert.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>
#include <string>
#include <vector>

#include <board_net.h>
#include <board_bundle.h>

using namespace boardnet;

static int checks = 0;
#define CHECK(c) do { checks++; if (!(c)) { printf("FAILED line %d: %s\n", __LINE__, #c); return 1; } } while (0)

static std::vector<uint8_t> hexBytes(const char *hex) {
    std::vector<uint8_t> out;
    for (size_t i = 0; hex[i] && hex[i + 1]; i += 2) { unsigned v; sscanf(hex + i, "%2x", &v); out.push_back((uint8_t)v); }
    return out;
}

static std::vector<uint8_t> sha(const uint8_t *data, size_t len) {
    Sha256 s;
    s.update(data, len);
    std::vector<uint8_t> out(32);
    s.finish(out.data());
    return out;
}

static Network sample() {
    Network n;
    clear(n);
    strcpy(n.name, "detbmx-gate-001");
    strcpy(n.ssid, "DetBMX-Hotspot");
    strcpy(n.pass, "race2026");
    strcpy(n.site, "https://example.github.io/detbmx/");
    return n;
}

static int names() {
    CHECK(validSuffix("001") && validSuffix("a") && validSuffix("12345678") && validSuffix("a-b"));
    CHECK(!validSuffix("") && !validSuffix("123456789") && !validSuffix("-a") && !validSuffix("a-") && !validSuffix("A1"));
    CHECK(!validSuffix("a b") && !validSuffix("a_b") && !validSuffix("a.b") && !validSuffix(nullptr));
    CHECK(validName("detbmx-gate-001", "gate") && validName("detbmx-light-7", "light"));
    CHECK(validName("detbmx-display-001", "display") && validName("detbmx-checkpoint-12345678", "checkpoint"));
    CHECK(strlen("detbmx-checkpoint-12345678") == NAME_CHARS);                    // the longest name fits NAME_CHARS exactly
    CHECK(!validName("detbmx-gate-001", "light"));                              // another kind's name
    CHECK(!validName("detbmx-gate-", "gate") && !validName("detbmx-gate", "gate") && !validName("gate-001", "gate"));
    CHECK(!validName("detbmx-gate-001", "robot") && !validName("detbmx-gate-001", nullptr) && !validName(nullptr, "gate"));
    CHECK(!validName("detbmx-gate-001 ", "gate") && !validName("DETBMX-gate-001", "gate"));
    return 0;
}

static int texts() {
    CHECK(validSsid("a") && validSsid("DetBMX-Hotspot") && validSsid("Budi's iPhone") && validSsid("12345678901234567890123456789012"));
    CHECK(!validSsid("") && !validSsid("123456789012345678901234567890123") && !validSsid("tab\there") && !validSsid(nullptr));
    CHECK(validSsid("caf\xC3\xA9"));                                          // UTF-8 is fine
    CHECK(validPass("") && validPass("12345678") && validPass("a password with spaces"));
    CHECK(!validPass("1234567") && !validPass("tab\tpass1") && !validPass("caf\xC3\xA9 pass") && !validPass(nullptr));
    char long63[64], long64[65];
    memset(long63, 'x', 63); long63[63] = 0;
    memset(long64, 'x', 64); long64[64] = 0;
    CHECK(validPass(long63) && !validPass(long64));
    CHECK(validSite("") && validSite("https://a.github.io/detbmx/") && validSite("http://192.168.0.5/x/") && validSite("https://a/"));
    CHECK(!validSite("https://a.github.io/detbmx") && !validSite("ftp://a/") && !validSite("https:///") && !validSite("a/"));
    CHECK(!validSite("https://a b/") && !validSite("javascript:alert(1)//"));
    char site[200];
    snprintf(site, sizeof(site), "https://%s/", std::string(SITE_CHARS, 'a').c_str());
    CHECK(!validSite(site));
    return 0;
}

static int record() {
    uint8_t rec[RECORD_MAX + 16];
    Network n = sample(), back;
    const size_t len = makeRecord(n, "gate", rec);
    CHECK(len > 0 && len <= RECORD_MAX);

    // laid out by hand: the format is pinned, not just agreed with itself
    CHECK(memcmp(rec, "DBMN", 4) == 0 && rec[4] == 1);
    CHECK(rec[5] == 15 && memcmp(rec + 6, "detbmx-gate-001", 15) == 0);
    CHECK(rec[21] == 14 && memcmp(rec + 22, "DetBMX-Hotspot", 14) == 0);
    const uint16_t crc = crc16(rec + 4, len - 4 - 2);
    CHECK(rec[len - 2] == (crc & 0xFF) && rec[len - 1] == (crc >> 8));
    CHECK(crc16((const uint8_t *)"123456789", 9) == 0x29B1);                    // the standard CRC-16/CCITT-FALSE check value

    clear(back);
    CHECK(readRecord(rec, len, "gate", back));
    CHECK(!strcmp(back.name, n.name) && !strcmp(back.ssid, n.ssid) && !strcmp(back.pass, n.pass) && !strcmp(back.site, n.site));
    CHECK(back.ssid2[0] == 0 && back.pass2[0] == 0);

    // the whole 4 KB area is what the firmware reads: erased flash after the record is fine
    std::vector<uint8_t> area(AREA_SIZE, 0xFF);
    memcpy(area.data(), rec, len);
    clear(back);
    CHECK(readRecord(area.data(), area.size(), "gate", back) && !strcmp(back.name, "detbmx-gate-001"));

    // a backup hotspot, an open network, no website
    strcpy(n.ssid2, "OldPhone"); strcpy(n.pass2, "oldpass12");
    CHECK(makeRecord(n, "gate", rec) > 0);
    CHECK(readRecord(rec, RECORD_MAX, "gate", back) && !strcmp(back.ssid2, "OldPhone") && !strcmp(back.pass2, "oldpass12"));
    n = sample(); n.pass[0] = 0; n.site[0] = 0;
    CHECK(makeRecord(n, "gate", rec) > 0 && readRecord(rec, RECORD_MAX, "gate", back) && back.pass[0] == 0 && back.site[0] == 0);

    // the longest of everything still fits
    clear(n);
    strcpy(n.name, "detbmx-checkpoint-12345678");
    memset(n.ssid, 's', SSID_CHARS); memset(n.pass, 'p', PASS_CHARS);
    memset(n.ssid2, 't', SSID_CHARS); memset(n.pass2, 'q', PASS_CHARS);
    strcpy(n.site, "https://"); memset(n.site + 8, 'w', SITE_CHARS - 9); n.site[SITE_CHARS - 1] = '/';
    const size_t big = makeRecord(n, "checkpoint", rec);
    CHECK(big == RECORD_MAX);
    CHECK(readRecord(rec, big, "checkpoint", back) && !strcmp(back.site, n.site) && !strcmp(back.pass2, n.pass2));

    // what is refused when making it
    n = sample(); strcpy(n.name, "detbmx-light-001");
    CHECK(makeRecord(n, "gate", rec) == 0);                                      // the name says another kind
    n = sample(); n.ssid[0] = 0;
    CHECK(makeRecord(n, "gate", rec) == 0);
    n = sample(); strcpy(n.pass, "short");
    CHECK(makeRecord(n, "gate", rec) == 0);
    n = sample(); strcpy(n.pass2, "orphanpass1");                                // a password without its hotspot
    CHECK(makeRecord(n, "gate", rec) == 0);

    // what is refused when reading
    n = sample();
    const size_t ok = makeRecord(n, "gate", rec);
    CHECK(!readRecord(rec, ok, "light", back));                                  // a gate controller's record on a light
    std::vector<uint8_t> bad(rec, rec + ok);
    bad[10] ^= 0x01;                                                             // damage inside the name
    CHECK(!readRecord(bad.data(), bad.size(), "gate", back));
    bad.assign(rec, rec + ok); bad[ok - 1] ^= 0x80;                              // damage in the check value
    CHECK(!readRecord(bad.data(), bad.size(), "gate", back));
    CHECK(!readRecord(rec, ok - 1, "gate", back) && !readRecord(rec, 3, "gate", back));    // cut short
    std::vector<uint8_t> erased(AREA_SIZE, 0xFF);
    CHECK(!readRecord(erased.data(), erased.size(), "gate", back));
    std::vector<uint8_t> other(AREA_SIZE, 0xFF);
    memcpy(other.data(), "DBMI\x01\x1e\x00\x00", 8);                             // another record (auto sleep)
    CHECK(!readRecord(other.data(), other.size(), "gate", back));
    bad.assign(rec, rec + ok); bad[4] = 2;                                       // a version this program does not know
    CHECK(!readRecord(bad.data(), bad.size(), "gate", back));
    bad.assign(rec, rec + ok); bad[5] = 200;                                     // a length that runs past the end
    CHECK(!readRecord(bad.data(), bad.size(), "gate", back));
    return 0;
}

static int hashing() {
    CHECK(sha((const uint8_t *)"", 0) == hexBytes("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"));
    CHECK(sha((const uint8_t *)"abc", 3) == hexBytes("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"));
    const char *two = "abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq";
    CHECK(sha((const uint8_t *)two, strlen(two)) == hexBytes("248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1"));
    std::vector<uint8_t> million(1000000, 'a');
    CHECK(sha(million.data(), million.size()) == hexBytes("cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0"));

    // in pieces of any size, the same
    std::vector<uint8_t> data(10000);
    for (size_t i = 0; i < data.size(); i++) data[i] = (uint8_t)(i * 31 + i / 7);
    const std::vector<uint8_t> whole = sha(data.data(), data.size());
    for (size_t piece : {1u, 7u, 63u, 64u, 65u, 1436u}) {
        Sha256 s;
        for (size_t at = 0; at < data.size(); at += piece) s.update(data.data() + at, data.size() - at < piece ? data.size() - at : piece);
        std::vector<uint8_t> got(32);
        s.finish(got.data());
        CHECK(got == whole);
    }

    uint8_t out[32];
    CHECK(parseSha256("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", out) && out[0] == 0xba && out[31] == 0xad);
    CHECK(parseSha256("BA7816BF8F01CFEA414140DE5DAE2223B00361A396177A9CB410FF61F20015AD", out));
    CHECK(!parseSha256("ba78", out) && !parseSha256(nullptr, out) && !parseSha256("zz7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", out));
    return 0;
}

// A program image that looks like one: the header of an ESP32-C3 program, then bytes, with the board-kind text inside.
static std::vector<uint8_t> image(size_t size, const char *kind, size_t at, uint16_t chip = CHIP_ESP32C3) {
    std::vector<uint8_t> img(size);
    uint32_t x = 12345;
    for (auto &b : img) { x = x * 1664525u + 1013904223u; b = (uint8_t)(x >> 24); }
    img[0] = IMAGE_MAGIC;
    img[12] = (uint8_t)(chip & 0xFF); img[13] = (uint8_t)(chip >> 8);
    if (kind) {
        char text[64];
        const int n = snprintf(text, sizeof(text), "DETBMX-FW:%s:2026.12.19-abc1234", kind);
        memcpy(img.data() + at, text, (size_t)n);
    }
    return img;
}

// Runs a whole image through in pieces of `piece` bytes. Returns the first verdict that is not Ok.
static Verdict send(const std::vector<uint8_t> &img, const char *kind, size_t slot, const uint8_t *shaWanted, size_t piece) {
    UploadCheck u;
    Verdict v = u.begin(kind, img.size(), slot, shaWanted);
    if (v != Verdict::Ok) return v;
    for (size_t at = 0; at < img.size(); at += piece) {
        v = u.feed(img.data() + at, img.size() - at < piece ? img.size() - at : piece);
        if (v != Verdict::Ok) return v;
    }
    return u.finish();
}

static int uploads() {
    const size_t SLOT = 0x180000, SIZE = 300 * 1024;
    const char *pat = "DETBMX-FW:gate:";
    (void)pat;
    for (size_t piece : {1436u, 1000u, 4096u, 61u, 200000u}) {
        CHECK(send(image(SIZE, "gate", 5000), "gate", SLOT, nullptr, piece) == Verdict::Ok);
        CHECK(send(image(SIZE, "gate", SIZE - 40), "gate", SLOT, nullptr, piece) == Verdict::Ok);     // at the very end
        CHECK(send(image(SIZE, "gate", 40), "gate", SLOT, nullptr, piece) == Verdict::Ok);            // right after the header
        CHECK(send(image(SIZE, "light", 5000), "gate", SLOT, nullptr, piece) == Verdict::WrongKind);
        CHECK(send(image(SIZE, "gate", 5000), "light", SLOT, nullptr, piece) == Verdict::WrongKind);
        CHECK(send(image(SIZE, nullptr, 0), "gate", SLOT, nullptr, piece) == Verdict::WrongKind);
        CHECK(send(image(SIZE, "checkpoint", 5000), "display", SLOT, nullptr, piece) == Verdict::WrongKind);
    }

    // the text cut in two by the end of a piece, at every place it can be cut
    for (size_t cut = 1; cut < strlen("DETBMX-FW:gate:"); cut++) {
        const std::vector<uint8_t> img = image(SIZE, "gate", 4096 - cut);                // piece boundary at 4096
        CHECK(send(img, "gate", SLOT, nullptr, 4096) == Verdict::Ok);
    }
    for (size_t at = 20; at < 3000; at += 37) CHECK(send(image(SIZE, "gate", at), "gate", SLOT, nullptr, 97) == Verdict::Ok);

    // the website's checksum
    std::vector<uint8_t> img = image(SIZE, "light", 9000);
    const std::vector<uint8_t> good = sha(img.data(), img.size());
    CHECK(send(img, "light", SLOT, good.data(), 1436) == Verdict::Ok);
    std::vector<uint8_t> other = good; other[5] ^= 1;
    CHECK(send(img, "light", SLOT, other.data(), 1436) == Verdict::BadChecksum);
    std::vector<uint8_t> flipped = img; flipped[100000] ^= 0x10;                          // one bit changed on the way
    CHECK(send(flipped, "light", SLOT, good.data(), 1436) == Verdict::BadChecksum);

    // what is not a program
    CHECK(send(image(1000, "gate", 100), "gate", SLOT, nullptr, 1000) == Verdict::Empty);
    CHECK(send(image(0 + 100 * 1024, "gate", 100), "gate", SLOT, nullptr, 1436) == Verdict::Empty);
    CHECK(send(image(SIZE, "gate", 100), "gate", SIZE - 1, nullptr, 1436) == Verdict::TooBig);
    CHECK(send(image(SIZE, "gate", 100), "gate", SIZE, nullptr, 1436) == Verdict::Ok);               // exactly the slot
    img = image(SIZE, "gate", 100); img[0] = 0x00;
    CHECK(send(img, "gate", SLOT, nullptr, 1436) == Verdict::NotAnImage);
    img = image(SIZE, "gate", 100, 2);                                                    // an ESP32-S3-like chip number
    CHECK(send(img, "gate", SLOT, nullptr, 1436) == Verdict::WrongChip);
    CHECK(send(image(SIZE, "gate", 100, 0x0009), "gate", SLOT, nullptr, 1436) == Verdict::WrongChip);

    // fewer or more bytes than announced
    UploadCheck u;
    img = image(SIZE, "gate", 100);
    CHECK(u.begin("gate", SIZE, SLOT, nullptr) == Verdict::Ok);
    CHECK(u.feed(img.data(), SIZE - 10) == Verdict::Ok);
    CHECK(u.finish() == Verdict::SizeMismatch);
    CHECK(u.begin("gate", SIZE - 10, SLOT, nullptr) == Verdict::Ok);
    CHECK(u.feed(img.data(), SIZE) == Verdict::SizeMismatch);

    // the same checker is reused for the next upload: nothing is left over from the one before
    CHECK(u.begin("gate", SIZE, SLOT, nullptr) == Verdict::Ok);
    const std::vector<uint8_t> nokind = image(SIZE, nullptr, 0);
    CHECK(u.feed(nokind.data(), SIZE) == Verdict::Ok && u.finish() == Verdict::WrongKind);
    return 0;
}

static int json() {
    char out[40];
    CHECK(jsonEscape("plain", out, sizeof(out)) == 5 && !strcmp(out, "plain"));
    CHECK(jsonEscape("a\"b\\c", out, sizeof(out)) == 7 && !strcmp(out, "a\\\"b\\\\c"));
    CHECK(jsonEscape("a\nb\tc", out, sizeof(out)) == 3 && !strcmp(out, "abc"));
    CHECK(jsonEscape("0123456789012345678901234567890123456789", out, 10) <= 9);                    // never past the end
    return 0;
}


// ---- the update file (board_bundle.h) ----

typedef std::vector<uint8_t> Bytes;

static Bytes item(uint8_t tag, const Bytes &data) {
    Bytes out = {tag, (uint8_t)data.size()};
    out.insert(out.end(), data.begin(), data.end());
    return out;
}
static Bytes le16(unsigned v) { return {(uint8_t)(v & 0xFF), (uint8_t)(v >> 8)}; }
static Bytes text(const char *t) { Bytes out = {(uint8_t)strlen(t)}; out.insert(out.end(), t, t + strlen(t)); return out; }
static Bytes netItem(const char *suffix, const char *ssid, const char *pass, uint8_t flags) {
    Bytes d = text(suffix), b = text(ssid), c = text(pass);
    d.insert(d.end(), b.begin(), b.end());
    d.insert(d.end(), c.begin(), c.end());
    d.push_back(flags);
    return item(TAG_NET, d);
}
static Bytes sleepItem(unsigned m) { return item(TAG_SLEEP, le16(m)); }
static Bytes waitItem(unsigned lo, unsigned hi) { Bytes d = le16(lo), e = le16(hi); d.insert(d.end(), e.begin(), e.end()); return item(TAG_WAIT, d); }
static Bytes rangeItem(unsigned a, unsigned b, unsigned pct) { return item(TAG_RANGE, {(uint8_t)a, (uint8_t)b, (uint8_t)pct}); }
static Bytes partnerItem(const uint8_t mac[6]) { return item(TAG_PARTNER, Bytes(mac, mac + 6)); }

struct Made { Bytes file, header, program; };

// The header the website makes (docs/assets/bundle.js), built here on its own from the description above.
static Made makeBundle(uint8_t code, const std::vector<Bytes> &items, size_t programSize = 2000, uint8_t version = 1, bool goodCrc = true) {
    Made m;
    for (size_t i = 0; i < programSize; i++) m.program.push_back((uint8_t)(i * 7 + 3));
    Bytes settings;
    for (const Bytes &it : items) settings.insert(settings.end(), it.begin(), it.end());
    Bytes h = {'D', 'B', 'M', 'U', version, code, (uint8_t)(settings.size() & 0xFF), (uint8_t)(settings.size() >> 8),
               (uint8_t)(programSize & 0xFF), (uint8_t)(programSize >> 8), (uint8_t)(programSize >> 16), (uint8_t)(programSize >> 24)};
    const Bytes digest = sha(m.program.data(), m.program.size());
    h.insert(h.end(), digest.begin(), digest.end());
    h.insert(h.end(), settings.begin(), settings.end());
    const uint16_t crc = crc16(h.data(), h.size());
    h.push_back((uint8_t)((crc & 0xFF) ^ (goodCrc ? 0 : 1)));
    h.push_back((uint8_t)(crc >> 8));
    m.header = h;
    m.file = h;
    m.file.insert(m.file.end(), m.program.begin(), m.program.end());
    return m;
}

// Runs a file through a reader in pieces of `piece` bytes. Returns the verdict that ended the header; `rest` gets the bytes
// that were left over after it (the program).
static BundleVerdict readBundle(const Made &m, const char *kind, uint8_t has, size_t piece, BundleReader &r, Bytes *rest = nullptr, size_t fileSize = 0) {
    BundleVerdict v = r.begin(kind, has, fileSize ? fileSize : m.file.size());
    if (v != BundleVerdict::Ok) return v;
    size_t at = 0;
    while (at < m.file.size()) {
        const size_t n = m.file.size() - at < piece ? m.file.size() - at : piece;
        size_t used = 0;
        if (!r.done()) {
            v = r.feed(m.file.data() + at, n, used);
            if (v != BundleVerdict::Ok && v != BundleVerdict::NeedMore) return v;
        }
        if (rest) rest->insert(rest->end(), m.file.begin() + at + used, m.file.begin() + at + n);
        at += n;
    }
    return r.done() ? BundleVerdict::Ok : BundleVerdict::NeedMore;
}

static int bundles() {
    const uint8_t partner[6] = {0xA4, 0xCF, 0x12, 0x9B, 0x7E, 0x02};
    const uint8_t GATE = 1, LIGHT = 2, DISPLAY = 3, CHECKPOINT = 4;
    const uint8_t gateHas = HAS_WAIT | HAS_PARTNER, cpHas = HAS_RANGE | HAS_PARTNER;

    CHECK(kindCode("gate") == 1 && kindCode("light") == 2 && kindCode("display") == 3 && kindCode("checkpoint") == 4 && kindCode("x") == 0 && kindCode(nullptr) == 0);
    CHECK(isBundleStart('D') && !isBundleStart(IMAGE_MAGIC));
    CHECK(BUNDLE_HEADER_MAX == 526);

    // everything a gate controller can be sent, in pieces of every size
    const Made all = makeBundle(GATE, {sleepItem(30), waitItem(1200, 2700), item(TAG_PARTNER, Bytes(partner, partner + 6)), netItem("002", "NewSpot", "password123", 1)});
    for (size_t piece : {1u, 2u, 7u, 43u, 44u, 45u, 100u, 1436u, 100000u}) {
        BundleReader r;
        Bytes rest;
        CHECK(readBundle(all, "gate", gateHas, piece, r, &rest) == BundleVerdict::Ok);
        CHECK(r.done() && rest == all.program && r.programSize() == all.program.size());
        CHECK(memcmp(r.programSha(), sha(all.program.data(), all.program.size()).data(), 32) == 0);
        const FileSettings &f = r.settings();
        CHECK(f.sleep && f.sleepMinutes == 30 && f.wait && f.waitMinMs == 1200 && f.waitMaxMs == 2700 && !f.range);
        CHECK(f.partner && f.partnerOn && memcmp(f.partnerMac, partner, 6) == 0);
        CHECK(f.net && !strcmp(f.suffix, "002") && !strcmp(f.ssid, "NewSpot") && !strcmp(f.pass, "password123") && f.backup);
    }
    // a checkpoint: its range, and no wait
    {
        const Made m = makeBundle(CHECKPOINT, {sleepItem(60), rangeItem(30, 180, 70)});
        BundleReader r;
        CHECK(readBundle(m, "checkpoint", cpHas, 1436, r) == BundleVerdict::Ok);
        CHECK(r.settings().sleep && r.settings().sleepMinutes == 60 && r.settings().range && r.settings().rangeMinCm == 30 && r.settings().rangeMaxCm == 180 && r.settings().rangePct == 70);
        CHECK(!r.settings().wait && !r.settings().partner && !r.settings().net);
    }
    // nothing but the program; only the hotspot, or only the name; forgetting the partner; an open network
    {
        BundleReader r;
        CHECK(readBundle(makeBundle(DISPLAY, {}), "display", 0, 1436, r) == BundleVerdict::Ok && !r.settings().sleep);
        CHECK(readBundle(makeBundle(LIGHT, {netItem("", "Other", "", 0)}), "light", 0, 5, r) == BundleVerdict::Ok && r.settings().net && !r.settings().backup && r.settings().pass[0] == 0);
        CHECK(readBundle(makeBundle(LIGHT, {netItem("7", "", "", 0)}), "light", 0, 5, r) == BundleVerdict::Ok && !strcmp(r.settings().suffix, "7") && r.settings().ssid[0] == 0);
        const uint8_t zero[6] = {};
        CHECK(readBundle(makeBundle(GATE, {partnerItem(zero)}), "gate", gateHas, 1436, r) == BundleVerdict::Ok && r.settings().partner && !r.settings().partnerOn);
    }
    // a reader is used again for the next file
    {
        BundleReader r;
        CHECK(readBundle(all, "gate", gateHas, 1436, r) == BundleVerdict::Ok && r.settings().net);
        CHECK(readBundle(makeBundle(GATE, {}), "gate", gateHas, 1436, r) == BundleVerdict::Ok && !r.settings().net && !r.settings().sleep);
    }

    // refused: the header
    BundleReader r;
    CHECK(r.begin("gate", gateHas, 40) == BundleVerdict::TooShort);
    Made m = makeBundle(GATE, {sleepItem(30)});
    CHECK(readBundle(makeBundle(GATE, {sleepItem(30)}, 2000, 2), "gate", gateHas, 1436, r) == BundleVerdict::BadVersion);
    CHECK(readBundle(makeBundle(LIGHT, {sleepItem(30)}), "gate", gateHas, 1436, r) == BundleVerdict::WrongBoard);
    CHECK(readBundle(makeBundle(GATE, {sleepItem(30)}), "light", 0, 1436, r) == BundleVerdict::WrongBoard);
    CHECK(readBundle(makeBundle(9, {sleepItem(30)}), "gate", gateHas, 1436, r) == BundleVerdict::BadHeader);
    CHECK(readBundle(makeBundle(GATE, {sleepItem(30)}, 2000, 1, false), "gate", gateHas, 1436, r) == BundleVerdict::BadHeader);
    m = makeBundle(GATE, {sleepItem(30)});
    m.file[1] = 'X';
    CHECK(readBundle(m, "gate", gateHas, 1436, r) == BundleVerdict::BadHeader);
    m = makeBundle(GATE, {sleepItem(30)});
    CHECK(readBundle(m, "gate", gateHas, 1436, r, nullptr, m.file.size() + 1) == BundleVerdict::SizeMismatch);
    CHECK(readBundle(m, "gate", gateHas, 1436, r, nullptr, m.file.size() - 1) == BundleVerdict::SizeMismatch);
    {   // a file that stops inside its header
        Made cut = m;
        cut.file.resize(49);                          // this header is 50 bytes
        CHECK(readBundle(cut, "gate", gateHas, 10, r, nullptr, m.file.size()) == BundleVerdict::NeedMore);
        cut = m;
        cut.file.resize(50);
        CHECK(readBundle(cut, "gate", gateHas, 10, r, nullptr, m.file.size()) == BundleVerdict::Ok);
    }
    {   // the settings may take 480 bytes, not one more
        m = makeBundle(GATE, {item(0x7F, Bytes(200, 0)), item(0x7F, Bytes(200, 0)), item(0x7F, Bytes(76, 0))});         // 482
        CHECK(readBundle(m, "gate", gateHas, 1436, r) == BundleVerdict::BadHeader);
        m = makeBundle(GATE, {item(0x7F, Bytes(200, 0)), item(0x7F, Bytes(200, 0)), item(0x7F, Bytes(74, 0))});         // 480
        CHECK(readBundle(m, "gate", gateHas, 1436, r) == BundleVerdict::UnknownSetting);
    }

    // refused: the settings. Each of these is wrong in one way only.
    const auto verdict = [&](uint8_t code, const char *kind, uint8_t has, const std::vector<Bytes> &items) {
        BundleReader rr;
        return readBundle(makeBundle(code, items), kind, has, 1436, rr);
    };
    CHECK(verdict(GATE, "gate", gateHas, {item(0x55, {1})}) == BundleVerdict::UnknownSetting);
    CHECK(verdict(GATE, "gate", gateHas, {sleepItem(30), sleepItem(60)}) == BundleVerdict::BadHeader);                 // twice
    CHECK(verdict(GATE, "gate", gateHas, {Bytes{TAG_SLEEP}}) == BundleVerdict::BadHeader);                             // the length byte is missing
    CHECK(verdict(GATE, "gate", gateHas, {Bytes{TAG_SLEEP, 5, 1}}) == BundleVerdict::BadHeader);                       // the data is cut
    // not on this board
    CHECK(verdict(DISPLAY, "display", 0, {waitItem(1200, 2700)}) == BundleVerdict::NotForThisBoard);
    CHECK(verdict(GATE, "gate", gateHas, {rangeItem(30, 180, 70)}) == BundleVerdict::NotForThisBoard);
    CHECK(verdict(LIGHT, "light", 0, {partnerItem(partner)}) == BundleVerdict::NotForThisBoard);
    CHECK(verdict(CHECKPOINT, "checkpoint", cpHas, {waitItem(1200, 2700)}) == BundleVerdict::NotForThisBoard);
    // values
    CHECK(verdict(GATE, "gate", gateHas, {sleepItem(20)}) == BundleVerdict::BadSetting && verdict(GATE, "gate", gateHas, {sleepItem(0)}) == BundleVerdict::BadSetting);
    CHECK(verdict(GATE, "gate", gateHas, {item(TAG_SLEEP, {30})}) == BundleVerdict::BadSetting);                       // one byte, not two
    CHECK(verdict(GATE, "gate", gateHas, {waitItem(400, 2700)}) == BundleVerdict::BadSetting && verdict(GATE, "gate", gateHas, {waitItem(1200, 8001)}) == BundleVerdict::BadSetting);
    CHECK(verdict(GATE, "gate", gateHas, {waitItem(3000, 2000)}) == BundleVerdict::BadSetting);
    CHECK(verdict(GATE, "gate", gateHas, {waitItem(500, 500)}) == BundleVerdict::Ok && verdict(GATE, "gate", gateHas, {waitItem(500, 8000)}) == BundleVerdict::Ok);
    CHECK(verdict(CHECKPOINT, "checkpoint", cpHas, {rangeItem(30, 30, 70)}) == BundleVerdict::BadSetting && verdict(CHECKPOINT, "checkpoint", cpHas, {rangeItem(9, 100, 70)}) == BundleVerdict::BadSetting);
    CHECK(verdict(CHECKPOINT, "checkpoint", cpHas, {rangeItem(30, 251, 70)}) == BundleVerdict::BadSetting && verdict(CHECKPOINT, "checkpoint", cpHas, {rangeItem(30, 180, 96)}) == BundleVerdict::BadSetting);
    CHECK(verdict(CHECKPOINT, "checkpoint", cpHas, {rangeItem(30, 180, 9)}) == BundleVerdict::BadSetting);
    CHECK(verdict(CHECKPOINT, "checkpoint", cpHas, {rangeItem(10, 250, 10)}) == BundleVerdict::Ok && verdict(CHECKPOINT, "checkpoint", cpHas, {rangeItem(10, 250, 95)}) == BundleVerdict::Ok);
    // 0 = the automatic trigger; 1 to 9 % is still no share
    CHECK(verdict(CHECKPOINT, "checkpoint", cpHas, {rangeItem(30, 180, 0)}) == BundleVerdict::Ok && verdict(CHECKPOINT, "checkpoint", cpHas, {rangeItem(30, 180, 1)}) == BundleVerdict::BadSetting);
    const uint8_t multicast[6] = {0x01, 2, 3, 4, 5, 6};
    CHECK(verdict(GATE, "gate", gateHas, {partnerItem(multicast)}) == BundleVerdict::BadSetting);
    CHECK(verdict(GATE, "gate", gateHas, {item(TAG_PARTNER, {1, 2, 3})}) == BundleVerdict::BadSetting);
    CHECK(verdict(LIGHT, "light", 0, {netItem("", "", "", 0)}) == BundleVerdict::BadSetting);                          // nothing to change
    CHECK(verdict(LIGHT, "light", 0, {netItem("A1", "", "", 0)}) == BundleVerdict::BadSetting);                        // a capital
    CHECK(verdict(LIGHT, "light", 0, {netItem("123456789", "", "", 0)}) == BundleVerdict::BadSetting);                 // 9 characters
    CHECK(verdict(LIGHT, "light", 0, {netItem("-a", "", "", 0)}) == BundleVerdict::BadSetting);
    CHECK(verdict(LIGHT, "light", 0, {netItem("", "Spot", "short", 0)}) == BundleVerdict::BadSetting);                 // a password of 5
    CHECK(verdict(LIGHT, "light", 0, {netItem("", "", "password123", 0)}) == BundleVerdict::BadSetting);               // a password without a hotspot
    CHECK(verdict(LIGHT, "light", 0, {netItem("", "Spot", "password123", 2)}) == BundleVerdict::BadSetting);           // an unknown flag
    CHECK(verdict(LIGHT, "light", 0, {netItem("", "Spot", "password123", 0), }) == BundleVerdict::Ok);
    CHECK(verdict(LIGHT, "light", 0, {item(TAG_NET, {0, 0, 0})}) == BundleVerdict::BadSetting);                        // the flags byte is missing
    CHECK(verdict(LIGHT, "light", 0, {item(TAG_NET, {0, 0, 0, 0, 0})}) == BundleVerdict::BadSetting);                  // a byte too many
    CHECK(verdict(LIGHT, "light", 0, {item(TAG_NET, {9, 'a'})}) == BundleVerdict::BadSetting);                         // a text longer than what is left
    return 0;
}

// An update file is cut into pieces right behind its header: the first bytes of the program may come in tiny pieces.
static int smallFirstPieces() {
    const size_t SLOT = 0x180000, SIZE = 300 * 1024;
    Bytes img(SIZE, 0);
    for (size_t i = 0; i < SIZE; i++) img[i] = (uint8_t)(i * 13 + 5);
    img[0] = 0xE9; img[12] = 5; img[13] = 0;
    const char *mark = "DETBMX-FW:gate:test";
    memcpy(img.data() + 5000, mark, strlen(mark));
    const Bytes digest = sha(img.data(), img.size());
    for (size_t first : {1u, 2u, 3u, 13u, 14u, 15u, 1436u}) {
        UploadCheck u;
        CHECK(u.begin("gate", SIZE, SLOT, digest.data()) == Verdict::Ok);
        CHECK(u.feed(img.data(), first) == Verdict::Ok);
        CHECK(u.feed(img.data() + first, SIZE - first) == Verdict::Ok);
        CHECK(u.finish() == Verdict::Ok);
    }
    {   // the first byte alone already says it is not a program; another chip is known when the header is whole
        UploadCheck u;
        CHECK(u.begin("gate", SIZE, SLOT, nullptr) == Verdict::Ok);
        Bytes bad = img;
        bad[0] = 'D';
        CHECK(u.feed(bad.data(), 1) == Verdict::NotAnImage);
        CHECK(u.begin("gate", SIZE, SLOT, nullptr) == Verdict::Ok);
        bad = img;
        bad[12] = 9;
        CHECK(u.feed(bad.data(), 5) == Verdict::Ok);
        CHECK(u.feed(bad.data() + 5, 100) == Verdict::WrongChip);
    }
    return 0;
}

// The order in which a board tries the transmit powers while it joins the hotspot.
static int txPowers() {
    int8_t o[TX_COUNT];
    auto order = [&](const char *kind, int8_t kept) { txPowerOrder(kind, kept, o); std::string s; for (size_t i = 0; i < TX_COUNT; i++) s += std::to_string((int)o[i]) + (i + 1 < TX_COUNT ? " " : ""); return s; };
    CHECK(TX_LADDER[0] == 34 && TX_LADDER[1] == 20);                                       // 8.5 and 5 dBm, as in radio.h
    CHECK(order("light", 0) == "34 20 52 8 80" && order("display", 0) == "34 20 52 8 80" && order("checkpoint", 0) == "34 20 52 8 80");
    CHECK(order("gate", 0) == "80 34 20 52 8");                                            // the gate controller keeps the chip's own power first
    CHECK(order("light", 20) == "20 34 52 8 80" && order("light", 80) == "80 34 20 52 8" && order("gate", 20) == "20 34 52 8 80");   // what worked last time goes first
    CHECK(order("light", 7) == "34 20 52 8 80" && order("light", -3) == "34 20 52 8 80" && order("gate", 99) == "80 34 20 52 8");   // a kept value that is on no list is ignored
    CHECK(order(nullptr, 0) == "34 20 52 8 80");
    for (const char *kind : {"gate", "light", "display", "checkpoint"}) {                  // every power exactly once, whatever was kept
        for (int kept = -128; kept <= 127; kept++) {
            txPowerOrder(kind, (int8_t)kept, o);
            for (size_t i = 0; i < TX_COUNT; i++) {
                int seen = 0;
                for (size_t k = 0; k < TX_COUNT; k++) seen += o[k] == TX_LADDER[i];
                CHECK(seen == 1);
            }
        }
    }
    return 0;
}

int main() {
    if (txPowers() || names() || texts() || record() || hashing() || uploads() || json() || bundles() || smallFirstPieces()) return 1;
    printf("board update host checks passed (%d checks)\n", checks);
    return 0;
}
