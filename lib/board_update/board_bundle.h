#pragma once
// The update file: a program together with the settings that go with it.
//
// The Update page of the website (docs/assets/bundle.js) makes it in the browser: the program of one kind of board, in
// front of it a short header with the settings the person chose. The file is sent to the board's own page like a plain
// program, and the board takes both: the program into the slot that is not running, the settings into their small
// flash areas (only after the whole program arrived and was checked, so a bad file changes nothing).
// A plain program file (no header) is still taken, and then no setting is touched.
//
//   0   "DBMU"                 4   marks an update file (a program image starts with 0xE9)
//   4   version = 1            1
//   5   kind of board          1   1 gate controller, 2 light indicator, 3 display, 4 checkpoint
//   6   settings length S      2   0 to BUNDLE_SETTINGS_MAX, low byte first
//   8   program length P       4   low byte first
//   12  program SHA-256        32  the board checks the program against it while it arrives
//   44  settings               S   items: tag (1), length (1), data
//   44+S  check value          2   CRC-16/CCITT-FALSE over every byte before it, low byte first
//   46+S  the program          P   exactly as the program file
//
// The items. Technical settings (the website sends them with every update unless told not to):
//   0x01 sleep time    2   minutes: 15, 30 or 60
//   0x02 random wait   4   shortest and longest, ms, 500 to 8000, shortest not above longest   (gate controller)
//   0x03 range         3   board from and to in cm (10 to 250, first smaller) and trigger share in % (10 to 95, or 0 =
//                          automatic: the checkpoint works out its own margin)   (checkpoint)
// Basic settings (only when the person asked for them; left alone otherwise):
//   0x10 name, hotspot    the new number of the name (1 length byte + text, empty = keep), the hotspot name (empty = keep),
//                         its password (empty = an open network), one byte of flags: bit 0 = keep the old hotspot as a backup
//   0x11 partner       6   the partner's address; all zero = forget it   (gate controller: the light, checkpoint: the display)
// Each item at most once. A board that has no such setting refuses the file.

#include "board_net.h"

namespace boardnet {

constexpr uint8_t BUNDLE_VERSION = 1;
constexpr size_t  BUNDLE_FIXED = 44;
constexpr size_t  BUNDLE_SETTINGS_MAX = 480;
constexpr size_t  BUNDLE_HEADER_MAX = BUNDLE_FIXED + BUNDLE_SETTINGS_MAX + 2;

enum : uint8_t { TAG_SLEEP = 0x01, TAG_WAIT = 0x02, TAG_RANGE = 0x03, TAG_NET = 0x10, TAG_PARTNER = 0x11 };
enum : uint8_t { HAS_WAIT = 1, HAS_RANGE = 2, HAS_PARTNER = 4 };      // what a board offers besides the sleep time and the hotspot

inline uint8_t kindCode(const char *kind) {
    if (!kind) return 0;
    if (!strcmp(kind, "gate")) return 1;
    if (!strcmp(kind, "light")) return 2;
    if (!strcmp(kind, "display")) return 3;
    if (!strcmp(kind, "checkpoint")) return 4;
    return 0;
}

// ---- what a setting may be ----

inline bool validSleep(long minutes) { return minutes == 15 || minutes == 30 || minutes == 60; }
inline bool validWait(long minMs, long maxMs) { return minMs >= 500 && maxMs <= 8000 && minMs <= maxMs; }
inline bool validRange(long minCm, long maxCm, long pct) { return minCm >= 10 && maxCm <= 250 && minCm < maxCm && (pct == 0 || (pct >= 10 && pct <= 95)); }
inline bool validPartnerMac(const uint8_t mac[6]) {
    bool zero = true;
    for (int i = 0; i < 6; i++) if (mac[i]) zero = false;
    return !zero && !(mac[0] & 0x01);
}

// What a file asks for. A setting that is not asked for is left as it is.
struct FileSettings {
    bool     sleep = false;   uint16_t sleepMinutes = 0;
    bool     wait = false;    uint16_t waitMinMs = 0, waitMaxMs = 0;
    bool     range = false;   uint8_t rangeMinCm = 0, rangeMaxCm = 0, rangePct = 0;
    bool     partner = false; bool partnerOn = false; uint8_t partnerMac[6] = {};
    bool     net = false;     char suffix[SUFFIX_CHARS + 1] = ""; char ssid[SSID_CHARS + 1] = ""; char pass[PASS_CHARS + 1] = ""; bool backup = false;
};

enum class BundleVerdict : uint8_t {
    Ok,
    NeedMore,         // the header is not complete yet
    TooShort,         // the file is shorter than its header
    BadVersion,       // made by a newer website than this program understands
    WrongBoard,       // made for another kind of board
    BadHeader,        // damaged: the check value, the layout or the sizes do not fit
    UnknownSetting,   // an item this program does not know
    NotForThisBoard,  // a setting this kind of board does not have
    BadSetting,       // a value that is not allowed
    SizeMismatch      // the header and the file do not agree on the size of the program
};

inline const char *bundleVerdictText(BundleVerdict v) {
    switch (v) {
        case BundleVerdict::Ok:              return "ok";
        case BundleVerdict::NeedMore:        return "the update file is not complete";
        case BundleVerdict::TooShort:        return "this is not an update file (too small)";
        case BundleVerdict::BadVersion:      return "this update file is newer than this program understands: update this microcontroller by USB or with a plain program file";
        case BundleVerdict::WrongBoard:      return "this is an update file for another kind of microcontroller";
        case BundleVerdict::BadHeader:       return "the update file is damaged";
        case BundleVerdict::UnknownSetting:  return "the update file has a setting this program does not know";
        case BundleVerdict::NotForThisBoard: return "the update file has a setting this microcontroller does not have";
        case BundleVerdict::BadSetting:      return "the update file has a setting that is not allowed";
        case BundleVerdict::SizeMismatch:    return "the update file is not as big as it says";
    }
    return "?";
}

// The first byte of a file tells which it is: an update file starts with "D" (of "DBMU"), a program image with 0xE9.
inline bool isBundleStart(uint8_t firstByte) { return firstByte == (uint8_t)'D'; }

// Reads the header of an update file from the pieces in which it arrives. begin(), then feed() with every piece until it
// says Ok (the header is read and every setting in it is allowed: settings() and the program's size and SHA-256 can be
// used) or something else than NeedMore (refused). Bytes of a piece after the header belong to the program: feed() says
// how many it took.
class BundleReader {
public:
    BundleVerdict begin(const char *kind, uint8_t has, size_t fileSize) {
        kind_ = kind; has_ = has; fileSize_ = fileSize; have_ = 0; need_ = 0; done_ = false;
        settings_ = FileSettings();
        programSize_ = 0;
        return fileSize >= BUNDLE_FIXED + 2 ? BundleVerdict::Ok : BundleVerdict::TooShort;
    }

    BundleVerdict feed(const uint8_t *data, size_t len, size_t &used) {
        used = 0;
        if (done_) return BundleVerdict::Ok;
        while (used < len && !done_) {
            const size_t goal = need_ ? need_ : BUNDLE_FIXED;
            const size_t take = len - used < goal - have_ ? len - used : goal - have_;
            memcpy(buf_ + have_, data + used, take);
            have_ += take;
            used += take;
            if (have_ < goal) break;
            if (!need_) {
                const BundleVerdict v = fixedPart();
                if (v != BundleVerdict::Ok) return v;
            } else {
                const BundleVerdict v = settingsPart();
                if (v != BundleVerdict::Ok) return v;
                done_ = true;
            }
        }
        return done_ ? BundleVerdict::Ok : BundleVerdict::NeedMore;
    }

    bool done() const { return done_; }
    const FileSettings &settings() const { return settings_; }
    size_t programSize() const { return programSize_; }
    const uint8_t *programSha() const { return buf_ + 12; }

private:
    static uint16_t le16(const uint8_t *p) { return (uint16_t)(p[0] | (p[1] << 8)); }

    BundleVerdict fixedPart() {
        if (memcmp(buf_, "DBMU", 4) != 0) return BundleVerdict::BadHeader;
        if (buf_[4] != BUNDLE_VERSION) return BundleVerdict::BadVersion;
        if (buf_[5] != kindCode(kind_)) return buf_[5] >= 1 && buf_[5] <= 4 ? BundleVerdict::WrongBoard : BundleVerdict::BadHeader;
        const size_t s = le16(buf_ + 6);
        programSize_ = (size_t)buf_[8] | ((size_t)buf_[9] << 8) | ((size_t)buf_[10] << 16) | ((size_t)buf_[11] << 24);
        if (s > BUNDLE_SETTINGS_MAX) return BundleVerdict::BadHeader;
        if (fileSize_ != BUNDLE_FIXED + s + 2 + programSize_) return BundleVerdict::SizeMismatch;
        need_ = BUNDLE_FIXED + s + 2;
        return BundleVerdict::Ok;
    }

    BundleVerdict settingsPart() {
        const size_t s = need_ - BUNDLE_FIXED - 2;
        if (crc16(buf_, need_ - 2) != le16(buf_ + need_ - 2)) return BundleVerdict::BadHeader;
        const uint8_t *p = buf_ + BUNDLE_FIXED;
        size_t at = 0;
        uint8_t seen = 0;                      // one bit per tag, to refuse a tag twice
        while (at < s) {
            if (at + 2 > s) return BundleVerdict::BadHeader;
            const uint8_t tag = p[at], len = p[at + 1];
            const uint8_t *d = p + at + 2;
            if (at + 2 + len > s) return BundleVerdict::BadHeader;
            at += 2 + (size_t)len;
            uint8_t bit;
            switch (tag) {
                case TAG_SLEEP: bit = 1; break;
                case TAG_WAIT: bit = 2; break;
                case TAG_RANGE: bit = 4; break;
                case TAG_NET: bit = 8; break;
                case TAG_PARTNER: bit = 16; break;
                default: return BundleVerdict::UnknownSetting;
            }
            if (seen & bit) return BundleVerdict::BadHeader;
            seen |= bit;
            const BundleVerdict v = item(tag, d, len);
            if (v != BundleVerdict::Ok) return v;
        }
        return BundleVerdict::Ok;
    }

    BundleVerdict item(uint8_t tag, const uint8_t *d, size_t len) {
        FileSettings &o = settings_;
        switch (tag) {
            case TAG_SLEEP:
                if (len != 2) return BundleVerdict::BadSetting;
                if (!validSleep(le16(d))) return BundleVerdict::BadSetting;
                o.sleep = true; o.sleepMinutes = le16(d);
                return BundleVerdict::Ok;
            case TAG_WAIT:
                if (!(has_ & HAS_WAIT)) return BundleVerdict::NotForThisBoard;
                if (len != 4 || !validWait(le16(d), le16(d + 2))) return BundleVerdict::BadSetting;
                o.wait = true; o.waitMinMs = le16(d); o.waitMaxMs = le16(d + 2);
                return BundleVerdict::Ok;
            case TAG_RANGE:
                if (!(has_ & HAS_RANGE)) return BundleVerdict::NotForThisBoard;
                if (len != 3 || !validRange(d[0], d[1], d[2])) return BundleVerdict::BadSetting;
                o.range = true; o.rangeMinCm = d[0]; o.rangeMaxCm = d[1]; o.rangePct = d[2];
                return BundleVerdict::Ok;
            case TAG_PARTNER: {
                if (!(has_ & HAS_PARTNER)) return BundleVerdict::NotForThisBoard;
                if (len != 6) return BundleVerdict::BadSetting;
                bool zero = true;
                for (int i = 0; i < 6; i++) if (d[i]) zero = false;
                if (!zero && !validPartnerMac(d)) return BundleVerdict::BadSetting;
                o.partner = true; o.partnerOn = !zero; memcpy(o.partnerMac, d, 6);
                return BundleVerdict::Ok;
            }
            default: {                                         // TAG_NET
                size_t at = 0;
                char *dest[3] = {o.suffix, o.ssid, o.pass};
                const size_t cap[3] = {SUFFIX_CHARS, SSID_CHARS, PASS_CHARS};
                for (int i = 0; i < 3; i++) {
                    if (at >= len) return BundleVerdict::BadSetting;
                    const size_t l = d[at++];
                    if (l > cap[i] || at + l > len) return BundleVerdict::BadSetting;
                    memcpy(dest[i], d + at, l);
                    dest[i][l] = '\0';
                    at += l;
                }
                if (at + 1 != len || (d[at] & ~1u)) return BundleVerdict::BadSetting;
                o.backup = (d[at] & 1) != 0;
                if (o.suffix[0] == '\0' && o.ssid[0] == '\0') return BundleVerdict::BadSetting;       // nothing to change
                if (o.suffix[0] && !validSuffix(o.suffix)) return BundleVerdict::BadSetting;
                if (o.ssid[0] ? (!validSsid(o.ssid) || !validPass(o.pass)) : o.pass[0] != '\0') return BundleVerdict::BadSetting;
                o.net = true;
                return BundleVerdict::Ok;
            }
        }
    }

    const char *kind_ = "";
    uint8_t  has_ = 0;
    size_t   fileSize_ = 0, have_ = 0, need_ = 0, programSize_ = 0;
    bool     done_ = false;
    uint8_t  buf_[BUNDLE_HEADER_MAX] = {};
    FileSettings settings_;
};

}  // namespace boardnet
