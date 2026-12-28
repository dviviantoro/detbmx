#pragma once
// Local update, the part that needs no hardware: what a board keeps about its network, and how it judges a program
// that is sent to it. The programs and the host tests (tools/host_tests/board_update_host_tests.cpp) share this file,
// and docs/assets/net.js builds the same record in the browser (tools/net-test.js proves both sides agree).
//
// The "net" area
// --------------
// The website writes it while it installs a board by USB (partitions_*.csv: 4 KB, subtype 0x43). It says what this
// board is called and which hotspot it may join to be updated:
//
//   "DBMN", version 1, then six texts, each as one length byte and that many bytes:
//       name      the board's name, e.g. detbmx-gate-001 (also its address on the hotspot: detbmx-gate-001.local)
//       ssid      the hotspot's name                  pass   its password ("" = an open network)
//       ssid2     the hotspot used before: kept when the first one is changed on the board's page, as a backup
//       pass2     its password
//       site      the website the program comes from, with a slash at the end, e.g. https://name.github.io/detbmx/
//   then a check value, 2 bytes, low byte first: CRC-16/CCITT-FALSE over every byte from the version to here.
//
// No record, or a damaged one = the board never goes looking for a hotspot (nothing to join, nothing to update).

#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

namespace boardnet {

constexpr const char *PARTITION_NAME    = "net";
constexpr int          PARTITION_SUBTYPE = 0x43;       // custom data partition ("peer" 0x40, "idle" 0x41, "wait" 0x42)
constexpr long         FLASH_OFFSET     = 0x313000;
constexpr size_t       AREA_SIZE        = 0x1000;

constexpr size_t NAME_CHARS = 26;      // detbmx-checkpoint- plus up to 8
constexpr size_t SSID_CHARS = 32;
constexpr size_t PASS_CHARS_MIN = 8;       // WPA2
constexpr size_t PASS_CHARS = 63;
constexpr size_t SITE_CHARS = 120;
constexpr size_t SUFFIX_CHARS = 8;     // what is typed after "detbmx-gate-"
constexpr size_t RECORD_MAX = 4 + 1 + 6 + NAME_CHARS + SSID_CHARS + PASS_CHARS + SSID_CHARS + PASS_CHARS + SITE_CHARS + 2;

struct Network {
    char name[NAME_CHARS + 1];
    char ssid[SSID_CHARS + 1];
    char pass[PASS_CHARS + 1];
    char ssid2[SSID_CHARS + 1];
    char pass2[PASS_CHARS + 1];
    char site[SITE_CHARS + 1];
};

inline void clear(Network &n) { memset(&n, 0, sizeof(n)); }

// ---- what is allowed ----

inline bool isNameChar(char c) { return (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '-'; }

// The kinds of board, and the words in front of the number in their names.
inline bool validKind(const char *kind) {
    return kind && (!strcmp(kind, "gate") || !strcmp(kind, "light") || !strcmp(kind, "display") || !strcmp(kind, "checkpoint"));
}

// What may be typed after "detbmx-<kind>-": 1 to SUFFIX_CHARS of a to z, 0 to 9 and "-", not starting or ending with "-".
inline bool validSuffix(const char *s) {
    if (!s) return false;
    const size_t n = strlen(s);
    if (n < 1 || n > SUFFIX_CHARS || s[0] == '-' || s[n - 1] == '-') return false;
    for (size_t i = 0; i < n; i++) if (!isNameChar(s[i])) return false;
    return true;
}

// "detbmx-gate-001" for a gate controller. `kind` is "gate", "light", "display" or "checkpoint".
inline bool validName(const char *name, const char *kind) {
    if (!name || !validKind(kind)) return false;
    char prefix[24];
    const int n = snprintf(prefix, sizeof(prefix), "detbmx-%s-", kind);
    if (n <= 0 || (size_t)n >= sizeof(prefix) || strncmp(name, prefix, (size_t)n) != 0) return false;
    return validSuffix(name + n);
}

// A hotspot name: 1 to 32 bytes, no control characters (other characters, including UTF-8, are fine).
inline bool validSsid(const char *s) {
    if (!s) return false;
    const size_t n = strlen(s);
    if (n < 1 || n > SSID_CHARS) return false;
    for (size_t i = 0; i < n; i++) if ((unsigned char)s[i] < 0x20 || (unsigned char)s[i] == 0x7F) return false;
    return true;
}

// A password: none (open network), or 8 to 63 printable ASCII characters.
inline bool validPass(const char *s) {
    if (!s) return false;
    const size_t n = strlen(s);
    if (n == 0) return true;
    if (n < PASS_CHARS_MIN || n > PASS_CHARS) return false;
    for (size_t i = 0; i < n; i++) if ((unsigned char)s[i] < 0x20 || (unsigned char)s[i] > 0x7E) return false;
    return true;
}

// The website the program comes from: nothing (only a file chosen on the computer can be sent), or http(s):// and a
// slash at the end, no spaces.
inline bool validSite(const char *s) {
    if (!s) return false;
    const size_t n = strlen(s);
    if (n == 0) return true;
    if (n > SITE_CHARS || s[n - 1] != '/') return false;
    if (strncmp(s, "https://", 8) != 0 && strncmp(s, "http://", 7) != 0) return false;
    for (size_t i = 0; i < n; i++) if ((unsigned char)s[i] <= 0x20 || (unsigned char)s[i] > 0x7E) return false;
    return strlen(s) > (strncmp(s, "https://", 8) == 0 ? 9u : 8u);
}

// A hotspot with a password needs both: a name alone is a hotspot to join, a second one without a first is not.
inline bool validNetwork(const Network &n, const char *kind) {
    if (!validName(n.name, kind) || !validSsid(n.ssid) || !validPass(n.pass) || !validSite(n.site)) return false;
    if (n.ssid2[0] == '\0') return n.pass2[0] == '\0';
    return validSsid(n.ssid2) && validPass(n.pass2);
}

// ---- the record ----

inline uint16_t crc16(const uint8_t *data, size_t len) {
    uint16_t crc = 0xFFFF;
    for (size_t i = 0; i < len; i++) {
        crc ^= (uint16_t)((uint16_t)data[i] << 8);
        for (int b = 0; b < 8; b++) crc = (crc & 0x8000) ? (uint16_t)((crc << 1) ^ 0x1021) : (uint16_t)(crc << 1);
    }
    return crc;
}

// Bytes written to `out` (RECORD_MAX is always enough), or 0 when something is not allowed.
inline size_t makeRecord(const Network &n, const char *kind, uint8_t *out) {
    if (!validNetwork(n, kind)) return 0;
    size_t at = 0;
    out[at++] = 'D'; out[at++] = 'B'; out[at++] = 'M'; out[at++] = 'N';
    out[at++] = 1;
    const char *texts[6] = {n.name, n.ssid, n.pass, n.ssid2, n.pass2, n.site};
    for (int i = 0; i < 6; i++) {
        const size_t len = strlen(texts[i]);
        out[at++] = (uint8_t)len;
        memcpy(out + at, texts[i], len);
        at += len;
    }
    const uint16_t crc = crc16(out + 4, at - 4);
    out[at++] = (uint8_t)(crc & 0xFF);
    out[at++] = (uint8_t)(crc >> 8);
    return at;
}

// False = no usable record: erased flash, something else, a damaged record, or a text that is not allowed.
// `bytes` has `len` bytes (the whole area is fine). `kind` is the board's own, which its name must say.
inline bool readRecord(const uint8_t *bytes, size_t len, const char *kind, Network &out) {
    if (len < 4 + 1 + 6 + 2 || memcmp(bytes, "DBMN", 4) != 0 || bytes[4] != 1) return false;
    Network n;
    clear(n);
    char *dest[6] = {n.name, n.ssid, n.pass, n.ssid2, n.pass2, n.site};
    const size_t cap[6] = {NAME_CHARS, SSID_CHARS, PASS_CHARS, SSID_CHARS, PASS_CHARS, SITE_CHARS};
    size_t at = 5;
    for (int i = 0; i < 6; i++) {
        if (at >= len) return false;
        const size_t l = bytes[at++];
        if (l > cap[i] || at + l > len) return false;
        memcpy(dest[i], bytes + at, l);
        at += l;
    }
    if (at + 2 > len) return false;
    const uint16_t crc = (uint16_t)(bytes[at] | (bytes[at + 1] << 8));
    if (crc != crc16(bytes + 4, at - 4)) return false;
    if (!validNetwork(n, kind)) return false;
    out = n;
    return true;
}

// ---- SHA-256 (FIPS 180-4), so that the board can check a program against the checksum of the website ----

class Sha256 {
public:
    Sha256() { begin(); }

    void begin() {
        static const uint32_t init[8] = {0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19};
        memcpy(h_, init, sizeof(h_));
        total_ = 0;
        used_ = 0;
    }

    void update(const uint8_t *data, size_t len) {
        total_ += len;
        while (len > 0) {
            const size_t take = len < 64 - used_ ? len : 64 - used_;
            memcpy(block_ + used_, data, take);
            used_ += take; data += take; len -= take;
            if (used_ == 64) { compress(block_); used_ = 0; }
        }
    }

    void finish(uint8_t out[32]) {
        const uint64_t bits = total_ * 8;
        const uint8_t one = 0x80, zero = 0;
        update(&one, 1);
        while (used_ != 56) update(&zero, 1);
        uint8_t length[8];
        for (int i = 0; i < 8; i++) length[i] = (uint8_t)(bits >> (56 - 8 * i));
        update(length, 8);
        for (int i = 0; i < 8; i++) {
            out[4 * i] = (uint8_t)(h_[i] >> 24); out[4 * i + 1] = (uint8_t)(h_[i] >> 16);
            out[4 * i + 2] = (uint8_t)(h_[i] >> 8); out[4 * i + 3] = (uint8_t)h_[i];
        }
    }

private:
    static uint32_t rotr(uint32_t x, int n) { return (x >> n) | (x << (32 - n)); }

    void compress(const uint8_t *p) {
        static const uint32_t K[64] = {
            0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
            0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
            0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
            0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
            0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
            0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
            0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
            0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2};
        uint32_t w[64];
        for (int i = 0; i < 16; i++)
            w[i] = (uint32_t)p[4 * i] << 24 | (uint32_t)p[4 * i + 1] << 16 | (uint32_t)p[4 * i + 2] << 8 | p[4 * i + 3];
        for (int i = 16; i < 64; i++) {
            const uint32_t s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >> 3);
            const uint32_t s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >> 10);
            w[i] = w[i - 16] + s0 + w[i - 7] + s1;
        }
        uint32_t a = h_[0], b = h_[1], c = h_[2], d = h_[3], e = h_[4], f = h_[5], g = h_[6], h = h_[7];
        for (int i = 0; i < 64; i++) {
            const uint32_t S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
            const uint32_t ch = (e & f) ^ (~e & g);
            const uint32_t t1 = h + S1 + ch + K[i] + w[i];
            const uint32_t S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
            const uint32_t maj = (a & b) ^ (a & c) ^ (b & c);
            const uint32_t t2 = S0 + maj;
            h = g; g = f; f = e; e = d + t1; d = c; c = b; b = a; a = t1 + t2;
        }
        h_[0] += a; h_[1] += b; h_[2] += c; h_[3] += d; h_[4] += e; h_[5] += f; h_[6] += g; h_[7] += h;
    }

    uint32_t h_[8];
    uint64_t total_;
    uint8_t  block_[64];
    size_t   used_;
};

// 64 hex digits -> 32 bytes. False = not exactly that.
inline bool parseSha256(const char *hex, uint8_t out[32]) {
    if (!hex || strlen(hex) != 64) return false;
    for (int i = 0; i < 32; i++) {
        uint8_t v = 0;
        for (int d = 0; d < 2; d++) {
            const char c = hex[2 * i + d];
            uint8_t x;
            if (c >= '0' && c <= '9') x = (uint8_t)(c - '0');
            else if (c >= 'a' && c <= 'f') x = (uint8_t)(c - 'a' + 10);
            else if (c >= 'A' && c <= 'F') x = (uint8_t)(c - 'A' + 10);
            else return false;
            v = (uint8_t)(v << 4 | x);
        }
        out[i] = v;
    }
    return true;
}

// ---- judging a program that is being sent ----

// Every program carries a text that says which kind of board it is for and which version it is (board_update.cpp):
//     DETBMX-FW:gate:2026.12.19-168ec18
// A program is only taken when it carries the text of this board's kind.
constexpr const char *MARKER_START = "DETBMX-FW:";
constexpr uint16_t CHIP_ESP32C3 = 5;          // the chip number in the header of a program image
constexpr uint8_t  IMAGE_MAGIC = 0xE9;
constexpr size_t   MIN_IMAGE = 256 * 1024;    // every program here is bigger; a smaller file is not a program

enum class Verdict : uint8_t {
    Ok,
    Empty,          // no size, or a file too small to be a program
    TooBig,         // does not fit the slot
    NotAnImage,     // does not start like a program image
    WrongChip,      // a program for another chip
    SizeMismatch,   // the bytes that arrived are not as many as were announced
    WrongKind,      // no sign of being a program for this kind of board (a light's program sent to a gate controller)
    BadChecksum     // not the program the website announced
};

inline const char *verdictText(Verdict v) {
    switch (v) {
        case Verdict::Ok:           return "ok";
        case Verdict::Empty:        return "this is not a program (empty or too small)";
        case Verdict::TooBig:       return "this program does not fit";
        case Verdict::NotAnImage:   return "this file is not a program for this kind of microcontroller";
        case Verdict::WrongChip:    return "this program is for another chip";
        case Verdict::SizeMismatch: return "the program did not arrive completely";
        case Verdict::WrongKind:    return "this is a program for another kind of microcontroller";
        case Verdict::BadChecksum:  return "the program does not match its checksum";
    }
    return "?";
}

// Feeds the bytes of a program through, in the order they arrive. Call begin(), then feed() for every piece (stop at the
// first verdict that is not Ok), then finish(). Nothing is written to the flash by this class; the caller does that for
// each piece that feed() accepted, and switches to the new program only when finish() says Ok.
class UploadCheck {
public:
    // `size` is what was announced (the size of the whole file), `slot` how many bytes the program slot holds, `kind` this
    // board's, `sha` the 32 bytes the website announced or nullptr when the file came from somewhere else.
    Verdict begin(const char *kind, size_t size, size_t slot, const uint8_t *sha) {
        total_ = size; received_ = 0; tail_ = 0; found_ = false; headerSeen_ = false; headLen_ = 0;
        haveSha_ = sha != nullptr;
        if (sha) memcpy(expect_, sha, 32);
        sha_.begin();
        patternLen_ = (size_t)snprintf(pattern_, sizeof(pattern_), "%s%s:", MARKER_START, kind);
        if (size < MIN_IMAGE) return Verdict::Empty;
        if (size > slot) return Verdict::TooBig;
        return Verdict::Ok;
    }

    Verdict feed(const uint8_t *data, size_t len) {
        if (len == 0) return Verdict::Ok;
        // The first 14 bytes say what this is. They may arrive in small pieces (an update file is cut into pieces right
        // behind its header), so they are collected before they are judged.
        if (!headerSeen_) {
            const size_t take = len < HEAD - headLen_ ? len : HEAD - headLen_;
            memcpy(head_ + headLen_, data, take);
            headLen_ += take;
            if (head_[0] != IMAGE_MAGIC) return Verdict::NotAnImage;
            if (headLen_ >= HEAD) {
                if ((uint16_t)(head_[12] | (head_[13] << 8)) != CHIP_ESP32C3) return Verdict::WrongChip;
                headerSeen_ = true;
            }
        }
        if (received_ + len > total_) return Verdict::SizeMismatch;
        received_ += len;
        sha_.update(data, len);
        if (!found_) scan(data, len);
        return Verdict::Ok;
    }

    Verdict finish() {
        if (received_ != total_ || !headerSeen_) return Verdict::SizeMismatch;
        if (!found_) return Verdict::WrongKind;
        if (haveSha_) {
            uint8_t got[32];
            sha_.finish(got);
            if (memcmp(got, expect_, 32) != 0) return Verdict::BadChecksum;
        }
        return Verdict::Ok;
    }

    size_t received() const { return received_; }
    size_t total() const { return total_; }

private:
    // The text may be cut in two by the end of a piece: the last bytes of the piece before are searched with it.
    void scan(const uint8_t *data, size_t len) {
        const size_t keep = patternLen_ - 1;
        uint8_t joined[sizeof(pattern_) * 2];
        size_t i = 0;
        while (i < len && !found_) {
            const size_t take = len - i < sizeof(pattern_) ? len - i : sizeof(pattern_);
            memcpy(joined, tail_buf_, tail_);
            memcpy(joined + tail_, data + i, take);
            const size_t have = tail_ + take;
            for (size_t j = 0; j + patternLen_ <= have; j++) {
                if (memcmp(joined + j, pattern_, patternLen_) == 0) { found_ = true; break; }
            }
            const size_t newTail = have < keep ? have : keep;
            memcpy(tail_buf_, joined + have - newTail, newTail);
            tail_ = newTail;
            i += take;
        }
    }

    size_t   total_ = 0, received_ = 0;
    Sha256   sha_;
    uint8_t  expect_[32] = {};
    bool     haveSha_ = false, found_ = false, headerSeen_ = false;
    char     pattern_[40] = {};
    size_t   patternLen_ = 0;
    uint8_t  tail_buf_[40] = {};
    size_t   tail_ = 0;
    static constexpr size_t HEAD = 14;
    uint8_t  head_[HEAD] = {};
    size_t   headLen_ = 0;
};

// Text for a JSON string: backslash and quote escaped, control characters dropped. Returns the length written (without
// the closing 0); stops before `cap` is full.
inline size_t jsonEscape(const char *in, char *out, size_t cap) {
    size_t at = 0;
    for (; *in && at + 2 < cap; in++) {
        const unsigned char c = (unsigned char)*in;
        if (c == '"' || c == '\\') { out[at++] = '\\'; out[at++] = (char)c; }
        else if (c >= 0x20 && c != 0x7F) out[at++] = (char)c;
    }
    if (cap) out[at] = '\0';
    return at;
}

// ---- The radio's transmit power while the board joins the hotspot (board_update.cpp) ----
// In steps of 0.25 dBm. The chip starts at about 20 dBm, and the boards of this kit do not all work there (include/radio.h:
// on the timer boards nothing got through above 8.5 dBm; one gate controller board sent badly at 8.5 and well at 5 and from
// 13). So a join that fails is tried again at the next power on this list: 8.5, 5, 13, 2 and 20 dBm. The first two are
// radio.h's RADIO_TX_POWER and RADIO_TX_POWER_GATE (board_update.cpp checks that they still are).
constexpr size_t TX_COUNT = 5;
constexpr int8_t TX_LADDER[TX_COUNT] = {34, 20, 52, 8, 80};

inline bool knownTxPower(int8_t power) {
    for (size_t i = 0; i < TX_COUNT; i++) if (TX_LADDER[i] == power) return true;
    return false;
}

// The powers in the order to try them: first the one that worked last time (`kept`, 0 = nothing kept; one that is not on
// the list is ignored), else the first of the kind of board (the gate controller has only ever been tried at the chip's
// own power, so it starts there; the others at 8.5 dBm), then the others, each once. Writes TX_COUNT values.
inline void txPowerOrder(const char *kind, int8_t kept, int8_t out[TX_COUNT]) {
    const int8_t first = knownTxPower(kept) ? kept : (kind && !strcmp(kind, "gate")) ? 80 : TX_LADDER[0];
    size_t n = 0;
    out[n++] = first;
    for (size_t i = 0; i < TX_COUNT; i++) if (TX_LADDER[i] != first) out[n++] = TX_LADDER[i];
}

}  // namespace boardnet
